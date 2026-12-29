import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import { basename, extname, join, resolve, sep } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { CachingFactory, MidwayCache } from '@midwayjs/cache-manager';
import { Config, Inject, InjectClient, Logger, Provide } from '@midwayjs/core';
import type { Context } from '@midwayjs/koa';
import { ILogger } from '@midwayjs/logger';
import { InjectEntityModel } from '@midwayjs/typegoose';
import type { UploadFileInfo } from '@midwayjs/upload';
import { ReturnModelType } from '@typegoose/typegoose';
import { fileTypeFromBuffer } from 'file-type';
import mime from 'mime';
import { nanoid } from 'nanoid';
import {
  Announcement,
  AnnouncementAttachmentRef,
  AnnouncementConfirmMode,
  AnnouncementGroupSnapshot,
  AnnouncementInteractiveTable,
  AnnouncementLevel,
  AnnouncementOperator,
  AnnouncementReplyMode,
  AnnouncementReplyTargetType,
  AnnouncementResponseVisibility,
  AnnouncementStatus,
  AnnouncementTargetType,
} from '../../entity/announcement/announcement.js';
import {
  AnnouncementAttachment,
  AnnouncementAttachmentScope,
} from '../../entity/announcement/announcement_attachment.js';
import {
  AnnouncementConfirmStatus,
  AnnouncementRead,
} from '../../entity/announcement/announcement_read.js';
import {
  AnnouncementTableResponse,
  TableFieldValue,
} from '../../entity/announcement/announcement_table_response.js';
import { Group } from '../../entity/security/group.js';
import { User } from '../../entity/security/user.js';
import {
  AdminAnnouncementListDTO,
  AdminAnnouncementUsersDTO,
  AnnouncementPublishMode,
  ConfirmAnnouncementDTO,
  CreateAnnouncementDTO,
  PublishAnnouncementDTO,
  RespondTableRowDTO,
  RevokeTableRowResponseDTO,
  TeamAnnouncementListDTO,
  TeamAnnouncementUsersDTO,
  UpdateAnnouncementDTO,
  UserAnnouncementListDTO,
} from '../../types/dto/announcement/announcement.dto.js';
import { LoginTokenInfo, UploadConfig } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';
import { InboxNotificationService } from '../notification/inbox_notification.service.js';
import type { UserInboxListDto } from '../../types/dto/subscription/subscription.dto.js';
import {
  buildAnnouncementSummaryExcelBuffer,
  ExistingTableResponseUsage,
  normalizeAndValidateInteractiveTables,
  resolveEffectiveConfirmMode,
  resolveEffectiveReplyMode,
  resolveEffectiveResponseVisibility,
  SummaryMemberExportItem,
  SummaryTableExportItem,
  validateAndNormalizeRowResponseInput,
} from './announcement_table.helper.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const TICKET_REGEX = /^[a-f\d]{32,128}$/i;
const DEFAULT_MAX_ATTACHMENT_SIZE_BYTES = 200 * 1024 * 1024;
const MAX_ATTACHMENTS_PER_ANNOUNCEMENT = 10;
const DOWNLOAD_TICKET_TTL_MS = 60 * 1000;
const MIME_SNIFF_HEAD_BYTES = 4100;

const ALLOWED_ATTACHMENT_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.wps', '.et', '.dps', '.odt', '.ods', '.odp', '.rtf',
  '.txt', '.md', '.markdown', '.csv', '.json', '.yaml', '.yml',
  '.xml', '.sql', '.log', '.properties', '.conf', '.ini', '.toml',
  '.har', '.proto', '.graphql', '.wsdl',
  '.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz',
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.ico',
  '.mp4', '.mov', '.webm', '.mkv', '.mp3', '.wav',
]);

class AttachmentTooLargeError extends Error {
  constructor() {
    super('ATTACHMENT_TOO_LARGE');
  }
}

type DownloadTicketPayload = {
  storagePath: string;
  fileName: string;
  size: number;
};

type ExportTicketPayload = {
  bufferBase64: string;
  fileName: string;
  size: number;
};

type AnnouncementContext = Context & {
  tokenInfo: LoginTokenInfo;
  __skipResponseWrapper?: boolean;
  cleanupRequestFiles?: () => Promise<boolean[]>;
};

const sanitizeAttachmentFileName = (rawName: string): string => {
  const base = basename(String(rawName || '').replace(/\\/g, '/'))
    .replace(/[\r\n\0<>:"/\\|?*]+/g, '_')
    .trim();
  const fallback = base || 'attachment';
  if (fallback.length <= 200) {
    return fallback;
  }
  const ext = extname(fallback);
  const stemMax = Math.max(1, 200 - ext.length);
  return `${fallback.slice(0, stemMax)}${ext}`;
};

const isAllowedAttachmentExtension = (fileName: string): boolean => {
  const ext = extname(fileName).toLowerCase();
  return Boolean(ext && ALLOWED_ATTACHMENT_EXTENSIONS.has(ext));
};

const buildContentDisposition = (fileName: string): string => {
  const asciiFallback =
    fileName.replace(/[^\x20-\x7E]/g, '_').replace(/["\\;]/g, '_') || 'attachment';
  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
};

const LEVEL_PRIORITY: Record<AnnouncementLevel, number> = {
  urgent: 3,
  important: 2,
  info: 1,
};

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const extractPlainSummary = (markdown: string, maxLength = 160): string => {
  const plain = markdown
    .replace(/:::table\[[^\]]+\]:::/g, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/^>\s?/gm, '')
    .replace(/[*_~>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (plain.length <= maxLength) {
    return plain;
  }
  return `${plain.slice(0, maxLength).trim()}...`;
};

const parseOptionalDate = (
  value: Date | string | null | undefined,
  fieldLabel: string
): Date | null | undefined => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    throwError(1003, `${fieldLabel}格式不正确`);
  }
  return parsed;
};

@Provide()
export class AnnouncementService {
  @InjectEntityModel(Announcement)
    announcementModel: ReturnModelType<typeof Announcement>;

  @InjectEntityModel(AnnouncementAttachment)
    announcementAttachmentModel: ReturnModelType<typeof AnnouncementAttachment>;

  @InjectEntityModel(AnnouncementRead)
    announcementReadModel: ReturnModelType<typeof AnnouncementRead>;

  @InjectEntityModel(AnnouncementTableResponse)
    announcementTableResponseModel: ReturnModelType<typeof AnnouncementTableResponse>;

  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;

  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;

  @Inject()
    ctx: AnnouncementContext;

  @Inject()
    inboxNotificationService: InboxNotificationService;

  @Config('uploadConfig')
    uploadConfig: UploadConfig;

  @InjectClient(CachingFactory, 'default')
    cache: MidwayCache;

  @Logger()
    logger: ILogger;

  private getUploadRootDir(): string {
    return resolve(this.uploadConfig?.dir || resolve(process.cwd(), 'uploads'));
  }

  private getMaxAttachmentSizeBytes(): number {
    const configured = this.uploadConfig?.announcementMaxFileSize;
    if (typeof configured === 'number' && configured > 0) {
      return configured;
    }
    return DEFAULT_MAX_ATTACHMENT_SIZE_BYTES;
  }

  private formatMaxSizeLabel(maxBytes: number): string {
    return `${Math.max(1, Math.round(maxBytes / (1024 * 1024)))}MB`;
  }

  private resolveAttachmentAbsPath(storagePath: string): string {
    const rootDir = this.getUploadRootDir();
    const absPath = resolve(rootDir, storagePath);
    if (!absPath.startsWith(`${rootDir}${sep}`)) {
      throwError(4001, '非法附件路径');
    }
    return absPath;
  }

  private async allocateDiskDestination(fileName: string): Promise<{
    storagePath: string;
    absPath: string;
  }> {
    const now = new Date();
    const yyyy = String(now.getFullYear());
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    const ext = extname(fileName).toLowerCase();
    const diskName = `${Date.now()}_${nanoid(12)}${ext}`;
    const rootDir = this.getUploadRootDir();
    const absDir = join(rootDir, 'announcements', yyyy, mm);
    await fs.mkdir(absDir, { recursive: true });
    return {
      storagePath: `announcements/${yyyy}/${mm}/${diskName}`,
      absPath: join(absDir, diskName),
    };
  }

  private async writeStreamToDisk(
    sourceStream: Readable,
    destAbsPath: string,
    maxBytes: number
  ): Promise<{ size: number; hash: string; headBuffer: Buffer }> {
    const tempAbsPath = `${destAbsPath}.uploading.${nanoid(6)}`;
    let totalBytes = 0;
    const hash = createHash('sha256');
    const headChunks: Buffer[] = [];
    let headBytes = 0;

    const meterTransform = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += buf.length;
        if (totalBytes > maxBytes) {
          callback(new AttachmentTooLargeError());
          return;
        }
        hash.update(new Uint8Array(buf));
        if (headBytes < MIME_SNIFF_HEAD_BYTES) {
          const remain = MIME_SNIFF_HEAD_BYTES - headBytes;
          headChunks.push(buf.length <= remain ? buf : buf.subarray(0, remain));
          headBytes += Math.min(buf.length, remain);
        }
        callback(null, buf);
      },
    });

    try {
      await pipeline(sourceStream, meterTransform, createWriteStream(tempAbsPath));
      if (totalBytes === 0) {
        await fs.unlink(tempAbsPath).catch(() => undefined);
        throwError(1003, '不支持上传空文件');
      }
      await fs.rename(tempAbsPath, destAbsPath);
      return {
        size: totalBytes,
        hash: hash.digest('hex'),
        headBuffer: Buffer.concat(headChunks),
      };
    } catch (err) {
      await fs.unlink(tempAbsPath).catch(() => undefined);
      if (err instanceof AttachmentTooLargeError) {
        throwError(1003, `单个附件大小不能超过 ${this.formatMaxSizeLabel(maxBytes)}`);
      }
      throw err;
    }
  }

  private async resolveAttachmentsForSave(
    rawAttachmentIds: string[] | undefined,
    options?: {
      managedGroupSet?: Set<string>;
      existingAttachmentIds?: Set<string>;
    }
  ): Promise<AnnouncementAttachmentRef[]> {
    const uniqueIds = Array.from(
      new Set((rawAttachmentIds || []).map(id => id.trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      return [];
    }
    if (uniqueIds.length > MAX_ATTACHMENTS_PER_ANNOUNCEMENT) {
      throwError(1003, `单条公告最多支持添加 ${MAX_ATTACHMENTS_PER_ANNOUNCEMENT} 个附件`);
    }
    for (const fileId of uniqueIds) {
      this.assertObjectId(fileId, '附件ID');
    }
    const docs = await this.announcementAttachmentModel
      .find({ _id: { $in: uniqueIds }, isEnabled: true })
      .lean();
    const docMap = new Map(docs.map(doc => [String(doc._id), doc]));
    const missing = uniqueIds.filter(id => !docMap.has(id));
    if (missing.length > 0) {
      throwError(1003, '部分附件不存在或已失效，请重新上传');
    }

    // 团队管理员仅可引用自己上传、本管理团队上传或本管理团队既有公告已挂载的附件
    if (options?.managedGroupSet && !this.isSystemAdmin()) {
      const currentUserId = this.ctx.tokenInfo.id;
      const existingIds = options.existingAttachmentIds || new Set<string>();
      const managedGroupIds = Array.from(options.managedGroupSet);
      const needAnnouncementCheckIds: string[] = [];

      for (const fileId of uniqueIds) {
        const doc = docMap.get(fileId)!;
        const ownedBySelf = doc.uploader?.userId === currentUserId;
        const inManagedGroupScope =
          doc.scopeType === 'group' &&
          Boolean(doc.scopeGroupId) &&
          options.managedGroupSet.has(doc.scopeGroupId!);
        if (!existingIds.has(fileId) && !ownedBySelf && !inManagedGroupScope) {
          needAnnouncementCheckIds.push(fileId);
        }
      }

      if (needAnnouncementCheckIds.length > 0) {
        const teamAnnouncements = await this.announcementModel
          .find(
            {
              isEnabled: true,
              targetType: { $in: ['groups', 'users'] },
              targetGroupIds: { $in: managedGroupIds },
              'attachments.fileId': { $in: needAnnouncementCheckIds },
            },
            { attachments: 1 }
          )
          .lean();
        const allowedFromTeam = new Set<string>();
        for (const ann of teamAnnouncements) {
          for (const att of ann.attachments || []) {
            allowedFromTeam.add(att.fileId);
          }
        }
        const unauthorized = needAnnouncementCheckIds.filter(id => !allowedFromTeam.has(id));
        if (unauthorized.length > 0) {
          throwError(4001, '无权引用非本团队的公告附件');
        }
      }
    }

    return uniqueIds.map(fileId => {
      const doc = docMap.get(fileId)!;
      return {
        fileId,
        fileName: doc.fileName,
        size: doc.size,
        mimeType: doc.mimeType || 'application/octet-stream',
        uploadedAt: doc.createdAt || new Date(),
      };
    });
  }

  private async storeUploadedAttachment(
    files: UploadFileInfo<string>[] | undefined,
    options: {
      scopeType: AnnouncementAttachmentScope;
      scopeGroupId?: string;
      preferredFileName?: string;
    }
  ): Promise<AnnouncementAttachmentRef> {
    const maxBytes = this.getMaxAttachmentSizeBytes();
    const fileInfo = Array.isArray(files) ? files[0] : undefined;

    try {
      let finalFileName = '';
      let fallbackMimeType = '';
      let sourceStream: Readable;

      if (fileInfo && typeof fileInfo.data === 'string') {
        // 兼容 multipart/form-data 上传，全程流式拷贝到目标磁盘目录
        const stat = await fs.stat(fileInfo.data);
        if (stat.size === 0) {
          throwError(1003, '不支持上传空文件');
        }
        if (stat.size > maxBytes) {
          throwError(1003, `单个附件大小不能超过 ${this.formatMaxSizeLabel(maxBytes)}`);
        }
        const rawNameFromMultipart = sanitizeAttachmentFileName(fileInfo.filename || 'attachment');
        finalFileName = rawNameFromMultipart;
        if (options.preferredFileName && options.preferredFileName.trim()) {
          const sanitizedPreferred = sanitizeAttachmentFileName(options.preferredFileName.trim());
          const multipartExt = extname(rawNameFromMultipart).toLowerCase();
          const preferredExt = extname(sanitizedPreferred).toLowerCase();
          if (multipartExt && preferredExt === multipartExt) {
            finalFileName = sanitizedPreferred;
          }
        }
        if (!isAllowedAttachmentExtension(finalFileName)) {
          throwError(5000, '不支持的附件格式');
        }
        fallbackMimeType = fileInfo.mimeType || '';
        sourceStream = createReadStream(fileInfo.data);
      } else {
        // 原始二进制流上传（application/octet-stream），O(1) 内存直写磁盘，支撑 >50MB 大文件
        const rawName = (
          options.preferredFileName ||
          (this.ctx.headers['x-file-name'] as string) ||
          ''
        ).trim();
        if (!rawName) {
          throwError(1003, '缺少附件文件名参数');
        }
        finalFileName = sanitizeAttachmentFileName(rawName);
        if (!isAllowedAttachmentExtension(finalFileName)) {
          throwError(5000, '不支持的附件格式');
        }
        const contentLengthHeader = Number(this.ctx.headers['content-length']);
        if (Number.isFinite(contentLengthHeader) && contentLengthHeader > maxBytes) {
          throwError(1003, `单个附件大小不能超过 ${this.formatMaxSizeLabel(maxBytes)}`);
        }
        sourceStream = this.ctx.req;
      }

      const { storagePath, absPath } = await this.allocateDiskDestination(finalFileName);
      const { size, hash, headBuffer } = await this.writeStreamToDisk(
        sourceStream,
        absPath,
        maxBytes
      );

      const detectedType = headBuffer.length > 0 ? await fileTypeFromBuffer(headBuffer) : undefined;
      const mimeType =
        detectedType?.mime ||
        mime.getType(finalFileName) ||
        fallbackMimeType ||
        'application/octet-stream';
      const operator = this.getCurrentOperator();

      try {
        const created = await this.announcementAttachmentModel.create({
          storageType: 'local',
          storagePath,
          fileName: finalFileName,
          mimeType,
          size,
          hash,
          uploader: operator,
          scopeType: options.scopeType,
          scopeGroupId: options.scopeGroupId || '',
          isEnabled: true,
        });
        return {
          fileId: String(created._id),
          fileName: created.fileName,
          size: created.size,
          mimeType: created.mimeType,
          uploadedAt: created.createdAt || new Date(),
        };
      } catch (err) {
        await fs.unlink(absPath).catch(() => undefined);
        throw err;
      }
    } finally {
      await this.ctx.cleanupRequestFiles?.().catch(() => undefined);
    }
  }

  private pipeDiskFileToResponse(absPath: string, fileName: string, size: number): void {
    const downloadStream = createReadStream(absPath);
    downloadStream.on('error', err => {
      this.logger.error('公告附件磁盘读取流异常', err);
    });

    this.ctx.__skipResponseWrapper = true;
    this.ctx.set('content-type', 'application/octet-stream');
    this.ctx.set('content-disposition', buildContentDisposition(fileName));
    this.ctx.set('x-content-type-options', 'nosniff');
    this.ctx.set('cache-control', 'private, no-store');
    if (typeof size === 'number' && size >= 0) {
      this.ctx.set('content-length', String(size));
    }
    this.ctx.body = downloadStream;
  }

  private async serveOrIssueAttachmentDownload(
    fileId: string,
    mode?: '' | 'stream' | 'ticket',
    fallbackFileName?: string
  ) {
    this.assertObjectId(fileId, '附件ID');
    const attachment = await this.announcementAttachmentModel
      .findOne({ _id: fileId, isEnabled: true })
      .lean();
    if (!attachment || !attachment.storagePath) {
      throwError(1003, '附件不存在或已被删除');
    }
    const absPath = this.resolveAttachmentAbsPath(attachment.storagePath);
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throwError(1003, '附件文件内容不存在');
    }

    const downloadFileName = sanitizeAttachmentFileName(
      attachment.fileName || fallbackFileName || 'attachment'
    );

    if (mode === 'ticket') {
      const ticket = randomBytes(24).toString('hex');
      const payload: DownloadTicketPayload = {
        storagePath: attachment.storagePath,
        fileName: downloadFileName,
        size: stat.size,
      };
      await this.cache.set(`announcement:dl_ticket:${ticket}`, payload, DOWNLOAD_TICKET_TTL_MS);
      return {
        ticket,
        fileName: downloadFileName,
        size: stat.size,
      };
    }

    this.pipeDiskFileToResponse(absPath, downloadFileName, stat.size);
    return undefined;
  }

  async downloadAttachmentByTicket(ticket: string): Promise<void> {
    if (!ticket || !TICKET_REGEX.test(ticket)) {
      throwError(1003, '下载凭证无效或已过期');
    }
    const cacheKey = `announcement:dl_ticket:${ticket}`;
    const payload = await this.cache.get<DownloadTicketPayload>(cacheKey);
    if (!payload || !payload.storagePath) {
      throwError(1003, '下载链接已过期，请重新点击下载');
    }
    const absPath = this.resolveAttachmentAbsPath(payload.storagePath);
    const stat = await fs.stat(absPath).catch(() => null);
    if (!stat || !stat.isFile()) {
      throwError(1003, '附件文件内容不存在');
    }
    this.pipeDiskFileToResponse(absPath, payload.fileName, stat.size);
  }

  async uploadAdminAttachment(
    files: UploadFileInfo<string>[] | undefined,
    fields?: Record<string, string>,
    queryFileName?: string
  ) {
    return this.storeUploadedAttachment(files, {
      scopeType: 'admin',
      preferredFileName: fields?.fileName || queryFileName,
    });
  }

  async uploadTeamAttachment(
    files: UploadFileInfo<string>[] | undefined,
    fields?: Record<string, string>,
    queryGroupId?: string,
    queryFileName?: string
  ) {
    const groupId = (fields?.groupId || queryGroupId || '').trim();
    if (!groupId) {
      throwError(1003, '团队ID不能为空');
    }
    await this.assertCanManageGroup(groupId);
    return this.storeUploadedAttachment(files, {
      scopeType: 'group',
      scopeGroupId: groupId,
      preferredFileName: fields?.fileName || queryFileName,
    });
  }

  async downloadAdminAttachment(fileId: string, mode?: '' | 'stream' | 'ticket') {
    return this.serveOrIssueAttachmentDownload(fileId, mode);
  }

  async downloadTeamAttachment(
    fileId: string,
    announcementId?: string,
    groupId?: string,
    mode?: '' | 'stream' | 'ticket'
  ) {
    this.assertObjectId(fileId, '附件ID');
    const managedGroupSet = groupId
      ? await this.assertCanManageGroup(groupId)
      : await this.getManagedGroupIdSet();
    if (managedGroupSet.size === 0) {
      throwError(4001, '仅团队管理员或系统管理员可下载该附件');
    }
    if (this.isSystemAdmin()) {
      return this.serveOrIssueAttachmentDownload(fileId, mode);
    }

    const attachment = await this.announcementAttachmentModel
      .findOne({ _id: fileId, isEnabled: true })
      .lean();
    if (!attachment) {
      throwError(1003, '附件不存在或已被删除');
    }

    const currentUserId = this.ctx.tokenInfo.id;
    let authorized =
      attachment.uploader?.userId === currentUserId ||
      (attachment.scopeType === 'group' &&
        Boolean(attachment.scopeGroupId) &&
        managedGroupSet.has(attachment.scopeGroupId!));

    if (!authorized && announcementId) {
      const detail = await this.getTeamAnnouncementDetail(announcementId, groupId);
      authorized = (detail.attachments || []).some(item => item.fileId === fileId);
    }

    if (!authorized) {
      const teamAnnouncement = await this.announcementModel
        .findOne(
          {
            isEnabled: true,
            targetType: { $in: ['groups', 'users'] },
            targetGroupIds: { $in: Array.from(managedGroupSet) },
            'attachments.fileId': fileId,
          },
          { _id: 1 }
        )
        .lean();
      authorized = Boolean(teamAnnouncement);
    }

    if (!authorized) {
      throwError(4001, '无权下载该附件');
    }
    return this.serveOrIssueAttachmentDownload(fileId, mode, attachment.fileName);
  }

  async downloadUserAttachment(
    announcementId: string,
    fileId: string,
    mode?: '' | 'stream' | 'ticket'
  ) {
    const userId = this.ctx.tokenInfo.id;
    this.assertObjectId(fileId, '附件ID');
    const announcement = await this.assertUserCanViewAnnouncement(announcementId, userId);
    const matched = (announcement.attachments || []).find(item => item.fileId === fileId);
    if (!matched) {
      throwError(1003, '该公告不包含此附件');
    }
    return this.serveOrIssueAttachmentDownload(fileId, mode, matched.fileName);
  }

  private getCurrentOperator(): AnnouncementOperator {
    return {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
  }

  private assertObjectId(id: string, label = '公告ID'): void {
    if (!id || !OBJECT_ID_REGEX.test(id)) {
      throwError(1003, `${label}格式不正确`);
    }
  }

  private async getActiveMemberUserIdSetByGroups(
    groupIds: string[]
  ): Promise<Set<string>> {
    const result = new Set<string>();
    if (groupIds.length === 0) return result;
    const now = new Date();
    const groups = await this.groupModel
      .find({ _id: { $in: groupIds }, isEnabled: true }, { members: 1 })
      .lean();
    const candidateIds = new Set<string>();
    for (const group of groups) {
      for (const member of group.members || []) {
        if (member.expireAt && new Date(member.expireAt).getTime() <= now.getTime()) {
          continue;
        }
        candidateIds.add(member.userId);
      }
    }
    if (candidateIds.size === 0) return result;
    const activeUsers = await this.userModel
      .find(
        { _id: { $in: Array.from(candidateIds) }, isEnabled: { $ne: false } },
        { _id: 1 }
      )
      .lean();
    for (const u of activeUsers) {
      result.add(String(u._id));
    }
    return result;
  }

  private async resolveTargetScope(
    targetType: AnnouncementTargetType,
    rawGroupIds?: string[],
    rawUserIds?: string[],
    options?: { restrictToGroupIds?: string[] }
  ): Promise<{
    targetGroupIds: string[];
    targetGroupSnapshots: AnnouncementGroupSnapshot[];
    targetUserIds: string[];
    targetUserSnapshots: AnnouncementOperator[];
    allowedReplyUserIdSet: Set<string> | null;
  }> {
    if (targetType === 'all') {
      return {
        targetGroupIds: [],
        targetGroupSnapshots: [],
        targetUserIds: [],
        targetUserSnapshots: [],
        allowedReplyUserIdSet: null,
      };
    }

    let targetGroupIds: string[] = [];
    let targetGroupSnapshots: AnnouncementGroupSnapshot[] = [];

    const cleanedGroupIds = Array.from(
      new Set((rawGroupIds || []).map(id => id.trim()).filter(Boolean))
    );

    if (targetType === 'groups' || cleanedGroupIds.length > 0) {
      if (targetType === 'groups' && cleanedGroupIds.length === 0) {
        throwError(1003, '指定团队推送时至少选择一个团队');
      }
      if (cleanedGroupIds.length > 0) {
        for (const groupId of cleanedGroupIds) {
          this.assertObjectId(groupId, '团队ID');
        }
        const groups = await this.groupModel
          .find({ _id: { $in: cleanedGroupIds }, isEnabled: true }, { _id: 1, groupName: 1 })
          .lean();
        if (groups.length === 0) {
          throwError(1003, '所选团队不存在或已禁用');
        }
        const groupMap = new Map(groups.map(group => [String(group._id), group.groupName]));
        const missing = cleanedGroupIds.filter(id => !groupMap.has(id));
        if (missing.length > 0) {
          throwError(1003, '部分所选团队不存在或已禁用');
        }
        targetGroupIds = cleanedGroupIds;
        targetGroupSnapshots = cleanedGroupIds.map(id => ({
          groupId: id,
          groupName: groupMap.get(id) || '',
        }));
      }
    }

    if (targetType === 'groups') {
      const allowedReplyUserIdSet = await this.getActiveMemberUserIdSetByGroups(targetGroupIds);
      return {
        targetGroupIds,
        targetGroupSnapshots,
        targetUserIds: [],
        targetUserSnapshots: [],
        allowedReplyUserIdSet,
      };
    }

    // targetType === 'users'：指定成员推送
    const uniqueUserIds = Array.from(
      new Set((rawUserIds || []).map(id => id.trim()).filter(Boolean))
    );
    if (uniqueUserIds.length === 0) {
      throwError(1003, '指定成员推送时至少选择一位成员');
    }
    for (const uid of uniqueUserIds) {
      this.assertObjectId(uid, '成员ID');
    }
    const users = await this.userModel
      .find(
        { _id: { $in: uniqueUserIds }, isEnabled: { $ne: false } },
        { _id: 1, loginName: 1 }
      )
      .lean();
    const userMap = new Map(users.map(u => [String(u._id), u.loginName]));
    const missingUsers = uniqueUserIds.filter(uid => !userMap.has(uid));
    if (missingUsers.length > 0) {
      throwError(1003, '部分指定的推送成员不存在或已禁用');
    }

    if (options?.restrictToGroupIds && options.restrictToGroupIds.length > 0) {
      const groupMemberSet = await this.getActiveMemberUserIdSetByGroups(
        options.restrictToGroupIds
      );
      const unauthorizedUsers = uniqueUserIds.filter(uid => !groupMemberSet.has(uid));
      if (unauthorizedUsers.length > 0) {
        const names = unauthorizedUsers.map(uid => userMap.get(uid) || uid).join('、');
        throwError(4001, `仅可指定当前所管团队内的有效成员，以下成员不在本团队中：${names}`);
      }
    }

    return {
      targetGroupIds,
      targetGroupSnapshots,
      targetUserIds: uniqueUserIds,
      targetUserSnapshots: uniqueUserIds.map(uid => ({
        userId: uid,
        userName: userMap.get(uid) || uid,
      })),
      allowedReplyUserIdSet: new Set(uniqueUserIds),
    };
  }

  private async resolveReplyTargets(
    replyTargetType: AnnouncementReplyTargetType | undefined,
    rawReplyUserIds: string[] | undefined,
    allowedReplyUserIdSet: Set<string> | null
  ): Promise<{
    replyTargetType: AnnouncementReplyTargetType;
    replyTargetUserIds: string[];
    replyTargetUserSnapshots: AnnouncementOperator[];
  }> {
    const effectiveType: AnnouncementReplyTargetType =
      replyTargetType === 'users' ? 'users' : 'all';
    if (effectiveType !== 'users') {
      return {
        replyTargetType: 'all',
        replyTargetUserIds: [],
        replyTargetUserSnapshots: [],
      };
    }

    const uniqueUserIds = Array.from(
      new Set((rawReplyUserIds || []).map(id => id.trim()).filter(Boolean))
    );
    if (uniqueUserIds.length === 0) {
      throwError(1003, '指定答复人员时至少选择一位成员');
    }
    for (const uid of uniqueUserIds) {
      this.assertObjectId(uid, '答复成员ID');
    }
    const users = await this.userModel
      .find(
        { _id: { $in: uniqueUserIds }, isEnabled: { $ne: false } },
        { _id: 1, loginName: 1 }
      )
      .lean();
    const userMap = new Map(users.map(u => [String(u._id), u.loginName]));
    const missing = uniqueUserIds.filter(uid => !userMap.has(uid));
    if (missing.length > 0) {
      throwError(1003, '部分指定的答复成员不存在或已禁用');
    }

    // 核心业务约束：推送对象范围必须大于等于答复指定人（答复指定人 ⊆ 推送对象）
    if (allowedReplyUserIdSet !== null) {
      const outOfScope = uniqueUserIds.filter(uid => !allowedReplyUserIdSet.has(uid));
      if (outOfScope.length > 0) {
        const names = outOfScope.map(uid => userMap.get(uid) || uid).join('、');
        throwError(
          1003,
          `推送对象范围必须大于等于答复指定人，以下答复成员不在推送对象中：${names}`
        );
      }
    }

    return {
      replyTargetType: 'users',
      replyTargetUserIds: uniqueUserIds,
      replyTargetUserSnapshots: uniqueUserIds.map(uid => ({
        userId: uid,
        userName: userMap.get(uid) || uid,
      })),
    };
  }

  private async resolveInteractiveTableResponders(
    tables: AnnouncementInteractiveTable[],
    allowedAnnouncementScopeSet: Set<string> | null
  ): Promise<AnnouncementInteractiveTable[]> {
    if (tables.length === 0) {
      return [];
    }

    const allReferencedUserIds = new Set<string>();
    for (const table of tables) {
      if (table.responderTargetType === 'users') {
        for (const uid of table.responderUserIds || []) {
          allReferencedUserIds.add(uid);
        }
      }
      for (const row of table.rows || []) {
        for (const uid of row.assigneeUserIds || []) {
          allReferencedUserIds.add(uid);
        }
      }
    }

    const userMap = new Map<string, string>();
    if (allReferencedUserIds.size > 0) {
      const ids = Array.from(allReferencedUserIds);
      for (const uid of ids) {
        this.assertObjectId(uid, '表格答复人ID');
      }
      const users = await this.userModel
        .find(
          { _id: { $in: ids }, isEnabled: { $ne: false } },
          { _id: 1, loginName: 1 }
        )
        .lean();
      for (const u of users) {
        userMap.set(String(u._id), u.loginName || String(u._id));
      }
      const missing = ids.filter(uid => !userMap.has(uid));
      if (missing.length > 0) {
        throwError(1003, '部分表格指定的答复成员不存在或已禁用');
      }
    }

    return tables.map(table => {
      const responderTargetType =
        table.responderTargetType === 'users' ? 'users' : 'all';
      const responderUserIds = responderTargetType === 'users'
        ? Array.from(new Set((table.responderUserIds || []).filter(Boolean)))
        : [];
      if (responderTargetType === 'users') {
        if (responderUserIds.length === 0) {
          throwError(1003, `表格「${table.title}」指定答复人时至少选择 1 位成员`);
        }
        if (allowedAnnouncementScopeSet !== null) {
          const outOfScope = responderUserIds.filter(
            uid => !allowedAnnouncementScopeSet.has(uid)
          );
          if (outOfScope.length > 0) {
            const names = outOfScope.map(uid => userMap.get(uid) || uid).join('、');
            throwError(
              1003,
              `表格「${table.title}」指定的答复人必须在公告推送/答复对象范围内，以下成员超出范围：${names}`
            );
          }
        }
      }

      const responderUserSnapshots = responderUserIds.map(uid => ({
        userId: uid,
        userName: userMap.get(uid) || uid,
      }));

      const tableAllowedSet =
        responderTargetType === 'users'
          ? new Set(responderUserIds)
          : allowedAnnouncementScopeSet;

      const rows = (table.rows || []).map((row, rowIdx) => {
        const assigneeUserIds = Array.from(
          new Set((row.assigneeUserIds || []).filter(Boolean))
        );
        if (assigneeUserIds.length > 0 && tableAllowedSet !== null) {
          const outOfScope = assigneeUserIds.filter(
            uid => !tableAllowedSet.has(uid)
          );
          if (outOfScope.length > 0) {
            const names = outOfScope.map(uid => userMap.get(uid) || uid).join('、');
            throwError(
              1003,
              `表格「${table.title}」第 ${rowIdx + 1} 行指定的答复人超出推送/本表答复人范围：${names}`
            );
          }
        }
        return {
          ...row,
          assigneeUserIds,
          assigneeUserSnapshots: assigneeUserIds.map(uid => ({
            userId: uid,
            userName: userMap.get(uid) || uid,
          })),
        };
      });

      return {
        ...table,
        responderTargetType,
        responderUserIds,
        responderUserSnapshots,
        rows,
      };
    });
  }

  private assertUserCanRespondTableRow(
    table: AnnouncementInteractiveTable,
    row: { assigneeUserIds?: string[]; assigneeUserSnapshots?: AnnouncementOperator[] },
    userId: string
  ): void {
    if (
      table.responderTargetType === 'users' &&
      !(table.responderUserIds || []).includes(userId)
    ) {
      throwError(4001, `你不在表格「${table.title}」指定的答复人名单中，仅支持查看`);
    }
    const assignees = row.assigneeUserIds || [];
    if (assignees.length > 0 && !assignees.includes(userId)) {
      const names = (row.assigneeUserSnapshots || [])
        .map(u => u.userName)
        .filter(Boolean)
        .join('、');
      throwError(
        4001,
        names
          ? `该条数据已指定给「${names}」答复，你当前仅支持查看`
          : '该条数据已指定给其他成员答复，你当前仅支持查看'
      );
    }
  }

  private isUserReplyTarget(
    announcement: Pick<Announcement, 'replyTargetType' | 'replyTargetUserIds'>,
    userId: string
  ): boolean {
    if ((announcement.replyTargetType || 'all') !== 'users') {
      return true;
    }
    return (announcement.replyTargetUserIds || []).includes(userId);
  }

  private assertUserIsReplyTarget(
    announcement: Pick<Announcement, 'replyTargetType' | 'replyTargetUserIds'>,
    userId: string
  ): void {
    if (!this.isUserReplyTarget(announcement, userId)) {
      throwError(4001, '该公告仅指定特定成员进行确认与答复，你当前为仅阅览人员');
    }
  }

  private async getUserActiveGroupIds(userId: string): Promise<string[]> {
    const now = new Date();
    const groups = await this.groupModel
      .find(
        {
          isEnabled: true,
          members: {
            $elemMatch: {
              userId,
              $or: [
                { expireAt: { $exists: false } },
                { expireAt: null },
                { expireAt: { $gt: now } },
              ],
            },
          },
        },
        { _id: 1 }
      )
      .lean();
    return groups.map(group => String(group._id));
  }

  private buildVisiblePublishedQuery(userId: string, groupIds: string[]) {
    const visibilityConditions: Record<string, unknown>[] = [
      { targetType: 'all' },
      { targetType: 'users', targetUserIds: userId },
    ];
    if (groupIds.length > 0) {
      visibilityConditions.push({
        targetType: 'groups',
        targetGroupIds: { $in: groupIds },
      });
    }
    return {
      isEnabled: true,
      status: 'published',
      $or: visibilityConditions,
    };
  }

  private async assertUserCanViewAnnouncement(announcementId: string, userId: string) {
    this.assertObjectId(announcementId);
    const groupIds = await this.getUserActiveGroupIds(userId);
    const announcement = await this.announcementModel
      .findOne({
        _id: announcementId,
        ...this.buildVisiblePublishedQuery(userId, groupIds),
      })
      .lean();
    if (!announcement) {
      throwError(1003, '公告不存在、已撤回或暂无查看权限');
    }
    return announcement;
  }

  // ==================== 定时发布调度执行 ====================

  async publishDueAnnouncements(): Promise<number> {
    const now = new Date();
    const result = await this.announcementModel.updateMany(
      {
        isEnabled: true,
        status: 'scheduled',
        scheduledAt: { $lte: now },
      },
      {
        $set: {
          status: 'published',
          publishedAt: now,
          revokedAt: null,
        },
      }
    );
    return result.modifiedCount || 0;
  }

  // ==================== 管理员能力 ====================

  async getAllAdminGroups() {
    const now = new Date();
    const groups = await this.groupModel
      .find(
        { isEnabled: true },
        { _id: 1, groupName: 1, description: 1, members: 1 }
      )
      .sort({ groupName: 1 })
      .lean();
    return groups.map(group => {
      const activeMembers = (group.members || []).filter(
        member => !member.expireAt || new Date(member.expireAt) > now
      );
      return {
        _id: String(group._id),
        groupName: group.groupName,
        description: group.description || '',
        memberCount: activeMembers.length,
      };
    });
  }

  async getAdminCandidateUsers(params: AdminAnnouncementUsersDTO) {
    const limit = Math.min(500, Math.max(1, Number(params.limit) || 200));
    const keyword = (params.keyword || '').trim();
    const rawGroupIds = (params.groupIds || '')
      .split(',')
      .map(id => id.trim())
      .filter(Boolean);

    let scopedUserIds: string[] | null = null;
    if (rawGroupIds.length > 0) {
      for (const gid of rawGroupIds) {
        this.assertObjectId(gid, '团队ID');
      }
      const memberSet = await this.getActiveMemberUserIdSetByGroups(rawGroupIds);
      scopedUserIds = Array.from(memberSet);
      if (scopedUserIds.length === 0) {
        return [];
      }
    }

    const filter: Record<string, unknown> = { isEnabled: { $ne: false } };
    if (scopedUserIds !== null) {
      filter._id = { $in: scopedUserIds };
    }
    if (keyword) {
      const regex = new RegExp(escapeRegExp(keyword), 'i');
      filter.$or = [{ loginName: regex }, { email: regex }];
    }

    const users = await this.userModel
      .find(filter, { _id: 1, loginName: 1, email: 1 })
      .sort({ loginName: 1 })
      .limit(limit)
      .lean();
    const userIds = users.map(u => String(u._id));
    const groupNamesMap = await this.buildUserGroupNamesMap(userIds);

    return users.map(u => {
      const uid = String(u._id);
      return {
        userId: uid,
        userName: u.loginName || uid,
        email: u.email || '',
        groupNames: groupNamesMap.get(uid) || [],
      };
    });
  }

  async getTeamCandidateUsers(params: TeamAnnouncementUsersDTO) {
    await this.assertCanManageGroup(params.groupId);
    const limit = Math.min(500, Math.max(1, Number(params.limit) || 200));
    const keyword = (params.keyword || '').trim();
    const memberSet = await this.getActiveMemberUserIdSetByGroups([params.groupId]);
    const memberIds = Array.from(memberSet);
    if (memberIds.length === 0) {
      return [];
    }

    const filter: Record<string, unknown> = {
      _id: { $in: memberIds },
      isEnabled: { $ne: false },
    };
    if (keyword) {
      const regex = new RegExp(escapeRegExp(keyword), 'i');
      filter.$or = [{ loginName: regex }, { email: regex }];
    }

    const users = await this.userModel
      .find(filter, { _id: 1, loginName: 1, email: 1 })
      .sort({ loginName: 1 })
      .limit(limit)
      .lean();
    const userIds = users.map(u => String(u._id));
    const groupNamesMap = await this.buildUserGroupNamesMap(userIds);

    return users.map(u => {
      const uid = String(u._id);
      return {
        userId: uid,
        userName: u.loginName || uid,
        email: u.email || '',
        groupNames: groupNamesMap.get(uid) || [],
      };
    });
  }

  async createAnnouncement(
    params: CreateAnnouncementDTO,
    options?: { managedGroupSet?: Set<string>; restrictToGroupIds?: string[] }
  ) {
    const operator = this.getCurrentOperator();
    const targetType = params.targetType || 'all';
    const {
      targetGroupIds,
      targetGroupSnapshots,
      targetUserIds,
      targetUserSnapshots,
      allowedReplyUserIdSet,
    } = await this.resolveTargetScope(
      targetType,
      params.targetGroupIds,
      params.targetUserIds,
      { restrictToGroupIds: options?.restrictToGroupIds }
    );
    const {
      replyTargetType,
      replyTargetUserIds,
      replyTargetUserSnapshots,
    } = await this.resolveReplyTargets(
      params.replyTargetType,
      params.replyTargetUserIds,
      allowedReplyUserIdSet
    );
    const attachments = await this.resolveAttachmentsForSave(params.attachmentIds, {
      managedGroupSet: options?.managedGroupSet,
    });
    const contentMd = params.contentMd || '';
    const publishMode: AnnouncementPublishMode = params.publishMode || 'draft';
    const rawNormalizedTables = normalizeAndValidateInteractiveTables(
      params.interactiveTables,
      { requireAtLeastOneRow: publishMode !== 'draft' }
    );
    if (!contentMd.trim() && rawNormalizedTables.length === 0) {
      throwError(1003, '公告正文与可回填表格不能同时为空');
    }
    const effectiveAnnouncementReplyScope =
      replyTargetType === 'users'
        ? new Set(replyTargetUserIds)
        : allowedReplyUserIdSet;
    const interactiveTables = await this.resolveInteractiveTableResponders(
      rawNormalizedTables,
      effectiveAnnouncementReplyScope
    );
    const fallbackSummary =
      extractPlainSummary(contentMd) ||
      interactiveTables.map(item => item.title).filter(Boolean).join(' / ');
    const summary = (params.summary || '').trim() || fallbackSummary;
    const showBanner = Boolean(params.showBanner);
    const bannerExpireAt = showBanner
      ? parseOptionalDate(params.bannerExpireAt, '横幅截止时间') ?? null
      : null;
    const confirmMode: AnnouncementConfirmMode = params.confirmMode
      ? params.confirmMode
      : params.forcePopup
        ? 'required'
        : 'none';
    const forcePopup = confirmMode === 'required'
      ? (params.forcePopup !== undefined ? Boolean(params.forcePopup) : true)
      : false;
    const replyMode: AnnouncementReplyMode = params.replyMode || 'disabled';
    const responseVisibility: AnnouncementResponseVisibility =
      params.responseVisibility || 'all_recipients';
    const deadlineAt = parseOptionalDate(params.deadlineAt, '确认截止时间') ?? null;
    const allowEditAfterSubmit =
      params.allowEditAfterSubmit !== undefined
        ? Boolean(params.allowEditAfterSubmit)
        : true;
    const now = new Date();

    let status: AnnouncementStatus = 'draft';
    let scheduledAt: Date | null = null;
    let publishedAt: Date | null = null;
    let publisher: AnnouncementOperator | undefined;

    if (publishMode === 'now') {
      status = 'published';
      publishedAt = now;
      publisher = operator;
    } else if (publishMode === 'scheduled') {
      const parsedScheduledAt = parseOptionalDate(params.scheduledAt, '定时发布时间');
      if (!parsedScheduledAt) {
        throwError(1003, '定时发布时间不能为空');
      }
      if (parsedScheduledAt.getTime() <= now.getTime()) {
        throwError(1003, '定时发布时间必须晚于当前时间');
      }
      status = 'scheduled';
      scheduledAt = parsedScheduledAt;
      publisher = operator;
    }

    const created = await this.announcementModel.create({
      title: params.title.trim(),
      summary,
      contentMd,
      attachments,
      targetType,
      targetGroupIds,
      targetGroupSnapshots,
      targetUserIds,
      targetUserSnapshots,
      level: params.level || 'info',
      showBanner,
      bannerExpireAt,
      forcePopup,
      confirmMode,
      replyMode,
      replyTargetType,
      replyTargetUserIds,
      replyTargetUserSnapshots,
      responseVisibility,
      deadlineAt,
      allowEditAfterSubmit,
      isCollectionLocked: false,
      interactiveTables,
      status,
      scheduledAt,
      publishedAt,
      revokedAt: null,
      creator: operator,
      updator: operator,
      publisher,
      isEnabled: true,
    });
    return created.toObject();
  }

  private async getTableResponseUsage(
    announcementId: string
  ): Promise<ExistingTableResponseUsage> {
    const docs = await this.announcementTableResponseModel
      .find(
        { announcementId },
        { tableId: 1, rowId: 1, fieldValues: 1 }
      )
      .lean();
    const tableIdsWithResponses = new Set<string>();
    const rowKeysWithResponses = new Set<string>();
    const colKeysWithValues = new Set<string>();
    for (const doc of docs) {
      tableIdsWithResponses.add(doc.tableId);
      rowKeysWithResponses.add(`${doc.tableId}:${doc.rowId}`);
      const fv = doc.fieldValues || {};
      for (const [colId, val] of Object.entries(fv)) {
        if (
          val !== undefined &&
          val !== null &&
          val !== '' &&
          !(Array.isArray(val) && val.length === 0)
        ) {
          colKeysWithValues.add(`${doc.tableId}:${colId}`);
        }
      }
    }
    return {
      tableIdsWithResponses,
      rowKeysWithResponses,
      colKeysWithValues,
    };
  }

  async updateAnnouncement(
    params: UpdateAnnouncementDTO,
    options?: { managedGroupSet?: Set<string>; restrictToGroupIds?: string[] }
  ) {
    this.assertObjectId(params._id);
    const existing = await this.announcementModel.findOne({
      _id: params._id,
      isEnabled: true,
    });
    if (!existing) {
      throwError(1003, '公告不存在');
    }

    const operator = this.getCurrentOperator();
    const nextContentMd =
      params.contentMd !== undefined ? params.contentMd : existing.contentMd;
    const nextTargetType =
      params.targetType !== undefined ? params.targetType : existing.targetType;
    const nextGroupIdsInput =
      params.targetGroupIds !== undefined
        ? params.targetGroupIds
        : existing.targetGroupIds;
    const nextTargetUserIdsInput =
      params.targetUserIds !== undefined
        ? params.targetUserIds
        : existing.targetUserIds;
    const {
      targetGroupIds,
      targetGroupSnapshots,
      targetUserIds,
      targetUserSnapshots,
      allowedReplyUserIdSet,
    } = await this.resolveTargetScope(
      nextTargetType,
      nextGroupIdsInput,
      nextTargetUserIdsInput,
      { restrictToGroupIds: options?.restrictToGroupIds }
    );
    const nextReplyTargetTypeInput =
      params.replyTargetType !== undefined
        ? params.replyTargetType
        : existing.replyTargetType || 'all';
    const nextReplyTargetUserIdsInput =
      params.replyTargetUserIds !== undefined
        ? params.replyTargetUserIds
        : existing.replyTargetUserIds;
    const {
      replyTargetType,
      replyTargetUserIds,
      replyTargetUserSnapshots,
    } = await this.resolveReplyTargets(
      nextReplyTargetTypeInput,
      nextReplyTargetUserIdsInput,
      allowedReplyUserIdSet
    );
    const nextAttachments =
      params.attachmentIds !== undefined
        ? await this.resolveAttachmentsForSave(params.attachmentIds, {
          managedGroupSet: options?.managedGroupSet,
          existingAttachmentIds: new Set(
            (existing.attachments || []).map(item => item.fileId)
          ),
        })
        : existing.attachments || [];

    const nextShowBanner =
      params.showBanner !== undefined ? params.showBanner : existing.showBanner;
    const parsedBannerExpire = parseOptionalDate(
      params.bannerExpireAt,
      '横幅截止时间'
    );
    const nextBannerExpireAt = nextShowBanner
      ? parsedBannerExpire !== undefined
        ? parsedBannerExpire
        : existing.bannerExpireAt ?? null
      : null;

    const currentConfirmMode = resolveEffectiveConfirmMode(existing);
    let nextConfirmMode: AnnouncementConfirmMode = currentConfirmMode;
    if (params.confirmMode !== undefined) {
      nextConfirmMode = params.confirmMode;
    } else if (params.forcePopup !== undefined) {
      nextConfirmMode = params.forcePopup ? 'required' : (currentConfirmMode === 'required' ? 'none' : currentConfirmMode);
    }
    const nextForcePopup =
      nextConfirmMode === 'required'
        ? (params.forcePopup !== undefined ? Boolean(params.forcePopup) : true)
        : false;
    const nextReplyMode: AnnouncementReplyMode =
      params.replyMode !== undefined
        ? params.replyMode
        : resolveEffectiveReplyMode(existing);
    const nextResponseVisibility: AnnouncementResponseVisibility =
      params.responseVisibility !== undefined
        ? params.responseVisibility
        : resolveEffectiveResponseVisibility(existing);
    const parsedDeadline = parseOptionalDate(params.deadlineAt, '确认截止时间');
    const nextDeadlineAt =
      parsedDeadline !== undefined ? parsedDeadline : existing.deadlineAt ?? null;
    const nextAllowEditAfterSubmit =
      params.allowEditAfterSubmit !== undefined
        ? Boolean(params.allowEditAfterSubmit)
        : existing.allowEditAfterSubmit !== false;

    const willBePublishedOrScheduled =
      params.publishMode === 'now' ||
      params.publishMode === 'scheduled' ||
      existing.status === 'published' ||
      existing.status === 'scheduled';

    let nextInteractiveTables: AnnouncementInteractiveTable[] =
      existing.interactiveTables || [];
    if (params.interactiveTables !== undefined) {
      const usage = await this.getTableResponseUsage(params._id);
      nextInteractiveTables = normalizeAndValidateInteractiveTables(
        params.interactiveTables,
        {
          requireAtLeastOneRow: willBePublishedOrScheduled,
          existingTables: existing.interactiveTables || [],
          usage,
        }
      );
    } else if (willBePublishedOrScheduled && nextInteractiveTables.length > 0) {
      normalizeAndValidateInteractiveTables(nextInteractiveTables, {
        requireAtLeastOneRow: true,
      });
    }
    const effectiveAnnouncementReplyScope =
      replyTargetType === 'users'
        ? new Set(replyTargetUserIds)
        : allowedReplyUserIdSet;
    if (nextInteractiveTables.length > 0) {
      nextInteractiveTables = await this.resolveInteractiveTableResponders(
        nextInteractiveTables,
        effectiveAnnouncementReplyScope
      );
    }

    if (!nextContentMd.trim() && nextInteractiveTables.length === 0) {
      throwError(1003, '公告正文与可回填表格不能同时为空');
    }

    const fallbackSummary =
      extractPlainSummary(nextContentMd) ||
      nextInteractiveTables.map(item => item.title).filter(Boolean).join(' / ');

    const updatePayload: Record<string, unknown> = {
      title: params.title !== undefined ? params.title.trim() : existing.title,
      summary:
        params.summary !== undefined
          ? params.summary.trim() || fallbackSummary
          : existing.summary || fallbackSummary,
      contentMd: nextContentMd,
      attachments: nextAttachments,
      targetType: nextTargetType,
      targetGroupIds,
      targetGroupSnapshots,
      targetUserIds,
      targetUserSnapshots,
      level: params.level !== undefined ? params.level : existing.level,
      showBanner: nextShowBanner,
      bannerExpireAt: nextBannerExpireAt,
      forcePopup: nextForcePopup,
      confirmMode: nextConfirmMode,
      replyMode: nextReplyMode,
      replyTargetType,
      replyTargetUserIds,
      replyTargetUserSnapshots,
      responseVisibility: nextResponseVisibility,
      deadlineAt: nextDeadlineAt,
      allowEditAfterSubmit: nextAllowEditAfterSubmit,
      interactiveTables: nextInteractiveTables,
      updator: operator,
    };

    const now = new Date();
    if (params.publishMode === 'now') {
      updatePayload.status = 'published';
      updatePayload.scheduledAt = null;
      updatePayload.revokedAt = null;
      updatePayload.publishedAt =
        existing.status === 'published' && existing.publishedAt
          ? existing.publishedAt
          : now;
      updatePayload.publisher = operator;
    } else if (params.publishMode === 'scheduled') {
      const parsedScheduledAt =
        parseOptionalDate(params.scheduledAt, '定时发布时间') ??
        existing.scheduledAt ??
        null;
      if (!parsedScheduledAt) {
        throwError(1003, '定时发布时间不能为空');
      }
      if (parsedScheduledAt.getTime() <= now.getTime()) {
        throwError(1003, '定时发布时间必须晚于当前时间');
      }
      updatePayload.status = 'scheduled';
      updatePayload.scheduledAt = parsedScheduledAt;
      updatePayload.revokedAt = null;
      updatePayload.publisher = operator;
    } else if (params.publishMode === 'draft') {
      if (existing.status === 'published') {
        throwError(1003, '已发布公告请先撤回，或直接保存修订内容');
      }
      updatePayload.status = 'draft';
      updatePayload.scheduledAt = null;
    }

    const updated = await this.announcementModel
      .findByIdAndUpdate(params._id, { $set: updatePayload }, { new: true })
      .lean();
    return updated;
  }

  async publishAnnouncement(params: PublishAnnouncementDTO) {
    this.assertObjectId(params._id);
    const existing = await this.announcementModel.findOne({
      _id: params._id,
      isEnabled: true,
    });
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if ((existing.interactiveTables || []).length > 0) {
      normalizeAndValidateInteractiveTables(existing.interactiveTables, {
        requireAtLeastOneRow: true,
      });
    }

    const operator = this.getCurrentOperator();
    const now = new Date();
    const parsedScheduledAt = parseOptionalDate(params.scheduledAt, '定时发布时间');

    if (parsedScheduledAt) {
      if (parsedScheduledAt.getTime() <= now.getTime()) {
        throwError(1003, '定时发布时间必须晚于当前时间');
      }
      const updated = await this.announcementModel
        .findByIdAndUpdate(
          params._id,
          {
            $set: {
              status: 'scheduled',
              scheduledAt: parsedScheduledAt,
              revokedAt: null,
              publisher: operator,
              updator: operator,
            },
          },
          { new: true }
        )
        .lean();
      return updated;
    }

    const updated = await this.announcementModel
      .findByIdAndUpdate(
        params._id,
        {
          $set: {
            status: 'published',
            scheduledAt: null,
            publishedAt: now,
            revokedAt: null,
            publisher: operator,
            updator: operator,
          },
        },
        { new: true }
      )
      .lean();
    return updated;
  }

  async revokeAnnouncement(id: string) {
    this.assertObjectId(id);
    const existing = await this.announcementModel.findOne({
      _id: id,
      isEnabled: true,
    });
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (existing.status !== 'published' && existing.status !== 'scheduled') {
      throwError(1003, '仅已发布或定时待发的公告支持撤回');
    }
    const operator = this.getCurrentOperator();
    const now = new Date();
    const updated = await this.announcementModel
      .findByIdAndUpdate(
        id,
        {
          $set: {
            status: 'revoked',
            scheduledAt: null,
            revokedAt: now,
            updator: operator,
          },
        },
        { new: true }
      )
      .lean();
    return updated;
  }

  async deleteAnnouncement(id: string) {
    this.assertObjectId(id);
    const existing = await this.announcementModel.findOne({
      _id: id,
      isEnabled: true,
    });
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    const operator = this.getCurrentOperator();
    await this.announcementModel.updateOne(
      { _id: id },
      {
        $set: {
          isEnabled: false,
          updator: operator,
        },
      }
    );
    return;
  }

  private async buildAnnouncementStatsMap(announcementIds: string[]) {
    const statsMap = new Map<
      string,
      {
        readCount: number;
        confirmedCount: number;
        issueCount: number;
        tableResponseCount: number;
      }
    >();
    if (announcementIds.length === 0) {
      return statsMap;
    }

    const [readAgg, tableAgg] = await Promise.all([
      this.announcementReadModel.aggregate<{
        _id: string;
        readCount: number;
        confirmedCount: number;
        issueCount: number;
      }>([
        { $match: { announcementId: { $in: announcementIds } } },
        {
          $group: {
            _id: '$announcementId',
            readCount: {
              $sum: {
                $cond: [{ $ifNull: ['$readAt', false] }, 1, 0],
              },
            },
            confirmedCount: {
              $sum: {
                $cond: [
                  {
                    $or: [
                      { $ne: [{ $ifNull: ['$confirmedAt', null] }, null] },
                      { $ne: [{ $ifNull: ['$popupConfirmedAt', null] }, null] },
                    ],
                  },
                  1,
                  0,
                ],
              },
            },
            issueCount: {
              $sum: {
                $cond: [{ $eq: ['$confirmStatus', 'issue'] }, 1, 0],
              },
            },
          },
        },
      ]),
      this.announcementTableResponseModel.aggregate<{
        _id: string;
        tableResponseCount: number;
        tableIssueCount: number;
      }>([
        { $match: { announcementId: { $in: announcementIds } } },
        {
          $group: {
            _id: '$announcementId',
            tableResponseCount: { $sum: 1 },
            tableIssueCount: {
              $sum: {
                $cond: [{ $eq: ['$status', 'issue'] }, 1, 0],
              },
            },
          },
        },
      ]),
    ]);

    for (const item of readAgg) {
      statsMap.set(item._id, {
        readCount: item.readCount,
        confirmedCount: item.confirmedCount,
        issueCount: item.issueCount,
        tableResponseCount: 0,
      });
    }
    for (const item of tableAgg) {
      const existing = statsMap.get(item._id) || {
        readCount: 0,
        confirmedCount: 0,
        issueCount: 0,
        tableResponseCount: 0,
      };
      existing.tableResponseCount = item.tableResponseCount;
      existing.issueCount += item.tableIssueCount;
      statsMap.set(item._id, existing);
    }

    return statsMap;
  }

  async getAdminAnnouncementDetail(id: string) {
    this.assertObjectId(id);
    const announcement = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!announcement) {
      throwError(1003, '公告不存在');
    }
    const [statsMap, usage] = await Promise.all([
      this.buildAnnouncementStatsMap([id]),
      this.getTableResponseUsage(id),
    ]);
    const stats = statsMap.get(id);
    const interactiveTables = announcement.interactiveTables || [];
    return {
      ...announcement,
      _id: String(announcement._id),
      attachments: announcement.attachments || [],
      targetUserIds: announcement.targetUserIds || [],
      targetUserSnapshots: announcement.targetUserSnapshots || [],
      confirmMode: resolveEffectiveConfirmMode(announcement),
      replyMode: resolveEffectiveReplyMode(announcement),
      replyTargetType: announcement.replyTargetType || 'all',
      replyTargetUserIds: announcement.replyTargetUserIds || [],
      replyTargetUserSnapshots: announcement.replyTargetUserSnapshots || [],
      responseVisibility: resolveEffectiveResponseVisibility(announcement),
      deadlineAt: announcement.deadlineAt || null,
      allowEditAfterSubmit: announcement.allowEditAfterSubmit !== false,
      isCollectionLocked: Boolean(announcement.isCollectionLocked),
      interactiveTables,
      tableCount: interactiveTables.length,
      hasInteractiveTables: interactiveTables.length > 0,
      readCount: stats?.readCount ?? 0,
      confirmedCount: stats?.confirmedCount ?? 0,
      issueCount: stats?.issueCount ?? 0,
      tableResponseCount: stats?.tableResponseCount ?? 0,
      responseUsage: {
        tableIds: Array.from(usage.tableIdsWithResponses),
        rowKeys: Array.from(usage.rowKeysWithResponses),
        colKeys: Array.from(usage.colKeysWithValues),
      },
    };
  }

  async getAdminAnnouncementList(params: AdminAnnouncementListDTO) {
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const query: Record<string, unknown> = { isEnabled: true };

    if (params.status) {
      query.status = params.status;
    }
    if (params.targetType) {
      query.targetType = params.targetType;
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      query.$or = [{ title: regex }, { summary: regex }];
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.announcementModel.countDocuments(query),
      this.announcementModel
        .find(query, { contentMd: 0, 'interactiveTables.rows': 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const announcementIds = rows.map(row => String(row._id));
    const statsMap = await this.buildAnnouncementStatsMap(announcementIds);

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const stats = statsMap.get(id);
        const tableCount = (row.interactiveTables || []).length;
        return {
          ...row,
          _id: id,
          attachments: row.attachments || [],
          targetUserIds: row.targetUserIds || [],
          targetUserSnapshots: row.targetUserSnapshots || [],
          confirmMode: resolveEffectiveConfirmMode(row),
          replyMode: resolveEffectiveReplyMode(row),
          replyTargetType: row.replyTargetType || 'all',
          replyTargetUserIds: row.replyTargetUserIds || [],
          replyTargetUserSnapshots: row.replyTargetUserSnapshots || [],
          responseVisibility: resolveEffectiveResponseVisibility(row),
          deadlineAt: row.deadlineAt || null,
          allowEditAfterSubmit: row.allowEditAfterSubmit !== false,
          isCollectionLocked: Boolean(row.isCollectionLocked),
          tableCount,
          hasInteractiveTables: tableCount > 0,
          readCount: stats?.readCount ?? 0,
          confirmedCount: stats?.confirmedCount ?? 0,
          issueCount: stats?.issueCount ?? 0,
          tableResponseCount: stats?.tableResponseCount ?? 0,
        };
      }),
    };
  }

  private isSystemAdmin(): boolean {
    return this.ctx.tokenInfo?.role === 'admin';
  }

  // 查询当前操作者拥有管理权的启用团队集合（系统管理员拥有全部启用团队）
  private async getManagedGroupIdSet(): Promise<Set<string>> {
    const userId = this.ctx.tokenInfo.id;
    const isAdmin = this.isSystemAdmin();
    const filter = isAdmin
      ? { isEnabled: true }
      : {
        isEnabled: true,
        members: { $elemMatch: { userId, permission: 'admin' } },
      };
    const groups = await this.groupModel.find(filter, { _id: 1 }).lean();
    return new Set(groups.map(g => String(g._id)));
  }

  private async assertCanManageGroup(groupId: string): Promise<Set<string>> {
    this.assertObjectId(groupId, '团队ID');
    const managedSet = await this.getManagedGroupIdSet();
    if (!managedSet.has(groupId)) {
      throwError(4001, '仅团队管理员或系统管理员可管理该团队公告');
    }
    return managedSet;
  }

  private canManageAnnouncementInTeamScope(
    announcement: Pick<Announcement, 'targetType' | 'targetGroupIds'>,
    managedGroupSet: Set<string>
  ): boolean {
    if (this.isSystemAdmin()) {
      return true;
    }
    if (announcement.targetType !== 'groups' && announcement.targetType !== 'users') {
      return false;
    }
    const targetIds = announcement.targetGroupIds || [];
    if (targetIds.length === 0) {
      return false;
    }
    return targetIds.every(gid => managedGroupSet.has(gid));
  }

  private assertTeamTargetScope(
    targetType: AnnouncementTargetType,
    targetGroupIds: string[] | undefined,
    managedGroupSet: Set<string>
  ): { targetType: 'groups' | 'users'; groupIds: string[] } {
    if (targetType !== 'groups' && targetType !== 'users') {
      throwError(4001, '团队公告仅支持推送给本团队全员或本团队指定成员，不能发送全员公告');
    }
    const uniqueIds = Array.from(new Set((targetGroupIds || []).map(id => id.trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throwError(1003, '请至少选择一个目标团队');
    }
    if (!this.isSystemAdmin()) {
      const unauthorized = uniqueIds.filter(gid => !managedGroupSet.has(gid));
      if (unauthorized.length > 0) {
        throwError(4001, '无权向未管理的其他团队发布或修改公告');
      }
    }
    const resolvedTargetType: 'groups' | 'users' =
      targetType === 'users' ? 'users' : 'groups';
    return { targetType: resolvedTargetType, groupIds: uniqueIds };
  }

  // ==================== 团队管理员公告管理（按所管团队严格隔离） ====================

  async getTeamAnnouncementList(params: TeamAnnouncementListDTO) {
    const managedGroupSet = await this.assertCanManageGroup(params.groupId);
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const query: Record<string, unknown> = {
      isEnabled: true,
      targetType: { $in: ['groups', 'users'] },
      targetGroupIds: params.groupId,
    };

    if (params.status) {
      query.status = params.status;
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      query.$or = [{ title: regex }, { summary: regex }];
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.announcementModel.countDocuments(query),
      this.announcementModel
        .find(query, { contentMd: 0, 'interactiveTables.rows': 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const announcementIds = rows.map(row => String(row._id));
    const statsMap = await this.buildAnnouncementStatsMap(announcementIds);

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const stats = statsMap.get(id);
        const tableCount = (row.interactiveTables || []).length;
        return {
          ...row,
          _id: id,
          attachments: row.attachments || [],
          targetUserIds: row.targetUserIds || [],
          targetUserSnapshots: row.targetUserSnapshots || [],
          confirmMode: resolveEffectiveConfirmMode(row),
          replyMode: resolveEffectiveReplyMode(row),
          replyTargetType: row.replyTargetType || 'all',
          replyTargetUserIds: row.replyTargetUserIds || [],
          replyTargetUserSnapshots: row.replyTargetUserSnapshots || [],
          responseVisibility: resolveEffectiveResponseVisibility(row),
          deadlineAt: row.deadlineAt || null,
          allowEditAfterSubmit: row.allowEditAfterSubmit !== false,
          isCollectionLocked: Boolean(row.isCollectionLocked),
          tableCount,
          hasInteractiveTables: tableCount > 0,
          readCount: stats?.readCount ?? 0,
          confirmedCount: stats?.confirmedCount ?? 0,
          issueCount: stats?.issueCount ?? 0,
          tableResponseCount: stats?.tableResponseCount ?? 0,
          canManage: this.canManageAnnouncementInTeamScope(row, managedGroupSet),
        };
      }),
    };
  }

  async getTeamAnnouncementDetail(id: string, groupId?: string) {
    this.assertObjectId(id);
    const managedGroupSet = groupId
      ? await this.assertCanManageGroup(groupId)
      : await this.getManagedGroupIdSet();
    if (managedGroupSet.size === 0) {
      throwError(4001, '仅团队管理员或系统管理员可查看团队公告详情');
    }
    const detail = await this.getAdminAnnouncementDetail(id);
    const hasOverlap =
      this.isSystemAdmin() ||
      ((detail.targetType === 'groups' || detail.targetType === 'users') &&
        (detail.targetGroupIds || []).some(gid => managedGroupSet.has(gid)));
    if (!hasOverlap) {
      throwError(4001, '无权查看非本团队公告');
    }
    return {
      ...detail,
      canManage: this.canManageAnnouncementInTeamScope(detail, managedGroupSet),
    };
  }

  async createTeamAnnouncement(params: CreateAnnouncementDTO) {
    const managedGroupSet = await this.getManagedGroupIdSet();
    if (managedGroupSet.size === 0) {
      throwError(4001, '仅团队管理员或系统管理员可发布团队公告');
    }
    const { targetType, groupIds } = this.assertTeamTargetScope(
      params.targetType || 'groups',
      params.targetGroupIds,
      managedGroupSet
    );
    return this.createAnnouncement(
      {
        ...params,
        targetType,
        targetGroupIds: groupIds,
      },
      { managedGroupSet, restrictToGroupIds: groupIds }
    );
  }

  async updateTeamAnnouncement(params: UpdateAnnouncementDTO) {
    this.assertObjectId(params._id);
    const managedGroupSet = await this.getManagedGroupIdSet();
    const existing = await this.announcementModel
      .findOne({ _id: params._id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (!this.canManageAnnouncementInTeamScope(existing, managedGroupSet)) {
      throwError(4001, '无权编辑包含其他未管理团队或全员范围的公告');
    }
    const nextTargetType = params.targetType !== undefined ? params.targetType : existing.targetType;
    const nextGroupIds = params.targetGroupIds !== undefined ? params.targetGroupIds : existing.targetGroupIds;
    const { targetType, groupIds } = this.assertTeamTargetScope(
      nextTargetType,
      nextGroupIds,
      managedGroupSet
    );
    return this.updateAnnouncement(
      {
        ...params,
        targetType,
        targetGroupIds: groupIds,
      },
      { managedGroupSet, restrictToGroupIds: groupIds }
    );
  }

  async publishTeamAnnouncement(params: PublishAnnouncementDTO) {
    this.assertObjectId(params._id);
    const managedGroupSet = await this.getManagedGroupIdSet();
    const existing = await this.announcementModel
      .findOne({ _id: params._id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (!this.canManageAnnouncementInTeamScope(existing, managedGroupSet)) {
      throwError(4001, '无权发布该公告');
    }
    return this.publishAnnouncement(params);
  }

  async revokeTeamAnnouncement(id: string) {
    this.assertObjectId(id);
    const managedGroupSet = await this.getManagedGroupIdSet();
    const existing = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (!this.canManageAnnouncementInTeamScope(existing, managedGroupSet)) {
      throwError(4001, '无权撤回该公告');
    }
    return this.revokeAnnouncement(id);
  }

  async deleteTeamAnnouncement(id: string) {
    this.assertObjectId(id);
    const managedGroupSet = await this.getManagedGroupIdSet();
    const existing = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (!this.canManageAnnouncementInTeamScope(existing, managedGroupSet)) {
      throwError(4001, '无权删除该公告');
    }
    return this.deleteAnnouncement(id);
  }

  // ==================== 用户端通知与公告接收 ====================

  private async buildUserGroupNamesMap(
    userIds: string[]
  ): Promise<Map<string, string[]>> {
    const result = new Map<string, string[]>();
    const uniqueIds = Array.from(new Set(userIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return result;
    }
    const now = new Date();
    const groups = await this.groupModel
      .find(
        {
          isEnabled: true,
          'members.userId': { $in: uniqueIds },
        },
        { groupName: 1, members: 1 }
      )
      .lean();
    const userSet = new Set(uniqueIds);
    for (const group of groups) {
      for (const member of group.members || []) {
        if (!userSet.has(member.userId)) continue;
        if (member.expireAt && new Date(member.expireAt).getTime() <= now.getTime()) {
          continue;
        }
        const names = result.get(member.userId) || [];
        if (!names.includes(group.groupName)) {
          names.push(group.groupName);
        }
        result.set(member.userId, names);
      }
    }
    return result;
  }

  private canSubmitToAnnouncement(
    announcement: Pick<Announcement, 'isCollectionLocked' | 'deadlineAt'>
  ): boolean {
    if (announcement.isCollectionLocked) {
      return false;
    }
    if (
      announcement.deadlineAt &&
      new Date(announcement.deadlineAt).getTime() <= Date.now()
    ) {
      return false;
    }
    return true;
  }

  private assertCanSubmitToAnnouncement(
    announcement: Pick<Announcement, 'isCollectionLocked' | 'deadlineAt'>
  ): void {
    if (announcement.isCollectionLocked) {
      throwError(1003, '管理员已结束本次公告收集，当前仅支持查看');
    }
    if (
      announcement.deadlineAt &&
      new Date(announcement.deadlineAt).getTime() <= Date.now()
    ) {
      throwError(1003, '已超过本次公告确认与填报截止时间');
    }
  }

  private async buildAnnouncementCollaborationPayload(
    announcement: Announcement & { _id: unknown },
    userId: string
  ) {
    const id = String(announcement._id);
    const visibility = resolveEffectiveResponseVisibility(announcement);
    const showOthers = visibility === 'all_recipients';

    const readFilter: Record<string, unknown> = showOthers
      ? {
        announcementId: id,
        $or: [
          { confirmedAt: { $exists: true, $ne: null } },
          { popupConfirmedAt: { $exists: true, $ne: null } },
          { replyText: { $exists: true, $ne: '' } },
        ],
      }
      : { announcementId: id, userId };

    const tableRespFilter: Record<string, unknown> = showOthers
      ? { announcementId: id }
      : { announcementId: id, userId };

    const [readRecords, tableResponses] = await Promise.all([
      this.announcementReadModel
        .find(readFilter)
        .sort({ confirmedAt: -1, updatedAt: -1 })
        .lean(),
      this.announcementTableResponseModel
        .find(tableRespFilter)
        .sort({ updatedAt: -1 })
        .lean(),
    ]);

    const userIds = Array.from(
      new Set([
        ...readRecords.map(r => r.userId),
        ...tableResponses.map(r => r.userId),
      ])
    );

    const missingNameUserIds = Array.from(
      new Set([
        ...readRecords.filter(r => !r.userName).map(r => r.userId),
        ...tableResponses.filter(r => !r.userName).map(r => r.userId),
      ])
    );

    const [groupNamesMap, userDocs] = await Promise.all([
      this.buildUserGroupNamesMap(userIds),
      missingNameUserIds.length > 0
        ? this.userModel
          .find({ _id: { $in: missingNameUserIds } }, { _id: 1, loginName: 1 })
          .lean()
        : Promise.resolve([]),
    ]);

    const userNameFallbackMap = new Map(
      userDocs.map(u => [String(u._id), u.loginName])
    );

    const announcementReplies = readRecords
      .filter(r => Boolean(r.confirmedAt || r.popupConfirmedAt || (r.replyText || '').trim()))
      .map(r => ({
        userId: r.userId,
        userName: r.userName || userNameFallbackMap.get(r.userId) || '未知成员',
        groupNames: groupNamesMap.get(r.userId) || [],
        confirmStatus:
          r.confirmStatus ||
          (r.confirmedAt || r.popupConfirmedAt ? 'confirmed' : ''),
        replyText: r.replyText || '',
        confirmedAt: r.confirmedAt || r.popupConfirmedAt || null,
        updatedAt: r.replyUpdatedAt || r.confirmedAt || r.popupConfirmedAt || r.updatedAt || null,
        isMe: r.userId === userId,
      }));

    const formattedTableResponses = tableResponses.map(r => ({
      _id: String(r._id),
      tableId: r.tableId,
      rowId: r.rowId,
      userId: r.userId,
      userName: r.userName || userNameFallbackMap.get(r.userId) || '未知成员',
      groupNames: groupNamesMap.get(r.userId) || [],
      status: r.status,
      replyText: r.replyText || '',
      fieldValues: r.fieldValues || {},
      version: r.version || 1,
      submittedAt: r.submittedAt || r.createdAt || null,
      updatedAt: r.updatedAt || r.submittedAt || null,
      isMe: r.userId === userId,
    }));

    return {
      announcementReplies,
      tableResponses: formattedTableResponses,
      serverTime: new Date().toISOString(),
    };
  }

  async getUserNotificationSummary() {
    const userId = this.ctx.tokenInfo.id;
    const now = new Date();
    const [groupIds, apiChangeUnread] = await Promise.all([
      this.getUserActiveGroupIds(userId),
      this.inboxNotificationService.getUserInboxUnreadCount(userId),
    ]);
    const visibleAnnouncements = await this.announcementModel
      .find(this.buildVisiblePublishedQuery(userId, groupIds), {
        _id: 1,
        title: 1,
        summary: 1,
        level: 1,
        targetType: 1,
        targetGroupSnapshots: 1,
        targetUserSnapshots: 1,
        showBanner: 1,
        bannerExpireAt: 1,
        forcePopup: 1,
        confirmMode: 1,
        replyMode: 1,
        replyTargetType: 1,
        replyTargetUserIds: 1,
        replyTargetUserSnapshots: 1,
        responseVisibility: 1,
        deadlineAt: 1,
        allowEditAfterSubmit: 1,
        isCollectionLocked: 1,
        'interactiveTables.tableId': 1,
        publishedAt: 1,
        publisher: 1,
        creator: 1,
        attachments: 1,
      })
      .sort({ publishedAt: -1 })
      .lean();

    if (visibleAnnouncements.length === 0) {
      return {
        totalUnread: apiChangeUnread,
        announcementUnread: 0,
        apiChangeUnread,
        pendingConfirmCount: 0,
        hasUrgent: false,
        activeBanners: [],
        pendingForcePopups: [],
      };
    }

    const ids = visibleAnnouncements.map(item => String(item._id));
    const readDocs = await this.announcementReadModel
      .find(
        { userId, announcementId: { $in: ids } },
        {
          announcementId: 1,
          readAt: 1,
          bannerDismissedAt: 1,
          popupConfirmedAt: 1,
          confirmedAt: 1,
          confirmStatus: 1,
        }
      )
      .lean();
    const readMap = new Map(readDocs.map(doc => [doc.announcementId, doc]));

    let announcementUnread = 0;
    let pendingConfirmCount = 0;
    let hasUrgent = false;
    const activeBanners: Record<string, unknown>[] = [];
    const pendingPopupIds: string[] = [];

    for (const item of visibleAnnouncements) {
      const id = String(item._id);
      const readState = readMap.get(id);
      const isRead = Boolean(readState?.readAt);
      const isConfirmed = Boolean(readState?.confirmedAt || readState?.popupConfirmedAt);
      const bannerDismissed = Boolean(readState?.bannerDismissedAt);
      const confirmMode = resolveEffectiveConfirmMode(item);
      const replyMode = resolveEffectiveReplyMode(item);
      const tableCount = (item.interactiveTables || []).length;
      const isReplyTarget = this.isUserReplyTarget(item, userId);
      const canSubmit = this.canSubmitToAnnouncement(item) && isReplyTarget;

      if (!isRead) {
        announcementUnread += 1;
        if (item.level === 'urgent') {
          hasUrgent = true;
        }
      }

      if (confirmMode === 'required' && isReplyTarget && !isConfirmed && canSubmit) {
        pendingConfirmCount += 1;
        hasUrgent = true;
        pendingPopupIds.push(id);
      }

      const bannerNotExpired =
        !item.bannerExpireAt || new Date(item.bannerExpireAt).getTime() > now.getTime();
      if (item.showBanner && bannerNotExpired && !bannerDismissed) {
        activeBanners.push({
          _id: id,
          title: item.title,
          summary: item.summary,
          level: item.level,
          targetType: item.targetType,
          targetGroupSnapshots: item.targetGroupSnapshots || [],
          targetUserSnapshots: item.targetUserSnapshots || [],
          forcePopup: Boolean(item.forcePopup),
          confirmMode,
          replyMode,
          replyTargetType: item.replyTargetType || 'all',
          replyTargetUserSnapshots: item.replyTargetUserSnapshots || [],
          isReplyTarget,
          deadlineAt: item.deadlineAt || null,
          isConfirmed,
          hasInteractiveTables: tableCount > 0,
          tableCount,
          publishedAt: item.publishedAt,
          isRead,
          attachmentCount: (item.attachments || []).length,
        });
      }
    }

    activeBanners.sort((a, b) => {
      const priorityDiff =
        LEVEL_PRIORITY[b.level as AnnouncementLevel] -
        LEVEL_PRIORITY[a.level as AnnouncementLevel];
      if (priorityDiff !== 0) return priorityDiff;
      const timeA = a.publishedAt ? new Date(a.publishedAt as Date).getTime() : 0;
      const timeB = b.publishedAt ? new Date(b.publishedAt as Date).getTime() : 0;
      return timeB - timeA;
    });

    let pendingForcePopups: Record<string, unknown>[] = [];
    if (pendingPopupIds.length > 0) {
      const popupDocs = await this.announcementModel
        .find(
          { _id: { $in: pendingPopupIds }, isEnabled: true, status: 'published' },
          { 'interactiveTables.rows': 0 }
        )
        .lean();
      pendingForcePopups = popupDocs
        .map(doc => {
          const id = String(doc._id);
          const tableCount = (doc.interactiveTables || []).length;
          return {
            _id: id,
            title: doc.title,
            summary: doc.summary,
            contentMd: tableCount > 0 ? '' : doc.contentMd,
            attachments: doc.attachments || [],
            level: doc.level,
            targetType: doc.targetType,
            targetGroupSnapshots: doc.targetGroupSnapshots || [],
            targetUserSnapshots: doc.targetUserSnapshots || [],
            showBanner: Boolean(doc.showBanner),
            forcePopup: Boolean(doc.forcePopup),
            confirmMode: resolveEffectiveConfirmMode(doc),
            replyMode: resolveEffectiveReplyMode(doc),
            replyTargetType: doc.replyTargetType || 'all',
            replyTargetUserSnapshots: doc.replyTargetUserSnapshots || [],
            isReplyTarget: true,
            responseVisibility: resolveEffectiveResponseVisibility(doc),
            deadlineAt: doc.deadlineAt || null,
            allowEditAfterSubmit: doc.allowEditAfterSubmit !== false,
            isCollectionLocked: Boolean(doc.isCollectionLocked),
            hasInteractiveTables: tableCount > 0,
            tableCount,
            publishedAt: doc.publishedAt,
            publisher: doc.publisher || doc.creator,
            isRead: Boolean(readMap.get(id)?.readAt),
            isPopupConfirmed: false,
            isConfirmed: false,
            confirmStatus: '',
          };
        })
        .sort((a, b) => {
          const priorityDiff =
            LEVEL_PRIORITY[b.level as AnnouncementLevel] -
            LEVEL_PRIORITY[a.level as AnnouncementLevel];
          if (priorityDiff !== 0) return priorityDiff;
          const timeA = a.publishedAt ? new Date(a.publishedAt as Date).getTime() : 0;
          const timeB = b.publishedAt ? new Date(b.publishedAt as Date).getTime() : 0;
          return timeB - timeA;
        });
    }

    return {
      totalUnread: announcementUnread + apiChangeUnread,
      announcementUnread,
      apiChangeUnread,
      pendingConfirmCount,
      hasUrgent,
      activeBanners,
      pendingForcePopups,
    };
  }

  async getUserInboxList(params: UserInboxListDto) {
    return this.inboxNotificationService.getUserInboxList(this.ctx.tokenInfo.id, params);
  }

  async markInboxRead(id: string) {
    return this.inboxNotificationService.markInboxRead(this.ctx.tokenInfo.id, id);
  }

  async markAllInboxRead() {
    return this.inboxNotificationService.markAllInboxRead(this.ctx.tokenInfo.id);
  }

  async getUserAnnouncements(params: UserAnnouncementListDTO) {
    const userId = this.ctx.tokenInfo.id;
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 20));
    const effectiveReadStatus = params.unreadOnly
      ? 'unread'
      : params.readStatus || 'all';

    const groupIds = await this.getUserActiveGroupIds(userId);
    const baseQuery = this.buildVisiblePublishedQuery(userId, groupIds);
    const andConditions: Record<string, unknown>[] = [baseQuery];

    if (params.level) {
      andConditions.push({ level: params.level });
    }
    if (params.targetType) {
      andConditions.push({ targetType: params.targetType });
    }
    if (params.hasAttachment) {
      andConditions.push({ 'attachments.0': { $exists: true } });
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      andConditions.push({
        $or: [
          { title: regex },
          { summary: regex },
          { 'attachments.fileName': regex },
        ],
      });
    }

    if (effectiveReadStatus === 'unread' || effectiveReadStatus === 'read') {
      const readDocs = await this.announcementReadModel
        .find(
          { userId, readAt: { $exists: true, $ne: null } },
          { announcementId: 1 }
        )
        .lean();
      const readIds = readDocs.map(doc => doc.announcementId);
      if (effectiveReadStatus === 'read') {
        if (readIds.length === 0) {
          return { total: 0, pageNum, pageSize, rows: [] };
        }
        andConditions.push({ _id: { $in: readIds } });
      } else if (readIds.length > 0) {
        andConditions.push({ _id: { $nin: readIds } });
      }
    }

    if (params.confirmFilter === 'pending' || params.confirmFilter === 'confirmed') {
      const confirmedDocs = await this.announcementReadModel
        .find(
          {
            userId,
            $or: [
              { confirmedAt: { $exists: true, $ne: null } },
              { popupConfirmedAt: { $exists: true, $ne: null } },
            ],
          },
          { announcementId: 1 }
        )
        .lean();
      const confirmedIds = confirmedDocs.map(doc => doc.announcementId);
      if (params.confirmFilter === 'confirmed') {
        if (confirmedIds.length === 0) {
          return { total: 0, pageNum, pageSize, rows: [] };
        }
        andConditions.push({ _id: { $in: confirmedIds } });
      } else {
        andConditions.push({
          $or: [
            { confirmMode: { $in: ['required', 'optional'] } },
            { forcePopup: true },
          ],
        });
        andConditions.push({
          $or: [
            { replyTargetType: { $ne: 'users' } },
            { replyTargetUserIds: userId },
          ],
        });
        if (confirmedIds.length > 0) {
          andConditions.push({ _id: { $nin: confirmedIds } });
        }
      }
    }

    const finalQuery =
      andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.announcementModel.countDocuments(finalQuery),
      this.announcementModel
        .find(finalQuery, { contentMd: 0, 'interactiveTables.rows': 0 })
        .sort({ publishedAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const pageIds = rows.map(row => String(row._id));
    const [readDocs, myTableCounts] = pageIds.length > 0
      ? await Promise.all([
        this.announcementReadModel
          .find(
            { userId, announcementId: { $in: pageIds } },
            {
              announcementId: 1,
              readAt: 1,
              popupConfirmedAt: 1,
              confirmedAt: 1,
              confirmStatus: 1,
              replyText: 1,
            }
          )
          .lean(),
        this.announcementTableResponseModel.aggregate<{
          _id: string;
          count: number;
        }>([
          { $match: { userId, announcementId: { $in: pageIds } } },
          { $group: { _id: '$announcementId', count: { $sum: 1 } } },
        ]),
      ])
      : [[], []];
    const readMap = new Map(readDocs.map(doc => [doc.announcementId, doc]));
    const tableCountMap = new Map(myTableCounts.map(item => [item._id, item.count]));

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const state = readMap.get(id);
        const isConfirmed = Boolean(state?.confirmedAt || state?.popupConfirmedAt);
        const confirmedAt = state?.confirmedAt || state?.popupConfirmedAt || null;
        const tableCount = (row.interactiveTables || []).length;
        const isReplyTarget = this.isUserReplyTarget(row, userId);
        return {
          _id: id,
          title: row.title,
          summary: row.summary,
          attachments: row.attachments || [],
          level: row.level,
          targetType: row.targetType,
          targetGroupSnapshots: row.targetGroupSnapshots || [],
          targetUserSnapshots: row.targetUserSnapshots || [],
          showBanner: Boolean(row.showBanner),
          forcePopup: Boolean(row.forcePopup),
          confirmMode: resolveEffectiveConfirmMode(row),
          replyMode: resolveEffectiveReplyMode(row),
          replyTargetType: row.replyTargetType || 'all',
          replyTargetUserSnapshots: row.replyTargetUserSnapshots || [],
          isReplyTarget,
          responseVisibility: resolveEffectiveResponseVisibility(row),
          deadlineAt: row.deadlineAt || null,
          allowEditAfterSubmit: row.allowEditAfterSubmit !== false,
          isCollectionLocked: Boolean(row.isCollectionLocked),
          hasInteractiveTables: tableCount > 0,
          tableCount,
          publishedAt: row.publishedAt,
          publisher: row.publisher || row.creator,
          isRead: Boolean(state?.readAt),
          readAt: state?.readAt || null,
          isPopupConfirmed: isConfirmed,
          popupConfirmedAt: confirmedAt,
          isConfirmed,
          confirmedAt,
          confirmStatus:
            state?.confirmStatus || (isConfirmed ? 'confirmed' : ''),
          myReplyText: state?.replyText || '',
          myTableRespondedCount: tableCountMap.get(id) ?? 0,
        };
      }),
    };
  }

  async getUserAnnouncementDetail(id: string) {
    const userId = this.ctx.tokenInfo.id;
    const announcement = await this.assertUserCanViewAnnouncement(id, userId);
    const [readState, collab] = await Promise.all([
      this.announcementReadModel.findOne({ announcementId: id, userId }).lean(),
      this.buildAnnouncementCollaborationPayload(announcement, userId),
    ]);
    const isConfirmed = Boolean(
      readState?.confirmedAt || readState?.popupConfirmedAt
    );
    const confirmedAt = readState?.confirmedAt || readState?.popupConfirmedAt || null;
    const interactiveTables = announcement.interactiveTables || [];
    const isReplyTarget = this.isUserReplyTarget(announcement, userId);
    const canSubmit = this.canSubmitToAnnouncement(announcement) && isReplyTarget;

    return {
      _id: String(announcement._id),
      title: announcement.title,
      summary: announcement.summary,
      contentMd: announcement.contentMd,
      attachments: announcement.attachments || [],
      level: announcement.level,
      targetType: announcement.targetType,
      targetGroupSnapshots: announcement.targetGroupSnapshots || [],
      targetUserSnapshots: announcement.targetUserSnapshots || [],
      showBanner: Boolean(announcement.showBanner),
      bannerExpireAt: announcement.bannerExpireAt || null,
      forcePopup: Boolean(announcement.forcePopup),
      confirmMode: resolveEffectiveConfirmMode(announcement),
      replyMode: resolveEffectiveReplyMode(announcement),
      replyTargetType: announcement.replyTargetType || 'all',
      replyTargetUserIds: announcement.replyTargetUserIds || [],
      replyTargetUserSnapshots: announcement.replyTargetUserSnapshots || [],
      isReplyTarget,
      responseVisibility: resolveEffectiveResponseVisibility(announcement),
      deadlineAt: announcement.deadlineAt || null,
      allowEditAfterSubmit: announcement.allowEditAfterSubmit !== false,
      isCollectionLocked: Boolean(announcement.isCollectionLocked),
      canSubmit,
      interactiveTables,
      tableCount: interactiveTables.length,
      hasInteractiveTables: interactiveTables.length > 0,
      publishedAt: announcement.publishedAt,
      publisher: announcement.publisher || announcement.creator,
      isRead: Boolean(readState?.readAt),
      readAt: readState?.readAt || null,
      isPopupConfirmed: isConfirmed,
      popupConfirmedAt: confirmedAt,
      isConfirmed,
      confirmedAt,
      confirmStatus:
        readState?.confirmStatus || (isConfirmed ? 'confirmed' : ''),
      myReplyText: readState?.replyText || '',
      announcementReplies: collab.announcementReplies,
      tableResponses: collab.tableResponses,
      serverTime: collab.serverTime,
    };
  }

  async getUserAnnouncementResponses(id: string) {
    const userId = this.ctx.tokenInfo.id;
    const announcement = await this.assertUserCanViewAnnouncement(id, userId);
    const collab = await this.buildAnnouncementCollaborationPayload(
      announcement,
      userId
    );
    const isReplyTarget = this.isUserReplyTarget(announcement, userId);
    return {
      isCollectionLocked: Boolean(announcement.isCollectionLocked),
      deadlineAt: announcement.deadlineAt || null,
      isReplyTarget,
      canSubmit: this.canSubmitToAnnouncement(announcement) && isReplyTarget,
      ...collab,
    };
  }

  async markAnnouncementRead(id: string) {
    const userId = this.ctx.tokenInfo.id;
    await this.assertUserCanViewAnnouncement(id, userId);
    const now = new Date();
    const existing = await this.announcementReadModel
      .findOne({ announcementId: id, userId }, { readAt: 1 })
      .lean();
    if (!existing?.readAt) {
      await this.announcementReadModel.updateOne(
        { announcementId: id, userId },
        { $set: { readAt: now, userName: this.ctx.tokenInfo.loginName } },
        { upsert: true }
      );
    }
    return { readAt: existing?.readAt || now };
  }

  async markAllAnnouncementsRead() {
    const userId = this.ctx.tokenInfo.id;
    const groupIds = await this.getUserActiveGroupIds(userId);
    const visible = await this.announcementModel
      .find(this.buildVisiblePublishedQuery(userId, groupIds), { _id: 1 })
      .lean();
    if (visible.length === 0) {
      return { markedCount: 0 };
    }
    const visibleIds = visible.map(item => String(item._id));
    const alreadyRead = await this.announcementReadModel
      .find(
        {
          userId,
          announcementId: { $in: visibleIds },
          readAt: { $exists: true, $ne: null },
        },
        { announcementId: 1 }
      )
      .lean();
    const readSet = new Set(alreadyRead.map(item => item.announcementId));
    const unreadIds = visibleIds.filter(id => !readSet.has(id));
    if (unreadIds.length === 0) {
      return { markedCount: 0 };
    }
    const now = new Date();
    await this.announcementReadModel.bulkWrite(
      unreadIds.map(announcementId => ({
        updateOne: {
          filter: { announcementId, userId },
          update: {
            $set: { readAt: now, userName: this.ctx.tokenInfo.loginName },
          },
          upsert: true,
        },
      }))
    );
    return { markedCount: unreadIds.length };
  }

  async dismissBanner(id: string) {
    const userId = this.ctx.tokenInfo.id;
    await this.assertUserCanViewAnnouncement(id, userId);
    const now = new Date();
    await this.announcementReadModel.updateOne(
      { announcementId: id, userId },
      { $set: { bannerDismissedAt: now, userName: this.ctx.tokenInfo.loginName } },
      { upsert: true }
    );
    return { bannerDismissedAt: now };
  }

  async confirmAnnouncement(params: ConfirmAnnouncementDTO) {
    const userId = this.ctx.tokenInfo.id;
    const userName = this.ctx.tokenInfo.loginName;
    const announcement = await this.assertUserCanViewAnnouncement(
      params._id,
      userId
    );
    this.assertUserIsReplyTarget(announcement, userId);
    this.assertCanSubmitToAnnouncement(announcement);

    const confirmMode = resolveEffectiveConfirmMode(announcement);
    const replyMode = resolveEffectiveReplyMode(announcement);
    const confirmStatus: Exclude<AnnouncementConfirmStatus, ''> =
      params.confirmStatus || 'confirmed';
    const replyText = String(params.replyText || '').trim();

    if (confirmStatus === 'issue' && !replyText) {
      throwError(1003, '标记为「有问题/需沟通」时，请填写具体说明');
    }
    if (
      replyMode === 'required' &&
      confirmStatus !== 'not_applicable' &&
      !replyText
    ) {
      throwError(1003, '该公告要求填写回复内容后才可确认');
    }
    if (replyText.length > 500) {
      throwError(1003, '答复内容不能超过 500 字符');
    }

    const existing = await this.announcementReadModel
      .findOne({ announcementId: params._id, userId })
      .lean();
    const alreadyConfirmed = Boolean(
      existing?.confirmedAt || existing?.popupConfirmedAt
    );
    if (alreadyConfirmed && announcement.allowEditAfterSubmit === false) {
      throwError(1003, '该公告不允许修改已提交的确认与答复');
    }

    const now = new Date();
    const confirmedAt = existing?.confirmedAt || existing?.popupConfirmedAt || now;
    const readAt = existing?.readAt || now;
    const popupConfirmedAt =
      confirmMode === 'required' || announcement.forcePopup
        ? existing?.popupConfirmedAt || confirmedAt
        : existing?.popupConfirmedAt;

    const updateSet: Record<string, unknown> = {
      userName,
      readAt,
      confirmedAt,
      confirmStatus,
      replyText,
      replyUpdatedAt: now,
    };
    if (popupConfirmedAt) {
      updateSet.popupConfirmedAt = popupConfirmedAt;
    }

    await this.announcementReadModel.updateOne(
      { announcementId: params._id, userId },
      { $set: updateSet },
      { upsert: true }
    );

    return {
      readAt,
      confirmedAt,
      popupConfirmedAt: popupConfirmedAt || confirmedAt,
      confirmStatus,
      replyText,
    };
  }

  async confirmForcePopup(id: string) {
    return this.confirmAnnouncement({
      _id: id,
      confirmStatus: 'confirmed',
    });
  }

  async respondTableRow(params: RespondTableRowDTO) {
    const userId = this.ctx.tokenInfo.id;
    const userName = this.ctx.tokenInfo.loginName;
    const announcement = await this.assertUserCanViewAnnouncement(
      params.announcementId,
      userId
    );
    this.assertUserIsReplyTarget(announcement, userId);
    this.assertCanSubmitToAnnouncement(announcement);

    const table = (announcement.interactiveTables || []).find(
      item => item.tableId === params.tableId
    );
    if (!table) {
      throwError(1003, '目标表格不存在');
    }
    const row = (table.rows || []).find(item => item.rowId === params.rowId);
    if (!row) {
      throwError(1003, '目标数据行不存在');
    }
    if (row.isArchived) {
      throwError(1003, '该数据行已归档，不可继续提交');
    }
    this.assertUserCanRespondTableRow(table, row, userId);

    const { replyText, fieldValues } = validateAndNormalizeRowResponseInput(
      table,
      params.status,
      params.fieldValues,
      params.replyText
    );

    const now = new Date();
    if (table.rowResponseMode === 'single_claim') {
      const existingRowResp = await this.announcementTableResponseModel
        .findOne({
          announcementId: params.announcementId,
          tableId: params.tableId,
          rowId: params.rowId,
        })
        .lean();

      if (existingRowResp && existingRowResp.userId !== userId) {
        throwError(
          4001,
          `该条数据已被「${existingRowResp.userName || '其他成员'}」认领并回填，不可覆盖`
        );
      }
      if (existingRowResp && announcement.allowEditAfterSubmit === false) {
        throwError(1003, '该公告不允许修改已提交的表格回填');
      }
      if (
        existingRowResp &&
        params.expectedVersion !== undefined &&
        (existingRowResp.version || 1) !== params.expectedVersion
      ) {
        throwError(1003, '该条数据刚被更新，请刷新最新结果后重试');
      }

      if (existingRowResp) {
        const updated = await this.announcementTableResponseModel
          .findOneAndUpdate(
            { _id: existingRowResp._id, version: existingRowResp.version || 1 },
            {
              $set: {
                userName,
                status: params.status,
                replyText,
                fieldValues,
              },
              $inc: { version: 1 },
            },
            { new: true }
          )
          .lean();
        if (!updated) {
          throwError(1003, '该条数据存在并发更新，请刷新后重试');
        }
        await this.markAnnouncementRead(params.announcementId);
        return this.formatSingleTableResponse(updated, userId);
      }

      const created = await this.announcementTableResponseModel.create({
        announcementId: params.announcementId,
        tableId: params.tableId,
        rowId: params.rowId,
        userId,
        userName,
        status: params.status,
        replyText,
        fieldValues,
        version: 1,
        submittedAt: now,
      });
      await this.markAnnouncementRead(params.announcementId);
      return this.formatSingleTableResponse(created.toObject(), userId);
    }

    // 默认 multi_user 模式：按 (announcementId, tableId, rowId, userId) 独立保存，零覆盖冲突
    const existingMine = await this.announcementTableResponseModel
      .findOne({
        announcementId: params.announcementId,
        tableId: params.tableId,
        rowId: params.rowId,
        userId,
      })
      .lean();
    if (existingMine && announcement.allowEditAfterSubmit === false) {
      throwError(1003, '该公告不允许修改已提交的表格回填');
    }

    const saved = await this.announcementTableResponseModel
      .findOneAndUpdate(
        {
          announcementId: params.announcementId,
          tableId: params.tableId,
          rowId: params.rowId,
          userId,
        },
        {
          $set: {
            userName,
            status: params.status,
            replyText,
            fieldValues,
            submittedAt: existingMine?.submittedAt || now,
          },
          $inc: { version: 1 },
        },
        { upsert: true, new: true }
      )
      .lean();

    await this.markAnnouncementRead(params.announcementId);
    return this.formatSingleTableResponse(saved!, userId);
  }

  private async formatSingleTableResponse(
    doc: AnnouncementTableResponse & { _id: unknown },
    currentUserId: string
  ) {
    const groupNamesMap = await this.buildUserGroupNamesMap([doc.userId]);
    return {
      _id: String(doc._id),
      tableId: doc.tableId,
      rowId: doc.rowId,
      userId: doc.userId,
      userName: doc.userName,
      groupNames: groupNamesMap.get(doc.userId) || [],
      status: doc.status,
      replyText: doc.replyText || '',
      fieldValues: doc.fieldValues || {},
      version: doc.version || 1,
      submittedAt: doc.submittedAt || doc.createdAt || null,
      updatedAt: doc.updatedAt || doc.submittedAt || null,
      isMe: doc.userId === currentUserId,
    };
  }

  async revokeTableRowResponse(params: RevokeTableRowResponseDTO) {
    const userId = this.ctx.tokenInfo.id;
    const announcement = await this.assertUserCanViewAnnouncement(
      params.announcementId,
      userId
    );
    this.assertUserIsReplyTarget(announcement, userId);
    this.assertCanSubmitToAnnouncement(announcement);
    if (announcement.allowEditAfterSubmit === false) {
      throwError(1003, '该公告不允许撤销已提交的表格回填');
    }
    const targetTable = (announcement.interactiveTables || []).find(
      item => item.tableId === params.tableId
    );
    const targetRow = (targetTable?.rows || []).find(
      item => item.rowId === params.rowId
    );
    if (targetTable && targetRow) {
      this.assertUserCanRespondTableRow(targetTable, targetRow, userId);
    }
    await this.announcementTableResponseModel.deleteOne({
      announcementId: params.announcementId,
      tableId: params.tableId,
      rowId: params.rowId,
      userId,
    });
    return { revoked: true };
  }

  // ==================== 管理员收集锁定、双维度汇总与 Excel 导出 ====================

  private async setCollectionLockInternal(id: string, locked: boolean) {
    this.assertObjectId(id);
    const existing = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    const operator = this.getCurrentOperator();
    await this.announcementModel.updateOne(
      { _id: id },
      { $set: { isCollectionLocked: Boolean(locked), updator: operator } }
    );
    return { _id: id, isCollectionLocked: Boolean(locked) };
  }

  async setAdminAnnouncementLock(id: string, locked: boolean) {
    return this.setCollectionLockInternal(id, locked);
  }

  async setTeamAnnouncementLock(id: string, locked: boolean) {
    this.assertObjectId(id);
    const managedGroupSet = await this.getManagedGroupIdSet();
    const existing = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!existing) {
      throwError(1003, '公告不存在');
    }
    if (!this.canManageAnnouncementInTeamScope(existing, managedGroupSet)) {
      throwError(4001, '无权修改该公告的收集锁定状态');
    }
    return this.setCollectionLockInternal(id, locked);
  }

  private async resolveTargetMembersForSummary(
    announcement: Announcement & { _id: unknown },
    scopeOptions?: { allowedGroupIds?: Set<string> }
  ): Promise<
    Array<{
      userId: string;
      userName: string;
      groupNames: string[];
    }>
  > {
    const now = new Date();
    if (announcement.targetType === 'all' && !scopeOptions?.allowedGroupIds) {
      const users = await this.userModel
        .find({ isEnabled: { $ne: false } }, { _id: 1, loginName: 1 })
        .sort({ loginName: 1 })
        .lean();
      const userIds = users.map(u => String(u._id));
      const groupNamesMap = await this.buildUserGroupNamesMap(userIds);
      return users.map(u => {
        const uid = String(u._id);
        return {
          userId: uid,
          userName: u.loginName || uid,
          groupNames: groupNamesMap.get(uid) || [],
        };
      });
    }

    if (announcement.targetType === 'users') {
      let targetUserIds = Array.from(
        new Set((announcement.targetUserIds || []).filter(Boolean))
      );
      if (scopeOptions?.allowedGroupIds) {
        const scopedMemberSet = await this.getActiveMemberUserIdSetByGroups(
          Array.from(scopeOptions.allowedGroupIds)
        );
        targetUserIds = targetUserIds.filter(uid => scopedMemberSet.has(uid));
      }
      if (targetUserIds.length === 0) {
        return [];
      }
      const users = await this.userModel
        .find(
          { _id: { $in: targetUserIds }, isEnabled: { $ne: false } },
          { _id: 1, loginName: 1 }
        )
        .sort({ loginName: 1 })
        .lean();
      const userIds = users.map(u => String(u._id));
      const groupNamesMap = await this.buildUserGroupNamesMap(userIds);
      return users
        .map(u => {
          const uid = String(u._id);
          return {
            userId: uid,
            userName: u.loginName || uid,
            groupNames: groupNamesMap.get(uid) || [],
          };
        })
        .sort((a, b) => a.userName.localeCompare(b.userName, 'zh-CN'));
    }

    let queryGroupIds = announcement.targetGroupIds || [];
    if (scopeOptions?.allowedGroupIds) {
      queryGroupIds = queryGroupIds.filter(gid =>
        scopeOptions.allowedGroupIds!.has(gid)
      );
    }
    if (queryGroupIds.length === 0) {
      return [];
    }

    const groups = await this.groupModel
      .find(
        { _id: { $in: queryGroupIds }, isEnabled: true },
        { groupName: 1, members: 1 }
      )
      .lean();

    const memberMap = new Map<
      string,
      { userId: string; userName: string; groupNames: string[] }
    >();
    for (const group of groups) {
      for (const member of group.members || []) {
        if (member.expireAt && new Date(member.expireAt).getTime() <= now.getTime()) {
          continue;
        }
        const existing = memberMap.get(member.userId);
        if (!existing) {
          memberMap.set(member.userId, {
            userId: member.userId,
            userName: member.userName || member.userId,
            groupNames: [group.groupName],
          });
        } else if (!existing.groupNames.includes(group.groupName)) {
          existing.groupNames.push(group.groupName);
        }
      }
    }

    const candidateIds = Array.from(memberMap.keys());
    if (candidateIds.length === 0) {
      return [];
    }
    const activeUsers = await this.userModel
      .find(
        { _id: { $in: candidateIds }, isEnabled: { $ne: false } },
        { _id: 1, loginName: 1 }
      )
      .lean();
    const activeUserMap = new Map(
      activeUsers.map(u => [String(u._id), u.loginName])
    );

    const list: Array<{ userId: string; userName: string; groupNames: string[] }> = [];
    for (const [uid, info] of memberMap.entries()) {
      if (!activeUserMap.has(uid)) continue;
      list.push({
        userId: uid,
        userName: activeUserMap.get(uid) || info.userName,
        groupNames: info.groupNames,
      });
    }
    list.sort((a, b) => a.userName.localeCompare(b.userName, 'zh-CN'));
    return list;
  }

  private async buildAnnouncementSummaryInternal(
    id: string,
    scopeOptions?: { allowedGroupIds?: Set<string> }
  ) {
    this.assertObjectId(id);
    const announcement = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!announcement) {
      throwError(1003, '公告不存在');
    }

    const targetMembers = await this.resolveTargetMembersForSummary(
      announcement,
      scopeOptions
    );
    const allowedUserSet = scopeOptions?.allowedGroupIds
      ? new Set(targetMembers.map(m => m.userId))
      : null;

    const readFilter: Record<string, unknown> = { announcementId: id };
    const tableFilter: Record<string, unknown> = { announcementId: id };
    if (allowedUserSet) {
      const allowedList = Array.from(allowedUserSet);
      readFilter.userId = { $in: allowedList };
      tableFilter.userId = { $in: allowedList };
    }

    const [readDocs, tableResponseDocs] = await Promise.all([
      this.announcementReadModel.find(readFilter).lean(),
      this.announcementTableResponseModel
        .find(tableFilter)
        .sort({ updatedAt: -1 })
        .lean(),
    ]);

    const memberMap = new Map(targetMembers.map(m => [m.userId, m]));
    const readMap = new Map(readDocs.map(r => [r.userId, r]));

    // 若为系统管理员视角，把已提交过响应但不在当前成员快照里的历史提交人也补齐，避免数据遗漏
    const extraUserIds: string[] = [];
    if (!allowedUserSet) {
      for (const r of readDocs) {
        if (!memberMap.has(r.userId)) extraUserIds.push(r.userId);
      }
      for (const tr of tableResponseDocs) {
        if (!memberMap.has(tr.userId)) extraUserIds.push(tr.userId);
      }
    }
    const extraGroupMap = extraUserIds.length > 0
      ? await this.buildUserGroupNamesMap(extraUserIds)
      : new Map<string, string[]>();

    const userTableCountMap = new Map<string, { total: number; issue: number }>();
    const responseByTableRowMap = new Map<
      string,
      Array<{
        _id: string;
        userId: string;
        userName: string;
        groupNames: string[];
        status: 'confirmed' | 'issue';
        replyText: string;
        fieldValues: Record<string, TableFieldValue>;
        version: number;
        submittedAt: Date | null;
        updatedAt: Date | null;
      }>
    >();

    for (const tr of tableResponseDocs) {
      const cnt = userTableCountMap.get(tr.userId) || { total: 0, issue: 0 };
      cnt.total += 1;
      if (tr.status === 'issue') cnt.issue += 1;
      userTableCountMap.set(tr.userId, cnt);

      const memberInfo = memberMap.get(tr.userId);
      const groupNames =
        memberInfo?.groupNames || extraGroupMap.get(tr.userId) || [];
      const key = `${tr.tableId}:${tr.rowId}`;
      const list = responseByTableRowMap.get(key) || [];
      list.push({
        _id: String(tr._id),
        userId: tr.userId,
        userName: memberInfo?.userName || tr.userName || tr.userId,
        groupNames,
        status: tr.status,
        replyText: tr.replyText || '',
        fieldValues: tr.fieldValues || {},
        version: tr.version || 1,
        submittedAt: tr.submittedAt || tr.createdAt || null,
        updatedAt: tr.updatedAt || tr.submittedAt || null,
      });
      responseByTableRowMap.set(key, list);
    }

    const members = targetMembers.map(member => {
      const readDoc = readMap.get(member.userId);
      const isRead = Boolean(readDoc?.readAt);
      const isConfirmed = Boolean(readDoc?.confirmedAt || readDoc?.popupConfirmedAt);
      const confirmStatus =
        readDoc?.confirmStatus || (isConfirmed ? 'confirmed' : '');
      const tStats = userTableCountMap.get(member.userId) || { total: 0, issue: 0 };
      const isReplyTarget = this.isUserReplyTarget(announcement, member.userId);
      return {
        userId: member.userId,
        userName: member.userName,
        groupNames: member.groupNames,
        isReplyTarget,
        isRead,
        readAt: readDoc?.readAt || null,
        isConfirmed,
        confirmedAt: readDoc?.confirmedAt || readDoc?.popupConfirmedAt || null,
        confirmStatus,
        replyText: readDoc?.replyText || '',
        tableRespondedCount: tStats.total,
        tableIssueCount: tStats.issue,
      };
    });

    // 排序：有问题优先 -> 应答复未确认 -> 应答复已读未确认 -> 应答复已确认 -> 仅阅览成员
    const memberOrderScore = (m: (typeof members)[number]) => {
      if (m.confirmStatus === 'issue' || m.tableIssueCount > 0) return 0;
      if (!m.isReplyTarget) return 4;
      if (!m.isConfirmed && !m.isRead) return 1;
      if (!m.isConfirmed && m.isRead) return 2;
      return 3;
    };
    members.sort((a, b) => {
      const diff = memberOrderScore(a) - memberOrderScore(b);
      if (diff !== 0) return diff;
      return a.userName.localeCompare(b.userName, 'zh-CN');
    });

    const tables = (announcement.interactiveTables || []).map(table => {
      let respondedRowCount = 0;
      let issueRowCount = 0;
      const rows = (table.rows || []).map(row => {
        const key = `${table.tableId}:${row.rowId}`;
        const responses = responseByTableRowMap.get(key) || [];
        const confirmedCount = responses.filter(r => r.status === 'confirmed').length;
        const issueCount = responses.filter(r => r.status === 'issue').length;
        if (responses.length > 0) respondedRowCount += 1;
        if (issueCount > 0) issueRowCount += 1;
        return {
          ...row,
          confirmedCount,
          issueCount,
          responseCount: responses.length,
          responses,
        };
      });
      return {
        ...table,
        totalRowCount: rows.filter(r => !r.isArchived).length,
        respondedRowCount,
        issueRowCount,
        rows,
      };
    });

    const replyTargetMembers = members.filter(m => m.isReplyTarget);
    const readCount = members.filter(m => m.isRead).length;
    const confirmedCount = replyTargetMembers.filter(m => m.isConfirmed).length;
    const unconfirmedCount = replyTargetMembers.length - confirmedCount;
    const issueUserCount = members.filter(
      m => m.confirmStatus === 'issue' || m.tableIssueCount > 0
    ).length;
    const notApplicableCount = replyTargetMembers.filter(
      m => m.confirmStatus === 'not_applicable'
    ).length;
    const tableParticipantCount = members.filter(
      m => m.tableRespondedCount > 0
    ).length;

    return {
      announcement: {
        _id: String(announcement._id),
        title: announcement.title,
        status: announcement.status,
        level: announcement.level,
        targetType: announcement.targetType,
        targetGroupSnapshots: announcement.targetGroupSnapshots || [],
        targetUserSnapshots: announcement.targetUserSnapshots || [],
        confirmMode: resolveEffectiveConfirmMode(announcement),
        replyMode: resolveEffectiveReplyMode(announcement),
        replyTargetType: announcement.replyTargetType || 'all',
        replyTargetUserSnapshots: announcement.replyTargetUserSnapshots || [],
        responseVisibility: resolveEffectiveResponseVisibility(announcement),
        deadlineAt: announcement.deadlineAt || null,
        allowEditAfterSubmit: announcement.allowEditAfterSubmit !== false,
        isCollectionLocked: Boolean(announcement.isCollectionLocked),
        publishedAt: announcement.publishedAt || null,
      },
      stats: {
        targetUserCount: members.length,
        replyTargetCount: replyTargetMembers.length,
        readCount,
        confirmedCount,
        unconfirmedCount,
        issueUserCount,
        notApplicableCount,
        tableParticipantCount,
        totalTableResponses: tableResponseDocs.length,
      },
      tables,
      members,
    };
  }

  async getAdminAnnouncementSummary(id: string) {
    return this.buildAnnouncementSummaryInternal(id);
  }

  async getTeamAnnouncementSummary(id: string, groupId?: string) {
    this.assertObjectId(id);
    const managedGroupSet = groupId
      ? await this.assertCanManageGroup(groupId)
      : await this.getManagedGroupIdSet();
    if (managedGroupSet.size === 0) {
      throwError(4001, '仅团队管理员或系统管理员可查看团队公告汇总');
    }
    const announcement = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!announcement) {
      throwError(1003, '公告不存在');
    }
    const hasOverlap =
      this.isSystemAdmin() ||
      ((announcement.targetType === 'groups' || announcement.targetType === 'users') &&
        (announcement.targetGroupIds || []).some(gid => managedGroupSet.has(gid)));
    if (!hasOverlap) {
      throwError(4001, '无权查看非本团队公告汇总');
    }

    if (this.isSystemAdmin() && !groupId) {
      return this.buildAnnouncementSummaryInternal(id);
    }
    const allowedGroupIds = groupId
      ? new Set([groupId])
      : managedGroupSet;
    return this.buildAnnouncementSummaryInternal(id, { allowedGroupIds });
  }

  private async serveOrIssueExcelExport(
    summary: Awaited<ReturnType<AnnouncementService['buildAnnouncementSummaryInternal']>>,
    mode?: '' | 'stream' | 'ticket'
  ) {
    const membersExport: SummaryMemberExportItem[] = summary.members.map(m => ({
      userName: m.userName,
      groupNames: m.groupNames,
      isReplyTarget: m.isReplyTarget,
      isRead: m.isRead,
      isConfirmed: m.isConfirmed,
      confirmStatus: m.confirmStatus,
      replyText: m.replyText,
      tableRespondedCount: m.tableRespondedCount,
      tableIssueCount: m.tableIssueCount,
      confirmedAt: m.confirmedAt,
      readAt: m.readAt,
    }));
    const tablesExport: SummaryTableExportItem[] = summary.tables.map(t => ({
      tableId: t.tableId,
      title: t.title,
      responderTargetType: t.responderTargetType,
      responderUserSnapshots: t.responderUserSnapshots || [],
      columns: t.columns,
      rows: t.rows.map(r => ({
        rowId: r.rowId,
        cells: r.cells,
        assigneeUserSnapshots: r.assigneeUserSnapshots || [],
        isArchived: r.isArchived,
        responses: r.responses.map(resp => ({
          userName: resp.userName,
          groupNames: resp.groupNames,
          status: resp.status,
          replyText: resp.replyText,
          fieldValues: resp.fieldValues,
          updatedAt: resp.updatedAt,
        })),
      })),
    }));

    const buffer = buildAnnouncementSummaryExcelBuffer({
      announcementTitle: summary.announcement.title,
      members: membersExport,
      tables: tablesExport,
    });
    const safeTitle = sanitizeAttachmentFileName(
      `${summary.announcement.title || '公告汇总'}_汇总统计.xlsx`
    );

    if (mode === 'ticket') {
      const ticket = randomBytes(24).toString('hex');
      const payload: ExportTicketPayload = {
        bufferBase64: buffer.toString('base64'),
        fileName: safeTitle,
        size: buffer.length,
      };
      await this.cache.set(
        `announcement:export_ticket:${ticket}`,
        payload,
        DOWNLOAD_TICKET_TTL_MS
      );
      return {
        ticket,
        fileName: safeTitle,
        size: buffer.length,
      };
    }

    this.ctx.__skipResponseWrapper = true;
    this.ctx.set(
      'content-type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    this.ctx.set('content-disposition', buildContentDisposition(safeTitle));
    this.ctx.set('x-content-type-options', 'nosniff');
    this.ctx.set('cache-control', 'private, no-store');
    this.ctx.set('content-length', String(buffer.length));
    this.ctx.body = buffer;
    return undefined;
  }

  async exportAdminAnnouncementSummary(
    id: string,
    mode?: '' | 'stream' | 'ticket'
  ) {
    const summary = await this.getAdminAnnouncementSummary(id);
    return this.serveOrIssueExcelExport(summary, mode);
  }

  async exportTeamAnnouncementSummary(
    id: string,
    groupId?: string,
    mode?: '' | 'stream' | 'ticket'
  ) {
    const summary = await this.getTeamAnnouncementSummary(id, groupId);
    return this.serveOrIssueExcelExport(summary, mode);
  }

  async downloadExportByTicket(ticket: string): Promise<void> {
    if (!ticket || !TICKET_REGEX.test(ticket)) {
      throwError(1003, '导出凭证无效或已过期');
    }
    const cacheKey = `announcement:export_ticket:${ticket}`;
    const payload = await this.cache.get<ExportTicketPayload>(cacheKey);
    if (!payload || !payload.bufferBase64) {
      throwError(1003, '导出链接已过期，请重新点击导出');
    }
    const buffer = Buffer.from(payload.bufferBase64, 'base64');
    this.ctx.__skipResponseWrapper = true;
    this.ctx.set(
      'content-type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    this.ctx.set('content-disposition', buildContentDisposition(payload.fileName));
    this.ctx.set('x-content-type-options', 'nosniff');
    this.ctx.set('cache-control', 'private, no-store');
    this.ctx.set('content-length', String(buffer.length));
    this.ctx.body = buffer;
  }
}

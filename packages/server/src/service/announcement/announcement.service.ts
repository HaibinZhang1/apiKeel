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
  AnnouncementGroupSnapshot,
  AnnouncementLevel,
  AnnouncementOperator,
  AnnouncementStatus,
  AnnouncementTargetType,
} from '../../entity/announcement/announcement.js';
import {
  AnnouncementAttachment,
  AnnouncementAttachmentScope,
} from '../../entity/announcement/announcement_attachment.js';
import { AnnouncementRead } from '../../entity/announcement/announcement_read.js';
import { Group } from '../../entity/security/group.js';
import {
  AdminAnnouncementListDTO,
  AnnouncementPublishMode,
  CreateAnnouncementDTO,
  PublishAnnouncementDTO,
  TeamAnnouncementListDTO,
  UpdateAnnouncementDTO,
  UserAnnouncementListDTO,
} from '../../types/dto/announcement/announcement.dto.js';
import { LoginTokenInfo, UploadConfig } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';
import { InboxNotificationService } from '../notification/inbox_notification.service.js';
import type { UserInboxListDto } from '../../types/dto/subscription/subscription.dto.js';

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

  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;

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
              targetType: 'groups',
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
            targetType: 'groups',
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

  private async resolveTargetGroups(
    targetType: AnnouncementTargetType,
    rawGroupIds?: string[]
  ): Promise<{
    targetGroupIds: string[];
    targetGroupSnapshots: AnnouncementGroupSnapshot[];
  }> {
    if (targetType === 'all') {
      return {
        targetGroupIds: [],
        targetGroupSnapshots: [],
      };
    }
    const uniqueIds = Array.from(
      new Set((rawGroupIds || []).map(id => id.trim()).filter(Boolean))
    );
    if (uniqueIds.length === 0) {
      throwError(1003, '指定团队推送时至少选择一个团队');
    }
    for (const groupId of uniqueIds) {
      this.assertObjectId(groupId, '团队ID');
    }
    const groups = await this.groupModel
      .find({ _id: { $in: uniqueIds }, isEnabled: true }, { _id: 1, groupName: 1 })
      .lean();
    if (groups.length === 0) {
      throwError(1003, '所选团队不存在或已禁用');
    }
    const groupMap = new Map(groups.map(group => [String(group._id), group.groupName]));
    const missing = uniqueIds.filter(id => !groupMap.has(id));
    if (missing.length > 0) {
      throwError(1003, '部分所选团队不存在或已禁用');
    }
    return {
      targetGroupIds: uniqueIds,
      targetGroupSnapshots: uniqueIds.map(id => ({
        groupId: id,
        groupName: groupMap.get(id) || '',
      })),
    };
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

  private buildVisiblePublishedQuery(groupIds: string[]) {
    const visibilityConditions: Record<string, unknown>[] = [
      { targetType: 'all' },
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
        ...this.buildVisiblePublishedQuery(groupIds),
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

  async createAnnouncement(
    params: CreateAnnouncementDTO,
    options?: { managedGroupSet?: Set<string> }
  ) {
    const operator = this.getCurrentOperator();
    const targetType = params.targetType || 'all';
    const { targetGroupIds, targetGroupSnapshots } = await this.resolveTargetGroups(
      targetType,
      params.targetGroupIds
    );
    const attachments = await this.resolveAttachmentsForSave(params.attachmentIds, {
      managedGroupSet: options?.managedGroupSet,
    });
    const summary = (params.summary || '').trim() || extractPlainSummary(params.contentMd);
    const showBanner = Boolean(params.showBanner);
    const bannerExpireAt = showBanner
      ? parseOptionalDate(params.bannerExpireAt, '横幅截止时间') ?? null
      : null;
    const forcePopup = Boolean(params.forcePopup);
    const publishMode: AnnouncementPublishMode = params.publishMode || 'draft';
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
      contentMd: params.contentMd,
      attachments,
      targetType,
      targetGroupIds,
      targetGroupSnapshots,
      level: params.level || 'info',
      showBanner,
      bannerExpireAt,
      forcePopup,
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

  async updateAnnouncement(
    params: UpdateAnnouncementDTO,
    options?: { managedGroupSet?: Set<string> }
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
    const { targetGroupIds, targetGroupSnapshots } = await this.resolveTargetGroups(
      nextTargetType,
      nextGroupIdsInput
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

    const updatePayload: Record<string, unknown> = {
      title: params.title !== undefined ? params.title.trim() : existing.title,
      summary:
        params.summary !== undefined
          ? params.summary.trim() || extractPlainSummary(nextContentMd)
          : existing.summary || extractPlainSummary(nextContentMd),
      contentMd: nextContentMd,
      attachments: nextAttachments,
      targetType: nextTargetType,
      targetGroupIds,
      targetGroupSnapshots,
      level: params.level !== undefined ? params.level : existing.level,
      showBanner: nextShowBanner,
      bannerExpireAt: nextBannerExpireAt,
      forcePopup:
        params.forcePopup !== undefined ? params.forcePopup : existing.forcePopup,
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

  async getAdminAnnouncementDetail(id: string) {
    this.assertObjectId(id);
    const announcement = await this.announcementModel
      .findOne({ _id: id, isEnabled: true })
      .lean();
    if (!announcement) {
      throwError(1003, '公告不存在');
    }
    const [readCount, confirmedCount] = await Promise.all([
      this.announcementReadModel.countDocuments({
        announcementId: id,
        readAt: { $exists: true, $ne: null },
      }),
      this.announcementReadModel.countDocuments({
        announcementId: id,
        popupConfirmedAt: { $exists: true, $ne: null },
      }),
    ]);
    return {
      ...announcement,
      _id: String(announcement._id),
      attachments: announcement.attachments || [],
      readCount,
      confirmedCount,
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
        .find(query, { contentMd: 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const announcementIds = rows.map(row => String(row._id));
    const statsMap = new Map<string, { readCount: number; confirmedCount: number }>();

    if (announcementIds.length > 0) {
      const aggregated = await this.announcementReadModel.aggregate<{
        _id: string;
        readCount: number;
        confirmedCount: number;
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
                $cond: [{ $ifNull: ['$popupConfirmedAt', false] }, 1, 0],
              },
            },
          },
        },
      ]);
      for (const item of aggregated) {
        statsMap.set(item._id, {
          readCount: item.readCount,
          confirmedCount: item.confirmedCount,
        });
      }
    }

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const stats = statsMap.get(id);
        return {
          ...row,
          _id: id,
          attachments: row.attachments || [],
          readCount: stats?.readCount ?? 0,
          confirmedCount: stats?.confirmedCount ?? 0,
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
    if (announcement.targetType !== 'groups') {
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
  ): string[] {
    if (targetType !== 'groups') {
      throwError(4001, '团队公告仅支持推送给指定团队，不能发送全员公告');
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
    return uniqueIds;
  }

  // ==================== 团队管理员公告管理（按所管团队严格隔离） ====================

  async getTeamAnnouncementList(params: TeamAnnouncementListDTO) {
    const managedGroupSet = await this.assertCanManageGroup(params.groupId);
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const query: Record<string, unknown> = {
      isEnabled: true,
      targetType: 'groups',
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
        .find(query, { contentMd: 0 })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const announcementIds = rows.map(row => String(row._id));
    const statsMap = new Map<string, { readCount: number; confirmedCount: number }>();
    if (announcementIds.length > 0) {
      const aggregated = await this.announcementReadModel.aggregate<{
        _id: string;
        readCount: number;
        confirmedCount: number;
      }>([
        { $match: { announcementId: { $in: announcementIds } } },
        {
          $group: {
            _id: '$announcementId',
            readCount: {
              $sum: { $cond: [{ $ifNull: ['$readAt', false] }, 1, 0] },
            },
            confirmedCount: {
              $sum: { $cond: [{ $ifNull: ['$popupConfirmedAt', false] }, 1, 0] },
            },
          },
        },
      ]);
      for (const item of aggregated) {
        statsMap.set(item._id, {
          readCount: item.readCount,
          confirmedCount: item.confirmedCount,
        });
      }
    }

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const stats = statsMap.get(id);
        return {
          ...row,
          _id: id,
          attachments: row.attachments || [],
          readCount: stats?.readCount ?? 0,
          confirmedCount: stats?.confirmedCount ?? 0,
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
      (detail.targetType === 'groups' &&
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
    const validatedGroupIds = this.assertTeamTargetScope(
      params.targetType || 'groups',
      params.targetGroupIds,
      managedGroupSet
    );
    return this.createAnnouncement(
      {
        ...params,
        targetType: 'groups',
        targetGroupIds: validatedGroupIds,
      },
      { managedGroupSet }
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
    const validatedGroupIds = this.assertTeamTargetScope(
      nextTargetType,
      nextGroupIds,
      managedGroupSet
    );
    return this.updateAnnouncement(
      {
        ...params,
        targetType: 'groups',
        targetGroupIds: validatedGroupIds,
      },
      { managedGroupSet }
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

  async getUserNotificationSummary() {
    const userId = this.ctx.tokenInfo.id;
    const now = new Date();
    const [groupIds, apiChangeUnread] = await Promise.all([
      this.getUserActiveGroupIds(userId),
      this.inboxNotificationService.getUserInboxUnreadCount(userId),
    ]);
    const visibleAnnouncements = await this.announcementModel
      .find(this.buildVisiblePublishedQuery(groupIds), {
        _id: 1,
        title: 1,
        summary: 1,
        level: 1,
        targetType: 1,
        targetGroupSnapshots: 1,
        showBanner: 1,
        bannerExpireAt: 1,
        forcePopup: 1,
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
        hasUrgent: false,
        activeBanners: [],
        pendingForcePopups: [],
      };
    }

    const ids = visibleAnnouncements.map(item => String(item._id));
    const readDocs = await this.announcementReadModel
      .find(
        { userId, announcementId: { $in: ids } },
        { announcementId: 1, readAt: 1, bannerDismissedAt: 1, popupConfirmedAt: 1 }
      )
      .lean();
    const readMap = new Map(readDocs.map(doc => [doc.announcementId, doc]));

    let announcementUnread = 0;
    let hasUrgent = false;
    const activeBanners: Record<string, unknown>[] = [];
    const pendingPopupIds: string[] = [];

    for (const item of visibleAnnouncements) {
      const id = String(item._id);
      const readState = readMap.get(id);
      const isRead = Boolean(readState?.readAt);
      const isPopupConfirmed = Boolean(readState?.popupConfirmedAt);
      const bannerDismissed = Boolean(readState?.bannerDismissedAt);

      if (!isRead) {
        announcementUnread += 1;
        if (item.level === 'urgent') {
          hasUrgent = true;
        }
      }

      if (item.forcePopup && !isPopupConfirmed) {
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
          forcePopup: Boolean(item.forcePopup),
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
        .find({ _id: { $in: pendingPopupIds }, isEnabled: true, status: 'published' })
        .lean();
      pendingForcePopups = popupDocs
        .map(doc => ({
          _id: String(doc._id),
          title: doc.title,
          summary: doc.summary,
          contentMd: doc.contentMd,
          attachments: doc.attachments || [],
          level: doc.level,
          targetType: doc.targetType,
          targetGroupSnapshots: doc.targetGroupSnapshots || [],
          showBanner: Boolean(doc.showBanner),
          forcePopup: Boolean(doc.forcePopup),
          publishedAt: doc.publishedAt,
          publisher: doc.publisher || doc.creator,
          isRead: Boolean(readMap.get(String(doc._id))?.readAt),
          isPopupConfirmed: false,
        }))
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
    const baseQuery = this.buildVisiblePublishedQuery(groupIds);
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

    const finalQuery =
      andConditions.length === 1 ? andConditions[0] : { $and: andConditions };

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.announcementModel.countDocuments(finalQuery),
      this.announcementModel
        .find(finalQuery, { contentMd: 0 })
        .sort({ publishedAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    const pageIds = rows.map(row => String(row._id));
    const readDocs = pageIds.length > 0
      ? await this.announcementReadModel
        .find(
          { userId, announcementId: { $in: pageIds } },
          { announcementId: 1, readAt: 1, popupConfirmedAt: 1 }
        )
        .lean()
      : [];
    const readMap = new Map(readDocs.map(doc => [doc.announcementId, doc]));

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const id = String(row._id);
        const state = readMap.get(id);
        return {
          _id: id,
          title: row.title,
          summary: row.summary,
          attachments: row.attachments || [],
          level: row.level,
          targetType: row.targetType,
          targetGroupSnapshots: row.targetGroupSnapshots || [],
          showBanner: Boolean(row.showBanner),
          forcePopup: Boolean(row.forcePopup),
          publishedAt: row.publishedAt,
          publisher: row.publisher || row.creator,
          isRead: Boolean(state?.readAt),
          readAt: state?.readAt || null,
          isPopupConfirmed: Boolean(state?.popupConfirmedAt),
          popupConfirmedAt: state?.popupConfirmedAt || null,
        };
      }),
    };
  }

  async getUserAnnouncementDetail(id: string) {
    const userId = this.ctx.tokenInfo.id;
    const announcement = await this.assertUserCanViewAnnouncement(id, userId);
    const readState = await this.announcementReadModel
      .findOne({ announcementId: id, userId })
      .lean();
    return {
      _id: String(announcement._id),
      title: announcement.title,
      summary: announcement.summary,
      contentMd: announcement.contentMd,
      attachments: announcement.attachments || [],
      level: announcement.level,
      targetType: announcement.targetType,
      targetGroupSnapshots: announcement.targetGroupSnapshots || [],
      showBanner: Boolean(announcement.showBanner),
      bannerExpireAt: announcement.bannerExpireAt || null,
      forcePopup: Boolean(announcement.forcePopup),
      publishedAt: announcement.publishedAt,
      publisher: announcement.publisher || announcement.creator,
      isRead: Boolean(readState?.readAt),
      readAt: readState?.readAt || null,
      isPopupConfirmed: Boolean(readState?.popupConfirmedAt),
      popupConfirmedAt: readState?.popupConfirmedAt || null,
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
        { $set: { readAt: now } },
        { upsert: true }
      );
    }
    return { readAt: existing?.readAt || now };
  }

  async markAllAnnouncementsRead() {
    const userId = this.ctx.tokenInfo.id;
    const groupIds = await this.getUserActiveGroupIds(userId);
    const visible = await this.announcementModel
      .find(this.buildVisiblePublishedQuery(groupIds), { _id: 1 })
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
          update: { $set: { readAt: now } },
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
      { $set: { bannerDismissedAt: now } },
      { upsert: true }
    );
    return { bannerDismissedAt: now };
  }

  async confirmForcePopup(id: string) {
    const userId = this.ctx.tokenInfo.id;
    await this.assertUserCanViewAnnouncement(id, userId);
    const now = new Date();
    const existing = await this.announcementReadModel
      .findOne({ announcementId: id, userId }, { readAt: 1, popupConfirmedAt: 1 })
      .lean();
    await this.announcementReadModel.updateOne(
      { announcementId: id, userId },
      {
        $set: {
          popupConfirmedAt: existing?.popupConfirmedAt || now,
          readAt: existing?.readAt || now,
        },
      },
      { upsert: true }
    );
    return {
      popupConfirmedAt: existing?.popupConfirmedAt || now,
      readAt: existing?.readAt || now,
    };
  }
}

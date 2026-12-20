import { Context, Inject, Logger, Provide } from '@midwayjs/core';
import { ILogger } from '@midwayjs/logger';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import {
  Announcement,
  AnnouncementGroupSnapshot,
  AnnouncementLevel,
  AnnouncementOperator,
  AnnouncementStatus,
  AnnouncementTargetType,
} from '../../entity/announcement/announcement.js';
import { AnnouncementRead } from '../../entity/announcement/announcement_read.js';
import { Group } from '../../entity/security/group.js';
import {
  AdminAnnouncementListDTO,
  AnnouncementPublishMode,
  CreateAnnouncementDTO,
  PublishAnnouncementDTO,
  UpdateAnnouncementDTO,
  UserAnnouncementListDTO,
} from '../../types/dto/announcement/announcement.dto.js';
import { LoginTokenInfo } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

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

  @InjectEntityModel(AnnouncementRead)
  announcementReadModel: ReturnModelType<typeof AnnouncementRead>;

  @InjectEntityModel(Group)
  groupModel: ReturnModelType<typeof Group>;

  @Inject()
  ctx: Context & { tokenInfo: LoginTokenInfo };

  @Logger()
  logger: ILogger;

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

  async createAnnouncement(params: CreateAnnouncementDTO) {
    const operator = this.getCurrentOperator();
    const targetType = params.targetType || 'all';
    const { targetGroupIds, targetGroupSnapshots } = await this.resolveTargetGroups(
      targetType,
      params.targetGroupIds
    );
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

  async updateAnnouncement(params: UpdateAnnouncementDTO) {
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
          readCount: stats?.readCount ?? 0,
          confirmedCount: stats?.confirmedCount ?? 0,
        };
      }),
    };
  }

  // ==================== 用户端通知与公告接收 ====================

  async getUserNotificationSummary() {
    const userId = this.ctx.tokenInfo.id;
    const now = new Date();
    const groupIds = await this.getUserActiveGroupIds(userId);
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
      })
      .sort({ publishedAt: -1 })
      .lean();

    if (visibleAnnouncements.length === 0) {
      return {
        totalUnread: 0,
        announcementUnread: 0,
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
      totalUnread: announcementUnread,
      announcementUnread,
      hasUrgent,
      activeBanners,
      pendingForcePopups,
    };
  }

  async getUserAnnouncements(params: UserAnnouncementListDTO) {
    const userId = this.ctx.tokenInfo.id;
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 20));
    const unreadOnly = Boolean(params.unreadOnly);

    const groupIds = await this.getUserActiveGroupIds(userId);
    const baseQuery = this.buildVisiblePublishedQuery(groupIds);

    if (unreadOnly) {
      const readDocs = await this.announcementReadModel
        .find(
          { userId, readAt: { $exists: true, $ne: null } },
          { announcementId: 1 }
        )
        .lean();
      const readIds = readDocs.map(doc => doc.announcementId);
      const unreadQuery: Record<string, unknown> = { ...baseQuery };
      if (readIds.length > 0) {
        unreadQuery._id = { $nin: readIds };
      }
      const skip = (pageNum - 1) * pageSize;
      const [total, rows] = await Promise.all([
        this.announcementModel.countDocuments(unreadQuery),
        this.announcementModel
          .find(unreadQuery, { contentMd: 0 })
          .sort({ publishedAt: -1 })
          .skip(skip)
          .limit(pageSize)
          .lean(),
      ]);
      const pageIds = rows.map(row => String(row._id));
      const states = pageIds.length > 0
        ? await this.announcementReadModel
            .find(
              { userId, announcementId: { $in: pageIds } },
              { announcementId: 1, readAt: 1, popupConfirmedAt: 1, bannerDismissedAt: 1 }
            )
            .lean()
        : [];
      const stateMap = new Map(states.map(item => [item.announcementId, item]));
      return {
        total,
        pageNum,
        pageSize,
        rows: rows.map(row => {
          const id = String(row._id);
          const state = stateMap.get(id);
          return {
            _id: id,
            title: row.title,
            summary: row.summary,
            level: row.level,
            targetType: row.targetType,
            targetGroupSnapshots: row.targetGroupSnapshots || [],
            showBanner: Boolean(row.showBanner),
            forcePopup: Boolean(row.forcePopup),
            publishedAt: row.publishedAt,
            publisher: row.publisher || row.creator,
            isRead: false,
            readAt: null,
            isPopupConfirmed: Boolean(state?.popupConfirmedAt),
            popupConfirmedAt: state?.popupConfirmedAt || null,
          };
        }),
      };
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.announcementModel.countDocuments(baseQuery),
      this.announcementModel
        .find(baseQuery, { contentMd: 0 })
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

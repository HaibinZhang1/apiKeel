import { Logger, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import type { ILogger } from '@midwayjs/logger';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import {
  ActiveGroupInfo,
  resolveProjectPermissionPure,
} from '../../controller/common/common.js';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeSource,
} from '../../entity/doc/doc_change_log.js';
import {
  InboxChangePreviewItem,
  UserInboxMessage,
} from '../../entity/notification/user_inbox_message.js';
import { Project } from '../../entity/project/project.js';
import { Group } from '../../entity/security/group.js';
import { ADMIN_ROLE_ID } from '../../entity/security/role.js';
import { User } from '../../entity/security/user.js';
import {
  ApiSubscription,
  SubscriptionNotifyLevel,
} from '../../entity/subscription/api_subscription.js';
import type { UserInboxListDto } from '../../types/dto/subscription/subscription.dto.js';
import { throwError } from '../../utils/utils.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;
const MAX_PREVIEW_ITEMS = 8;

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

const ACTION_LABEL: Record<DocChangeAction, string> = {
  added: '新增',
  updated: '更新',
  deleted: '删除',
  archived: '下线归档',
  restored: '恢复上线',
  renamed: '重命名',
};

const SOURCE_LABEL: Record<DocChangeSource, string> = {
  openapi_sync: 'OpenAPI 自动同步',
  manual: '手工维护',
  import: '文档导入',
};

const matchesNotifyLevel = (
  notifyLevel: SubscriptionNotifyLevel,
  impactLevel: DocChangeImpactLevel
): boolean => {
  if (notifyLevel === 'all') return true;
  if (notifyLevel === 'structural') {
    return impactLevel === 'structural' || impactLevel === 'breaking';
  }
  return impactLevel === 'breaking';
};

export interface DispatchChangeEventItem {
  changeLogId: string;
  docId: string;
  operationKey: string;
  action: DocChangeAction;
  impactLevel: DocChangeImpactLevel;
  hasBreakingChange: boolean;
  method: string;
  path: string;
  name: string;
  summary: string;
  ancestorFolderIds: string[];
  tagNames: string[];
}

export interface DispatchBatchChangesPayload {
  projectId: string;
  source: DocChangeSource;
  operator: string;
  operatorId?: string;
  syncLogId?: string;
  items: DispatchChangeEventItem[];
}

@Provide()
@Scope(ScopeEnum.Singleton)
export class InboxNotificationService {
  @InjectEntityModel(UserInboxMessage)
    inboxModel: ReturnModelType<typeof UserInboxMessage>;

  @InjectEntityModel(ApiSubscription)
    subscriptionModel: ReturnModelType<typeof ApiSubscription>;

  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;

  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;

  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;

  @Logger()
    logger: ILogger;

  /**
   * 异步容错分发批次变更站内信（按用户聚合，推送前实时复核模块访问权限）
   */
  public async dispatchBatchChanges(payload: DispatchBatchChangesPayload): Promise<number> {
    const { projectId, source, operator, operatorId = '', syncLogId = '', items } = payload;
    if (!projectId || !items || items.length === 0) {
      return 0;
    }

    try {
      const [project, subscriptions] = await Promise.all([
        this.projectModel
          .findOne(
            { _id: projectId, isEnabled: true },
            { projectName: 1, ownerGroupId: 1, isPublic: 1, users: 1, groups: 1 }
          )
          .lean(),
        this.subscriptionModel.find({ projectId }).lean(),
      ]);

      if (!project || subscriptions.length === 0) {
        return 0;
      }

      // 1. 按订阅规则匹配每个用户命中的变更列表（按 changeLogId 去重）
      const userMatchedMap = new Map<string, Map<string, DispatchChangeEventItem>>();
      const excludeSelfUserId = source === 'manual' && operatorId ? operatorId : '';

      for (const sub of subscriptions) {
        if (!sub.userId || (excludeSelfUserId && sub.userId === excludeSelfUserId)) {
          continue;
        }
        for (const item of items) {
          if (!matchesNotifyLevel(sub.notifyLevel || 'all', item.impactLevel)) {
            continue;
          }
          let matched = false;
          if (sub.targetType === 'project') {
            matched = true;
          } else if (sub.targetType === 'folder') {
            matched =
              item.ancestorFolderIds.includes(sub.targetId) ||
              (Boolean(sub.tagName) && item.tagNames.includes(sub.tagName));
          } else if (sub.targetType === 'doc') {
            matched =
              item.docId === sub.targetId ||
              (Boolean(sub.operationKey) && item.operationKey === sub.operationKey);
          }

          if (matched) {
            let bucket = userMatchedMap.get(sub.userId);
            if (!bucket) {
              bucket = new Map<string, DispatchChangeEventItem>();
              userMatchedMap.set(sub.userId, bucket);
            }
            bucket.set(item.changeLogId, item);
          }
        }
      }

      if (userMatchedMap.size === 0) {
        return 0;
      }

      // 2. 推送前批量加载用户和团队，实时复核模块只读及以上权限（防退权越权泄露）
      const candidateUserIds = Array.from(userMatchedMap.keys()).filter(id =>
        mongoose.isValidObjectId(id)
      );
      if (candidateUserIds.length === 0) {
        return 0;
      }

      const relatedGroupIds: string[] = [];
      if (project.ownerGroupId && mongoose.isValidObjectId(project.ownerGroupId)) {
        relatedGroupIds.push(project.ownerGroupId);
      }
      for (const g of project.groups || []) {
        if (g?.groupId && mongoose.isValidObjectId(g.groupId)) {
          relatedGroupIds.push(g.groupId);
        }
      }

      const now = new Date();
      const [activeUsers, activeGroups] = await Promise.all([
        this.userModel
          .find(
            { _id: { $in: candidateUserIds }, isEnabled: true },
            { _id: 1, roleIds: 1 }
          )
          .lean(),
        relatedGroupIds.length > 0
          ? this.groupModel
            .find(
              { _id: { $in: Array.from(new Set(relatedGroupIds)) }, isEnabled: true },
              { _id: 1, groupName: 1, members: 1 }
            )
            .lean()
          : Promise.resolve([]),
      ]);

      const activeGroupsMap = new Map<string, ActiveGroupInfo>();
      for (const group of activeGroups) {
        const id = group._id.toString();
        activeGroupsMap.set(id, {
          _id: id,
          groupName: group.groupName,
          members: (group.members || [])
            .filter(m => !m.expireAt || new Date(m.expireAt) > now)
            .map(m => ({
              userId: m.userId,
              userName: m.userName,
              permission: m.permission,
            })),
        });
      }

      const userRoleMap = new Map<string, 'admin' | 'user'>();
      for (const u of activeUsers) {
        const isAdmin = Array.isArray(u.roleIds) && u.roleIds.includes(ADMIN_ROLE_ID);
        userRoleMap.set(u._id.toString(), isAdmin ? 'admin' : 'user');
      }

      // 3. 为每个通过权限复核的订阅者生成 1 条聚合站内信
      const docsToInsert: Array<Partial<UserInboxMessage>> = [];
      const projectName = project.projectName || '未命名模块';

      for (const [userId, matchedMap] of userMatchedMap.entries()) {
        const userRole = userRoleMap.get(userId);
        if (!userRole) continue;

        const { permission } = resolveProjectPermissionPure(project, activeGroupsMap, {
          id: userId,
          role: userRole,
        });
        if (!permission) continue;

        const matchedItems = Array.from(matchedMap.values());
        // 破坏性变更优先展示
        matchedItems.sort((a, b) => Number(b.hasBreakingChange) - Number(a.hasBreakingChange));

        let added = 0;
        let updated = 0;
        let removed = 0;
        let restored = 0;
        let breaking = 0;

        for (const ch of matchedItems) {
          if (ch.hasBreakingChange) breaking += 1;
          if (ch.action === 'added') added += 1;
          else if (ch.action === 'deleted' || ch.action === 'archived') removed += 1;
          else if (ch.action === 'restored') restored += 1;
          else updated += 1;
        }

        const total = matchedItems.length;
        const first = matchedItems[0];
        let title = '';
        let summary = '';

        if (total === 1) {
          const actionText = ACTION_LABEL[first.action] || '更新';
          title = `[${projectName}] ${actionText}接口「${first.name || first.path}」`;
          summary = first.summary || `${first.method} ${first.path} 已${actionText}`;
        } else {
          const statParts: string[] = [];
          if (added > 0) statParts.push(`新增 ${added}`);
          if (updated > 0) statParts.push(`更新 ${updated}`);
          if (removed > 0) statParts.push(`删除/归档 ${removed}`);
          if (restored > 0) statParts.push(`恢复 ${restored}`);
          title = `[${projectName}] ${total} 个接口发生变更${breaking > 0 ? `（含 ${breaking} 处破坏性变更）` : ''}`;
          summary = `${SOURCE_LABEL[source]}：${statParts.join('，')}。涉及 ${matchedItems
            .slice(0, 3)
            .map(i => i.name || i.path)
            .join('、')}${total > 3 ? ` 等 ${total} 个接口` : ''}`;
        }

        const previewItems: InboxChangePreviewItem[] = matchedItems
          .slice(0, MAX_PREVIEW_ITEMS)
          .map(ch => ({
            docId: ch.docId,
            changeLogId: ch.changeLogId,
            action: ch.action,
            impactLevel: ch.impactLevel,
            hasBreakingChange: ch.hasBreakingChange,
            method: ch.method,
            path: ch.path,
            name: ch.name,
            summary: ch.summary,
          }));

        docsToInsert.push({
          userId,
          category: 'api_change',
          level: breaking > 0 ? 'important' : 'info',
          title: title.slice(0, 200),
          summary: summary.slice(0, 500),
          projectId,
          projectName,
          source,
          syncLogId,
          primaryDocId: total === 1 ? first.docId : '',
          primaryChangeLogId: total === 1 ? first.changeLogId : '',
          hasBreakingChange: breaking > 0,
          stats: {
            added,
            updated,
            removed,
            restored,
            breaking,
            total,
          },
          items: previewItems,
          operator: operator || 'system',
          isRead: false,
          readAt: null,
        });
      }

      if (docsToInsert.length === 0) {
        return 0;
      }

      await this.inboxModel.insertMany(docsToInsert, { ordered: false });
      return docsToInsert.length;
    } catch (error) {
      this.logger.error(
        `[InboxNotification] 分发接口变更站内信失败 (projectId=${projectId}): ${(error as Error).message}`
      );
      return 0;
    }
  }

  /**
   * 查询用户未读站内信计数（供 /api/notification/summary 合并）
   */
  public async getUserInboxUnreadCount(userId: string): Promise<number> {
    if (!userId) return 0;
    return this.inboxModel.countDocuments({ userId, isRead: false });
  }

  /**
   * 分页查询用户站内信列表
   */
  public async getUserInboxList(userId: string, params: UserInboxListDto) {
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(50, Math.max(1, Number(params.pageSize) || 20));
    const effectiveReadStatus = params.unreadOnly ? 'unread' : params.readStatus || 'all';

    const query: Record<string, unknown> = { userId };
    if (effectiveReadStatus === 'unread') {
      query.isRead = false;
    } else if (effectiveReadStatus === 'read') {
      query.isRead = true;
    }
    if (params.level) {
      query.level = params.level;
    }
    if (params.breakingOnly) {
      query.hasBreakingChange = true;
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      query.$or = [
        { title: regex },
        { summary: regex },
        { projectName: regex },
        { 'items.name': regex },
        { 'items.path': regex },
      ];
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.inboxModel.countDocuments(query),
      this.inboxModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => ({
        ...row,
        _id: String(row._id),
      })),
    };
  }

  /**
   * 标记单条站内信已读
   */
  public async markInboxRead(userId: string, id: string) {
    if (!id || !OBJECT_ID_REGEX.test(id)) {
      throwError(1003, '站内信ID格式不正确');
    }
    const existing = await this.inboxModel
      .findOne({ _id: id, userId }, { isRead: 1, readAt: 1 })
      .lean();
    if (!existing) {
      throwError(1003, '站内信不存在');
    }
    const now = new Date();
    if (!existing.isRead) {
      await this.inboxModel.updateOne(
        { _id: id, userId },
        { $set: { isRead: true, readAt: now } }
      );
    }
    return { readAt: existing.readAt || now };
  }

  /**
   * 标记全部站内信已读
   */
  public async markAllInboxRead(userId: string) {
    const now = new Date();
    const res = await this.inboxModel.updateMany(
      { userId, isRead: false },
      { $set: { isRead: true, readAt: now } }
    );
    return { markedCount: res.modifiedCount || 0 };
  }
}

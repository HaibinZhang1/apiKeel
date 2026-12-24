import { Inject, Provide } from '@midwayjs/core';
import type { Context } from '@midwayjs/koa';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import { CommonController } from '../../controller/common/common.js';
import { Doc } from '../../entity/doc/doc.js';
import { Project } from '../../entity/project/project.js';
import {
  ApiSubscription,
} from '../../entity/subscription/api_subscription.js';
import type {
  GetMySubscriptionsDto,
  GetProjectSubscriptionStatusDto,
  RemoveSubscriptionDto,
  ToggleSubscriptionDto,
  UpdateSubscriptionPreferenceDto,
} from '../../types/dto/subscription/subscription.dto.js';
import type { LoginTokenInfo } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

@Provide()
export class ApiSubscriptionService {
  @InjectEntityModel(ApiSubscription)
    subscriptionModel: ReturnModelType<typeof ApiSubscription>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;

  @Inject()
    commonControl: CommonController;

  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  /**
   * 批量获取当前用户在指定模块下的订阅状态（模块、目录、接口）
   */
  public async getProjectSubscriptionStatus(params: GetProjectSubscriptionStatusDto) {
    const { projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const userId = this.ctx.tokenInfo.id;

    const list = await this.subscriptionModel
      .find({ userId, projectId })
      .lean();

    const projectSub = list.find(item => item.targetType === 'project') || null;
    const folderSubs = list
      .filter(item => item.targetType === 'folder')
      .map(item => ({
        _id: String(item._id),
        targetId: item.targetId,
        tagName: item.tagName || '',
        notifyLevel: item.notifyLevel,
      }));
    const docSubs = list
      .filter(item => item.targetType === 'doc')
      .map(item => ({
        _id: String(item._id),
        targetId: item.targetId,
        operationKey: item.operationKey || '',
        notifyLevel: item.notifyLevel,
      }));

    return {
      projectId,
      projectSubscribed: Boolean(projectSub),
      projectNotifyLevel: projectSub?.notifyLevel || 'all',
      folderSubscriptions: folderSubs,
      docSubscriptions: docSubs,
    };
  }

  /**
   * 订阅或取消订阅（支持模块 / 目录 / 接口三级粒度）
   */
  public async toggleSubscription(params: ToggleSubscriptionDto) {
    const { projectId, targetType, subscribed, notifyLevel = 'all' } = params;
    const { projectInfo } = await this.commonControl.checkDocOperationPermissions(
      projectId,
      'readOnly'
    );
    const userId = this.ctx.tokenInfo.id;
    const userName = this.ctx.tokenInfo.loginName;
    const effectiveTargetId = targetType === 'project' ? projectId : params.targetId;

    if (!subscribed) {
      await this.subscriptionModel.deleteOne({
        userId,
        projectId,
        targetType,
        targetId: effectiveTargetId,
      });
      return {
        subscribed: false,
        projectId,
        targetType,
        targetId: effectiveTargetId,
      };
    }

    let targetNameSnapshot = projectInfo.projectName || '';
    let methodSnapshot = '';
    let pathSnapshot = '';
    let operationKey = '';
    let tagName = '';

    if (targetType === 'folder' || targetType === 'doc') {
      if (!OBJECT_ID_REGEX.test(effectiveTargetId)) {
        throwError(1003, '目标节点ID格式不正确');
      }
      const doc = await this.docModel
        .findOne(
          { _id: effectiveTargetId, projectId, isEnabled: true },
          {
            isFolder: 1,
            info: 1,
            'item.method': 1,
            'item.url.path': 1,
            'websocketItem.item.protocol': 1,
            'websocketItem.item.url.path': 1,
            syncMeta: 1,
          }
        )
        .lean();

      if (!doc) {
        throwError(1003, '订阅目标不存在或已被删除');
      }
      if (targetType === 'folder' && !doc.isFolder) {
        throwError(1003, '目标节点不是目录');
      }
      if (targetType === 'doc' && doc.isFolder) {
        throwError(1003, '目标节点不是接口文档');
      }

      targetNameSnapshot = doc.info?.name || '';
      if (targetType === 'folder') {
        tagName = doc.syncMeta?.managed ? (doc.syncMeta.tagName || targetNameSnapshot) : '';
      } else {
        if (doc.info?.type === 'websocket') {
          methodSnapshot = (doc.websocketItem?.item?.protocol || 'ws').toUpperCase();
          pathSnapshot = doc.websocketItem?.item?.url?.path || '';
        } else {
          methodSnapshot = (doc.item?.method || 'GET').toUpperCase();
          pathSnapshot = doc.item?.url?.path || '';
        }
        operationKey = doc.syncMeta?.operationKey || '';
      }
    }

    const updated = await this.subscriptionModel
      .findOneAndUpdate(
        {
          userId,
          projectId,
          targetType,
          targetId: effectiveTargetId,
        },
        {
          $set: {
            userName,
            projectNameSnapshot: projectInfo.projectName || '',
            targetNameSnapshot,
            methodSnapshot,
            pathSnapshot,
            operationKey,
            tagName,
            notifyLevel,
          },
        },
        { upsert: true, new: true }
      )
      .lean();

    return {
      subscribed: true,
      subscription: {
        ...updated,
        _id: String(updated._id),
      },
    };
  }

  /**
   * 修改订阅通知阈值（全部 / 结构变更 / 破坏性变更）
   */
  public async updateSubscriptionPreference(params: UpdateSubscriptionPreferenceDto) {
    const { projectId, targetType, notifyLevel } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const userId = this.ctx.tokenInfo.id;
    const effectiveTargetId = targetType === 'project' ? projectId : params.targetId;

    const updated = await this.subscriptionModel
      .findOneAndUpdate(
        {
          userId,
          projectId,
          targetType,
          targetId: effectiveTargetId,
        },
        { $set: { notifyLevel } },
        { new: true }
      )
      .lean();

    if (!updated) {
      throwError(1003, '未找到对应订阅记录');
    }
    return {
      ...updated,
      _id: String(updated._id),
    };
  }

  /**
   * 获取当前用户跨模块的全部订阅列表
   */
  public async getMySubscriptions(params: GetMySubscriptionsDto) {
    const userId = this.ctx.tokenInfo.id;
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));

    const query: Record<string, unknown> = { userId };
    if (params.projectId && params.projectId.trim()) {
      query.projectId = params.projectId.trim();
    }
    if (params.targetType) {
      query.targetType = params.targetType;
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      query.$or = [
        { projectNameSnapshot: regex },
        { targetNameSnapshot: regex },
        { pathSnapshot: regex },
      ];
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.subscriptionModel.countDocuments(query),
      this.subscriptionModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
    ]);

    // 实时回填最新模块名与节点状态（判断目标是否已删除）
    const projectIds = Array.from(
      new Set(rows.map(r => r.projectId).filter(id => mongoose.isValidObjectId(id)))
    );
    const docIds = Array.from(
      new Set(
        rows
          .filter(r => r.targetType !== 'project' && mongoose.isValidObjectId(r.targetId))
          .map(r => r.targetId)
      )
    );

    const [projects, docs] = await Promise.all([
      projectIds.length > 0
        ? this.projectModel
          .find({ _id: { $in: projectIds }, isEnabled: true }, { _id: 1, projectName: 1 })
          .lean()
        : Promise.resolve([]),
      docIds.length > 0
        ? this.docModel
          .find(
            { _id: { $in: docIds }, isEnabled: true },
            {
              _id: 1,
              'info.name': 1,
              'item.method': 1,
              'item.url.path': 1,
              'syncMeta.archived': 1,
            }
          )
          .lean()
        : Promise.resolve([]),
    ]);

    const projectMap = new Map(projects.map(p => [String(p._id), p.projectName]));
    const docMap = new Map(docs.map(d => [String(d._id), d]));

    return {
      total,
      pageNum,
      pageSize,
      rows: rows.map(row => {
        const liveProjectName = projectMap.get(row.projectId);
        const liveDoc = row.targetType !== 'project' ? docMap.get(row.targetId) : undefined;
        const targetMissing =
          !liveProjectName || (row.targetType !== 'project' && !liveDoc);

        return {
          ...row,
          _id: String(row._id),
          projectName: liveProjectName || row.projectNameSnapshot || '已删除模块',
          targetName:
            row.targetType === 'project'
              ? (liveProjectName || row.projectNameSnapshot || '已删除模块')
              : (liveDoc?.info?.name || row.targetNameSnapshot || '未命名'),
          method: liveDoc?.item?.method || row.methodSnapshot || '',
          path: liveDoc?.item?.url?.path || row.pathSnapshot || '',
          isArchived: Boolean(liveDoc?.syncMeta?.archived),
          targetMissing,
        };
      }),
    };
  }

  /**
   * 按订阅ID删除订阅
   */
  public async removeSubscription(params: RemoveSubscriptionDto) {
    if (!OBJECT_ID_REGEX.test(params._id)) {
      throwError(1003, '订阅ID格式不正确');
    }
    const userId = this.ctx.tokenInfo.id;
    await this.subscriptionModel.deleteOne({ _id: params._id, userId });
    return { removed: true };
  }
}

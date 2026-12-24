import { Inject, Logger, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import type { ILogger } from '@midwayjs/logger';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { Doc } from '../../entity/doc/doc.js';
import {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeLog,
  DocChangeSource,
  DocFieldChangeItem,
} from '../../entity/doc/doc_change_log.js';
import type {
  GetDocChangeLogDetailDto,
  GetDocChangeLogListDto,
} from '../../types/dto/doc/doc.change_log.dto.js';
import { throwError } from '../../utils/utils.js';
import {
  DispatchChangeEventItem,
  InboxNotificationService,
} from '../notification/inbox_notification.service.js';

const OBJECT_ID_REGEX = /^[a-f\d]{24}$/i;

const escapeRegExp = (value: string): string => {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
};

export interface CreateChangeLogEntry {
  docId: string;
  operationKey?: string;
  docType?: string;
  action: DocChangeAction;
  impactLevel: DocChangeImpactLevel;
  hasBreakingChange: boolean;
  method?: string;
  path?: string;
  name?: string;
  tagName?: string;
  folderId?: string;
  folderName?: string;
  isManaged?: boolean;
  summary: string;
  fieldChangeCount: number;
  fieldChangesTruncated: boolean;
  fieldChanges: DocFieldChangeItem[];
  ancestorFolderIds?: string[];
  extraTagNames?: string[];
}

export interface RecordBatchChangeLogsOptions {
  projectId: string;
  source: DocChangeSource;
  operator: string;
  operatorId?: string;
  syncLogId?: string;
  entries: CreateChangeLogEntry[];
}

@Provide()
@Scope(ScopeEnum.Singleton)
export class DocChangeLogService {
  @InjectEntityModel(DocChangeLog)
    changeLogModel: ReturnModelType<typeof DocChangeLog>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @Inject()
    inboxNotificationService: InboxNotificationService;

  @Logger()
    logger: ILogger;

  /**
   * 加载某项目下所有目录映射，用于计算接口的直属目录名与祖先目录 ID 链
   */
  public async loadFolderLookup(projectId: string): Promise<{
    resolveFolderInfo: (pid?: string) => {
      folderId: string;
      folderName: string;
      ancestorFolderIds: string[];
    };
  }> {
    const folders = await this.docModel
      .find(
        { projectId, isFolder: true },
        { _id: 1, pid: 1, 'info.name': 1 }
      )
      .lean();
    const map = new Map(
      folders.map(f => [
        String(f._id),
        { pid: f.pid || '', name: f.info?.name || '' },
      ])
    );

    const resolveFolderInfo = (pid?: string) => {
      const folderId = pid || '';
      if (!folderId) {
        return { folderId: '', folderName: '', ancestorFolderIds: [] };
      }
      const direct = map.get(folderId);
      const ancestorFolderIds: string[] = [];
      const visited = new Set<string>();
      let cur = folderId;
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        ancestorFolderIds.push(cur);
        const node = map.get(cur);
        cur = node?.pid || '';
      }
      return {
        folderId,
        folderName: direct?.name || '',
        ancestorFolderIds,
      };
    };

    return { resolveFolderInfo };
  }

  /**
   * 批量写入变更历史并异步分发站内信（内部完整容错，不阻断主业务写入）
   */
  public async recordBatchAndNotify(
    options: RecordBatchChangeLogsOptions
  ): Promise<Array<{ _id: string; docId: string }>> {
    const {
      projectId,
      source,
      operator,
      operatorId = '',
      syncLogId = '',
      entries,
    } = options;
    if (!projectId || !entries || entries.length === 0) {
      return [];
    }

    try {
      const docsToCreate = entries.map(entry => ({
        projectId,
        docId: entry.docId,
        operationKey: entry.operationKey || '',
        docType: entry.docType || 'http',
        source,
        syncLogId,
        action: entry.action,
        impactLevel: entry.impactLevel,
        hasBreakingChange: entry.hasBreakingChange,
        method: entry.method || '',
        path: entry.path || '',
        name: entry.name || '',
        tagName: entry.tagName || '',
        folderId: entry.folderId || '',
        folderName: entry.folderName || '',
        isManaged: Boolean(entry.isManaged),
        summary: entry.summary || '',
        fieldChangeCount: entry.fieldChangeCount || entry.fieldChanges.length,
        fieldChangesTruncated: Boolean(entry.fieldChangesTruncated),
        fieldChanges: entry.fieldChanges || [],
        operator: operator || 'system',
        operatorId,
      }));

      const inserted = await this.changeLogModel.insertMany(docsToCreate);
      const savedRefs: Array<{ _id: string; docId: string }> = [];
      const dispatchItems: DispatchChangeEventItem[] = [];

      inserted.forEach((doc, idx) => {
        const entry = entries[idx];
        const id = String(doc._id);
        savedRefs.push({ _id: id, docId: entry.docId });

        const tagNames = Array.from(
          new Set([entry.tagName || '', ...(entry.extraTagNames || [])].filter(Boolean))
        );
        const ancestorFolderIds = Array.from(
          new Set(
            [entry.folderId || '', ...(entry.ancestorFolderIds || [])].filter(Boolean)
          )
        );

        dispatchItems.push({
          changeLogId: id,
          docId: entry.docId,
          operationKey: entry.operationKey || '',
          action: entry.action,
          impactLevel: entry.impactLevel,
          hasBreakingChange: entry.hasBreakingChange,
          method: entry.method || '',
          path: entry.path || '',
          name: entry.name || '',
          summary: entry.summary || '',
          ancestorFolderIds,
          tagNames,
        });
      });

      // 非阻塞异步触发站内信聚合分发
      void this.inboxNotificationService.dispatchBatchChanges({
        projectId,
        source,
        operator: operator || 'system',
        operatorId,
        syncLogId,
        items: dispatchItems,
      });

      return savedRefs;
    } catch (error) {
      this.logger.error(
        `[DocChangeLog] 写入接口变更历史失败 (projectId=${projectId}): ${(error as Error).message}`
      );
      return [];
    }
  }

  /**
   * 分页查询模块或单接口变更历史
   */
  public async getChangeLogList(params: GetDocChangeLogListDto) {
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));
    const query: Record<string, unknown> = {
      projectId: params.projectId,
    };

    if (params.docId && params.docId.trim()) {
      query.docId = params.docId.trim();
    }
    if (params.syncLogId && params.syncLogId.trim()) {
      query.syncLogId = params.syncLogId.trim();
    }
    if (params.source) {
      query.source = params.source;
    }
    if (params.action) {
      query.action = params.action;
    }
    if (params.impactLevel) {
      query.impactLevel = params.impactLevel;
    }
    if (params.breakingOnly) {
      query.hasBreakingChange = true;
    }
    if (params.startTime || params.endTime) {
      const createdAt: Record<string, Date> = {};
      if (params.startTime) createdAt.$gte = new Date(params.startTime);
      if (params.endTime) createdAt.$lte = new Date(params.endTime);
      query.createdAt = createdAt;
    }
    if (params.keyword && params.keyword.trim()) {
      const regex = new RegExp(escapeRegExp(params.keyword.trim()), 'i');
      query.$or = [
        { name: regex },
        { path: regex },
        { summary: regex },
        { operator: regex },
        { 'fieldChanges.fieldPath': regex },
      ];
    }

    const skip = (pageNum - 1) * pageSize;
    const [total, rows] = await Promise.all([
      this.changeLogModel.countDocuments(query),
      this.changeLogModel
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
   * 查询单条变更记录详情
   */
  public async getChangeLogDetail(params: GetDocChangeLogDetailDto) {
    if (!OBJECT_ID_REGEX.test(params._id)) {
      throwError(1003, '变更记录ID格式不正确');
    }
    const row = await this.changeLogModel
      .findOne({ _id: params._id, projectId: params.projectId })
      .lean();
    if (!row) {
      throwError(1003, '变更记录不存在或已过期');
    }
    return {
      ...row,
      _id: String(row._id),
    };
  }
}

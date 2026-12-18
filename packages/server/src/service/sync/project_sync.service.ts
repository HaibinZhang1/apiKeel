import { Provide, Scope, ScopeEnum, Logger } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { ILogger } from '@midwayjs/logger';
import { Types } from 'mongoose';
import { Cron } from 'croner';
import JSON5 from 'json5';
import { nanoid } from 'nanoid';
import { Doc } from '../../entity/doc/doc.js';
import { Project } from '../../entity/project/project.js';
import { ProjectEnvironment } from '../../entity/project/project_environment.js';
import { ProjectSyncConfig, EnvelopeConfig, SyncHeaderItem } from '../../entity/project/project_sync_config.js';
import { ProjectSyncLog, SyncChangeItem } from '../../entity/project/project_sync_log.js';
import { SaveSyncConfigDto, TestSyncConnectionDto } from '../../types/dto/project/project.sync.dto.js';
import { validateTargetUrl } from '../../utils/url_security.js';
import { throwError } from '../../utils/utils.js';
import {
  fetchAndValidateOpenApi,
  mergeRawJsonWithExistingValues,
  normalizePathPrefixes,
  parseOpenApi31Document,
  ParsedOperation,
  ParsedParamItem,
  ParsedResponseItem,
  resolveEffectiveBaseUrl,
} from './openapi31_parser.js';

const SYNC_LOCK_LEASE_MS = 5 * 60 * 1000; // 5 分钟租约锁
const MIN_CRON_INTERVAL_MS = 5 * 60 * 1000; // Cron 最小间隔 ≥ 5 分钟
const MAX_LOG_CHANGES = 500;
const MASKED_HEADER_VALUE = '******';

const MAX_DOC_NAME_LENGTH = 100;
const clampDocName = (name: string): string => {
  const trimmed = (name || '').trim() || '未命名接口';
  return trimmed.length > MAX_DOC_NAME_LENGTH ? trimmed.slice(0, MAX_DOC_NAME_LENGTH) : trimmed;
};

export const DEFAULT_ENVELOPE_CONFIG: EnvelopeConfig = {
  enabled: false,
  bodyField: 'bizBody',
  commonHeaderTemplate: '{}',
  bizHeaderTemplate: '{}',
  onlyMethods: ['POST'],
  autoDetectWrapped: true,
};

// 严格校验标准 5 位 Cron 且相邻触发间隔 ≥ 5 分钟
export const validateCronExpression = (
  cronExpression: string,
  timezone = 'Asia/Shanghai'
): { valid: boolean; error?: string; nextRunAt?: Date } => {
  const trimmed = (cronExpression || '').trim();
  if (!trimmed) {
    return { valid: false, error: 'Cron 表达式不能为空' };
  }
  const fields = trimmed.split(/\s+/);
  if (fields.length !== 5) {
    return { valid: false, error: '仅支持标准 5 位 Cron 表达式（分 时 日 月 周），例如 */30 * * * *' };
  }
  try {
    const job = new Cron(trimmed, { timezone: timezone || 'Asia/Shanghai', paused: true });
    const runs = job.nextRuns(6);
    job.stop();
    if (!runs || runs.length < 2) {
      return { valid: false, error: 'Cron 表达式无法计算出有效的周期触发时间' };
    }
    for (let i = 0; i < runs.length - 1; i++) {
      const gap = runs[i + 1].getTime() - runs[i].getTime();
      if (gap < MIN_CRON_INTERVAL_MS) {
        return { valid: false, error: '定时同步最小执行间隔不得小于 5 分钟（如 */5 * * * * 或 */30 * * * *）' };
      }
    }
    return { valid: true, nextRunAt: runs[0] };
  } catch (error) {
    return { valid: false, error: `Cron 表达式语法无效: ${(error as Error).message}` };
  }
};

// 校验三层报文加壳 JSON5 模板
const validateEnvelopeTemplate = (templateStr: string, label: string): void => {
  const trimmed = (templateStr || '').trim();
  if (!trimmed) return;
  try {
    const parsed = JSON5.parse(trimmed);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throwError(1001, `${label} 必须是 JSON 对象格式`);
    }
  } catch (error) {
    if ((error as { isCustomError?: boolean })?.isCustomError) throw error;
    throwError(1001, `${label} JSON5 语法无效: ${(error as Error).message}`);
  }
};

// 合并参数数组（query / path / header）：保留人工填写的 value 与手工追加的项
const mergeParamList = (
  existingList: Array<{ _id?: string; key: string; value: string; type?: string; description?: string; required?: boolean; select?: boolean }> | undefined,
  incomingList: ParsedParamItem[]
): ParsedParamItem[] => {
  const existingMap = new Map<string, (typeof existingList)[number]>();
  const existing = Array.isArray(existingList) ? existingList : [];
  for (const item of existing) {
    if (item?.key) {
      existingMap.set(item.key, item);
    }
  }
  const incomingKeys = new Set<string>();
  const merged: ParsedParamItem[] = incomingList.map(inc => {
    incomingKeys.add(inc.key);
    const old = existingMap.get(inc.key);
    if (!old) return inc;
    return {
      ...inc,
      _id: old._id || inc._id,
      value: old.value !== undefined && old.value !== '' ? old.value : inc.value,
      select: old.select !== undefined ? old.select : true,
    };
  });
  // 保留人工手工新增的非 OpenAPI 参数（例如手工 Header）
  for (const old of existing) {
    if (old?.key && !incomingKeys.has(old.key)) {
      merged.push({
        _id: old._id || nanoid(),
        key: old.key,
        type: (old.type as ParsedParamItem['type']) || 'string',
        description: old.description || '',
        value: old.value || '',
        required: Boolean(old.required),
        select: old.select !== undefined ? old.select : true,
      });
    }
  }
  return merged;
};

// 合并响应示例：OpenAPI 声明的状态码以代码为准更新，保留人工额外新增的响应项
const mergeResponseList = (
  existingList: Array<{ _id?: string; title?: string; statusCode: number; value?: { dataType?: string; strJson?: string; text?: string; file?: { url?: string; raw?: string } } }> | undefined,
  incomingList: ParsedResponseItem[]
): ParsedResponseItem[] => {
  const existing = Array.isArray(existingList) ? existingList : [];
  const incomingCodes = new Set(incomingList.map(item => item.statusCode));
  const merged = incomingList.map(inc => {
    const matched = existing.find(old => old.statusCode === inc.statusCode);
    return {
      ...inc,
      _id: matched?._id || inc._id,
    };
  });
  for (const old of existing) {
    if (!incomingCodes.has(old.statusCode)) {
      merged.push({
        _id: old._id || nanoid(),
        title: old.title || `HTTP ${old.statusCode}`,
        statusCode: old.statusCode,
        value: {
          dataType: old.value?.dataType || 'application/json',
          strJson: old.value?.strJson || '',
          text: old.value?.text || '',
          file: {
            url: old.value?.file?.url || '',
            raw: old.value?.file?.raw || '',
          },
        },
      });
    }
  }
  return merged;
};

@Provide()
@Scope(ScopeEnum.Singleton)
export class ProjectSyncService {
  @InjectEntityModel(ProjectSyncConfig)
    syncConfigModel: ReturnModelType<typeof ProjectSyncConfig>;

  @InjectEntityModel(ProjectSyncLog)
    syncLogModel: ReturnModelType<typeof ProjectSyncLog>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;

  @InjectEntityModel(ProjectEnvironment)
    projectEnvironmentModel: ReturnModelType<typeof ProjectEnvironment>;

  @Logger()
    logger: ILogger;

  // 获取项目加壳配置与同步状态摘要（供 project_full_info 聚合下发）
  async getProjectWorkbenchSyncSummary(projectId: string) {
    const cfg = await this.syncConfigModel.findOne({ projectId }).lean();
    if (!cfg) {
      return {
        envelopeConfig: { ...DEFAULT_ENVELOPE_CONFIG },
        syncStatus: {
          enabled: false,
          lastSyncStatus: 'idle' as const,
          lastSyncAt: null as Date | null,
          lastErrorMessage: '',
          consecutiveFailures: 0,
        },
      };
    }
    return {
      envelopeConfig: {
        ...DEFAULT_ENVELOPE_CONFIG,
        ...(cfg.envelopeConfig || {}),
      },
      syncStatus: {
        enabled: Boolean(cfg.enabled),
        lastSyncStatus: cfg.lastSyncStatus || 'idle',
        lastSyncAt: cfg.lastSyncAt || null,
        lastErrorMessage: cfg.lastErrorMessage || '',
        consecutiveFailures: cfg.consecutiveFailures || 0,
      },
    };
  }

  // 获取项目同步配置（非 admin 角色脱敏隐藏自定义 Header 值）
  async getConfig(projectId: string, permission: 'admin' | 'readAndWrite' | 'readOnly') {
    const cfg = await this.syncConfigModel.findOne({ projectId }).lean();
    const canEditConfig = permission === 'admin';
    const canTriggerSync = permission === 'admin' || permission === 'readAndWrite';
    const headersMasked = !canEditConfig;

    const rawHeaders: SyncHeaderItem[] = cfg?.headers || [];
    const safeHeaders = headersMasked
      ? rawHeaders.map(item => ({
        key: item.key,
        value: item.value ? MASKED_HEADER_VALUE : '',
        enabled: item.enabled !== false,
      }))
      : rawHeaders.map(item => ({
        key: item.key,
        value: item.value || '',
        enabled: item.enabled !== false,
      }));

    let nextRunAt: string | null = null;
    if (cfg?.enabled && cfg.cronExpression) {
      const cronCheck = validateCronExpression(cfg.cronExpression, cfg.timezone || 'Asia/Shanghai');
      if (cronCheck.valid && cronCheck.nextRunAt) {
        nextRunAt = cronCheck.nextRunAt.toISOString();
      }
    }

    return {
      projectId,
      enabled: cfg?.enabled ?? false,
      sourceUrl: cfg?.sourceUrl ?? '',
      baseUrlOverride: cfg?.baseUrlOverride ?? '',
      cronExpression: cfg?.cronExpression || '*/30 * * * *',
      timezone: cfg?.timezone || 'Asia/Shanghai',
      timeoutMs: cfg?.timeoutMs || 15000,
      headers: safeHeaders,
      headersMasked,
      excludePathPrefixes: cfg?.excludePathPrefixes || [],
      defaultFolderName: cfg?.defaultFolderName || '未分组',
      archiveFolderName: cfg?.archiveFolderName || '已下线/待清理',
      archiveFolderId: cfg?.archiveFolderId || '',
      boundEnvironmentId: cfg?.boundEnvironmentId || '',
      lastDocHash: cfg?.lastDocHash || '',
      lastSyncStatus: cfg?.lastSyncStatus || 'idle',
      lastSyncAt: cfg?.lastSyncAt || null,
      lastSuccessAt: cfg?.lastSuccessAt || null,
      lastErrorMessage: cfg?.lastErrorMessage || '',
      consecutiveFailures: cfg?.consecutiveFailures || 0,
      nextRunAt,
      canEditConfig,
      canTriggerSync,
      envelopeConfig: {
        ...DEFAULT_ENVELOPE_CONFIG,
        ...(cfg?.envelopeConfig || {}),
      },
    };
  }

  // 保存同步与加壳配置（仅项目 admin 可调用）
  async saveConfig(params: SaveSyncConfigDto, operator: string) {
    const {
      projectId,
      enabled,
      sourceUrl = '',
      baseUrlOverride = '',
      cronExpression = '*/30 * * * *',
      timezone = 'Asia/Shanghai',
      timeoutMs = 15000,
      headers = [],
      excludePathPrefixes = [],
      defaultFolderName = '未分组',
      archiveFolderName = '已下线/待清理',
      envelopeConfig,
    } = params;

    const trimmedSourceUrl = sourceUrl.trim();
    const trimmedBaseUrlOverride = baseUrlOverride.trim();

    if (enabled && !trimmedSourceUrl) {
      throwError(1001, '开启定时同步前请先填写 OpenAPI 文档地址');
    }
    if (trimmedSourceUrl) {
      const urlCheck = validateTargetUrl(trimmedSourceUrl);
      if (!urlCheck.valid) {
        throwError(1001, urlCheck.error || 'OpenAPI 文档地址不合法');
      }
    }
    if (trimmedBaseUrlOverride) {
      const baseCheck = validateTargetUrl(trimmedBaseUrlOverride);
      if (!baseCheck.valid) {
        throwError(1001, `BaseURL 覆盖地址不合法: ${baseCheck.error}`);
      }
    }

    const cronCheck = validateCronExpression(cronExpression, timezone);
    if (!cronCheck.valid) {
      throwError(1001, cronCheck.error || 'Cron 表达式不合法');
    }

    const normalizedEnvelope: EnvelopeConfig = {
      enabled: Boolean(envelopeConfig?.enabled),
      bodyField: (envelopeConfig?.bodyField || 'bizBody').trim() || 'bizBody',
      commonHeaderTemplate: envelopeConfig?.commonHeaderTemplate ?? '{}',
      bizHeaderTemplate: envelopeConfig?.bizHeaderTemplate ?? '{}',
      onlyMethods: Array.isArray(envelopeConfig?.onlyMethods) && envelopeConfig.onlyMethods.length > 0
        ? Array.from(new Set(envelopeConfig.onlyMethods.map(m => m.trim().toUpperCase()).filter(Boolean)))
        : ['POST'],
      autoDetectWrapped: envelopeConfig?.autoDetectWrapped !== false,
    };

    validateEnvelopeTemplate(normalizedEnvelope.commonHeaderTemplate, 'commonHeader 模板');
    validateEnvelopeTemplate(normalizedEnvelope.bizHeaderTemplate, 'bizHeader 模板');

    const cleanedHeaders = (headers || [])
      .map(h => ({
        key: (h.key || '').trim(),
        value: h.value ?? '',
        enabled: h.enabled !== false,
      }))
      .filter(h => h.key.length > 0);
    const normalizedPrefixes = normalizePathPrefixes(excludePathPrefixes);

    const existing = await this.syncConfigModel.findOne({ projectId }).lean();
    let boundEnvironmentId = existing?.boundEnvironmentId || '';

    // 若配置了有效源地址，立即同步更新绑定的默认项目环境 BaseURL（不等待下次定时同步）
    if (trimmedSourceUrl) {
      const effectiveBaseUrl = resolveEffectiveBaseUrl(trimmedSourceUrl, trimmedBaseUrlOverride);
      boundEnvironmentId = await this.ensureBoundEnvironment(
        projectId,
        boundEnvironmentId,
        effectiveBaseUrl,
        operator,
        false // 保存配置仅更新已存在的绑定环境，首次创建放在同步时或显式需要时
      );
    }

    await this.syncConfigModel.findOneAndUpdate(
      { projectId },
      {
        $set: {
          projectId,
          enabled: Boolean(enabled),
          sourceUrl: trimmedSourceUrl,
          baseUrlOverride: trimmedBaseUrlOverride,
          cronExpression: cronExpression.trim(),
          timezone: timezone.trim() || 'Asia/Shanghai',
          timeoutMs,
          headers: cleanedHeaders,
          excludePathPrefixes: normalizedPrefixes,
          defaultFolderName: defaultFolderName.trim() || '未分组',
          archiveFolderName: archiveFolderName.trim() || '已下线/待清理',
          boundEnvironmentId,
          envelopeConfig: normalizedEnvelope,
        },
      },
      { upsert: true, new: true }
    );

    return this.getConfig(projectId, 'admin');
  }

  // 测试连接（readAndWrite 以上可用；非 admin 强制复用数据库已保存配置与 Headers）
  async testConnection(
    params: TestSyncConnectionDto,
    permission: 'admin' | 'readAndWrite'
  ) {
    const saved = await this.syncConfigModel.findOne({ projectId: params.projectId }).lean();
    const useSaved = permission !== 'admin' || params.useSavedConfig === true;

    const sourceUrl = (useSaved ? saved?.sourceUrl : (params.sourceUrl ?? saved?.sourceUrl)) || '';
    const baseUrlOverride = (useSaved ? saved?.baseUrlOverride : (params.baseUrlOverride ?? saved?.baseUrlOverride)) || '';
    const timeoutMs = (useSaved ? saved?.timeoutMs : (params.timeoutMs ?? saved?.timeoutMs)) || 15000;
    const headers = useSaved ? (saved?.headers || []) : (params.headers ?? saved?.headers ?? []);
    const excludePathPrefixes = useSaved
      ? (saved?.excludePathPrefixes || [])
      : (params.excludePathPrefixes ?? saved?.excludePathPrefixes ?? []);
    const defaultFolderName = (useSaved
      ? saved?.defaultFolderName
      : (params.defaultFolderName ?? saved?.defaultFolderName)) || '未分组';

    if (!sourceUrl.trim()) {
      throwError(1001, '尚未配置 OpenAPI 文档地址，请先联系项目管理员保存配置');
    }

    const startTime = Date.now();
    try {
      const rawDoc = await fetchAndValidateOpenApi({ sourceUrl, headers, timeoutMs });
      const effectiveBaseUrl = resolveEffectiveBaseUrl(sourceUrl, baseUrlOverride);
      const parsed = parseOpenApi31Document(rawDoc, {
        effectiveBaseUrl,
        excludePathPrefixes,
        defaultFolderName,
      });
      return {
        ok: true,
        durationMs: Date.now() - startTime,
        openApiVersion: parsed.openApiVersion,
        title: parsed.title,
        effectiveBaseUrl,
        totalOperations: parsed.totalOperations,
        filteredOperations: parsed.filteredOperations,
        activeOperations: parsed.operations.length,
        tags: parsed.tags,
      };
    } catch (error) {
      return {
        ok: false,
        durationMs: Date.now() - startTime,
        errorMessage: (error as Error).message,
      };
    }
  }

  // 确保项目默认同步环境存在并更新其 baseUrl
  private async ensureBoundEnvironment(
    projectId: string,
    currentEnvId: string,
    effectiveBaseUrl: string,
    operator: string,
    createIfMissing: boolean
  ): Promise<string> {
    if (currentEnvId && Types.ObjectId.isValid(currentEnvId)) {
      const updated = await this.projectEnvironmentModel.findOneAndUpdate(
        { _id: currentEnvId, projectId, isEnabled: true },
        { $set: { baseUrl: effectiveBaseUrl } },
        { new: true }
      ).lean();
      if (updated) {
        return updated._id.toString();
      }
    }

    if (!createIfMissing) {
      return '';
    }

    // 查找是否已有同名默认环境或复用首个环境前新建 order=0 的共享测试环境
    const existingSyncEnv = await this.projectEnvironmentModel.findOne({
      projectId,
      name: '默认测试环境',
      isEnabled: true,
    }).lean();
    if (existingSyncEnv) {
      await this.projectEnvironmentModel.updateOne(
        { _id: existingSyncEnv._id },
        { $set: { baseUrl: effectiveBaseUrl } }
      );
      return existingSyncEnv._id.toString();
    }

    const created = await this.projectEnvironmentModel.create({
      projectId,
      name: '默认测试环境',
      baseUrl: effectiveBaseUrl,
      description: '由 OpenAPI 自动同步维护的默认服务地址',
      order: 0,
      visibilityMode: 'shared',
      creator: operator || 'system',
      isEnabled: true,
    });
    return created._id.toString();
  }

  // 获取所有启用定时同步的项目配置（供调度器启动加载）
  async listEnabledConfigs() {
    return this.syncConfigModel.find({
      enabled: true,
      sourceUrl: { $ne: '' },
    }).lean();
  }

  // 获取单个项目配置原始记录（供调度器热更新）
  async findConfigByProjectId(projectId: string) {
    return this.syncConfigModel.findOne({ projectId }).lean();
  }

  // 分页查询同步历史日志
  async getSyncLogs(projectId: string, pageNum = 1, pageSize = 20) {
    const skip = (pageNum - 1) * pageSize;
    const [rows, total] = await Promise.all([
      this.syncLogModel
        .find({ projectId })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(pageSize)
        .lean(),
      this.syncLogModel.countDocuments({ projectId }),
    ]);
    return { rows, total, pageNum, pageSize };
  }

  // 核心执行同步：原子锁 + 拉取校验 + 哈希去重 + BaseURL 改写 + 增量合并与归档
  async executeSyncForProject(
    projectId: string,
    options: {
      triggerType: 'manual' | 'cron';
      operator: string;
      force?: boolean;
    }
  ) {
    const startTime = Date.now();
    const now = new Date();
    const lockOwner = `${options.triggerType}:${options.operator}:${nanoid(6)}`;
    const lockUntil = new Date(now.getTime() + SYNC_LOCK_LEASE_MS);

    // 1. 抢占原子并发租约锁
    const lockedConfig = await this.syncConfigModel.findOneAndUpdate(
      {
        projectId,
        $or: [
          { runningLockUntil: { $exists: false } },
          { runningLockUntil: null },
          { runningLockUntil: { $lt: now } },
        ],
      },
      {
        $set: {
          runningLockUntil: lockUntil,
          runningOwner: lockOwner,
        },
      },
      { new: true }
    ).lean();

    if (!lockedConfig) {
      const exists = await this.syncConfigModel.exists({ projectId });
      if (!exists) {
        if (options.triggerType === 'manual') {
          throwError(1001, '当前项目尚未保存同步配置，请先配置 OpenAPI 地址');
        }
        return null;
      }
      if (options.triggerType === 'manual') {
        throwError(1001, '当前项目正在执行同步，请稍后再试');
      }
      this.logger.info(`[OpenApiSync] 项目 ${projectId} 已有同步任务运行中，本次定时跳过`);
      return null;
    }

    if (!lockedConfig.sourceUrl || !lockedConfig.sourceUrl.trim()) {
      await this.releaseLock(projectId, lockOwner);
      if (options.triggerType === 'manual') {
        throwError(1001, '当前项目尚未配置 OpenAPI 地址');
      }
      return null;
    }

    try {
      // 2. 校验项目仍然存在且启用
      const project = await this.projectModel.findOne({ _id: projectId, isEnabled: true }, { _id: 1 }).lean();
      if (!project) {
        throw new Error('项目不存在或已被删除');
      }

      // 3. 拉取并执行 SSRF + 假 200 校验 + OpenAPI 3.1.0 解析
      const rawDoc = await fetchAndValidateOpenApi({
        sourceUrl: lockedConfig.sourceUrl,
        headers: lockedConfig.headers,
        timeoutMs: lockedConfig.timeoutMs,
      });

      const effectiveBaseUrl = resolveEffectiveBaseUrl(lockedConfig.sourceUrl, lockedConfig.baseUrlOverride);
      const parsed = parseOpenApi31Document(rawDoc, {
        effectiveBaseUrl,
        excludePathPrefixes: lockedConfig.excludePathPrefixes,
        defaultFolderName: lockedConfig.defaultFolderName,
      });

      // 4. 文档级哈希去重（无变化时零写 Doc 库）
      if (!options.force && lockedConfig.lastDocHash && lockedConfig.lastDocHash === parsed.docHash) {
        const durationMs = Date.now() - startTime;
        const log = await this.syncLogModel.create({
          projectId,
          triggerType: options.triggerType,
          operator: options.operator,
          status: 'skipped',
          durationMs,
          docHash: parsed.docHash,
          totalOperations: parsed.totalOperations,
          filteredOperations: parsed.filteredOperations,
          unchangedCount: parsed.operations.length,
          changesTruncated: false,
          changes: [],
        });
        await this.syncConfigModel.updateOne(
          { projectId },
          {
            $set: {
              lastSyncStatus: 'skipped',
              lastSyncAt: new Date(),
              lastErrorMessage: '',
              consecutiveFailures: 0,
            },
          }
        );
        return log.toObject();
      }

      // 5. 同步改写项目默认环境 BaseURL（首次自动创建并生效）
      const boundEnvironmentId = await this.ensureBoundEnvironment(
        projectId,
        lockedConfig.boundEnvironmentId || '',
        effectiveBaseUrl,
        options.operator,
        true
      );

      // 6. 查询项目现有目录与有效托管文档（严格带 isEnabled: true，防匹配回收站记录）
      const [existingFolders, existingManagedDocs] = await Promise.all([
        this.docModel.find({ projectId, isEnabled: true, isFolder: true }).lean(),
        this.docModel.find({ projectId, isEnabled: true, 'syncMeta.managed': true }).lean(),
      ]);

      const folderById = new Map(existingFolders.map(f => [f._id.toString(), f]));
      const rootFolderByName = new Map<string, typeof existingFolders[number]>();
      for (const folder of existingFolders) {
        if (!folder.pid && folder.info?.name && !rootFolderByName.has(folder.info.name)) {
          rootFolderByName.set(folder.info.name, folder);
        }
      }

      const ensureTagFolderId = async (tagName: string): Promise<string> => {
        const matched = rootFolderByName.get(tagName);
        if (matched) return matched._id.toString();
        const created = await this.docModel.create({
          pid: '',
          projectId,
          isFolder: true,
          sort: Date.now(),
          info: {
            name: tagName,
            version: '1.0',
            type: 'folder',
            creator: options.operator || 'system',
            maintainer: options.operator || 'system',
            description: '',
          },
          isEnabled: true,
        });
        const plain = created.toObject();
        folderById.set(plain._id.toString(), plain);
        rootFolderByName.set(tagName, plain);
        return plain._id.toString();
      };

      let archiveFolderId = lockedConfig.archiveFolderId || '';
      const ensureArchiveFolderId = async (): Promise<string> => {
        if (archiveFolderId && folderById.has(archiveFolderId)) {
          return archiveFolderId;
        }
        const archiveName = (lockedConfig.archiveFolderName || '已下线/待清理').trim() || '已下线/待清理';
        const byName = rootFolderByName.get(archiveName);
        if (byName) {
          archiveFolderId = byName._id.toString();
          return archiveFolderId;
        }
        const created = await this.docModel.create({
          pid: '',
          projectId,
          isFolder: true,
          sort: Date.now() + 100000,
          info: {
            name: archiveName,
            version: '1.0',
            type: 'folder',
            creator: options.operator || 'system',
            maintainer: options.operator || 'system',
            description: 'OpenAPI 自动同步检测已从代码下线的接口归档目录',
          },
          isEnabled: true,
        });
        const plain = created.toObject();
        archiveFolderId = plain._id.toString();
        folderById.set(archiveFolderId, plain);
        rootFolderByName.set(archiveName, plain);
        return archiveFolderId;
      };

      // 建立现有有效托管文档映射
      const managedByKey = new Map<string, typeof existingManagedDocs[number]>();
      for (const doc of existingManagedDocs) {
        const key = doc.syncMeta?.operationKey;
        if (key && !managedByKey.has(key)) {
          managedByKey.set(key, doc);
        }
      }

      const incomingKeys = new Set<string>();
      const allChanges: SyncChangeItem[] = [];
      let addedCount = 0;
      let updatedCount = 0;
      let archivedCount = 0;
      let restoredCount = 0;
      let unchangedCount = 0;
      const syncTimestamp = new Date();

      // 7. 逐接口增量新增 / 还原 / 智能合并
      for (let i = 0; i < parsed.operations.length; i++) {
        const op = parsed.operations[i];
        incomingKeys.add(op.operationKey);
        const existingDoc = managedByKey.get(op.operationKey);
        const targetTagFolderId = await ensureTagFolderId(op.tag);

        if (!existingDoc) {
          const created = await this.createManagedHttpDoc(
            projectId,
            targetTagFolderId,
            effectiveBaseUrl,
            op,
            options.operator,
            Date.now() + i,
            syncTimestamp
          );
          addedCount += 1;
          allChanges.push({
            action: 'added',
            docId: created._id.toString(),
            method: op.method,
            path: op.path,
            name: op.summary,
            summary: op.summary,
            detail: `新增至「${op.tag}」`,
          });
          continue;
        }

        const prevMeta = existingDoc.syncMeta!;
        const wasArchived = Boolean(prevMeta.archived);
        const opChanged = prevMeta.lastOperationHash !== op.operationHash;
        const hostChanged = (existingDoc.item?.url?.host || '') !== effectiveBaseUrl;

        // 未归档且接口哈希、host 均无变化 -> 跳过写库
        if (!wasArchived && !opChanged && !hostChanged) {
          unchangedCount += 1;
          continue;
        }

        // 计算目标目录：若已归档则还原；否则若人工拖拽过则保留原目录
        let nextPid = existingDoc.pid || targetTagFolderId;
        if (wasArchived) {
          if (prevMeta.previousPid && folderById.has(prevMeta.previousPid) && prevMeta.previousPid !== archiveFolderId) {
            nextPid = prevMeta.previousPid;
          } else {
            nextPid = targetTagFolderId;
          }
        } else {
          const folderMovedByHuman = Boolean(
            prevMeta.lastSyncedFolderId &&
            existingDoc.pid !== prevMeta.lastSyncedFolderId &&
            (!existingDoc.pid || folderById.has(existingDoc.pid))
          );
          if (!folderMovedByHuman) {
            nextPid = targetTagFolderId;
          }
        }

        // 保留人工中文接口名（同步写入时限制 100 字符满足 Doc schema）
        const currentName = existingDoc.info?.name || '';
        const prevClampedSummary = prevMeta.lastSyncedSummary ? clampDocName(prevMeta.lastSyncedSummary) : '';
        const nameEditedByHuman = Boolean(
          currentName &&
          prevClampedSummary &&
          currentName !== prevClampedSummary
        );
        const nextName = clampDocName(nameEditedByHuman ? currentName : op.summary);

        // 保留人工备注说明
        const currentDesc = existingDoc.info?.description || '';
        const descEditedByHuman = Boolean(
          currentDesc &&
          currentDesc !== (prevMeta.lastSyncedDescription || '')
        );
        const nextDescription = descEditedByHuman ? currentDesc : op.description;

        // 合并请求体 rawJson（结构与 @Schema 注释以代码为准，保留同名兼容字段含数组元素人工调试值）
        const mergedRawJson = op.bodyMode === 'json'
          ? mergeRawJsonWithExistingValues(
            op.requestSchema,
            parsed.rawDocument,
            op.rawJson,
            existingDoc.item?.requestBody?.rawJson,
            prevMeta.lastSyncedRawJson
          )
          : op.rawJson;

        const mergedPaths = mergeParamList(existingDoc.item?.paths, op.paths);
        const mergedQueryParams = mergeParamList(existingDoc.item?.queryParams, op.queryParams);
        const mergedHeaders = mergeParamList(existingDoc.item?.headers, op.headers);
        const mergedFormdata = mergeParamList(existingDoc.item?.requestBody?.formdata, op.formdata);
        const mergedUrlencoded = mergeParamList(existingDoc.item?.requestBody?.urlencoded, op.urlencoded);
        const mergedResponses = mergeResponseList(existingDoc.item?.responseParams, op.responseParams);

        const nextBinary = existingDoc.item?.requestBody?.binary || {
          mode: 'file',
          varValue: '',
          binaryValue: { path: '', id: '', raw: '' },
        };

        await this.docModel.updateOne(
          { _id: existingDoc._id, projectId },
          {
            $set: {
              pid: nextPid,
              'info.name': nextName,
              'info.description': nextDescription,
              'info.maintainer': options.operator || 'system',
              item: {
                method: op.method,
                url: {
                  host: effectiveBaseUrl,
                  path: op.path,
                },
                paths: mergedPaths,
                queryParams: mergedQueryParams,
                headers: mergedHeaders,
                contentType: op.contentType,
                requestBody: {
                  mode: op.bodyMode,
                  rawJson: mergedRawJson,
                  formdata: mergedFormdata,
                  urlencoded: mergedUrlencoded,
                  raw: op.rawBody,
                  binary: nextBinary,
                },
                responseParams: mergedResponses,
              },
              syncMeta: {
                managed: true,
                operationKey: op.operationKey,
                lastOperationHash: op.operationHash,
                lastSyncedSummary: op.summary,
                lastSyncedDescription: op.description,
                lastSyncedFolderId: targetTagFolderId,
                lastSyncedRawJson: op.rawJson,
                archived: false,
                previousPid: '',
                lastSyncedAt: syncTimestamp,
              },
            },
          }
        );

        if (wasArchived) {
          restoredCount += 1;
          allChanges.push({
            action: 'restored',
            docId: existingDoc._id.toString(),
            method: op.method,
            path: op.path,
            name: nextName,
            summary: op.summary,
            detail: '接口重新上线，已从归档目录恢复',
          });
        } else {
          updatedCount += 1;
          const details: string[] = [];
          if (opChanged) details.push('契约结构更新');
          if (hostChanged) details.push('BaseURL 更新');
          allChanges.push({
            action: 'updated',
            docId: existingDoc._id.toString(),
            method: op.method,
            path: op.path,
            name: nextName,
            summary: op.summary,
            detail: details.join(' / ') || '更新',
          });
        }
      }

      // 8. 归档代码中已移除的托管接口（绝不碰手工接口，绝不硬删）
      const missingManagedDocs = existingManagedDocs.filter(doc => {
        const key = doc.syncMeta?.operationKey;
        return Boolean(key && !incomingKeys.has(key) && !doc.syncMeta?.archived);
      });

      if (missingManagedDocs.length > 0) {
        const resolvedArchiveId = await ensureArchiveFolderId();
        for (const doc of missingManagedDocs) {
          await this.docModel.updateOne(
            { _id: doc._id, projectId },
            {
              $set: {
                pid: resolvedArchiveId,
                'syncMeta.archived': true,
                'syncMeta.previousPid': doc.pid || '',
                'syncMeta.archivedAt': syncTimestamp,
              },
            }
          );
          archivedCount += 1;
          allChanges.push({
            action: 'archived',
            docId: doc._id.toString(),
            method: doc.item?.method || 'POST',
            path: doc.item?.url?.path || '',
            name: doc.info?.name || '',
            summary: doc.syncMeta?.lastSyncedSummary || '',
            detail: `移入归档目录「${lockedConfig.archiveFolderName || '已下线/待清理'}」`,
          });
        }
      }

      // 9. 更新项目文档计数与同步配置状态
      const docNum = await this.docModel.countDocuments({
        projectId,
        isFolder: false,
        isEnabled: true,
      });
      await this.projectModel.updateOne({ _id: projectId }, { $set: { docNum } });

      const changesTruncated = allChanges.length > MAX_LOG_CHANGES;
      const storedChanges = changesTruncated ? allChanges.slice(0, MAX_LOG_CHANGES) : allChanges;
      const durationMs = Date.now() - startTime;

      const log = await this.syncLogModel.create({
        projectId,
        triggerType: options.triggerType,
        operator: options.operator,
        status: 'success',
        durationMs,
        docHash: parsed.docHash,
        totalOperations: parsed.totalOperations,
        filteredOperations: parsed.filteredOperations,
        addedCount,
        updatedCount,
        archivedCount,
        restoredCount,
        unchangedCount,
        changesTruncated,
        changes: storedChanges,
      });

      await this.syncConfigModel.updateOne(
        { projectId },
        {
          $set: {
            lastDocHash: parsed.docHash,
            lastSyncStatus: 'success',
            lastSyncAt: syncTimestamp,
            lastSuccessAt: syncTimestamp,
            lastErrorMessage: '',
            consecutiveFailures: 0,
            archiveFolderId,
            boundEnvironmentId,
          },
        }
      );

      this.logger.info(
        `[OpenApiSync] 项目 ${projectId} 同步完成: +${addedCount} ~${updatedCount} ↺${restoredCount} ↘${archivedCount} =${unchangedCount} (${durationMs}ms)`
      );
      return log.toObject();
    } catch (error) {
      const errMsg = (error as Error).message || '同步执行失败';
      const durationMs = Date.now() - startTime;
      this.logger.error(`[OpenApiSync] 项目 ${projectId} 同步失败: ${errMsg}`);

      await this.syncConfigModel.updateOne(
        { projectId },
        {
          $set: {
            lastSyncStatus: 'failed',
            lastSyncAt: new Date(),
            lastErrorMessage: errMsg.slice(0, 1000),
          },
          $inc: { consecutiveFailures: 1 },
        }
      );

      const failLog = await this.syncLogModel.create({
        projectId,
        triggerType: options.triggerType,
        operator: options.operator,
        status: 'failed',
        durationMs,
        errorMessage: errMsg.slice(0, 2000),
        changesTruncated: false,
        changes: [],
      });

      return failLog.toObject();
    } finally {
      await this.releaseLock(projectId, lockOwner);
    }
  }

  private async releaseLock(projectId: string, lockOwner: string) {
    try {
      await this.syncConfigModel.updateOne(
        { projectId, runningOwner: lockOwner },
        { $unset: { runningLockUntil: 1, runningOwner: 1 } }
      );
    } catch (err) {
      this.logger.warn(`[OpenApiSync] 释放同步锁异常 (${projectId}): ${(err as Error).message}`);
    }
  }

  private async createManagedHttpDoc(
    projectId: string,
    pid: string,
    effectiveBaseUrl: string,
    op: ParsedOperation,
    operator: string,
    sort: number,
    syncTimestamp: Date
  ) {
    return this.docModel.create({
      pid,
      projectId,
      isFolder: false,
      sort,
      info: {
        name: clampDocName(op.summary),
        version: '1.0',
        type: 'http',
        creator: operator || 'system',
        maintainer: operator || 'system',
        description: op.description,
      },
      preRequest: { raw: '' },
      afterRequest: { raw: '' },
      commonHeaders: [],
      item: {
        method: op.method,
        url: {
          host: effectiveBaseUrl,
          path: op.path,
        },
        paths: op.paths,
        queryParams: op.queryParams,
        headers: op.headers,
        contentType: op.contentType,
        requestBody: {
          mode: op.bodyMode,
          rawJson: op.rawJson,
          formdata: op.formdata,
          urlencoded: op.urlencoded,
          raw: op.rawBody,
          binary: {
            mode: 'file',
            varValue: '',
            binaryValue: { path: '', id: '', raw: '' },
          },
        },
        responseParams: op.responseParams,
      },
      syncMeta: {
        managed: true,
        operationKey: op.operationKey,
        lastOperationHash: op.operationHash,
        lastSyncedSummary: op.summary,
        lastSyncedDescription: op.description,
        lastSyncedFolderId: pid,
        lastSyncedRawJson: op.rawJson,
        archived: false,
        previousPid: '',
        lastSyncedAt: syncTimestamp,
      },
      envelopeMode: 'inherit',
      isEnabled: true,
    });
  }
}

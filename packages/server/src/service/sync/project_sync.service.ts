import { Inject, Provide, Scope, ScopeEnum, Logger } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { ILogger } from '@midwayjs/logger';
import { Types } from 'mongoose';
import { Cron } from 'croner';
import JSON5 from 'json5';
import { nanoid } from 'nanoid';
import { Doc } from '../../entity/doc/doc.js';
import { DocDebugCase } from '../../entity/doc/doc_debug_case.js';
import { Project } from '../../entity/project/project.js';
import { ProjectEnvironment } from '../../entity/project/project_environment.js';
import { ProjectSyncConfig, EnvelopeConfig, SyncHeaderItem } from '../../entity/project/project_sync_config.js';
import { ProjectSyncLog, SyncChangeItem } from '../../entity/project/project_sync_log.js';
import { SaveSyncConfigDto, TestSyncConnectionDto } from '../../types/dto/project/project.sync.dto.js';
import { validateTargetUrl } from '../../utils/url_security.js';
import { throwError } from '../../utils/utils.js';
import { migrateLegacyManagedDocCase } from '../doc/legacy_case_migration.js';
import {
  cleanupEmptyLocalMockFolders,
  ensureLocalMockFolder,
  ensureRootMockFolder,
  ensureSubfolderPath,
  getBusinessFolderPath,
  isMockContainerRole,
  isMockDocType,
  LightDocNode,
  loadActiveProjectDocMap,
  mergeFolderSubtree,
  pruneEmptySubfoldersUpToContainer,
} from '../mock/mock_folder.helper.js';
import {
  fetchAndValidateOpenApi,
  normalizePathPrefixes,
  parseOpenApi31Document,
  ParsedOperation,
  resolveEffectiveBaseUrl,
} from './openapi31_parser.js';
import { DocDiffService } from '../doc/doc_diff.service.js';
import {
  CreateChangeLogEntry,
  DocChangeLogService,
} from '../doc/doc_change_log.service.js';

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
  mode: 'threeLayer',
  timezone: 'Asia/Shanghai',
  commonHeaderField: 'commonHeader',
  bizHeaderField: 'bizHeader',
  bodyField: 'bizBody',
  commonHeaderTemplate: '{}',
  bizHeaderTemplate: '{}',
  customEnvelopeTemplate: '',
  httpHeaders: [],
  customVariables: [],
  onlyMethods: ['POST'],
  autoDetectWrapped: true,
};

const VALID_CUSTOM_VAR_KEY_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const BIZ_BODY_TOKEN_REGEX = /\{\{\s*(\$bizBody|__bizBody)\s*\}\}/;

const validateTimezone = (tz: string): void => {
  const trimmed = (tz || '').trim();
  if (!trimmed) return;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date());
  } catch {
    throwError(1001, `无效的时区标识: ${trimmed}`);
  }
};

type EnvelopeConfigInput = Partial<Omit<EnvelopeConfig, 'httpHeaders' | 'customVariables'>> & {
  httpHeaders?: Array<Partial<NonNullable<EnvelopeConfig['httpHeaders']>[number]>>;
  customVariables?: Array<Partial<NonNullable<EnvelopeConfig['customVariables']>[number]>>;
};

const normalizeEnvelopeConfig = (raw?: EnvelopeConfigInput | null): EnvelopeConfig => {
  const mode = raw?.mode === 'customTemplate' ? 'customTemplate' : 'threeLayer';
  const timezone = (raw?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const commonHeaderField = typeof raw?.commonHeaderField === 'string'
    ? raw.commonHeaderField.trim()
    : DEFAULT_ENVELOPE_CONFIG.commonHeaderField!;
  const bizHeaderField = typeof raw?.bizHeaderField === 'string'
    ? raw.bizHeaderField.trim()
    : DEFAULT_ENVELOPE_CONFIG.bizHeaderField!;
  const bodyField = (raw?.bodyField || 'bizBody').trim() || 'bizBody';
  const httpHeaders = Array.isArray(raw?.httpHeaders)
    ? raw.httpHeaders
      .map(item => ({
        key: (item?.key || '').trim(),
        value: item?.value ?? '',
        enabled: item?.enabled !== false,
        overrideExisting: Boolean(item?.overrideExisting),
      }))
      .filter(item => item.key.length > 0)
    : [];
  const customVariables = Array.isArray(raw?.customVariables)
    ? raw.customVariables
      .map(item => ({
        key: (item?.key || '').trim(),
        mode: (item?.mode === 'static' || item?.mode === 'script' ? item.mode : 'template') as 'static' | 'template' | 'script',
        value: item?.value ?? '',
        valueType: (item?.valueType === 'number' || item?.valueType === 'boolean' || item?.valueType === 'json' || item?.valueType === 'auto'
          ? item.valueType
          : 'string') as 'string' | 'number' | 'boolean' | 'json' | 'auto',
        allowEnvOverride: Boolean(item?.allowEnvOverride),
        enabled: item?.enabled !== false,
        description: (item?.description || '').trim(),
      }))
      .filter(item => item.key.length > 0)
    : [];

  return {
    enabled: Boolean(raw?.enabled),
    mode,
    timezone,
    commonHeaderField,
    bizHeaderField,
    bodyField,
    commonHeaderTemplate: raw?.commonHeaderTemplate ?? '{}',
    bizHeaderTemplate: raw?.bizHeaderTemplate ?? '{}',
    customEnvelopeTemplate: raw?.customEnvelopeTemplate ?? '',
    httpHeaders,
    customVariables,
    onlyMethods: Array.isArray(raw?.onlyMethods) && raw.onlyMethods.length > 0
      ? Array.from(new Set(raw.onlyMethods.map(m => String(m).trim().toUpperCase()).filter(Boolean)))
      : ['POST'],
    autoDetectWrapped: raw?.autoDetectWrapped !== false,
  };
};

const validateCustomVariables = (variables: EnvelopeConfig['customVariables']): void => {
  if (!Array.isArray(variables)) return;
  const seen = new Set<string>();
  for (const item of variables) {
    const key = (item.key || '').trim();
    if (!key) continue;
    if (key.startsWith('__') || key.startsWith('$')) {
      throwError(1001, `自定义变量名 "${key}" 不能以 __ 或 $ 开头（保留给内置占位符）`);
    }
    if (!VALID_CUSTOM_VAR_KEY_REGEX.test(key)) {
      throwError(1001, `自定义变量名 "${key}" 不合法，仅支持字母、数字和下划线且不能以数字开头`);
    }
    if (seen.has(key)) {
      throwError(1001, `自定义变量名 "${key}" 重复，请保持唯一`);
    }
    seen.add(key);
  }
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

// 校验三层报文封装 JSON5 模板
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

@Provide()
@Scope(ScopeEnum.Singleton)
export class ProjectSyncService {
  @InjectEntityModel(ProjectSyncConfig)
    syncConfigModel: ReturnModelType<typeof ProjectSyncConfig>;

  @InjectEntityModel(ProjectSyncLog)
    syncLogModel: ReturnModelType<typeof ProjectSyncLog>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @InjectEntityModel(DocDebugCase)
    debugCaseModel: ReturnModelType<typeof DocDebugCase>;

  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;

  @InjectEntityModel(ProjectEnvironment)
    projectEnvironmentModel: ReturnModelType<typeof ProjectEnvironment>;

  @Inject()
    docDiffService: DocDiffService;

  @Inject()
    docChangeLogService: DocChangeLogService;

  @Logger()
    logger: ILogger;

  // 获取项目加壳配置、同步状态与 Mock 状态摘要（供 project_full_info 聚合下发）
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
        mockSummary: {
          enabled: false,
          hasToken: false,
          responseEnvelopeEnabled: false,
        },
      };
    }
    return {
      envelopeConfig: normalizeEnvelopeConfig(cfg.envelopeConfig),
      syncStatus: {
        enabled: Boolean(cfg.enabled),
        lastSyncStatus: cfg.lastSyncStatus || 'idle',
        lastSyncAt: cfg.lastSyncAt || null,
        lastErrorMessage: cfg.lastErrorMessage || '',
        consecutiveFailures: cfg.consecutiveFailures || 0,
      },
      mockSummary: {
        enabled: Boolean(cfg.mockConfig?.enabled),
        hasToken: Boolean(cfg.mockConfig?.token),
        responseEnvelopeEnabled: Boolean(cfg.mockConfig?.responseEnvelope?.enabled),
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
      envelopeConfig: normalizeEnvelopeConfig(cfg?.envelopeConfig),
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

    const normalizedEnvelope = normalizeEnvelopeConfig(envelopeConfig);

    validateTimezone(normalizedEnvelope.timezone || 'Asia/Shanghai');
    validateCustomVariables(normalizedEnvelope.customVariables);
    if (normalizedEnvelope.mode === 'customTemplate') {
      const tpl = (normalizedEnvelope.customEnvelopeTemplate || '').trim();
      if (normalizedEnvelope.enabled && !tpl) {
        throwError(1001, '自由外壳模板模式下，外壳模板不能为空');
      }
      if (tpl) {
        validateEnvelopeTemplate(tpl, '自由外壳模板');
        if (!BIZ_BODY_TOKEN_REGEX.test(tpl)) {
          throwError(1001, '自由外壳模板必须包含 {{$bizBody}} 或 {{__bizBody}} 业务体挂载占位符');
        }
      }
    } else {
      if (normalizedEnvelope.commonHeaderField) {
        validateEnvelopeTemplate(normalizedEnvelope.commonHeaderTemplate, `${normalizedEnvelope.commonHeaderField} 模板`);
      }
      if (normalizedEnvelope.bizHeaderField) {
        validateEnvelopeTemplate(normalizedEnvelope.bizHeaderTemplate, `${normalizedEnvelope.bizHeaderField} 模板`);
      }
    }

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

      // 6. 查询项目现有目录、子节点统计与有效托管文档（严格带 isEnabled: true，防匹配回收站记录）
      const [existingFolders, existingManagedDocs, allActiveChildLinks] = await Promise.all([
        this.docModel.find({ projectId, isEnabled: true, isFolder: true }).lean(),
        this.docModel.find({ projectId, isEnabled: true, isFolder: false, 'syncMeta.managed': true }).lean(),
        this.docModel.find({ projectId, isEnabled: true, pid: { $ne: '' } }, { pid: 1, 'syncMeta.managed': 1 }).lean(),
      ]);

      const syncTimestamp = new Date();
      const folderChildStats = new Map<string, { managedCount: number; manualCount: number }>();
      for (const link of allActiveChildLinks) {
        const pid = link.pid || '';
        if (!pid) continue;
        const stat = folderChildStats.get(pid) || { managedCount: 0, manualCount: 0 };
        if (link.syncMeta?.managed) {
          stat.managedCount += 1;
        } else {
          stat.manualCount += 1;
        }
        folderChildStats.set(pid, stat);
      }

      const folderById = new Map(existingFolders.map(f => [f._id.toString(), f]));
      const managedTagFolderByName = new Map<string, typeof existingFolders[number]>();
      const legacyRootFolderByName = new Map<string, typeof existingFolders[number]>();
      let existingManagedArchiveFolder: typeof existingFolders[number] | undefined;

      for (const folder of existingFolders) {
        if (folder.pid) continue;
        const folderName = folder.info?.name || '';
        if (folder.syncMeta?.managed) {
          if (folder.syncMeta.folderRole === 'archive') {
            if (!existingManagedArchiveFolder) existingManagedArchiveFolder = folder;
          } else {
            const key = folder.syncMeta.tagName || folderName;
            if (key && !managedTagFolderByName.has(key)) {
              managedTagFolderByName.set(key, folder);
            }
          }
        } else if (!isMockContainerRole(folder.mockMeta?.folderRole) && folderName && !legacyRootFolderByName.has(folderName)) {
          legacyRootFolderByName.set(folderName, folder);
        }
      }

      const ensureTagFolderId = async (tagName: string): Promise<string> => {
        const matchedManaged = managedTagFolderByName.get(tagName);
        if (matchedManaged) {
          const id = matchedManaged._id.toString();
          if (matchedManaged.info?.name !== tagName || matchedManaged.syncMeta?.folderRole !== 'tag') {
            await this.docModel.updateOne(
              { _id: matchedManaged._id, projectId },
              {
                $set: {
                  'info.name': tagName,
                  'syncMeta.managed': true,
                  'syncMeta.folderRole': 'tag',
                  'syncMeta.tagName': tagName,
                  'syncMeta.lastSyncedAt': syncTimestamp,
                },
              }
            );
          }
          return id;
        }

        // 存量同名根目录：仅当目录内不存在手工节点时原地升级为托管目录，避免误锁手工目录
        const legacy = legacyRootFolderByName.get(tagName);
        if (legacy) {
          const legacyId = legacy._id.toString();
          const stat = folderChildStats.get(legacyId) || { managedCount: 0, manualCount: 0 };
          if (stat.manualCount === 0) {
            const upgradedSyncMeta = {
              managed: true,
              folderRole: 'tag' as const,
              tagName,
              operationKey: '',
              lastOperationHash: '',
              lastSyncedSummary: '',
              lastSyncedDescription: '',
              lastSyncedFolderId: '',
              lastSyncedRawJson: '',
              archived: false,
              previousPid: '',
              legacyCaseMigrated: true,
              requestFields: [],
              lastSyncedAt: syncTimestamp,
            };
            await this.docModel.updateOne(
              { _id: legacy._id, projectId },
              {
                $set: {
                  syncMeta: upgradedSyncMeta,
                },
              }
            );
            const upgraded: typeof existingFolders[number] = {
              ...legacy,
              syncMeta: upgradedSyncMeta,
            };
            folderById.set(legacyId, upgraded);
            managedTagFolderByName.set(tagName, upgraded);
            legacyRootFolderByName.delete(tagName);
            return legacyId;
          }
        }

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
          syncMeta: {
            managed: true,
            folderRole: 'tag',
            tagName,
            operationKey: '',
            lastOperationHash: '',
            lastSyncedSummary: '',
            lastSyncedDescription: '',
            lastSyncedFolderId: '',
            lastSyncedRawJson: '',
            archived: false,
            previousPid: '',
            legacyCaseMigrated: true,
            requestFields: [],
            lastSyncedAt: syncTimestamp,
          },
          isEnabled: true,
        });
        const plain = created.toObject();
        folderById.set(plain._id.toString(), plain);
        managedTagFolderByName.set(tagName, plain);
        return plain._id.toString();
      };

      let archiveFolderId = lockedConfig.archiveFolderId || '';
      const ensureArchiveFolderId = async (): Promise<string> => {
        const archiveName = (lockedConfig.archiveFolderName || '已下线/待清理').trim() || '已下线/待清理';
        if (archiveFolderId && folderById.has(archiveFolderId)) {
          const existingArchive = folderById.get(archiveFolderId)!;
          const stat = folderChildStats.get(archiveFolderId) || { managedCount: 0, manualCount: 0 };
          if (!existingArchive.syncMeta?.managed && stat.manualCount === 0) {
            const upgradedArchiveMeta = {
              managed: true,
              folderRole: 'archive' as const,
              tagName: archiveName,
              operationKey: '',
              lastOperationHash: '',
              lastSyncedSummary: '',
              lastSyncedDescription: '',
              lastSyncedFolderId: '',
              lastSyncedRawJson: '',
              archived: false,
              previousPid: '',
              legacyCaseMigrated: true,
              requestFields: [],
              lastSyncedAt: syncTimestamp,
            };
            await this.docModel.updateOne(
              { _id: existingArchive._id, projectId },
              {
                $set: {
                  'info.name': archiveName,
                  syncMeta: upgradedArchiveMeta,
                },
              }
            );
            existingArchive.syncMeta = upgradedArchiveMeta;
          }
          if (existingArchive.syncMeta?.managed) {
            return archiveFolderId;
          }
        }

        if (existingManagedArchiveFolder) {
          archiveFolderId = existingManagedArchiveFolder._id.toString();
          if (existingManagedArchiveFolder.info?.name !== archiveName) {
            await this.docModel.updateOne(
              { _id: existingManagedArchiveFolder._id, projectId },
              { $set: { 'info.name': archiveName, 'syncMeta.tagName': archiveName } }
            );
          }
          return archiveFolderId;
        }

        const legacyArchive = legacyRootFolderByName.get(archiveName);
        if (legacyArchive) {
          const legacyId = legacyArchive._id.toString();
          const stat = folderChildStats.get(legacyId) || { managedCount: 0, manualCount: 0 };
          if (stat.manualCount === 0) {
            const upgradedArchiveMeta = {
              managed: true,
              folderRole: 'archive' as const,
              tagName: archiveName,
              operationKey: '',
              lastOperationHash: '',
              lastSyncedSummary: '',
              lastSyncedDescription: '',
              lastSyncedFolderId: '',
              lastSyncedRawJson: '',
              archived: false,
              previousPid: '',
              legacyCaseMigrated: true,
              requestFields: [],
              lastSyncedAt: syncTimestamp,
            };
            await this.docModel.updateOne(
              { _id: legacyArchive._id, projectId },
              {
                $set: {
                  syncMeta: upgradedArchiveMeta,
                },
              }
            );
            archiveFolderId = legacyId;
            legacyArchive.syncMeta = upgradedArchiveMeta;
            existingManagedArchiveFolder = legacyArchive;
            legacyRootFolderByName.delete(archiveName);
            return archiveFolderId;
          }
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
          syncMeta: {
            managed: true,
            folderRole: 'archive',
            tagName: archiveName,
            operationKey: '',
            lastOperationHash: '',
            lastSyncedSummary: '',
            lastSyncedDescription: '',
            lastSyncedFolderId: '',
            lastSyncedRawJson: '',
            archived: false,
            previousPid: '',
            legacyCaseMigrated: true,
            requestFields: [],
            lastSyncedAt: syncTimestamp,
          },
          isEnabled: true,
        });
        const plain = created.toObject();
        archiveFolderId = plain._id.toString();
        folderById.set(archiveFolderId, plain);
        existingManagedArchiveFolder = plain;
        return archiveFolderId;
      };

      // 建立现有有效托管文档映射，并先为历史未迁移的旧托管文档自动生成 1 条「默认调试用例」
      const managedByKey = new Map<string, typeof existingManagedDocs[number]>();
      for (const doc of existingManagedDocs) {
        if (!doc.syncMeta?.legacyCaseMigrated) {
          await migrateLegacyManagedDocCase(
            this.docModel,
            this.debugCaseModel,
            doc,
            options.operator || 'system'
          );
        }
        const key = doc.syncMeta?.operationKey;
        if (key && !managedByKey.has(key)) {
          managedByKey.set(key, doc);
        }
      }

      const incomingKeys = new Set<string>();
      const allChanges: SyncChangeItem[] = [];
      const changeLogEntries: CreateChangeLogEntry[] = [];
      const tagChangedDocs: Array<{
        docId: string;
        operationKey: string;
        oldPid: string;
        newPid: string;
        oldTagName: string;
        newTagName: string;
      }> = [];
      const archivedDocs: Array<{
        docId: string;
        operationKey: string;
        oldPid: string;
        oldTagName: string;
      }> = [];
      let addedCount = 0;
      let updatedCount = 0;
      let archivedCount = 0;
      let restoredCount = 0;
      let unchangedCount = 0;

      // 7. 逐接口直写新增 / 恢复 / 覆盖更新（只读接口文档完全以最新 OpenAPI 为准，不碰调试用例集合）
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
          const createdId = created._id.toString();
          const createdName = clampDocName(op.summary);
          const addedSummary = `新增至「${op.tag}」`;
          allChanges.push({
            action: 'added',
            docId: createdId,
            method: op.method,
            path: op.path,
            name: createdName,
            summary: op.summary,
            detail: addedSummary,
            hasBreakingChange: false,
          });
          changeLogEntries.push({
            docId: createdId,
            operationKey: op.operationKey,
            docType: 'http',
            action: 'added',
            impactLevel: 'structural',
            hasBreakingChange: false,
            method: op.method,
            path: op.path,
            name: createdName,
            tagName: op.tag,
            folderId: targetTagFolderId,
            folderName: op.tag,
            isManaged: true,
            summary: addedSummary,
            fieldChangeCount: 0,
            fieldChangesTruncated: false,
            fieldChanges: [],
            ancestorFolderIds: [targetTagFolderId],
          });
          continue;
        }

        const prevMeta = existingDoc.syncMeta!;
        const wasArchived = Boolean(prevMeta.archived);
        const opChanged = prevMeta.lastOperationHash !== op.operationHash;
        const hostChanged = (existingDoc.item?.url?.host || '') !== effectiveBaseUrl;
        const folderChanged = existingDoc.pid !== targetTagFolderId;
        const rawSummaryMissing = Boolean(op.rawSummary) && !prevMeta.rawSummary;
        const fieldsMissing =
          rawSummaryMissing ||
          (op.bodyMode === 'json' && op.requestFields.length > 0 && (!Array.isArray(prevMeta.requestFields) || prevMeta.requestFields.length === 0)) ||
          (op.responseFields.some(r => r.fields.length > 0) && (!Array.isArray(prevMeta.responseFields) || prevMeta.responseFields.length === 0));

        if (!wasArchived && !opChanged && !hostChanged && !folderChanged && !fieldsMissing) {
          unchangedCount += 1;
          continue;
        }

        const nextName = clampDocName(op.summary);
        const isPureSchemaBackfill = !wasArchived && !opChanged && !hostChanged && !folderChanged && fieldsMissing;
        const diffResult = isPureSchemaBackfill
          ? null
          : this.docDiffService.diffManagedHttpDoc(existingDoc, op, effectiveBaseUrl);

        await this.docModel.updateOne(
          { _id: existingDoc._id, projectId },
          {
            $set: {
              pid: targetTagFolderId,
              'info.name': nextName,
              'info.description': op.description,
              'info.maintainer': options.operator || 'system',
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
                folderRole: '',
                tagName: op.tag,
                operationKey: op.operationKey,
                operationId: op.operationId,
                deprecated: op.deprecated,
                requestBodyRequired: op.requestBodyRequired,
                lastOperationHash: op.operationHash,
                rawSummary: op.rawSummary,
                lastSyncedSummary: op.summary,
                lastSyncedDescription: op.description,
                lastSyncedFolderId: targetTagFolderId,
                lastSyncedRawJson: op.rawJson,
                archived: false,
                previousPid: '',
                legacyCaseMigrated: true,
                pathFields: op.pathFields,
                queryFields: op.queryFields,
                headerFields: op.headerFields,
                formFields: op.formFields,
                requestFields: op.requestFields,
                responseFields: op.responseFields,
                lastSyncedAt: syncTimestamp,
              },
            },
          }
        );

        const existingDocId = existingDoc._id.toString();
        const prevTagName =
          folderById.get(existingDoc.pid || '')?.info?.name ||
          prevMeta.tagName ||
          '';

        if (wasArchived) {
          restoredCount += 1;
          const restoreSummary =
            diffResult && diffResult.fieldChangeCount > 0
              ? `接口重新上线恢复；${diffResult.summary}`
              : '接口重新上线，已从归档目录恢复';
          const restoreHasBreaking = Boolean(diffResult?.hasBreakingChange);
          allChanges.push({
            action: 'restored',
            docId: existingDocId,
            method: op.method,
            path: op.path,
            name: nextName,
            summary: op.summary,
            detail: restoreSummary,
            hasBreakingChange: restoreHasBreaking,
          });
          changeLogEntries.push({
            docId: existingDocId,
            operationKey: op.operationKey,
            docType: 'http',
            action: 'restored',
            impactLevel: restoreHasBreaking ? 'breaking' : 'structural',
            hasBreakingChange: restoreHasBreaking,
            method: op.method,
            path: op.path,
            name: nextName,
            tagName: op.tag,
            folderId: targetTagFolderId,
            folderName: op.tag,
            isManaged: true,
            summary: restoreSummary,
            fieldChangeCount: diffResult?.fieldChangeCount || 0,
            fieldChangesTruncated: Boolean(diffResult?.fieldChangesTruncated),
            fieldChanges: diffResult?.fieldChanges || [],
            ancestorFolderIds: [targetTagFolderId, prevMeta.previousPid || ''].filter(Boolean),
            extraTagNames: prevTagName ? [prevTagName] : [],
          });
        } else {
          if (folderChanged && existingDoc.pid) {
            tagChangedDocs.push({
              docId: existingDocId,
              operationKey: op.operationKey,
              oldPid: existingDoc.pid,
              newPid: targetTagFolderId,
              oldTagName: prevTagName,
              newTagName: op.tag,
            });
          }
          updatedCount += 1;
          const details: string[] = [];
          if (diffResult && diffResult.fieldChangeCount > 0) {
            details.push(diffResult.summary);
          } else {
            if (opChanged) details.push('接口定义更新');
            if (hostChanged) details.push('服务地址更新');
            if (folderChanged) details.push(`分组变更至「${op.tag}」`);
          }
          const detailText = details.join(' / ') || '更新';
          allChanges.push({
            action: 'updated',
            docId: existingDocId,
            method: op.method,
            path: op.path,
            name: nextName,
            summary: op.summary,
            detail: detailText,
            hasBreakingChange: Boolean(diffResult?.hasBreakingChange),
          });
          if (!isPureSchemaBackfill) {
            changeLogEntries.push({
              docId: existingDocId,
              operationKey: op.operationKey,
              docType: 'http',
              action: 'updated',
              impactLevel: diffResult?.impactLevel || 'structural',
              hasBreakingChange: Boolean(diffResult?.hasBreakingChange),
              method: op.method,
              path: op.path,
              name: nextName,
              tagName: op.tag,
              folderId: targetTagFolderId,
              folderName: op.tag,
              isManaged: true,
              summary: detailText,
              fieldChangeCount: diffResult?.fieldChangeCount || 0,
              fieldChangesTruncated: Boolean(diffResult?.fieldChangesTruncated),
              fieldChanges: diffResult?.fieldChanges || [],
              ancestorFolderIds: [targetTagFolderId, existingDoc.pid || ''].filter(Boolean),
              extraTagNames: prevTagName ? [prevTagName] : [],
            });
          }
        }
      }

      // 8. 归档代码中已移除的托管接口（绝不碰手工接口，绝不硬删，保留调试用例关联）
      const missingManagedDocs = existingManagedDocs.filter(doc => {
        const key = doc.syncMeta?.operationKey;
        return Boolean(key && !incomingKeys.has(key) && !doc.syncMeta?.archived);
      });

      if (missingManagedDocs.length > 0) {
        const resolvedArchiveId = await ensureArchiveFolderId();
        for (const doc of missingManagedDocs) {
          const oldPid = doc.pid || '';
          const oldTagName =
            folderById.get(oldPid)?.info?.name ||
            doc.syncMeta?.tagName ||
            '';
          archivedDocs.push({
            docId: doc._id.toString(),
            operationKey: doc.syncMeta?.operationKey || '',
            oldPid,
            oldTagName,
          });
          await this.docModel.updateOne(
            { _id: doc._id, projectId },
            {
              $set: {
                pid: resolvedArchiveId,
                'syncMeta.archived': true,
                'syncMeta.previousPid': oldPid,
                'syncMeta.archivedAt': syncTimestamp,
              },
            }
          );
          archivedCount += 1;
          const archivedDocId = doc._id.toString();
          const archiveDetail = `移入归档目录「${lockedConfig.archiveFolderName || '已下线/待清理'}」`;
          allChanges.push({
            action: 'archived',
            docId: archivedDocId,
            method: doc.item?.method || 'POST',
            path: doc.item?.url?.path || '',
            name: doc.info?.name || '',
            summary: doc.syncMeta?.lastSyncedSummary || '',
            detail: archiveDetail,
            hasBreakingChange: true,
          });
          changeLogEntries.push({
            docId: archivedDocId,
            operationKey: doc.syncMeta?.operationKey || '',
            docType: 'http',
            action: 'archived',
            impactLevel: 'breaking',
            hasBreakingChange: true,
            method: doc.item?.method || 'POST',
            path: doc.item?.url?.path || '',
            name: doc.info?.name || '',
            tagName: oldTagName,
            folderId: oldPid,
            folderName: oldTagName,
            isManaged: true,
            summary: archiveDetail,
            fieldChangeCount: 0,
            fieldChangesTruncated: false,
            fieldChanges: [],
            ancestorFolderIds: oldPid ? [oldPid] : [],
          });
        }
      }

      // 8.2 同步联动局部 Mock：换分组跟随迁至「新分组 / Mock」，下线接口按原层级迁入公共 Mock，整个 Tag 无接口时整棵局部 Mock 子树一并迁入公共 Mock
      await this.syncLocalMocksAfterOpenApiUpdate({
        projectId,
        operator: options.operator || 'system',
        tagChangedDocs,
        archivedDocs,
      });

      // 8.5 自动软删清理已无任何子节点的空同步 Tag 目录（保留归档目录与手工目录）
      const managedTagFolders = await this.docModel.find(
        {
          projectId,
          isEnabled: true,
          isFolder: true,
          'syncMeta.managed': true,
          'syncMeta.folderRole': 'tag',
        },
        { _id: 1 }
      ).lean();
      for (const folder of managedTagFolders) {
        const hasChild = await this.docModel.exists({
          projectId,
          pid: folder._id.toString(),
          isEnabled: true,
        });
        if (!hasChild) {
          await this.docModel.updateOne(
            { _id: folder._id, projectId },
            { $set: { isEnabled: false } }
          );
        }
      }

      // 9. 更新项目文档计数与同步配置状态
      const docNum = await this.docModel.countDocuments({
        projectId,
        isFolder: false,
        isEnabled: true,
      });
      await this.projectModel.updateOne({ _id: projectId }, { $set: { docNum } });

      const syncLogObjectId = new Types.ObjectId();
      if (changeLogEntries.length > 0) {
        const savedRefs = await this.docChangeLogService.recordBatchAndNotify({
          projectId,
          source: 'openapi_sync',
          operator: options.operator || 'system',
          syncLogId: syncLogObjectId.toString(),
          entries: changeLogEntries,
        });
        const changeLogIdByDocId = new Map<string, string>();
        for (const ref of savedRefs) {
          changeLogIdByDocId.set(ref.docId, ref._id);
        }
        for (const ch of allChanges) {
          const matchedId = changeLogIdByDocId.get(ch.docId);
          if (matchedId) {
            ch.changeLogId = matchedId;
          }
        }
      }

      const changesTruncated = allChanges.length > MAX_LOG_CHANGES;
      const storedChanges = changesTruncated ? allChanges.slice(0, MAX_LOG_CHANGES) : allChanges;
      const durationMs = Date.now() - startTime;

      const log = await this.syncLogModel.create({
        _id: syncLogObjectId,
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

  private async syncLocalMocksAfterOpenApiUpdate(params: {
    projectId: string;
    operator: string;
    tagChangedDocs: Array<{
      docId: string;
      operationKey: string;
      oldPid: string;
      newPid: string;
      oldTagName: string;
      newTagName: string;
    }>;
    archivedDocs: Array<{
      docId: string;
      operationKey: string;
      oldPid: string;
      oldTagName: string;
    }>;
  }) {
    const { projectId, operator, tagChangedDocs, archivedDocs } = params;
    const docMap = await loadActiveProjectDocMap(this.docModel, projectId);
    const activeDocs = Array.from(docMap.values());

    const localMockByParentPid = new Map<string, LightDocNode>();
    const childrenByPid = new Map<string, LightDocNode[]>();
    for (const d of activeDocs) {
      const p = d.pid || '';
      const arr = childrenByPid.get(p) || [];
      arr.push(d);
      childrenByPid.set(p, arr);
      if (d.isFolder && d.mockMeta?.folderRole === 'local' && d.pid) {
        localMockByParentPid.set(d.pid, d);
      }
    }

    if (localMockByParentPid.size === 0) {
      return;
    }

    const collectMatchedMocksInLocalContainer = (
      localMockId: string,
      docId: string,
      operationKey: string
    ): Array<{ mock: LightDocNode; relativeSubfolders: string[]; directParentId: string }> => {
      const matched: Array<{ mock: LightDocNode; relativeSubfolders: string[]; directParentId: string }> = [];
      const visited = new Set<string>([localMockId]);
      const queue: Array<{ folderId: string; subPath: string[] }> = [{ folderId: localMockId, subPath: [] }];

      while (queue.length > 0) {
        const { folderId, subPath } = queue.shift()!;
        for (const child of childrenByPid.get(folderId) || []) {
          const cid = String(child._id);
          if (child.isFolder) {
            if (!visited.has(cid)) {
              visited.add(cid);
              const seg = (child.info?.name || '').trim();
              queue.push({ folderId: cid, subPath: seg ? [...subPath, seg] : subPath });
            }
          } else if (isMockDocType(child.info?.type)) {
            const matchByDocId = Boolean(docId && child.mockMeta?.sourceDocId === docId);
            const matchByOpKey = Boolean(operationKey && child.mockMeta?.sourceOperationKey === operationKey);
            if (matchByDocId || matchByOpKey) {
              matched.push({
                mock: child,
                relativeSubfolders: subPath,
                directParentId: folderId,
              });
            }
          }
        }
      }
      return matched;
    };

    const touchedSubfoldersByLocalMock = new Map<string, Set<string>>();
    const markTouched = (localMockId: string, directParentId: string) => {
      let set = touchedSubfoldersByLocalMock.get(localMockId);
      if (!set) {
        set = new Set<string>();
        touchedSubfoldersByLocalMock.set(localMockId, set);
      }
      if (directParentId && directParentId !== localMockId) {
        set.add(directParentId);
      }
    };

    // 1. 接口换分组（Tag 变更）-> 关联 Mock 跟随迁至「新分组 / Mock」（保留相对子目录层级）
    for (const item of tagChangedDocs) {
      const oldLocalMock = localMockByParentPid.get(item.oldPid);
      if (!oldLocalMock) continue;
      const oldLocalMockId = String(oldLocalMock._id);
      const matchedMocks = collectMatchedMocksInLocalContainer(oldLocalMockId, item.docId, item.operationKey);
      if (matchedMocks.length === 0) continue;

      const newLocalMock = await ensureLocalMockFolder(this.docModel, projectId, item.newPid, operator);
      const newLocalMockId = String(newLocalMock._id);
      const nextFolderPath = item.newTagName ? [item.newTagName] : getBusinessFolderPath(item.newPid, docMap);

      for (const entry of matchedMocks) {
        const destPid =
          entry.relativeSubfolders.length > 0
            ? await ensureSubfolderPath(this.docModel, projectId, newLocalMockId, entry.relativeSubfolders, operator)
            : newLocalMockId;
        await this.docModel.updateOne(
          { _id: entry.mock._id, projectId },
          {
            $set: {
              pid: destPid,
              'mockMeta.sourceFolderPath': nextFolderPath,
            },
          }
        );
        markTouched(oldLocalMockId, entry.directParentId);
      }
    }

    // 2. 接口下线归档 -> 关联 Mock 按原文件夹层级移入最外层公共 Mock 目录（保留局部子目录层级）
    for (const item of archivedDocs) {
      const oldLocalMock = localMockByParentPid.get(item.oldPid);
      if (!oldLocalMock) continue;
      const oldLocalMockId = String(oldLocalMock._id);
      const matchedMocks = collectMatchedMocksInLocalContainer(oldLocalMockId, item.docId, item.operationKey);
      if (matchedMocks.length === 0) continue;

      const rootMock = await ensureRootMockFolder(this.docModel, projectId, operator);
      const rootMockId = String(rootMock._id);
      const businessPath = item.oldPid ? getBusinessFolderPath(item.oldPid, docMap) : [];
      const effectiveBusinessPath = businessPath.length > 0 ? businessPath : (item.oldTagName ? [item.oldTagName] : []);

      for (const entry of matchedMocks) {
        const fullTargetPath = [...effectiveBusinessPath, ...entry.relativeSubfolders];
        const destPid =
          fullTargetPath.length > 0
            ? await ensureSubfolderPath(this.docModel, projectId, rootMockId, fullTargetPath, operator)
            : rootMockId;
        await this.docModel.updateOne(
          { _id: entry.mock._id, projectId },
          {
            $set: {
              pid: destPid,
              'mockMeta.sourceFolderPath': effectiveBusinessPath,
            },
          }
        );
        markTouched(oldLocalMockId, entry.directParentId);
      }
    }

    // 3. 清理迁移后变空的自定义中间子目录与变空的局部 Mock 容器
    for (const [localMockId, subfolderIds] of touchedSubfoldersByLocalMock.entries()) {
      if (subfolderIds.size > 0) {
        await pruneEmptySubfoldersUpToContainer(this.docModel, projectId, subfolderIds, localMockId);
      }
      await cleanupEmptyLocalMockFolders(this.docModel, projectId, [localMockId]);
    }

    // 4. 若某个自动同步 Tag 目录下已无任何活动接口，将其剩余局部 Mock 整棵子树按原层级迁入公共 Mock 并清理局部容器
    const managedTagFolders = await this.docModel
      .find(
        {
          projectId,
          isEnabled: true,
          isFolder: true,
          'syncMeta.managed': true,
          'syncMeta.folderRole': 'tag',
        },
        { _id: 1, 'info.name': 1, pid: 1 }
      )
      .lean();

    for (const tagFolder of managedTagFolders) {
      const tagId = String(tagFolder._id);
      const directChildren = await this.docModel
        .find(
          { projectId, pid: tagId, isEnabled: true },
          { _id: 1, isFolder: 1, 'mockMeta.folderRole': 1 }
        )
        .lean();

      const localMockChild = directChildren.find(c => c.isFolder && c.mockMeta?.folderRole === 'local');
      if (!localMockChild) continue;

      const hasOtherChildren = directChildren.some(c => String(c._id) !== String(localMockChild._id));
      if (hasOtherChildren) continue;

      const localMockId = String(localMockChild._id);
      const hasRemainingInLocalMock = await this.docModel.exists({
        projectId,
        pid: localMockId,
        isEnabled: true,
      });

      if (hasRemainingInLocalMock) {
        const rootMock = await ensureRootMockFolder(this.docModel, projectId, operator);
        const businessPath = getBusinessFolderPath(tagId, docMap);
        const effectivePath =
          businessPath.length > 0
            ? businessPath
            : ((tagFolder.info?.name || '').trim() ? [(tagFolder.info?.name || '').trim()] : []);
        const destPid =
          effectivePath.length > 0
            ? await ensureSubfolderPath(this.docModel, projectId, String(rootMock._id), effectivePath, operator)
            : String(rootMock._id);
        await mergeFolderSubtree(this.docModel, projectId, localMockId, destPid);
      }

      await this.docModel.updateOne(
        { _id: localMockChild._id, projectId },
        { $set: { isEnabled: false } }
      );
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
        folderRole: '',
        tagName: op.tag,
        operationKey: op.operationKey,
        operationId: op.operationId,
        deprecated: op.deprecated,
        requestBodyRequired: op.requestBodyRequired,
        lastOperationHash: op.operationHash,
        rawSummary: op.rawSummary,
        lastSyncedSummary: op.summary,
        lastSyncedDescription: op.description,
        lastSyncedFolderId: pid,
        lastSyncedRawJson: op.rawJson,
        archived: false,
        previousPid: '',
        legacyCaseMigrated: true,
        pathFields: op.pathFields,
        queryFields: op.queryFields,
        headerFields: op.headerFields,
        formFields: op.formFields,
        requestFields: op.requestFields,
        responseFields: op.responseFields,
        lastSyncedAt: syncTimestamp,
      },
      envelopeMode: 'inherit',
      isEnabled: true,
    });
  }
}

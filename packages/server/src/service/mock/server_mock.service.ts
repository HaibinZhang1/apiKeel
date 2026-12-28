import { Provide, Scope, ScopeEnum, Logger } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { ILogger } from '@midwayjs/logger';
import JSON5 from 'json5';
import { Doc, HttpMockConditionRule } from '../../entity/doc/doc.js';
import { DocDebugCase } from '../../entity/doc/doc_debug_case.js';
import { Project } from '../../entity/project/project.js';
import {
  MockResponseEnvelopeConfig,
  ProjectMockConfig,
  ProjectSyncConfig,
} from '../../entity/project/project_sync_config.js';
import { ServerMockLog } from '../../entity/mock/server_mock_log.js';
import {
  ClearServerMockLogsDto,
  CreateHttpMockFromDocDto,
  GetServerMockLogsDto,
  SaveProjectMockConfigDto,
  ToggleHttpMockServerDto,
} from '../../types/dto/mock/server_mock.dto.js';
import { nanoid } from 'nanoid';
import { Types } from 'mongoose';
import { sleep, throwError } from '../../utils/utils.js';
import { resolveTargetPidForMockFromDoc } from './mock_folder.helper.js';
import {
  applyEnhancedMockResponseEnvelope,
  buildMockEnvelopeContextVars,
  hasBizBodyToken,
  MockEnvelopeRequestContext,
  renderMockTemplateText,
  validateMockCustomVariables,
  validateMockTimezone,
} from './mock_envelope.helper.js';

const MASKED_TOKEN_VALUE = '******';
const MAX_MOCK_DELAY_MS = 30000;
const MAX_LOG_BODY_LENGTH = 16 * 1024;
const MAX_REGEX_LENGTH = 200;
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_MOCK_RESPONSE_ENVELOPE: MockResponseEnvelopeConfig = {
  enabled: false,
  mode: 'threeLayer',
  timezone: 'Asia/Shanghai',
  commonHeaderField: 'commonHeader',
  bizHeaderField: 'bizHeader',
  bodyField: 'bizBody',
  commonHeaderTemplate: JSON.stringify(
    {
      retCode: '000000',
      retMsg: '交易成功',
      respTime: '{{$isoTime}}',
      reqSeqNo: '{{$reqSeqNo}}',
    },
    null,
    2
  ),
  bizHeaderTemplate: JSON.stringify(
    {
      sceneCode: '{{$sceneCode}}',
      mock: true,
    },
    null,
    2
  ),
  customEnvelopeTemplate: '',
  httpHeaders: [],
  customVariables: [],
  autoDetectWrapped: true,
};

export const DEFAULT_PROJECT_MOCK_CONFIG: ProjectMockConfig = {
  enabled: false,
  token: '',
  fallbackToDebugCase: true,
  fallbackToDocSchema: true,
  responseEnvelope: { ...DEFAULT_MOCK_RESPONSE_ENVELOPE },
};

const isPlainObject = (val: unknown): val is Record<string, unknown> => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

const truncateText = (text: string, maxLen = MAX_LOG_BODY_LENGTH): string => {
  if (!text) return '';
  if (text.length <= maxLen) return text;
  return `${text.slice(0, maxLen)}\n... [已截断，原始长度 ${text.length} 字符]`;
};

const validateJson5ObjectTemplate = (templateStr: string, label: string): void => {
  const trimmed = (templateStr || '').trim();
  if (!trimmed) return;
  try {
    const parsed = JSON5.parse(trimmed);
    if (!isPlainObject(parsed)) {
      throwError(1001, `${label} 必须是 JSON 对象格式`);
    }
  } catch (error) {
    if ((error as { isCustomError?: boolean })?.isCustomError) throw error;
    throwError(1001, `${label} JSON5 语法无效: ${(error as Error).message}`);
  }
};

// 归一化路径（剥离协议/域名与 query，统一补前导 / 并去尾 /）
export const normalizeMockPath = (rawPath: string): string => {
  let path = (rawPath || '').trim();
  if (!path) return '/';
  if (/^https?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      // 忽略无效 URL，继续按相对路径归一化
    }
  }
  const qIndex = path.indexOf('?');
  if (qIndex >= 0) {
    path = path.slice(0, qIndex);
  }
  const hashIndex = path.indexOf('#');
  if (hashIndex >= 0) {
    path = path.slice(0, hashIndex);
  }
  // 去掉类似 {{baseUrl}} 前缀变量
  path = path.replace(/^\{\{[^}]+\}\}/, '').trim();
  if (!path.startsWith('/')) {
    path = `/${path}`;
  }
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  return path;
};

// 路径匹配（支持精确匹配、{id} / :id 参数段、* 通配），返回匹配精度分值与路径参数
export const matchMockPathPattern = (
  patternRaw: string,
  actualPathRaw: string
): { matched: boolean; score: number; pathParams: Record<string, string> } => {
  const pattern = normalizeMockPath(patternRaw);
  const actual = normalizeMockPath(actualPathRaw);

  if (pattern === actual) {
    return { matched: true, score: 10000, pathParams: {} };
  }

  const pSegs = pattern.split('/').filter(Boolean);
  const aSegs = actual.split('/').filter(Boolean);

  // 尾部 /** 或 /* 通配
  if (pSegs.length > 0 && (pSegs[pSegs.length - 1] === '**' || pSegs[pSegs.length - 1] === '*')) {
    const isDeepWildcard = pSegs[pSegs.length - 1] === '**';
    const prefixSegs = pSegs.slice(0, -1);
    if (!isDeepWildcard && aSegs.length !== pSegs.length) {
      return { matched: false, score: 0, pathParams: {} };
    }
    if (isDeepWildcard && aSegs.length < prefixSegs.length) {
      return { matched: false, score: 0, pathParams: {} };
    }
    const pathParams: Record<string, string> = {};
    let staticCount = 0;
    for (let i = 0; i < prefixSegs.length; i += 1) {
      const ps = prefixSegs[i];
      const as = aSegs[i];
      if (ps.startsWith('{') && ps.endsWith('}') && ps.length > 2) {
        pathParams[ps.slice(1, -1)] = decodeURIComponent(as);
      } else if (ps.startsWith(':') && ps.length > 1) {
        pathParams[ps.slice(1)] = decodeURIComponent(as);
      } else if (ps === as) {
        staticCount += 1;
      } else {
        return { matched: false, score: 0, pathParams: {} };
      }
    }
    return { matched: true, score: 100 + staticCount * 10, pathParams };
  }

  if (pSegs.length !== aSegs.length) {
    return { matched: false, score: 0, pathParams: {} };
  }

  const pathParams: Record<string, string> = {};
  let staticCount = 0;
  for (let i = 0; i < pSegs.length; i += 1) {
    const ps = pSegs[i];
    const as = aSegs[i];
    if (ps.startsWith('{') && ps.endsWith('}') && ps.length > 2) {
      pathParams[ps.slice(1, -1)] = decodeURIComponent(as);
    } else if (ps.startsWith(':') && ps.length > 1) {
      pathParams[ps.slice(1)] = decodeURIComponent(as);
    } else if (ps === '*') {
      // 单段通配
    } else if (ps === as) {
      staticCount += 1;
    } else {
      return { matched: false, score: 0, pathParams: {} };
    }
  }
  return { matched: true, score: 1000 + staticCount * 10, pathParams };
};

// 安全读取嵌套对象字段（支持 bizBody.payeeAcctNo 或 items.0.amount，防原型链污染访问）
const getNestedFieldValue = (obj: unknown, fieldPath: string): unknown => {
  if (!fieldPath) return undefined;
  const trimmed = fieldPath.trim();
  if (!trimmed) return undefined;
  if (isPlainObject(obj) && Object.prototype.hasOwnProperty.call(obj, trimmed)) {
    return obj[trimmed];
  }
  const segments = trimmed.split('.').filter(Boolean);
  let current: unknown = obj;
  for (const seg of segments) {
    if (FORBIDDEN_PATH_SEGMENTS.has(seg)) {
      return undefined;
    }
    if (current === null || current === undefined) {
      return undefined;
    }
    if (Array.isArray(current)) {
      const idx = Number(seg);
      if (!Number.isInteger(idx) || idx < 0 || idx >= current.length) {
        return undefined;
      }
      current = current[idx];
    } else if (typeof current === 'object') {
      if (!Object.prototype.hasOwnProperty.call(current, seg)) {
        return undefined;
      }
      current = (current as Record<string, unknown>)[seg];
    } else {
      return undefined;
    }
  }
  return current;
};

// 声明式条件单条求值（零 eval，安全防 ReDoS）
const evaluateSingleRule = (
  rule: HttpMockConditionRule,
  reqData: {
    body: unknown;
    query: Record<string, unknown>;
    headers: Record<string, string>;
    pathParams: Record<string, string>;
  }
): boolean => {
  const field = (rule.field || '').trim();
  if (!field) return false;
  let actual: unknown;
  switch (rule.source) {
  case 'body':
    actual = getNestedFieldValue(reqData.body, field);
    break;
  case 'query':
    actual = reqData.query[field];
    break;
  case 'header':
    actual = reqData.headers[field.toLowerCase()];
    break;
  case 'path':
    actual = reqData.pathParams[field];
    break;
  default:
    actual = undefined;
  }

  const expected = rule.value ?? '';
  switch (rule.operator) {
  case 'exists':
    return actual !== undefined && actual !== null && String(actual) !== '';
  case 'eq':
    if (actual === undefined || actual === null) return false;
    return String(actual) === String(expected);
  case 'neq':
    if (actual === undefined || actual === null) return true;
    return String(actual) !== String(expected);
  case 'contains':
    if (actual === undefined || actual === null) return false;
    return String(actual).includes(String(expected));
  case 'gt': {
    const a = Number(actual);
    const b = Number(expected);
    return Number.isFinite(a) && Number.isFinite(b) && a > b;
  }
  case 'lt': {
    const a = Number(actual);
    const b = Number(expected);
    return Number.isFinite(a) && Number.isFinite(b) && a < b;
  }
  case 'regex': {
    if (actual === undefined || actual === null) return false;
    if (expected.length > MAX_REGEX_LENGTH) return false;
    try {
      return new RegExp(expected).test(String(actual));
    } catch {
      return false;
    }
  }
  default:
    return false;
  }
};

const evaluateRuleGroup = (
  conditions: { enabled?: boolean; matchType?: 'all' | 'any'; rules?: HttpMockConditionRule[] } | undefined,
  reqData: {
    body: unknown;
    query: Record<string, unknown>;
    headers: Record<string, string>;
    pathParams: Record<string, string>;
  }
): boolean => {
  if (!conditions?.enabled) return false;
  const rules = (conditions.rules || []).filter(r => r && r.field && r.field.trim());
  if (rules.length === 0) return false;
  if (conditions.matchType === 'any') {
    return rules.some(rule => evaluateSingleRule(rule, reqData));
  }
  return rules.every(rule => evaluateSingleRule(rule, reqData));
};

// 安全解码 Header 中的场景名（支持 UTF-8 或 URL 编码中文）
const decodeMockCaseHeader = (raw: unknown): string => {
  if (typeof raw !== 'string' || !raw.trim()) return '';
  const trimmed = raw.trim();
  try {
    return decodeURIComponent(trimmed);
  } catch {
    return trimmed;
  }
};

// 随机 JSON 生成器（用于 HttpMockNode jsonConfig.mode === 'random'）
const generateRandomMockJson = (fieldCount = 8): string => {
  const count = Math.min(Math.max(Number(fieldCount) || 5, 1), 100);
  const result: Record<string, unknown> = {};
  for (let i = 1; i <= count; i += 1) {
    const mod = i % 4;
    if (mod === 1) result[`field_${i}`] = `mock_value_${i}`;
    else if (mod === 2) result[`amount_${i}`] = Number((Math.random() * 1000).toFixed(2));
    else if (mod === 3) result[`enabled_${i}`] = i % 2 === 0;
    else result[`code_${i}`] = `CODE_${1000 + i}`;
  }
  return JSON.stringify(result, null, 2);
};

type MockResponseEnvelopeInput = Partial<Omit<MockResponseEnvelopeConfig, 'httpHeaders' | 'customVariables'>> & {
  httpHeaders?: Array<Partial<NonNullable<MockResponseEnvelopeConfig['httpHeaders']>[number]>>;
  customVariables?: Array<Partial<NonNullable<MockResponseEnvelopeConfig['customVariables']>[number]>>;
};

const normalizeMockResponseEnvelope = (rawEnv?: MockResponseEnvelopeInput | null): MockResponseEnvelopeConfig => {
  const mode = rawEnv?.mode === 'customTemplate' ? 'customTemplate' : 'threeLayer';
  const timezone = (rawEnv?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const commonHeaderField = typeof rawEnv?.commonHeaderField === 'string'
    ? rawEnv.commonHeaderField.trim()
    : 'commonHeader';
  const bizHeaderField = typeof rawEnv?.bizHeaderField === 'string'
    ? rawEnv.bizHeaderField.trim()
    : 'bizHeader';
  const httpHeaders = Array.isArray(rawEnv?.httpHeaders)
    ? rawEnv.httpHeaders
      .map(item => ({
        key: (item?.key || '').trim(),
        value: item?.value ?? '',
        enabled: item?.enabled !== false,
      }))
      .filter(item => item.key.length > 0)
    : [];
  const customVariables = Array.isArray(rawEnv?.customVariables)
    ? rawEnv.customVariables
      .map(item => ({
        key: (item?.key || '').trim(),
        mode: (item?.mode === 'static' ? 'static' : 'template') as 'static' | 'template',
        value: item?.value ?? '',
        valueType: (item?.valueType === 'number' || item?.valueType === 'boolean' || item?.valueType === 'json' || item?.valueType === 'auto'
          ? item.valueType
          : 'string') as 'string' | 'number' | 'boolean' | 'json' | 'auto',
        enabled: item?.enabled !== false,
        description: (item?.description || '').trim(),
      }))
      .filter(item => item.key.length > 0)
    : [];

  return {
    enabled: Boolean(rawEnv?.enabled),
    mode,
    timezone,
    commonHeaderField,
    bizHeaderField,
    bodyField: (rawEnv?.bodyField || 'bizBody').trim() || 'bizBody',
    commonHeaderTemplate:
      typeof rawEnv?.commonHeaderTemplate === 'string' && rawEnv.commonHeaderTemplate.trim()
        ? rawEnv.commonHeaderTemplate
        : DEFAULT_MOCK_RESPONSE_ENVELOPE.commonHeaderTemplate,
    bizHeaderTemplate:
      typeof rawEnv?.bizHeaderTemplate === 'string' && rawEnv.bizHeaderTemplate.trim()
        ? rawEnv.bizHeaderTemplate
        : DEFAULT_MOCK_RESPONSE_ENVELOPE.bizHeaderTemplate,
    customEnvelopeTemplate: typeof rawEnv?.customEnvelopeTemplate === 'string' ? rawEnv.customEnvelopeTemplate : '',
    httpHeaders,
    customVariables,
    autoDetectWrapped: rawEnv?.autoDetectWrapped !== false,
  };
};

// 安全合并配置，补齐所有默认字段
const normalizeProjectMockConfig = (raw?: Partial<ProjectMockConfig> | null): ProjectMockConfig => {
  return {
    enabled: Boolean(raw?.enabled),
    token: typeof raw?.token === 'string' ? raw.token : '',
    fallbackToDebugCase: raw?.fallbackToDebugCase !== false,
    fallbackToDocSchema: raw?.fallbackToDocSchema !== false,
    responseEnvelope: normalizeMockResponseEnvelope(raw?.responseEnvelope),
  };
};

// 编码非 ASCII 诊断头，避免 Node HTTP Header 抛错
const encodeHeaderValue = (val: string): string => {
  if (!val) return '';
  return encodeURIComponent(val.slice(0, 120));
};

@Provide()
@Scope(ScopeEnum.Singleton)
export class ServerMockService {
  @InjectEntityModel(ProjectSyncConfig)
    syncConfigModel: ReturnModelType<typeof ProjectSyncConfig>;

  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @InjectEntityModel(DocDebugCase)
    debugCaseModel: ReturnModelType<typeof DocDebugCase>;

  @InjectEntityModel(ServerMockLog)
    mockLogModel: ReturnModelType<typeof ServerMockLog>;

  @Logger()
    logger: ILogger;

  // 获取项目级 Mock 配置（非 admin 隐藏明文 Token）
  async getProjectMockConfig(
    projectId: string,
    permission: 'admin' | 'readAndWrite' | 'readOnly'
  ) {
    const cfg = await this.syncConfigModel.findOne({ projectId }).lean();
    const normalized = normalizeProjectMockConfig(cfg?.mockConfig);
    const canEditConfig = permission === 'admin';
    const canClearLogs = permission === 'admin' || permission === 'readAndWrite';
    const hasToken = Boolean(normalized.token);

    return {
      projectId,
      enabled: normalized.enabled,
      token: canEditConfig ? normalized.token : (hasToken ? MASKED_TOKEN_VALUE : ''),
      hasToken,
      tokenMasked: !canEditConfig && hasToken,
      fallbackToDebugCase: normalized.fallbackToDebugCase,
      fallbackToDocSchema: normalized.fallbackToDocSchema,
      responseEnvelope: normalized.responseEnvelope,
      permissions: {
        canEditConfig,
        canClearLogs,
      },
    };
  }

  // 保存项目级 Mock 配置（仅项目 admin 可修改）
  async saveProjectMockConfig(params: SaveProjectMockConfigDto) {
    const { projectId } = params;
    const existing = await this.syncConfigModel.findOne({ projectId }).lean();
    const prev = normalizeProjectMockConfig(existing?.mockConfig);

    const normalizedEnv = normalizeMockResponseEnvelope(params.responseEnvelope || prev.responseEnvelope);
    validateMockTimezone(normalizedEnv.timezone || 'Asia/Shanghai');
    validateMockCustomVariables(normalizedEnv.customVariables);
    if (normalizedEnv.mode === 'customTemplate') {
      const customTpl = (normalizedEnv.customEnvelopeTemplate || '').trim();
      if (normalizedEnv.enabled && !customTpl) {
        throwError(1001, '自由外壳模板模式下，响应外壳模板不能为空');
      }
      if (customTpl) {
        validateJson5ObjectTemplate(customTpl, '自由响应外壳模板');
        if (!hasBizBodyToken(customTpl)) {
          throwError(1001, '自由响应外壳模板必须包含 {{$bizBody}} 或 {{__bizBody}} 业务体挂载占位符');
        }
      }
    } else {
      if (normalizedEnv.commonHeaderField) {
        validateJson5ObjectTemplate(
          normalizedEnv.commonHeaderTemplate || '{}',
          `响应公共头模板 (${normalizedEnv.commonHeaderField})`
        );
      }
      if (normalizedEnv.bizHeaderField) {
        validateJson5ObjectTemplate(
          normalizedEnv.bizHeaderTemplate || '{}',
          `响应业务头模板 (${normalizedEnv.bizHeaderField})`
        );
      }
    }

    let finalToken = prev.token;
    if (typeof params.token === 'string') {
      const trimmed = params.token.trim();
      if (trimmed !== MASKED_TOKEN_VALUE) {
        finalToken = trimmed;
      }
    }

    const nextMockConfig: ProjectMockConfig = {
      enabled: Boolean(params.enabled),
      token: finalToken,
      fallbackToDebugCase: params.fallbackToDebugCase !== false,
      fallbackToDocSchema: params.fallbackToDocSchema !== false,
      responseEnvelope: normalizedEnv,
    };

    await this.syncConfigModel.findOneAndUpdate(
      { projectId },
      {
        $set: { mockConfig: nextMockConfig },
        $setOnInsert: { projectId },
      },
      { upsert: true, new: true }
    );

    return this.getProjectMockConfig(projectId, 'admin');
  }

  // 快捷切换单个 HTTP Mock 节点的服务端启用状态
  async toggleHttpMockNodeEnabled(params: ToggleHttpMockServerDto) {
    const { projectId, _id, serverEnabled } = params;
    const doc = await this.docModel.findOne({
      _id,
      projectId,
      isEnabled: true,
      'info.type': 'httpMock',
    }).lean();
    if (!doc) {
      throwError(4001, '未找到对应的 HTTP Mock 节点');
    }
    await this.docModel.updateOne(
      { _id, projectId },
      { $set: { 'httpMockItem.config.serverEnabled': Boolean(serverEnabled) } }
    );
    return { _id, serverEnabled: Boolean(serverEnabled) };
  }

  // 从已有 HTTP / WebSocket 接口（含自动同步只读接口）一键创建预填好的独立 Mock 节点，并按规则自动收纳至对应 Mock 目录
  async createHttpMockFromDoc(params: CreateHttpMockFromDocDto, operator: string) {
    const { projectId, docId } = params;
    const doc = await this.docModel.findOne({
      _id: docId,
      projectId,
      isEnabled: true,
      'info.type': { $in: ['http', 'websocket'] },
    }).lean();
    if (!doc) {
      throwError(4001, '未找到对应的接口文档');
    }

    const { targetPid, sourceFolderPath } = await resolveTargetPidForMockFromDoc(
      this.docModel,
      projectId,
      doc,
      operator
    );

    if (doc.info?.type === 'websocket') {
      const rawWsPath = (doc.websocketItem?.item?.url?.path || '').trim() || '/ws';
      const normalizedWsPath = rawWsPath.startsWith('/') ? rawWsPath : `/${rawWsPath}`;
      const baseName = (params.name || '').trim() || `${doc.info?.name || normalizedWsPath} [Mock]`;

      const existingWsNames = new Set(
        (await this.docModel.find(
          { projectId, isEnabled: true, 'info.type': 'websocketMock' },
          { 'info.name': 1 }
        ).lean()).map(item => item.info?.name || '')
      );
      let finalWsName = baseName;
      let wsSuffix = 2;
      while (existingWsNames.has(finalWsName)) {
        finalWsName = `${baseName} (${wsSuffix})`;
        wsSuffix += 1;
      }

      const messageBlocks = Array.isArray(doc.websocketItem?.item?.messageBlocks)
        ? doc.websocketItem.item.messageBlocks
        : [];
      const firstMessage = messageBlocks.find(b => typeof b?.content === 'string' && b.content.trim().length > 0);
      const initialWsContent = firstMessage?.content || '';

      const newWsId = new Types.ObjectId().toString();
      const wsSort = Date.now();
      const createdWs = await this.docModel.create({
        _id: newWsId,
        pid: targetPid,
        projectId,
        isFolder: false,
        sort: wsSort,
        info: {
          name: finalWsName.slice(0, 100),
          description: `基于 WebSocket 接口 ${normalizedWsPath} 快速创建的 Mock 规则`,
          version: '1.0.0',
          type: 'websocketMock',
          creator: operator,
          maintainer: operator,
          deletePerson: '',
        },
        mockMeta: {
          folderRole: '',
          sourceDocId: String(doc._id),
          sourceOperationKey: '',
          sourceFolderPath,
        },
        websocketMockItem: {
          requestCondition: {
            port: 4001,
            path: normalizedWsPath,
          },
          config: {
            delay: 0,
            echoMode: false,
          },
          response: {
            content: initialWsContent,
          },
        },
      });

      const docNum = await this.docModel.countDocuments({ projectId, isFolder: false, isEnabled: true });
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum } });

      return {
        _id: String(createdWs._id),
        pid: targetPid,
        projectId,
        name: finalWsName.slice(0, 100),
        type: 'websocketMock' as const,
        path: normalizedWsPath,
        port: 4001,
        sort: wsSort,
      };
    }

    const method = (doc.item?.method || 'POST').toUpperCase();
    const normalizedPath = normalizeMockPath(doc.item?.url?.path || '');
    const baseName = (params.name || '').trim() || `${doc.info?.name || normalizedPath} [Mock]`;

    // 避免与现有 Mock 节点重名
    const existingNames = new Set(
      (await this.docModel.find(
        { projectId, isEnabled: true, 'info.type': 'httpMock' },
        { 'info.name': 1 }
      ).lean()).map(item => item.info?.name || '')
    );
    let finalName = baseName;
    let suffix = 2;
    while (existingNames.has(finalName)) {
      finalName = `${baseName} (${suffix})`;
      suffix += 1;
    }

    // 智能提取默认响应 JSON（优先级：默认 Mock 调试用例响应示例 > 最新含响应示例用例 > OpenAPI 200 响应结构）
    let initialJson = '{}';
    let initialStatusCode = 200;

    const cases = await this.debugCaseModel
      .find({ projectId, docId, isEnabled: true })
      .sort({ isDefaultMock: -1, updatedAt: -1 })
      .lean();
    const caseWithResp = cases.find(
      c => c.responseExample && typeof c.responseExample.body === 'string' && c.responseExample.body.trim().length > 0
    );

    if (caseWithResp?.responseExample?.body) {
      initialStatusCode = Number(caseWithResp.responseExample.statusCode) || 200;
      try {
        initialJson = JSON.stringify(JSON5.parse(caseWithResp.responseExample.body), null, 2);
      } catch {
        initialJson = caseWithResp.responseExample.body;
      }
    } else {
      const respParams = Array.isArray(doc.item?.responseParams) ? doc.item.responseParams : [];
      const chosenResp =
        respParams.find(r => Number(r.statusCode) === 200) ||
        respParams.find(r => Number(r.statusCode) >= 200 && Number(r.statusCode) < 300) ||
        respParams[0];
      if (chosenResp) {
        initialStatusCode = Number(chosenResp.statusCode) || 200;
        const rawStrJson = chosenResp.value?.strJson || '';
        if (rawStrJson.trim()) {
          try {
            initialJson = JSON.stringify(JSON5.parse(rawStrJson), null, 2);
          } catch {
            initialJson = rawStrJson;
          }
        }
      }
    }

    const newId = new Types.ObjectId().toString();
    const sort = Date.now();
    const created = await this.docModel.create({
      _id: newId,
      pid: targetPid,
      projectId,
      isFolder: false,
      sort,
      info: {
        name: finalName.slice(0, 100),
        description: `基于接口 ${method} ${normalizedPath} 快速创建的 Mock 挡板规则`,
        version: '1.0.0',
        type: 'httpMock',
        creator: operator,
        maintainer: operator,
        deletePerson: '',
      },
      mockMeta: {
        folderRole: '',
        sourceDocId: String(doc._id),
        sourceOperationKey: doc.syncMeta?.operationKey || '',
        sourceFolderPath,
      },
      httpMockItem: {
        requestCondition: {
          method: [method],
          url: normalizedPath,
          port: 4000,
        },
        config: {
          delay: 0,
          serverEnabled: true,
          envelopeMode: 'inherit',
        },
        response: [
          {
            name: '默认返回',
            isDefault: true,
            conditions: {
              name: '',
              scriptCode: '',
              enabled: false,
              matchType: 'all',
              rules: [],
            },
            statusCode: initialStatusCode,
            headers: {
              enabled: false,
              defaultHeaders: [
                {
                  _id: nanoid(),
                  key: 'Content-Type',
                  type: 'string',
                  description: '响应内容类型',
                  value: 'application/json; charset=utf-8',
                  required: false,
                  select: true,
                },
              ],
              customHeaders: [],
            },
            dataType: 'json',
            sseConfig: {
              event: {
                id: { enable: false, valueMode: 'increment' },
                event: { enable: false, value: '' },
                data: { mode: 'json', value: '' },
                retry: { enable: false, value: 0 },
              },
              interval: 1000,
              maxNum: 10,
            },
            jsonConfig: {
              mode: 'fixed',
              fixedData: initialJson,
              randomSize: 10,
              prompt: '',
            },
            textConfig: {
              mode: 'fixed',
              textType: 'text/plain',
              fixedData: '',
              randomSize: 100,
              prompt: '',
            },
            imageConfig: {
              mode: 'random',
              imageConfig: 'png',
              randomSize: 10,
              randomWidth: 200,
              randomHeight: 200,
              fixedFilePath: '',
            },
            fileConfig: { fileType: 'pdf' },
            binaryConfig: { filePath: '' },
            redirectConfig: { statusCode: 302, location: '' },
          },
        ],
      },
    });

    const docNum = await this.docModel.countDocuments({ projectId, isFolder: false, isEnabled: true });
    await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum } });

    return {
      _id: String(created._id),
      pid: targetPid,
      projectId,
      name: finalName.slice(0, 100),
      type: 'httpMock' as const,
      method,
      url: normalizedPath,
      port: 4000,
      sort,
    };
  }

  // 分页查询服务端 Mock 调用日志
  async getServerMockLogs(params: GetServerMockLogsDto) {
    const { projectId, mockNodeId, keyword, method, matchedSource } = params;
    const pageNum = Math.max(1, Number(params.pageNum) || 1);
    const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));

    const query: Record<string, unknown> = { projectId };
    if (mockNodeId && mockNodeId.trim()) {
      query.mockNodeId = mockNodeId.trim();
    }
    if (method && method.trim()) {
      query.method = method.trim().toUpperCase();
    }
    if (matchedSource && matchedSource.trim()) {
      query.matchedSource = matchedSource.trim();
    }
    if (keyword && keyword.trim()) {
      const escaped = keyword.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      query.$or = [
        { requestPath: regex },
        { matchedTargetName: regex },
        { matchedBranchName: regex },
        { clientIp: regex },
      ];
    }

    const [total, rows] = await Promise.all([
      this.mockLogModel.countDocuments(query),
      this.mockLogModel
        .find(query)
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * pageSize)
        .limit(pageSize)
        .lean(),
    ]);

    return { total, rows, pageNum, pageSize };
  }

  // 清空服务端 Mock 日志
  async clearServerMockLogs(params: ClearServerMockLogsDto) {
    const query: Record<string, unknown> = { projectId: params.projectId };
    if (params.mockNodeId && params.mockNodeId.trim()) {
      query.mockNodeId = params.mockNodeId.trim();
    }
    const res = await this.mockLogModel.deleteMany(query);
    return { deletedCount: res.deletedCount || 0 };
  }

  // 异步记录调用日志（不阻塞 Mock 响应）
  private recordMockLogAsync(payload: Partial<ServerMockLog>): void {
    this.mockLogModel.create(payload).catch((err) => {
      this.logger.warn('[ServerMock] 写入调用日志失败', err);
    });
  }

  // 核心对外挡板引擎：处理 ALL /api/mock/:projectId/*
  async handleIncomingMockRequest(ctx: Context, projectId: string, rawSubPath: string): Promise<void> {
    const startTime = Date.now();
    (ctx as { __skipResponseWrapper?: boolean }).__skipResponseWrapper = true;

    // 统一设置 CORS 头，允许前端本地开发直连内网 Mock 服务
    const origin = ctx.headers.origin || '*';
    ctx.set('Access-Control-Allow-Origin', origin);
    ctx.set('Access-Control-Allow-Credentials', 'true');
    ctx.set('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,PATCH,HEAD,OPTIONS');
    ctx.set(
      'Access-Control-Allow-Headers',
      (ctx.headers['access-control-request-headers'] as string) ||
        'Content-Type,Authorization,x-mock-case,x-mock-token'
    );
    ctx.set(
      'Access-Control-Expose-Headers',
      'X-ApiKeel-Mock-Source,X-ApiKeel-Mock-Target,X-ApiKeel-Mock-Envelope'
    );

    if (ctx.method.toUpperCase() === 'OPTIONS') {
      ctx.status = 204;
      ctx.body = '';
      return;
    }

    const method = ctx.method.toUpperCase();
    const requestPath = normalizeMockPath(rawSubPath);
    const queryObj = (ctx.query || {}) as Record<string, unknown>;
    const queryString = ctx.querystring || '';
    const clientIp =
      (typeof ctx.headers['x-forwarded-for'] === 'string'
        ? ctx.headers['x-forwarded-for'].split(',')[0].trim()
        : '') ||
      (typeof ctx.headers['x-real-ip'] === 'string' ? ctx.headers['x-real-ip'] : '') ||
      ctx.ip ||
      '';

    const headersLower: Record<string, string> = {};
    for (const [k, v] of Object.entries(ctx.headers || {})) {
      if (typeof v === 'string') headersLower[k.toLowerCase()] = v;
      else if (Array.isArray(v)) headersLower[k.toLowerCase()] = v.join(', ');
    }

    // 解析请求体（兼容 application/json 与 text/plain 传 JSON）
    let parsedReqBody: unknown = ctx.request.body;
    const rawBodyStr =
      typeof (ctx.request as { rawBody?: string }).rawBody === 'string'
        ? (ctx.request as { rawBody?: string }).rawBody!
        : typeof parsedReqBody === 'string'
          ? parsedReqBody
          : parsedReqBody !== undefined
            ? JSON.stringify(parsedReqBody)
            : '';
    if ((!parsedReqBody || (isPlainObject(parsedReqBody) && Object.keys(parsedReqBody).length === 0)) && rawBodyStr.trim()) {
      try {
        parsedReqBody = JSON5.parse(rawBodyStr);
      } catch {
        // 保留原始字符串
      }
    }

    const baseLogFields = {
      projectId,
      method,
      requestPath,
      queryString,
      clientIp,
      requestHeadersJson: truncateText(JSON.stringify(headersLower), 4096),
      requestBodySummary: truncateText(rawBodyStr),
    };

    // 1. 校验项目存在性与项目级 Mock 开关
    const [project, syncCfg] = await Promise.all([
      this.projectModel.findOne({ _id: projectId, isEnabled: true }, { _id: 1, projectName: 1 }).lean(),
      this.syncConfigModel.findOne({ projectId }, { mockConfig: 1 }).lean(),
    ]);

    if (!project) {
      const errJson = JSON.stringify({ error: 'MOCK_PROJECT_NOT_FOUND', message: `未找到项目: ${projectId}` }, null, 2);
      ctx.status = 404;
      ctx.type = 'application/json; charset=utf-8';
      ctx.set('X-ApiKeel-Mock-Source', 'miss');
      ctx.body = errJson;
      return;
    }

    const mockConfig = normalizeProjectMockConfig(syncCfg?.mockConfig);
    if (!mockConfig.enabled) {
      const errJson = JSON.stringify(
        {
          error: 'MOCK_DISABLED',
          message: '当前项目未开启服务端 Mock，请在项目工作台「Mock 服务」中开启',
        },
        null,
        2
      );
      ctx.status = 403;
      ctx.type = 'application/json; charset=utf-8';
      ctx.set('X-ApiKeel-Mock-Source', 'disabled');
      ctx.body = errJson;
      this.recordMockLogAsync({
        ...baseLogFields,
        statusCode: 403,
        matchedSource: 'disabled',
        durationMs: Date.now() - startTime,
        responseBodySummary: errJson,
        note: '项目未开启服务端 Mock',
      });
      return;
    }

    // 2. 校验可选项目级 Mock Token
    if (mockConfig.token) {
      const incomingToken =
        headersLower['x-mock-token'] ||
        (typeof queryObj._mockToken === 'string' ? queryObj._mockToken : '');
      if (incomingToken !== mockConfig.token) {
        const errJson = JSON.stringify(
          {
            error: 'MOCK_UNAUTHORIZED',
            message: 'Mock Token 校验失败，请在请求头中携带正确的 x-mock-token',
          },
          null,
          2
        );
        ctx.status = 401;
        ctx.type = 'application/json; charset=utf-8';
        ctx.set('X-ApiKeel-Mock-Source', 'auth-failed');
        ctx.body = errJson;
        this.recordMockLogAsync({
          ...baseLogFields,
          statusCode: 401,
          matchedSource: 'authFailed',
          durationMs: Date.now() - startTime,
          responseBodySummary: errJson,
          note: 'Mock Token 校验不通过',
        });
        return;
      }
    }

    // 提取调用方显式指定的场景名（支持 Header x-mock-case 或 Query _mockCase）
    const requestedCaseName =
      decodeMockCaseHeader(headersLower['x-mock-case']) ||
      decodeMockCaseHeader(queryObj._mockCase);

    // 准备内置模板变量与安全自定义变量快照（统一按配置的 timezone 冻结时间戳）
    const now = Date.now();
    const mockEnvelopeTimezone = (mockConfig.responseEnvelope?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
    const buildTypedVars = (fallbackSceneCode: string, reqCtx: MockEnvelopeRequestContext) =>
      buildMockEnvelopeContextVars({
        now,
        timezone: mockEnvelopeTimezone,
        requestPath,
        method,
        fallbackSceneCode,
        reqCtx,
        customVariables: mockConfig.responseEnvelope?.customVariables,
      });
    const applyEnvelopeHeadersIfAbsent = (headersMap: Record<string, string>) => {
      for (const [key, val] of Object.entries(headersMap)) {
        if (!ctx.response.get(key)) {
          ctx.set(key, val);
        }
      }
    };

    // ==================== 优先级 1：自定义 HTTP Mock 节点 ====================
    const mockNodes = await this.docModel
      .find(
        {
          projectId,
          isEnabled: true,
          'info.type': 'httpMock',
        },
        {
          _id: 1,
          'info.name': 1,
          httpMockItem: 1,
          updatedAt: 1,
        }
      )
      .lean();

    let bestMockNode: (typeof mockNodes)[number] | null = null;
    let bestMockScore = -1;
    let bestMockPathParams: Record<string, string> = {};

    for (const node of mockNodes) {
      const item = node.httpMockItem;
      if (!item || item.config?.serverEnabled === false) continue;
      const methods = (item.requestCondition?.method || ['ALL']).map(m => m.toUpperCase());
      if (!methods.includes('ALL') && !methods.includes(method)) continue;
      const matchRes = matchMockPathPattern(item.requestCondition?.url || '', requestPath);
      if (matchRes.matched && matchRes.score > bestMockScore) {
        bestMockScore = matchRes.score;
        bestMockNode = node;
        bestMockPathParams = matchRes.pathParams;
      }
    }

    if (bestMockNode && bestMockNode.httpMockItem) {
      const mockItem = bestMockNode.httpMockItem;
      const responses = Array.isArray(mockItem.response) ? mockItem.response : [];
      const reqMatchCtx = {
        body: parsedReqBody,
        query: queryObj,
        headers: headersLower,
        pathParams: bestMockPathParams,
      };
      const mockEnvReqCtx: MockEnvelopeRequestContext = {
        body: parsedReqBody,
        query: queryObj,
        headers: headersLower,
        pathParams: bestMockPathParams,
        requestPath,
        method,
      };

      // 选择响应分支：x-mock-case 名称精确指定 > 声明式入参条件命中 > isDefault 默认分支 > 第一条
      let selectedResp = requestedCaseName
        ? responses.find(r => (r.name || '').trim() === requestedCaseName)
        : undefined;
      let matchNote = selectedResp ? `请求头指定场景: ${requestedCaseName}` : '';

      if (!selectedResp) {
        selectedResp = responses.find(r => evaluateRuleGroup(r.conditions, reqMatchCtx));
        if (selectedResp) {
          matchNote = `命中条件分支: ${selectedResp.name || '未命名分支'}`;
        }
      }
      if (!selectedResp) {
        selectedResp = responses.find(r => r.isDefault) || responses[0];
        matchNote = selectedResp ? `命中默认分支: ${selectedResp.name || '默认响应'}` : '节点无响应分支';
      }

      if (selectedResp) {
        const delayMs = Math.min(Math.max(0, Number(mockItem.config?.delay) || 0), MAX_MOCK_DELAY_MS);
        if (delayMs > 0) {
          await sleep(delayMs);
        }

        const vars = buildTypedVars(bestMockNode.info?.name || requestPath, mockEnvReqCtx);
        const envelopeMode = mockItem.config?.envelopeMode === 'disabled' ? 'disabled' : 'inherit';

        // 应用自定义响应头
        if (selectedResp.headers?.enabled) {
          for (const h of [...(selectedResp.headers.defaultHeaders || []), ...(selectedResp.headers.customHeaders || [])]) {
            if (h && h.select !== false && h.key && h.key.trim()) {
              const keyLower = h.key.trim().toLowerCase();
              if (keyLower !== 'content-length' && keyLower !== 'transfer-encoding') {
                ctx.set(
                  h.key.trim(),
                  renderMockTemplateText(String(h.value ?? ''), vars, now, mockEnvelopeTimezone, mockEnvReqCtx, false)
                );
              }
            }
          }
        }

        let finalStatus = Number(selectedResp.statusCode) || 200;
        let responseBodyText = '';
        let envelopeApplied = false;

        if (selectedResp.dataType === 'redirect') {
          finalStatus = Number(selectedResp.redirectConfig?.statusCode) || 302;
          const location = renderMockTemplateText(
            selectedResp.redirectConfig?.location || '/',
            vars,
            now,
            mockEnvelopeTimezone,
            mockEnvReqCtx,
            false
          );
          ctx.status = finalStatus;
          ctx.set('Location', location);
          ctx.body = '';
          responseBodyText = `Redirect -> ${location}`;
        } else if (selectedResp.dataType === 'text') {
          const textTypeMap: Record<string, string> = {
            'text/plain': 'text/plain; charset=utf-8',
            html: 'text/html; charset=utf-8',
            xml: 'application/xml; charset=utf-8',
            yaml: 'application/yaml; charset=utf-8',
            csv: 'text/csv; charset=utf-8',
            any: 'text/plain; charset=utf-8',
          };
          const rawText =
            selectedResp.textConfig?.mode === 'random'
              ? `mock_text_${now}`
              : (selectedResp.textConfig?.fixedData || '');
          responseBodyText = renderMockTemplateText(rawText, vars, now, mockEnvelopeTimezone, mockEnvReqCtx, false);
          ctx.status = finalStatus;
          if (!ctx.response.get('content-type')) {
            ctx.type = textTypeMap[selectedResp.textConfig?.textType || 'text/plain'] || 'text/plain; charset=utf-8';
          }
          ctx.body = responseBodyText;
        } else {
          // 默认按 JSON 响应处理（含 json 模式与其他类型兜底）
          const rawJson =
            selectedResp.jsonConfig?.mode === 'random'
              ? generateRandomMockJson(selectedResp.jsonConfig?.randomSize)
              : (selectedResp.jsonConfig?.fixedData || '{}');
          const envResult = applyEnhancedMockResponseEnvelope({
            rawJsonText: rawJson,
            envelopeConfig: mockConfig.responseEnvelope,
            envelopeMode,
            typedVars: vars,
            now,
            reqCtx: mockEnvReqCtx,
          });
          responseBodyText = envResult.outputText;
          envelopeApplied = envResult.envelopeApplied;
          applyEnvelopeHeadersIfAbsent(envResult.responseHeaders);
          ctx.status = finalStatus;
          if (!ctx.response.get('content-type')) {
            ctx.type = 'application/json; charset=utf-8';
          }
          ctx.body = responseBodyText;
        }

        ctx.set('X-ApiKeel-Mock-Source', 'mock-node');
        ctx.set('X-ApiKeel-Mock-Target', encodeHeaderValue(bestMockNode.info?.name || ''));
        ctx.set('X-ApiKeel-Mock-Envelope', envelopeApplied ? '1' : '0');

        this.recordMockLogAsync({
          ...baseLogFields,
          mockNodeId: String(bestMockNode._id),
          statusCode: finalStatus,
          matchedSource: 'mockNode',
          matchedTargetName: bestMockNode.info?.name || '',
          matchedBranchName: selectedResp.name || '',
          envelopeApplied,
          delayMs,
          durationMs: Date.now() - startTime,
          responseBodySummary: truncateText(responseBodyText),
          note: matchNote,
        });
        return;
      }
    }

    // ==================== 优先级 2 & 3：接口调试用例示例 / OpenAPI 响应 Schema ====================
    if (mockConfig.fallbackToDebugCase || mockConfig.fallbackToDocSchema) {
      const httpDocs = await this.docModel
        .find(
          {
            projectId,
            isEnabled: true,
            'info.type': 'http',
            'syncMeta.archived': { $ne: true },
          },
          {
            _id: 1,
            'info.name': 1,
            'item.method': 1,
            'item.url': 1,
            'item.responseParams': 1,
            'syncMeta.rawSummary': 1,
            'syncMeta.operationId': 1,
            'syncMeta.lastSyncedSummary': 1,
            envelopeMode: 1,
          }
        )
        .lean();

      let bestDoc: (typeof httpDocs)[number] | null = null;
      let bestDocScore = -1;
      let bestDocPathParams: Record<string, string> = {};

      for (const doc of httpDocs) {
        const docMethod = (doc.item?.method || 'GET').toUpperCase();
        if (docMethod !== method) continue;
        const matchRes = matchMockPathPattern(doc.item?.url?.path || '', requestPath);
        if (matchRes.matched && matchRes.score > bestDocScore) {
          bestDocScore = matchRes.score;
          bestDoc = doc;
          bestDocPathParams = matchRes.pathParams;
        }
      }

      if (bestDoc) {
        const docId = String(bestDoc._id);
        const docName = bestDoc.info?.name || requestPath;
        const sceneCodeFallback =
          bestDoc.syncMeta?.rawSummary ||
          bestDoc.syncMeta?.operationId ||
          bestDoc.syncMeta?.lastSyncedSummary ||
          docName;
        const docReqCtx: MockEnvelopeRequestContext = {
          body: parsedReqBody,
          query: queryObj,
          headers: headersLower,
          pathParams: bestDocPathParams,
          requestPath,
          method,
        };
        const vars = buildTypedVars(sceneCodeFallback, docReqCtx);

        // 优先级 2：已保存的调试用例响应示例
        if (mockConfig.fallbackToDebugCase) {
          const cases = await this.debugCaseModel
            .find({
              projectId,
              docId,
              isEnabled: true,
            })
            .sort({ isDefaultMock: -1, updatedAt: -1 })
            .lean();

          const casesWithExample = cases.filter(
            c => c.responseExample && typeof c.responseExample.body === 'string' && c.responseExample.body.trim().length > 0
          );

          let chosenCase = requestedCaseName
            ? casesWithExample.find(c => (c.name || '').trim() === requestedCaseName)
            : undefined;
          let note = chosenCase ? `请求头指定调试用例: ${chosenCase.name}` : '';

          if (!chosenCase) {
            chosenCase = casesWithExample.find(c => c.isDefaultMock);
            if (chosenCase) {
              note = `命中默认 Mock 用例: ${chosenCase.name}`;
            }
          }
          if (!chosenCase && casesWithExample.length > 0) {
            chosenCase = casesWithExample[0];
            note = `回退至最新含响应示例的用例: ${chosenCase.name}`;
          }

          if (chosenCase && chosenCase.responseExample) {
            const respEx = chosenCase.responseExample;
            const ct = (respEx.contentType || 'application/json').trim();
            const isJsonCt = ct.toLowerCase().includes('json');
            let responseBodyText = respEx.body;
            let envelopeApplied = false;

            if (isJsonCt) {
              const envMode = chosenCase.envelopeMode === 'disabled' ? 'disabled' : 'inherit';
              const envRes = applyEnhancedMockResponseEnvelope({
                rawJsonText: respEx.body,
                envelopeConfig: mockConfig.responseEnvelope,
                envelopeMode: envMode,
                typedVars: vars,
                now,
                reqCtx: docReqCtx,
              });
              responseBodyText = envRes.outputText;
              envelopeApplied = envRes.envelopeApplied;
              applyEnvelopeHeadersIfAbsent(envRes.responseHeaders);
            } else {
              responseBodyText = renderMockTemplateText(respEx.body, vars, now, mockEnvelopeTimezone, docReqCtx, false);
            }

            const finalStatus = Number(respEx.statusCode) || 200;
            ctx.status = finalStatus;
            ctx.type = ct.includes('charset') ? ct : `${ct}; charset=utf-8`;
            ctx.set('X-ApiKeel-Mock-Source', 'debug-case');
            ctx.set('X-ApiKeel-Mock-Target', encodeHeaderValue(chosenCase.name || docName));
            ctx.set('X-ApiKeel-Mock-Envelope', envelopeApplied ? '1' : '0');
            ctx.body = responseBodyText;

            this.recordMockLogAsync({
              ...baseLogFields,
              docId,
              statusCode: finalStatus,
              matchedSource: 'debugCase',
              matchedTargetName: docName,
              matchedBranchName: chosenCase.name || '',
              envelopeApplied,
              delayMs: 0,
              durationMs: Date.now() - startTime,
              responseBodySummary: truncateText(responseBodyText),
              note,
            });
            return;
          }
        }

        // 优先级 3：回退到 OpenAPI 接口文档响应结构自动生成
        if (mockConfig.fallbackToDocSchema) {
          const respParams = Array.isArray(bestDoc.item?.responseParams) ? bestDoc.item.responseParams : [];
          const chosenResp =
            respParams.find(r => Number(r.statusCode) === 200) ||
            respParams.find(r => Number(r.statusCode) >= 200 && Number(r.statusCode) < 300) ||
            respParams[0];

          const rawStrJson = chosenResp?.value?.strJson || '';
          const rawText = chosenResp?.value?.text || '';
          const dataType = (chosenResp?.value?.dataType || 'application/json').toLowerCase();
          const finalStatus = Number(chosenResp?.statusCode) || 200;

          let responseBodyText = '{}';
          let envelopeApplied = false;

          if (dataType.includes('json') || rawStrJson.trim()) {
            const docEnvMode = bestDoc.envelopeMode === 'disabled' ? 'disabled' : 'inherit';
            const envRes = applyEnhancedMockResponseEnvelope({
              rawJsonText: rawStrJson || '{}',
              envelopeConfig: mockConfig.responseEnvelope,
              envelopeMode: docEnvMode,
              typedVars: vars,
              now,
              reqCtx: docReqCtx,
            });
            responseBodyText = envRes.outputText;
            envelopeApplied = envRes.envelopeApplied;
            applyEnvelopeHeadersIfAbsent(envRes.responseHeaders);
            ctx.type = 'application/json; charset=utf-8';
          } else {
            responseBodyText = renderMockTemplateText(rawText || '', vars, now, mockEnvelopeTimezone, docReqCtx, false);
            ctx.type = `${dataType || 'text/plain'}; charset=utf-8`;
          }

          ctx.status = finalStatus;
          ctx.set('X-ApiKeel-Mock-Source', 'doc-schema');
          ctx.set('X-ApiKeel-Mock-Target', encodeHeaderValue(docName));
          ctx.set('X-ApiKeel-Mock-Envelope', envelopeApplied ? '1' : '0');
          ctx.body = responseBodyText;

          this.recordMockLogAsync({
            ...baseLogFields,
            docId,
            statusCode: finalStatus,
            matchedSource: 'docSchema',
            matchedTargetName: docName,
            matchedBranchName: chosenResp?.title || '接口文档默认响应',
            envelopeApplied,
            delayMs: 0,
            durationMs: Date.now() - startTime,
            responseBodySummary: truncateText(responseBodyText),
            note: '回退至接口文档响应结构自动生成',
          });
          return;
        }
      }
    }

    // 未命中任何挡板或接口定义
    const missPayload = JSON.stringify(
      {
        error: 'MOCK_NOT_MATCHED',
        message: `未匹配到对应的 Mock 规则或接口文档：${method} ${requestPath}`,
        hint: '请确认接口路径、请求方法是否正确，或在项目中创建对应 HTTP Mock 规则',
      },
      null,
      2
    );
    ctx.status = 404;
    ctx.type = 'application/json; charset=utf-8';
    ctx.set('X-ApiKeel-Mock-Source', 'miss');
    ctx.body = missPayload;

    this.recordMockLogAsync({
      ...baseLogFields,
      statusCode: 404,
      matchedSource: 'miss',
      durationMs: Date.now() - startTime,
      responseBodySummary: missPayload,
      note: '未命中自定义 Mock 节点与接口文档',
    });
  }
}

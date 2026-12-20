import { Provide, Scope, ScopeEnum, Logger } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { ILogger } from '@midwayjs/logger';
import { randomUUID } from 'node:crypto';
import dayjs from 'dayjs';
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
  GetServerMockLogsDto,
  SaveProjectMockConfigDto,
  ToggleHttpMockServerDto,
} from '../../types/dto/mock/server_mock.dto.js';
import { sleep, throwError } from '../../utils/utils.js';

const MASKED_TOKEN_VALUE = '******';
const MAX_MOCK_DELAY_MS = 30000;
const MAX_LOG_BODY_LENGTH = 16 * 1024;
const MAX_REGEX_LENGTH = 200;
const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

export const DEFAULT_MOCK_RESPONSE_ENVELOPE: MockResponseEnvelopeConfig = {
  enabled: false,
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

// 内置动态占位符替换（用于响应体和三层响应外框模板）
const renderMockVariables = (
  text: string,
  vars: Record<string, string>
): string => {
  if (!text || !text.includes('{{')) return text;
  return text.replace(/\{\{\s*(\$[a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    if (key === '$randomInt') {
      return String(Math.floor(100000 + Math.random() * 900000));
    }
    if (key === '$uuid') {
      return randomUUID();
    }
    return Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : _match;
  });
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

// 判断目标值是否已包含三层响应外框（防止调试保存的真实三层响应被二次包壳）
const isAlreadyWrappedResponse = (parsed: unknown, bodyField: string): boolean => {
  if (!isPlainObject(parsed)) return false;
  const hasBodyField = Object.prototype.hasOwnProperty.call(parsed, bodyField);
  const hasHeaderField =
    Object.prototype.hasOwnProperty.call(parsed, 'commonHeader') ||
    Object.prototype.hasOwnProperty.call(parsed, 'bizHeader');
  return hasBodyField && hasHeaderField;
};

// 为 JSON 响应自动包三层响应外框
const applyMockResponseEnvelope = (
  rawJsonText: string,
  envelopeConfig: MockResponseEnvelopeConfig,
  envelopeMode: 'inherit' | 'disabled',
  vars: Record<string, string>
): { outputText: string; envelopeApplied: boolean } => {
  const renderedRaw = renderMockVariables(rawJsonText, vars);
  let parsedBody: unknown;
  let parsedOk = false;
  if (renderedRaw.trim()) {
    try {
      parsedBody = JSON5.parse(renderedRaw);
      parsedOk = true;
    } catch {
      parsedOk = false;
    }
  } else {
    parsedBody = {};
    parsedOk = true;
  }

  if (!parsedOk) {
    return { outputText: renderedRaw, envelopeApplied: false };
  }

  const shouldWrap = Boolean(envelopeConfig?.enabled) && envelopeMode !== 'disabled';
  const bodyField = (envelopeConfig?.bodyField || 'bizBody').trim() || 'bizBody';

  if (!shouldWrap) {
    return { outputText: JSON.stringify(parsedBody, null, 2), envelopeApplied: false };
  }

  if (envelopeConfig.autoDetectWrapped !== false && isAlreadyWrappedResponse(parsedBody, bodyField)) {
    return { outputText: JSON.stringify(parsedBody, null, 2), envelopeApplied: false };
  }

  let commonHeader: Record<string, unknown> = {};
  let bizHeader: Record<string, unknown> = {};
  try {
    const chStr = renderMockVariables((envelopeConfig.commonHeaderTemplate || '{}').trim() || '{}', vars);
    const chParsed = JSON5.parse(chStr);
    if (isPlainObject(chParsed)) commonHeader = chParsed;
  } catch {
    commonHeader = {};
  }
  try {
    const bhStr = renderMockVariables((envelopeConfig.bizHeaderTemplate || '{}').trim() || '{}', vars);
    const bhParsed = JSON5.parse(bhStr);
    if (isPlainObject(bhParsed)) bizHeader = bhParsed;
  } catch {
    bizHeader = {};
  }

  const wrapped: Record<string, unknown> = {
    commonHeader,
    bizHeader,
    [bodyField]: parsedBody,
  };
  return { outputText: JSON.stringify(wrapped, null, 2), envelopeApplied: true };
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

// 安全合并配置，补齐所有默认字段
const normalizeProjectMockConfig = (raw?: Partial<ProjectMockConfig> | null): ProjectMockConfig => {
  const rawEnv = raw?.responseEnvelope;
  return {
    enabled: Boolean(raw?.enabled),
    token: typeof raw?.token === 'string' ? raw.token : '',
    fallbackToDebugCase: raw?.fallbackToDebugCase !== false,
    fallbackToDocSchema: raw?.fallbackToDocSchema !== false,
    responseEnvelope: {
      enabled: Boolean(rawEnv?.enabled),
      bodyField: (rawEnv?.bodyField || 'bizBody').trim() || 'bizBody',
      commonHeaderTemplate:
        typeof rawEnv?.commonHeaderTemplate === 'string' && rawEnv.commonHeaderTemplate.trim()
          ? rawEnv.commonHeaderTemplate
          : DEFAULT_MOCK_RESPONSE_ENVELOPE.commonHeaderTemplate,
      bizHeaderTemplate:
        typeof rawEnv?.bizHeaderTemplate === 'string' && rawEnv.bizHeaderTemplate.trim()
          ? rawEnv.bizHeaderTemplate
          : DEFAULT_MOCK_RESPONSE_ENVELOPE.bizHeaderTemplate,
      autoDetectWrapped: rawEnv?.autoDetectWrapped !== false,
    },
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

    const incomingEnv = params.responseEnvelope || prev.responseEnvelope;
    validateJson5ObjectTemplate(incomingEnv.commonHeaderTemplate || '{}', '响应公共头模板 (commonHeader)');
    validateJson5ObjectTemplate(incomingEnv.bizHeaderTemplate || '{}', '响应业务头模板 (bizHeader)');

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
      responseEnvelope: {
        enabled: Boolean(incomingEnv.enabled),
        bodyField: (incomingEnv.bodyField || 'bizBody').trim() || 'bizBody',
        commonHeaderTemplate: (incomingEnv.commonHeaderTemplate || '{}').trim() || '{}',
        bizHeaderTemplate: (incomingEnv.bizHeaderTemplate || '{}').trim() || '{}',
        autoDetectWrapped: incomingEnv.autoDetectWrapped !== false,
      },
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

    // 准备内置模板变量（自动回显入参 commonHeader.reqSeqNo 与 bizHeader.sceneCode）
    const incomingReqSeqNo = getNestedFieldValue(parsedReqBody, 'commonHeader.reqSeqNo');
    const incomingSceneCode = getNestedFieldValue(parsedReqBody, 'bizHeader.sceneCode');
    const now = Date.now();
    const buildTemplateVars = (fallbackSceneCode: string): Record<string, string> => ({
      $timestamp: String(now),
      $timestampSec: String(Math.floor(now / 1000)),
      $isoTime: new Date(now).toISOString(),
      $date: dayjs(now).format('YYYY-MM-DD'),
      $datetime: dayjs(now).format('YYYY-MM-DD HH:mm:ss'),
      $reqSeqNo: incomingReqSeqNo ? String(incomingReqSeqNo) : `MOCK_${now}`,
      $sceneCode: incomingSceneCode ? String(incomingSceneCode) : fallbackSceneCode,
      $path: requestPath,
    });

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

        const vars = buildTemplateVars(bestMockNode.info?.name || requestPath);
        const envelopeMode = mockItem.config?.envelopeMode === 'disabled' ? 'disabled' : 'inherit';

        // 应用自定义响应头
        if (selectedResp.headers?.enabled) {
          for (const h of [...(selectedResp.headers.defaultHeaders || []), ...(selectedResp.headers.customHeaders || [])]) {
            if (h && h.select !== false && h.key && h.key.trim()) {
              const keyLower = h.key.trim().toLowerCase();
              if (keyLower !== 'content-length' && keyLower !== 'transfer-encoding') {
                ctx.set(h.key.trim(), renderMockVariables(String(h.value ?? ''), vars));
              }
            }
          }
        }

        let finalStatus = Number(selectedResp.statusCode) || 200;
        let responseBodyText = '';
        let envelopeApplied = false;

        if (selectedResp.dataType === 'redirect') {
          finalStatus = Number(selectedResp.redirectConfig?.statusCode) || 302;
          const location = renderMockVariables(selectedResp.redirectConfig?.location || '/', vars);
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
          responseBodyText = renderMockVariables(rawText, vars);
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
          const envResult = applyMockResponseEnvelope(
            rawJson,
            mockConfig.responseEnvelope,
            envelopeMode,
            vars
          );
          responseBodyText = envResult.outputText;
          envelopeApplied = envResult.envelopeApplied;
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
            'syncMeta.lastSyncedSummary': 1,
            envelopeMode: 1,
          }
        )
        .lean();

      let bestDoc: (typeof httpDocs)[number] | null = null;
      let bestDocScore = -1;

      for (const doc of httpDocs) {
        const docMethod = (doc.item?.method || 'GET').toUpperCase();
        if (docMethod !== method) continue;
        const matchRes = matchMockPathPattern(doc.item?.url?.path || '', requestPath);
        if (matchRes.matched && matchRes.score > bestDocScore) {
          bestDocScore = matchRes.score;
          bestDoc = doc;
        }
      }

      if (bestDoc) {
        const docId = String(bestDoc._id);
        const docName = bestDoc.info?.name || requestPath;
        const sceneCodeFallback = bestDoc.syncMeta?.lastSyncedSummary || docName;
        const vars = buildTemplateVars(sceneCodeFallback);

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
              const envRes = applyMockResponseEnvelope(
                respEx.body,
                mockConfig.responseEnvelope,
                envMode,
                vars
              );
              responseBodyText = envRes.outputText;
              envelopeApplied = envRes.envelopeApplied;
            } else {
              responseBodyText = renderMockVariables(respEx.body, vars);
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
            const envRes = applyMockResponseEnvelope(
              rawStrJson || '{}',
              mockConfig.responseEnvelope,
              docEnvMode,
              vars
            );
            responseBodyText = envRes.outputText;
            envelopeApplied = envRes.envelopeApplied;
            ctx.type = 'application/json; charset=utf-8';
          } else {
            responseBodyText = renderMockVariables(rawText || '', vars);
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

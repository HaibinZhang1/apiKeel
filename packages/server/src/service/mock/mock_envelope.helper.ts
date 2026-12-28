import { randomBytes, randomUUID } from 'node:crypto';
import JSON5 from 'json5';
import {
  EnvelopeVariableValueType,
  MockResponseCustomVariable,
  MockResponseEnvelopeConfig,
  MockResponseHeaderItem,
} from '../../entity/project/project_sync_config.js';
import { throwError } from '../../utils/utils.js';

export interface MockEnvelopeRequestContext {
  body: unknown;
  query: Record<string, unknown>;
  headers: Record<string, string>;
  pathParams: Record<string, string>;
  requestPath: string;
  method: string;
}

const FORBIDDEN_PATH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);
const VALID_CUSTOM_VAR_KEY_REGEX = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const BIZ_BODY_TOKEN_REGEX = /\{\{\s*(\$bizBody|__bizBody)\s*\}\}/;
const PURE_PLACEHOLDER_REGEX = /^\s*\{\{\s*(.+?)\s*\}\}\s*$/;
const GLOBAL_PLACEHOLDER_REGEX = /\{\{\s*(.+?)\s*\}\}/g;
const FUNC_CALL_REGEX = /^(__[a-zA-Z0-9_]+)\((.*)\)$/;

const isPlainObject = (val: unknown): val is Record<string, unknown> => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

export const getSafeNestedValue = (obj: unknown, fieldPath: string): unknown => {
  if (!obj || typeof obj !== 'object' || !fieldPath) return undefined;
  const parts = fieldPath
    .split('.')
    .map(p => p.trim())
    .filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (FORBIDDEN_PATH_SEGMENTS.has(part)) return undefined;
    if (cur === null || cur === undefined) return undefined;
    if (Array.isArray(cur)) {
      const idx = Number(part);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cur.length) return undefined;
      cur = cur[idx];
    } else if (typeof cur === 'object') {
      if (!Object.prototype.hasOwnProperty.call(cur, part)) return undefined;
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
};

export const validateMockTimezone = (tz: string): void => {
  const trimmed = (tz || '').trim();
  if (!trimmed) return;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed }).format(new Date());
  } catch {
    throwError(1001, `无效的时区标识: ${trimmed}`);
  }
};

export const validateMockCustomVariables = (variables?: MockResponseCustomVariable[]): void => {
  if (!Array.isArray(variables)) return;
  const seen = new Set<string>();
  for (const item of variables) {
    const key = (item?.key || '').trim();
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

export const hasBizBodyToken = (templateStr: string): boolean => {
  return BIZ_BODY_TOKEN_REGEX.test(templateStr || '');
};

const pad2 = (n: number): string => String(n).padStart(2, '0');
const pad3 = (n: number): string => String(n).padStart(3, '0');

const getDatePartsInTimezone = (ms: number, timezone: string) => {
  const safeTz = (timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const date = new Date(ms);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }
    const year = map.year || String(date.getUTCFullYear());
    const month = map.month || pad2(date.getUTCMonth() + 1);
    const day = map.day || pad2(date.getUTCDate());
    const hour = map.hour === '24' ? '00' : (map.hour || pad2(date.getUTCHours()));
    const minute = map.minute || pad2(date.getUTCMinutes());
    const second = map.second || pad2(date.getUTCSeconds());
    const millis = pad3(date.getUTCMilliseconds());
    return { year, month, day, hour, minute, second, millis };
  } catch {
    const year = String(date.getUTCFullYear());
    const month = pad2(date.getUTCMonth() + 1);
    const day = pad2(date.getUTCDate());
    const hour = pad2(date.getUTCHours());
    const minute = pad2(date.getUTCMinutes());
    const second = pad2(date.getUTCSeconds());
    const millis = pad3(date.getUTCMilliseconds());
    return { year, month, day, hour, minute, second, millis };
  }
};

export const formatDateInTimezone = (ms: number, pattern: string, timezone: string): string => {
  const { year, month, day, hour, minute, second, millis } = getDatePartsInTimezone(ms, timezone);
  const tokenMap: Record<string, string> = {
    YYYY: year,
    yyyy: year,
    YY: year.slice(-2),
    yy: year.slice(-2),
    MM: month,
    DD: day,
    dd: day,
    HH: hour,
    mm: minute,
    ss: second,
    SSS: millis,
  };
  return pattern.replace(/YYYY|yyyy|YY|yy|MM|DD|dd|HH|mm|ss|SSS/g, token => tokenMap[token] ?? token);
};

const generateHex = (len: number): string => {
  const safeLen = Math.min(Math.max(Math.floor(len) || 16, 1), 128);
  const bytes = Math.ceil(safeLen / 2);
  return randomBytes(bytes).toString('hex').slice(0, safeLen);
};

const generateDigits = (len: number): string => {
  const safeLen = Math.min(Math.max(Math.floor(len) || 6, 1), 64);
  const buf = randomBytes(safeLen);
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    out += String(buf[i] % 10);
  }
  return out;
};

const generateAlphaNum = (len: number): string => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const safeLen = Math.min(Math.max(Math.floor(len) || 12, 1), 128);
  const buf = randomBytes(safeLen);
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    out += chars[buf[i] % chars.length];
  }
  return out;
};

const getPathSegments = (rawPath: string): string[] => {
  return (rawPath || '').split('?')[0].split('/').filter(Boolean);
};

const parseFunctionArgs = (rawArgs: string): string[] => {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < rawArgs.length; i += 1) {
    const ch = rawArgs[i];
    if (quote) {
      if (ch === '\\' && i + 1 < rawArgs.length) {
        current += rawArgs[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '' || args.length > 0) {
    args.push(current.trim());
  }
  return args;
};

const evaluateBuiltInFunction = (
  expr: string,
  now: number,
  defaultTimezone: string,
  requestPath: string
): { matched: boolean; value: unknown } => {
  const fnMatch = expr.match(FUNC_CALL_REGEX);
  if (!fnMatch) return { matched: false, value: undefined };
  const fnName = fnMatch[1];
  const args = parseFunctionArgs(fnMatch[2]);

  if (fnName === '__hex') {
    const len = Number(args[0]) || 16;
    return { matched: true, value: generateHex(len) };
  }
  if (fnName === '__randNum') {
    const len = Number(args[0]) || 6;
    return { matched: true, value: generateDigits(len) };
  }
  if (fnName === '__randStr') {
    const len = Number(args[0]) || 12;
    return { matched: true, value: generateAlphaNum(len) };
  }
  if (fnName === '__formatDate') {
    const pattern = args[0] || 'YYYY-MM-DD HH:mm:ss';
    const offsetDays = args[1] !== undefined && args[1] !== '' ? Number(args[1]) : 0;
    const tz = args[2] || defaultTimezone;
    const targetMs = now + (Number.isFinite(offsetDays) ? offsetDays : 0) * 86400 * 1000;
    return { matched: true, value: formatDateInTimezone(targetMs, pattern, tz) };
  }
  if (fnName === '__pathSegment') {
    const segments = getPathSegments(requestPath);
    const idx = Number(args[0]);
    if (!Number.isInteger(idx) || segments.length === 0) {
      return { matched: true, value: '' };
    }
    const realIdx = idx < 0 ? segments.length + idx : idx;
    return { matched: true, value: segments[realIdx] || '' };
  }
  return { matched: false, value: undefined };
};

const splitFallbackExpr = (rawExpr: string): { expr: string; hasFallback: boolean; fallback: string } => {
  let quote: '"' | "'" | null = null;
  let parenDepth = 0;
  for (let i = 0; i < rawExpr.length; i += 1) {
    const ch = rawExpr[i];
    if (quote) {
      if (ch === '\\' && i + 1 < rawExpr.length) {
        i += 1;
      } else if (ch === quote) {
        quote = null;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
    } else if (ch === '|' && parenDepth === 0) {
      return {
        expr: rawExpr.slice(0, i).trim(),
        hasFallback: true,
        fallback: rawExpr.slice(i + 1).trim(),
      };
    }
  }
  return { expr: rawExpr.trim(), hasFallback: false, fallback: '' };
};

const isEmptyResolved = (val: unknown): boolean => {
  return val === undefined || val === null || (typeof val === 'string' && val === '');
};

const evaluateSingleToken = (
  rawTokenExpr: string,
  typedVars: Record<string, unknown>,
  now: number,
  timezone: string,
  reqCtx?: MockEnvelopeRequestContext
): { matched: boolean; value: unknown } => {
  const { expr, hasFallback, fallback } = splitFallbackExpr(rawTokenExpr);
  if (!expr) return { matched: false, value: undefined };

  let matched = false;
  let value: unknown;

  // 1. 每次调用动态生成的无参内置占位符
  if (expr === '$randomInt') {
    matched = true;
    value = String(Math.floor(100000 + Math.random() * 900000));
  } else if (expr === '$uuid' || expr === '__uuid') {
    matched = true;
    value = randomUUID();
  } else if (expr === '__uuid32') {
    matched = true;
    value = randomUUID().replace(/-/g, '');
  } else if (expr.startsWith('__') && expr.includes('(')) {
    const fnRes = evaluateBuiltInFunction(expr, now, timezone, reqCtx?.requestPath || '');
    if (fnRes.matched) {
      matched = true;
      value = fnRes.value;
    }
  } else if (Object.prototype.hasOwnProperty.call(typedVars, expr)) {
    matched = true;
    value = typedVars[expr];
  } else if (reqCtx) {
    if (expr.startsWith('$body.')) {
      matched = true;
      value = getSafeNestedValue(reqCtx.body, expr.slice(6));
    } else if (expr.startsWith('$query.')) {
      matched = true;
      value = reqCtx.query[expr.slice(7).trim()];
    } else if (expr.startsWith('$header.')) {
      matched = true;
      value = reqCtx.headers[expr.slice(8).trim().toLowerCase()];
    } else if (expr.startsWith('$path.')) {
      matched = true;
      value = reqCtx.pathParams[expr.slice(6).trim()];
    }
  }

  if (matched && isEmptyResolved(value) && hasFallback) {
    const fbRes = evaluateSingleToken(fallback, typedVars, now, timezone, reqCtx);
    return { matched: true, value: fbRes.matched ? fbRes.value : fallback };
  }

  if (!matched && hasFallback) {
    const fbRes = evaluateSingleToken(fallback, typedVars, now, timezone, reqCtx);
    return { matched: true, value: fbRes.matched ? fbRes.value : fallback };
  }

  return { matched, value };
};

const formatValueToString = (val: unknown, escapeForJsonString = false): string => {
  if (val === undefined || val === null) return '';
  const raw = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (!escapeForJsonString) return raw;
  return JSON.stringify(raw).slice(1, -1);
};

export const coerceMockVariableValue = (
  val: unknown,
  valueType: EnvelopeVariableValueType
): unknown => {
  if (valueType === 'auto') {
    return val;
  }
  if (valueType === 'string') {
    if (val === null || val === undefined) return '';
    return typeof val === 'object' ? JSON.stringify(val) : String(val);
  }
  if (valueType === 'number') {
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const num = Number(val);
    return Number.isFinite(num) ? num : 0;
  }
  if (valueType === 'boolean') {
    if (typeof val === 'boolean') return val;
    const str = String(val ?? '').trim().toLowerCase();
    return str === 'true' || str === '1' || str === 'yes';
  }
  if (valueType === 'json') {
    if (typeof val === 'object') return val;
    const str = String(val ?? '').trim();
    if (!str) return null;
    try {
      return JSON5.parse(str);
    } catch {
      return str;
    }
  }
  return val;
};

// 编译模板字符串（保留纯占位符的原始类型）
export const compileMockTemplateValue = (
  template: string,
  typedVars: Record<string, unknown>,
  now: number,
  timezone: string,
  reqCtx?: MockEnvelopeRequestContext
): unknown => {
  if (!template || !template.includes('{{')) return template;
  const pure = template.match(PURE_PLACEHOLDER_REGEX);
  if (pure) {
    const res = evaluateSingleToken(pure[1], typedVars, now, timezone, reqCtx);
    if (!res.matched) return template;
    return res.value === undefined ? '' : res.value;
  }
  return template.replace(GLOBAL_PLACEHOLDER_REGEX, (match, rawExpr: string) => {
    const res = evaluateSingleToken(rawExpr, typedVars, now, timezone, reqCtx);
    if (!res.matched) return match;
    return formatValueToString(res.value, false);
  });
};

// 字符串级渲染（供原始响应文本 / Redirect / Header / JSON 文本渲染使用）
export const renderMockTemplateText = (
  text: string,
  typedVars: Record<string, unknown>,
  now: number,
  timezone: string,
  reqCtx?: MockEnvelopeRequestContext,
  escapeForJsonString = false
): string => {
  if (!text || !text.includes('{{')) return text;
  return text.replace(GLOBAL_PLACEHOLDER_REGEX, (match, rawExpr: string) => {
    const res = evaluateSingleToken(rawExpr, typedVars, now, timezone, reqCtx);
    if (!res.matched) return match;
    return formatValueToString(res.value, escapeForJsonString);
  });
};

// 构建单次 Mock 请求的完整安全变量快照（内置上下文 + 自定义声明式变量）
export const buildMockEnvelopeContextVars = (params: {
  now: number;
  timezone: string;
  requestPath: string;
  method: string;
  fallbackSceneCode: string;
  reqCtx: MockEnvelopeRequestContext;
  customVariables?: MockResponseCustomVariable[];
}): Record<string, unknown> => {
  const { now, timezone, requestPath, method, fallbackSceneCode, reqCtx, customVariables } = params;
  const segments = getPathSegments(requestPath);
  const pathLastSegment = segments.length > 0 ? segments[segments.length - 1] : '';
  const incomingReqSeqNo = getSafeNestedValue(reqCtx.body, 'commonHeader.reqSeqNo')
    ?? getSafeNestedValue(reqCtx.body, 'commonHeader.requestSn');
  const incomingSceneCode = getSafeNestedValue(reqCtx.body, 'bizHeader.sceneCode')
    ?? getSafeNestedValue(reqCtx.body, 'commonHeader.sceneCode')
    ?? reqCtx.headers['x-scene-code'];
  const sceneCode = incomingSceneCode ? String(incomingSceneCode) : fallbackSceneCode;
  const dateStr = formatDateInTimezone(now, 'YYYY-MM-DD', timezone);
  const dateTimeStr = formatDateInTimezone(now, 'YYYY-MM-DD HH:mm:ss', timezone);
  const timeStr = formatDateInTimezone(now, 'HH:mm:ss', timezone);
  const dateCompactStr = formatDateInTimezone(now, 'YYYYMMDD', timezone);
  const dateShortStr = formatDateInTimezone(now, 'yyMMdd', timezone);
  const timestampStr = String(now);
  const timestampSecStr = String(Math.floor(now / 1000));
  const isoTimeStr = new Date(now).toISOString();

  const typedVars: Record<string, unknown> = {
    // 兼容旧版 $xxx 内置变量
    $timestamp: timestampStr,
    $timestampSec: timestampSecStr,
    $isoTime: isoTimeStr,
    $date: dateStr,
    $datetime: dateTimeStr,
    $reqSeqNo: incomingReqSeqNo ? String(incomingReqSeqNo) : `MOCK_${now}`,
    $sceneCode: sceneCode,
    $path: requestPath,
    // 新版 __xxx 统一内置变量（与前端公共报文封装对齐）
    __timestamp: timestampStr,
    __timestampSec: timestampSecStr,
    __isoTime: isoTimeStr,
    __date: dateStr,
    __datetime: dateTimeStr,
    __time: timeStr,
    __dateCompact: dateCompactStr,
    __dateShort: dateShortStr,
    __sceneCode: sceneCode,
    __apiPath: requestPath,
    __pathLastSegment: pathLastSegment,
    __method: method.toUpperCase(),
  };

  if (Array.isArray(customVariables)) {
    for (const item of customVariables) {
      if (!item || item.enabled === false) continue;
      const key = (item.key || '').trim();
      if (!key || key.startsWith('__') || key.startsWith('$')) continue;
      const rawVal = item.mode === 'static'
        ? (item.value ?? '')
        : compileMockTemplateValue(item.value ?? '', typedVars, now, timezone, reqCtx);
      typedVars[key] = coerceMockVariableValue(rawVal, item.valueType || 'string');
    }
  }

  return typedVars;
};

const compileJsonTreeWithBizBody = (
  node: unknown,
  bizBody: unknown,
  typedVars: Record<string, unknown>,
  now: number,
  timezone: string,
  reqCtx?: MockEnvelopeRequestContext
): unknown => {
  if (typeof node === 'string') {
    const pure = node.match(PURE_PLACEHOLDER_REGEX);
    if (pure && (pure[1] === '$bizBody' || pure[1] === '__bizBody')) {
      return bizBody;
    }
    return compileMockTemplateValue(node, typedVars, now, timezone, reqCtx);
  }
  if (Array.isArray(node)) {
    return node.map(item => compileJsonTreeWithBizBody(item, bizBody, typedVars, now, timezone, reqCtx));
  }
  if (isPlainObject(node)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(node)) {
      out[k] = compileJsonTreeWithBizBody(v, bizBody, typedVars, now, timezone, reqCtx);
    }
    return out;
  }
  return node;
};

const isAlreadyWrappedResponse = (
  parsed: unknown,
  envelopeConfig: MockResponseEnvelopeConfig
): boolean => {
  if (!isPlainObject(parsed)) return false;
  const bodyField = (envelopeConfig.bodyField || 'bizBody').trim() || 'bizBody';
  const commonHeaderField = typeof envelopeConfig.commonHeaderField === 'string'
    ? envelopeConfig.commonHeaderField.trim()
    : 'commonHeader';
  const bizHeaderField = typeof envelopeConfig.bizHeaderField === 'string'
    ? envelopeConfig.bizHeaderField.trim()
    : 'bizHeader';

  if (envelopeConfig.mode === 'customTemplate') {
    // 自由模板模式：提取外壳顶层非 $bizBody 键辅助检测
    try {
      const tpl = JSON5.parse((envelopeConfig.customEnvelopeTemplate || '{}').trim() || '{}');
      if (isPlainObject(tpl)) {
        const tplKeys = Object.keys(tpl);
        if (tplKeys.length >= 2 && tplKeys.every(k => Object.prototype.hasOwnProperty.call(parsed, k))) {
          return true;
        }
      }
    } catch {
      // 忽略解析异常，回退默认检测
    }
  }

  const hasBodyField = Object.prototype.hasOwnProperty.call(parsed, bodyField);
  const hasHeaderField =
    (commonHeaderField && Object.prototype.hasOwnProperty.call(parsed, commonHeaderField)) ||
    (bizHeaderField && Object.prototype.hasOwnProperty.call(parsed, bizHeaderField)) ||
    Object.prototype.hasOwnProperty.call(parsed, 'commonHeader') ||
    Object.prototype.hasOwnProperty.call(parsed, 'bizHeader');
  return hasBodyField && hasHeaderField;
};

const renderMockResponseHeaders = (
  headers: MockResponseHeaderItem[] | undefined,
  typedVars: Record<string, unknown>,
  now: number,
  timezone: string,
  reqCtx?: MockEnvelopeRequestContext
): Record<string, string> => {
  const out: Record<string, string> = {};
  if (!Array.isArray(headers)) return out;
  for (const h of headers) {
    if (!h || h.enabled === false) continue;
    const key = (h.key || '').trim();
    if (!key) continue;
    const keyLower = key.toLowerCase();
    if (keyLower === 'content-length' || keyLower === 'transfer-encoding') continue;
    const rendered = renderMockTemplateText(String(h.value ?? ''), typedVars, now, timezone, reqCtx, false);
    // 清理控制字符防 HTTP 响应头注入
    out[key] = rendered.replace(/[\r\n]+/g, '');
  }
  return out;
};

export const applyEnhancedMockResponseEnvelope = (params: {
  rawJsonText: string;
  envelopeConfig: MockResponseEnvelopeConfig;
  envelopeMode: 'inherit' | 'disabled';
  typedVars: Record<string, unknown>;
  now: number;
  reqCtx?: MockEnvelopeRequestContext;
}): {
  outputText: string;
  envelopeApplied: boolean;
  responseHeaders: Record<string, string>;
} => {
  const { rawJsonText, envelopeConfig, envelopeMode, typedVars, now, reqCtx } = params;
  const timezone = (envelopeConfig?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const renderedRaw = renderMockTemplateText(rawJsonText, typedVars, now, timezone, reqCtx, true);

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
    return { outputText: renderedRaw, envelopeApplied: false, responseHeaders: {} };
  }

  const shouldWrap = Boolean(envelopeConfig?.enabled) && envelopeMode !== 'disabled';
  if (!shouldWrap) {
    return { outputText: JSON.stringify(parsedBody, null, 2), envelopeApplied: false, responseHeaders: {} };
  }

  const responseHeaders = renderMockResponseHeaders(
    envelopeConfig.httpHeaders,
    typedVars,
    now,
    timezone,
    reqCtx
  );

  if (envelopeConfig.autoDetectWrapped !== false && isAlreadyWrappedResponse(parsedBody, envelopeConfig)) {
    return { outputText: JSON.stringify(parsedBody, null, 2), envelopeApplied: false, responseHeaders };
  }

  if (envelopeConfig.mode === 'customTemplate') {
    const customTplStr = (envelopeConfig.customEnvelopeTemplate || '').trim();
    if (customTplStr) {
      try {
        const parsedTpl = JSON5.parse(customTplStr);
        if (isPlainObject(parsedTpl)) {
          const compiled = compileJsonTreeWithBizBody(
            parsedTpl,
            parsedBody,
            typedVars,
            now,
            timezone,
            reqCtx
          );
          return {
            outputText: JSON.stringify(compiled, null, 2),
            envelopeApplied: true,
            responseHeaders,
          };
        }
      } catch {
        // 模板异常时安全回退
      }
    }
  }

  const bodyField = (envelopeConfig.bodyField || 'bizBody').trim() || 'bizBody';
  const commonHeaderField = typeof envelopeConfig.commonHeaderField === 'string'
    ? envelopeConfig.commonHeaderField.trim()
    : 'commonHeader';
  const bizHeaderField = typeof envelopeConfig.bizHeaderField === 'string'
    ? envelopeConfig.bizHeaderField.trim()
    : 'bizHeader';

  const wrapped: Record<string, unknown> = {};
  if (commonHeaderField) {
    let commonHeader: Record<string, unknown> = {};
    try {
      const chParsed = JSON5.parse((envelopeConfig.commonHeaderTemplate || '{}').trim() || '{}');
      if (isPlainObject(chParsed)) {
        const compiled = compileJsonTreeWithBizBody(chParsed, parsedBody, typedVars, now, timezone, reqCtx);
        if (isPlainObject(compiled)) commonHeader = compiled;
      }
    } catch {
      commonHeader = {};
    }
    wrapped[commonHeaderField] = commonHeader;
  }

  if (bizHeaderField) {
    let bizHeader: Record<string, unknown> = {};
    try {
      const bhParsed = JSON5.parse((envelopeConfig.bizHeaderTemplate || '{}').trim() || '{}');
      if (isPlainObject(bhParsed)) {
        const compiled = compileJsonTreeWithBizBody(bhParsed, parsedBody, typedVars, now, timezone, reqCtx);
        if (isPlainObject(compiled)) bizHeader = compiled;
      }
    } catch {
      bizHeader = {};
    }
    wrapped[bizHeaderField] = bizHeader;
  }

  wrapped[bodyField] = parsedBody;
  return {
    outputText: JSON.stringify(wrapped, null, 2),
    envelopeApplied: true,
    responseHeaders,
  };
};

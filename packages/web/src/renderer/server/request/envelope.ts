import json5 from 'json5';
import type { ApidocVariable, HttpNode, HttpRequestOptions } from '@src/types';
import type {
  EnvelopeCustomVariable,
  EnvelopeHttpHeaderItem,
  EnvelopeVariableValueType,
  ProjectEnvelopeConfig,
} from '@src/types/project';
import { getCompiledTemplate, getObjectVariable } from '@/helper';
import { execCode } from '@shared/execCode';
import {
  type BuiltInFunctionContext,
  formatDateInTimezone,
  generateUuid,
  generateUuid32,
  getPathSegments,
} from '@shared/envelopeBuiltins';

const HAS_CHINESE_REGEX = /[\u4e00-\u9fff]/;
const PURE_BIZ_BODY_REGEX = /^\s*\{\{\s*(\$bizBody|__bizBody)\s*\}\}\s*$/;

const isPlainObject = (val: unknown): val is Record<string, unknown> => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

export const DEFAULT_PROJECT_ENVELOPE_CONFIG: Required<ProjectEnvelopeConfig> = {
  enabled: false,
  mode: 'threeLayer',
  timezone: 'Asia/Shanghai',
  commonHeaderField: 'commonHeader',
  bizHeaderField: 'bizHeader',
  bodyField: 'bizBody',
  commonHeaderTemplate: '{\n  "traceId": "{{__uuid32}}",\n  "timestamp": "{{__timestampSec}}"\n}',
  bizHeaderTemplate: '{\n  "sceneCode": "{{__sceneCode}}"\n}',
  customEnvelopeTemplate: '',
  httpHeaders: [],
  customVariables: [],
  onlyMethods: ['POST'],
  autoDetectWrapped: true,
};

export const normalizeProjectEnvelopeConfig = (
  cfg?: Partial<ProjectEnvelopeConfig> | null
): Required<ProjectEnvelopeConfig> => {
  const mode = cfg?.mode === 'customTemplate' ? 'customTemplate' : 'threeLayer';
  const timezone = (cfg?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const commonHeaderField = typeof cfg?.commonHeaderField === 'string'
    ? cfg.commonHeaderField.trim()
    : 'commonHeader';
  const bizHeaderField = typeof cfg?.bizHeaderField === 'string'
    ? cfg.bizHeaderField.trim()
    : 'bizHeader';
  const bodyField = (cfg?.bodyField || 'bizBody').trim() || 'bizBody';
  const httpHeaders: EnvelopeHttpHeaderItem[] = Array.isArray(cfg?.httpHeaders)
    ? cfg.httpHeaders.map(item => ({
      key: item?.key ?? '',
      value: item?.value ?? '',
      enabled: item?.enabled !== false,
      overrideExisting: Boolean(item?.overrideExisting),
    }))
    : [];
  const customVariables: EnvelopeCustomVariable[] = Array.isArray(cfg?.customVariables)
    ? cfg.customVariables.map(item => ({
      key: item?.key ?? '',
      mode: item?.mode === 'static' || item?.mode === 'script' ? item.mode : 'template',
      value: item?.value ?? '',
      valueType: item?.valueType === 'number' || item?.valueType === 'boolean' || item?.valueType === 'json' || item?.valueType === 'auto'
        ? item.valueType
        : 'string',
      allowEnvOverride: Boolean(item?.allowEnvOverride),
      enabled: item?.enabled !== false,
      description: item?.description ?? '',
    }))
    : [];

  return {
    enabled: Boolean(cfg?.enabled),
    mode,
    timezone,
    commonHeaderField,
    bizHeaderField,
    bodyField,
    commonHeaderTemplate: cfg?.commonHeaderTemplate ?? '{}',
    bizHeaderTemplate: cfg?.bizHeaderTemplate ?? '{}',
    customEnvelopeTemplate: cfg?.customEnvelopeTemplate ?? '',
    httpHeaders,
    customVariables,
    onlyMethods: Array.isArray(cfg?.onlyMethods) && cfg.onlyMethods.length > 0
      ? [...cfg.onlyMethods]
      : ['POST'],
    autoDetectWrapped: cfg?.autoDetectWrapped !== false,
  };
};

export interface EnvelopePresetDefinition {
  id: string;
  labelKey: string;
  descKey: string;
  config: Partial<ProjectEnvelopeConfig>;
}

// 常见内网多系统报文规范一键预设
export const ENVELOPE_PRESETS: EnvelopePresetDefinition[] = [
  {
    id: 'acmp_three_layer',
    labelKey: 'ACMP 三层 + 联动请求头规范',
    descKey: '适配网关 HTTP 头 + commonHeader + bizHeader + bizBody 全链路一致',
    config: {
      mode: 'threeLayer',
      timezone: 'Asia/Shanghai',
      commonHeaderField: 'commonHeader',
      bizHeaderField: 'bizHeader',
      bodyField: 'bizBody',
      onlyMethods: ['POST'],
      autoDetectWrapped: true,
      customVariables: [
        { key: 'senderId', mode: 'static', value: 'XXXXXXXX', valueType: 'string', allowEnvOverride: true, enabled: true, description: '调用方系统编号（可按环境覆盖）' },
        { key: 'callerApp', mode: 'static', value: 'ADIB', valueType: 'string', allowEnvOverride: true, enabled: true, description: '调用方应用标识（可按环境覆盖）' },
        { key: 'sourceIp', mode: 'static', value: '127.0.0.1', valueType: 'string', allowEnvOverride: true, enabled: true, description: '来源 IP（可按环境覆盖）' },
        { key: 'deviceId', mode: 'template', value: '{{__hex(32)}}', valueType: 'string', allowEnvOverride: true, enabled: true, description: '设备标识（可按环境覆盖）' },
        { key: 'sceneCode', mode: 'template', value: '{{__sceneCode}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '场景码（默认取原始英文场景码/路径末段）' },
        { key: 'traceId', mode: 'template', value: '{{__hex(32)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '32 位链路追踪号' },
        { key: 'spanId', mode: 'template', value: '{{__hex(16)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '16 位 Span 编号' },
        { key: 'reqTimestamp', mode: 'template', value: '{{__timestampSec}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '10 位秒级时间戳字符串' },
        { key: 'reqDate', mode: 'template', value: '{{__date}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '请求日期 YYYY-MM-DD' },
        { key: 'reqTime', mode: 'template', value: '{{__datetime}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '请求时间 YYYY-MM-DD HH:mm:ss' },
        { key: 'requestSn', mode: 'template', value: '{{__dateShort}}{{__randNum(10)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '16 位请求流水号' },
        { key: 'globalSeq', mode: 'template', value: '0101-0001-004000-{{__dateCompact}}{{__randNum(14)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '全局流水号' },
        { key: 'bizDuplicateCode', mode: 'template', value: '{{__dateCompact}}{{__randNum(14)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '业务防重码' },
      ],
      httpHeaders: [
        { key: 'x-trace-id', value: '{{traceId}}', enabled: true, overrideExisting: false },
        { key: 'x-span-id', value: '{{spanId}}', enabled: true, overrideExisting: false },
        { key: 'x-scene-code', value: '{{sceneCode}}', enabled: true, overrideExisting: false },
        { key: 'x-timestamp', value: '{{reqTimestamp}}', enabled: true, overrideExisting: false },
        { key: 'x-sender-id', value: '{{senderId}}', enabled: true, overrideExisting: false },
        { key: 'x-caller-app', value: '{{callerApp}}', enabled: true, overrideExisting: false },
      ],
      commonHeaderTemplate: JSON.stringify(
        {
          traceId: '{{traceId}}',
          spanId: '{{spanId}}',
          sceneCode: '{{sceneCode}}',
          senderId: '{{senderId}}',
          callerApp: '{{callerApp}}',
          sourceIp: '{{sourceIp}}',
          deviceId: '{{deviceId}}',
          ioType: 'O',
          locale: 'zh-CN',
          reqTimestamp: '{{reqTimestamp}}',
          crossServiceCode: '',
          srcSenderId: '{{senderId}}',
          srcVisitorSn: '{{requestSn}}',
          globalSeq: '{{globalSeq}}',
          requestSn: '{{requestSn}}',
        },
        null,
        2
      ),
      bizHeaderTemplate: JSON.stringify(
        {
          senderId: '{{senderId}}',
          custId: null,
          userId: null,
          sceneCode: '{{sceneCode}}',
          bizDuplicateCode: '{{bizDuplicateCode}}',
          outBatchNo: null,
          reqDate: '{{reqDate}}',
          reqTime: '{{reqTime}}',
          reqDept: null,
          reqTeller: null,
          legalCode: null,
          pageNum: null,
          pageSize: null,
          reqParamsMap: null,
          crossServiceCode: '',
        },
        null,
        2
      ),
    },
  },
  {
    id: 'esb_double_header',
    labelKey: '金融 ESB 双头规范',
    descKey: 'SYS_HEAD + APP_HEAD + BODY 标准银行总线结构',
    config: {
      mode: 'threeLayer',
      timezone: 'Asia/Shanghai',
      commonHeaderField: 'SYS_HEAD',
      bizHeaderField: 'APP_HEAD',
      bodyField: 'BODY',
      onlyMethods: ['POST'],
      autoDetectWrapped: true,
      customVariables: [
        { key: 'consumerId', mode: 'static', value: 'C001', valueType: 'string', allowEnvOverride: true, enabled: true, description: '消费方系统编号' },
        { key: 'seqNo', mode: 'template', value: '{{__dateCompact}}{{__randNum(12)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '20 位流水号' },
        { key: 'tranDate', mode: 'template', value: '{{__dateCompact}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '交易日期 YYYYMMDD' },
        { key: 'tranTimestamp', mode: 'template', value: '{{__formatDate("HHmmssSSS")}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '交易时间 HHmmssSSS' },
      ],
      httpHeaders: [],
      commonHeaderTemplate: JSON.stringify(
        {
          SERVICE_CODE: '{{__sceneCode}}',
          CONSUMER_ID: '{{consumerId}}',
          CONSUMER_SEQ_NO: '{{seqNo}}',
          TRAN_DATE: '{{tranDate}}',
          TRAN_TIMESTAMP: '{{tranTimestamp}}',
        },
        null,
        2
      ),
      bizHeaderTemplate: JSON.stringify(
        {
          BRANCH_ID: '000000',
          USER_ID: '999999',
        },
        null,
        2
      ),
    },
  },
  {
    id: 'simple_two_layer',
    labelKey: '极简两层规范 (head + body)',
    descKey: '省略业务头节点，仅输出 head 与 body 两层',
    config: {
      mode: 'threeLayer',
      timezone: 'Asia/Shanghai',
      commonHeaderField: 'head',
      bizHeaderField: '',
      bodyField: 'body',
      onlyMethods: ['POST'],
      autoDetectWrapped: true,
      customVariables: [
        { key: 'requestId', mode: 'template', value: '{{__uuid32}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '请求唯一标识' },
        { key: 'reqTime', mode: 'template', value: '{{__datetime}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '请求时间' },
      ],
      httpHeaders: [
        { key: 'X-Request-Id', value: '{{requestId}}', enabled: true, overrideExisting: false },
      ],
      commonHeaderTemplate: JSON.stringify(
        {
          requestId: '{{requestId}}',
          sceneCode: '{{__sceneCode}}',
          reqTime: '{{reqTime}}',
        },
        null,
        2
      ),
      bizHeaderTemplate: '{}',
    },
  },
  {
    id: 'custom_template_demo',
    labelKey: '自由外壳模板示例',
    descKey: '完全自定义任意层级结构，使用业务体占位符指定挂载位置',
    config: {
      mode: 'customTemplate',
      timezone: 'Asia/Shanghai',
      bodyField: 'data',
      onlyMethods: ['POST'],
      autoDetectWrapped: true,
      customVariables: [
        { key: 'traceId', mode: 'template', value: '{{__hex(32)}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '链路追踪号' },
        { key: 'timestamp', mode: 'template', value: '{{__timestampSec}}', valueType: 'string', allowEnvOverride: false, enabled: true, description: '秒级时间戳' },
      ],
      httpHeaders: [
        { key: 'x-trace-id', value: '{{traceId}}', enabled: true, overrideExisting: false },
      ],
      customEnvelopeTemplate: JSON.stringify(
        {
          meta: {
            traceId: '{{traceId}}',
            sceneCode: '{{__sceneCode}}',
            timestamp: '{{timestamp}}',
          },
          payload: {
            data: '{{$bizBody}}',
          },
        },
        null,
        2
      ),
    },
  },
];

export interface EnvelopeVariableSnapshot {
  key: string;
  value: string;
  rawValue: unknown;
  valueType: EnvelopeVariableValueType;
  source: 'static' | 'template' | 'script' | 'env';
}

export interface RenderedEnvelopeHttpHeader {
  key: string;
  value: string;
  overrideExisting: boolean;
}

export interface RequestEnvelopeContext {
  now: number;
  timezone: string;
  apiPath: string;
  shouldWrap: boolean;
  envelopeConfig: Required<ProjectEnvelopeConfig>;
  builtInContext: BuiltInFunctionContext;
  mergedVariables: ApidocVariable[];
  variableSnapshots: EnvelopeVariableSnapshot[];
  envelopeHttpHeaders: RenderedEnvelopeHttpHeader[];
}

// 精准推导英文场景码（兼容 OpenAPI 中英文标题互换后的存量与新同步接口）
export const resolveSceneCode = (apidoc: HttpNode): string => {
  const rawSummary = (apidoc.syncMeta?.rawSummary || '').trim();
  if (rawSummary && !HAS_CHINESE_REGEX.test(rawSummary)) {
    return rawSummary;
  }
  const operationId = (apidoc.syncMeta?.operationId || '').trim();
  if (operationId && !HAS_CHINESE_REGEX.test(operationId)) {
    return operationId;
  }
  const lastSummary = (apidoc.syncMeta?.lastSyncedSummary || '').trim();
  if (lastSummary && !HAS_CHINESE_REGEX.test(lastSummary)) {
    return lastSummary;
  }
  const firstDescLine = (apidoc.syncMeta?.lastSyncedDescription || '')
    .split(/\r?\n/)
    .map(l => l.trim())
    .find(Boolean) || '';
  if (firstDescLine && !HAS_CHINESE_REGEX.test(firstDescLine) && !/\s/.test(firstDescLine) && firstDescLine.length <= 120) {
    return firstDescLine;
  }
  const segments = getPathSegments(apidoc.item?.url?.path || '');
  if (segments.length > 0) {
    return segments[segments.length - 1];
  }
  return lastSummary || apidoc.info?.name || '';
};

const createBuiltInVariables = (
  apidoc: HttpNode,
  now: number,
  timezone: string
): ApidocVariable[] => {
  const uuid = generateUuid();
  const uuid32 = generateUuid32();
  const apiPath = apidoc.item?.url?.path || '';
  const segments = getPathSegments(apiPath);
  const pathLastSegment = segments.length > 0 ? segments[segments.length - 1] : '';
  const sceneCode = resolveSceneCode(apidoc);

  const entries: Array<{ name: string; type: ApidocVariable['type']; value: string }> = [
    { name: '__sceneCode', type: 'string', value: sceneCode },
    { name: '__rawSummary', type: 'string', value: (apidoc.syncMeta?.rawSummary || '').trim() },
    { name: '__operationId', type: 'string', value: (apidoc.syncMeta?.operationId || '').trim() },
    { name: '__apiName', type: 'string', value: apidoc.info?.name || '' },
    { name: '__apiPath', type: 'string', value: apiPath },
    { name: '__pathLastSegment', type: 'string', value: pathLastSegment },
    { name: '__method', type: 'string', value: (apidoc.item?.method || 'GET').toUpperCase() },
    { name: '__timestamp', type: 'number', value: String(now) },
    { name: '__timestampMs', type: 'string', value: String(now) },
    { name: '__timestampSec', type: 'string', value: String(Math.floor(now / 1000)) },
    { name: '__isoTime', type: 'string', value: new Date(now).toISOString() },
    { name: '__date', type: 'string', value: formatDateInTimezone(now, 'YYYY-MM-DD', timezone) },
    { name: '__datetime', type: 'string', value: formatDateInTimezone(now, 'YYYY-MM-DD HH:mm:ss', timezone) },
    { name: '__time', type: 'string', value: formatDateInTimezone(now, 'HH:mm:ss', timezone) },
    { name: '__dateCompact', type: 'string', value: formatDateInTimezone(now, 'YYYYMMDD', timezone) },
    { name: '__dateShort', type: 'string', value: formatDateInTimezone(now, 'yyMMdd', timezone) },
    { name: '__uuid', type: 'string', value: uuid },
    { name: '__uuid32', type: 'string', value: uuid32 },
  ];

  return entries.map(item => ({
    _id: `envelope_builtin_${item.name}`,
    projectId: apidoc.projectId || '',
    name: item.name,
    type: item.type,
    value: item.value,
    fileValue: { name: '', path: '', fileType: '' },
  }));
};

const coerceVariableValue = (
  val: unknown,
  valueType: EnvelopeVariableValueType,
  varKey: string
): unknown => {
  if (valueType === 'auto') return val;
  if (valueType === 'string') {
    if (val === null || val === undefined) return '';
    return typeof val === 'object' ? JSON.stringify(val) : String(val);
  }
  if (valueType === 'number') {
    if (typeof val === 'number') {
      if (!Number.isFinite(val)) {
        throw new Error(`自定义变量 "${varKey}" 无法转换为有效数字`);
      }
      return val;
    }
    const num = Number(val);
    if (!Number.isFinite(num)) {
      throw new Error(`自定义变量 "${varKey}" 的值 "${String(val)}" 无法转换为数字`);
    }
    return num;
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
      return json5.parse(str);
    } catch (error) {
      throw new Error(`自定义变量 "${varKey}" JSON 解析失败: ${(error as Error).message}`);
    }
  }
  return val;
};

const toApidocVariable = (
  name: string,
  val: unknown,
  projectId: string
): ApidocVariable => {
  let type: ApidocVariable['type'] = 'string';
  let serialized = '';
  if (val === null) {
    type = 'null';
    serialized = 'null';
  } else if (typeof val === 'number') {
    type = 'number';
    serialized = String(val);
  } else if (typeof val === 'boolean') {
    type = 'boolean';
    serialized = val ? 'true' : 'false';
  } else if (typeof val === 'string') {
    type = 'string';
    serialized = val;
  } else {
    type = 'any';
    serialized = `(${JSON.stringify(val) ?? 'null'})`;
  }
  return {
    _id: `envelope_custom_${name}`,
    projectId,
    name,
    type,
    value: serialized,
    fileValue: { name: '', path: '', fileType: '' },
  };
};

const formatPreviewString = (val: unknown): string => {
  if (val === null) return 'null';
  if (val === undefined) return '';
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
};

// 双端（Web / Tauri rquickjs）一致的纯计算辅助函数前缀
const buildSandboxedScriptWrapper = (userCode: string): string => {
  const trimmed = (userCode || '').trim();
  const isBlockBody = /\breturn\b/.test(trimmed) || trimmed.includes(';');
  const body = isBlockBody ? trimmed : `return (${trimmed});`;
  return `(() => {
    const padZero = (v, len = 2) => String(v ?? '').padStart(len, '0');
    const randNum = (len = 6) => {
      const n = Math.min(Math.max(Number(len) | 0, 1), 64);
      let s = '';
      for (let i = 0; i < n; i++) s += Math.floor(Math.random() * 10);
      return s;
    };
    const hex = (len = 16) => {
      const cs = '0123456789abcdef';
      const n = Math.min(Math.max(Number(len) | 0, 1), 128);
      let s = '';
      for (let i = 0; i < n; i++) s += cs[Math.floor(Math.random() * 16)];
      return s;
    };
    ${body}
  })()`;
};

const upsertVariable = (list: ApidocVariable[], item: ApidocVariable): void => {
  const idx = list.findIndex(v => v.name === item.name);
  if (idx >= 0) {
    list[idx] = item;
  } else {
    list.push(item);
  }
};

export const shouldEnvelopeApplyToNode = (
  apidoc: HttpNode,
  envelopeConfig: Required<ProjectEnvelopeConfig>,
  forceEnabled = false
): boolean => {
  if (!forceEnabled && !envelopeConfig.enabled) return false;
  if (!forceEnabled && apidoc.envelopeMode === 'disabled') return false;
  if (!forceEnabled) {
    const method = (apidoc.item?.method || 'GET').toUpperCase();
    const allowedMethods = (envelopeConfig.onlyMethods.length > 0
      ? envelopeConfig.onlyMethods
      : ['POST']).map(m => m.toUpperCase());
    if (!allowedMethods.includes(method)) return false;
  }
  const bodyMode = apidoc.item?.requestBody?.mode;
  if (bodyMode && bodyMode !== 'json' && bodyMode !== 'none') {
    return false;
  }
  return true;
};

// 构建单次请求的完整封装上下文快照（一次求值，HTTP Header + 报文头 + 业务体全局共享）
export const createRequestEnvelopeContext = async (params: {
  apidoc: HttpNode;
  envelopeConfig?: Partial<ProjectEnvelopeConfig> | null;
  baseVariables: ApidocVariable[];
  envVariableMap?: Record<string, unknown>;
  temporaryVariables?: ApidocVariable[];
  forceEnabled?: boolean;
}): Promise<RequestEnvelopeContext> => {
  const normalizedConfig = normalizeProjectEnvelopeConfig(params.envelopeConfig);
  const now = Date.now();
  const timezone = normalizedConfig.timezone || 'Asia/Shanghai';
  const apiPath = params.apidoc.item?.url?.path || '';
  const builtInContext: BuiltInFunctionContext = { now, timezone, apiPath };
  const builtInVars = createBuiltInVariables(params.apidoc, now, timezone);

  // 基础变量优先级：内置上下文 < 项目变量 & 环境变量
  const runningVars: ApidocVariable[] = [];
  for (const item of builtInVars) {
    upsertVariable(runningVars, item);
  }
  for (const item of params.baseVariables) {
    upsertVariable(runningVars, item);
  }

  const shouldWrap = shouldEnvelopeApplyToNode(params.apidoc, normalizedConfig, Boolean(params.forceEnabled));
  const variableSnapshots: EnvelopeVariableSnapshot[] = [];
  const envelopeHttpHeaders: RenderedEnvelopeHttpHeader[] = [];
  const envMap = params.envVariableMap || {};

  if (shouldWrap) {
    // 按序求值自定义变量，支持后面的变量引用前面的自定义变量与环境变量
    for (const item of normalizedConfig.customVariables) {
      if (!item || item.enabled === false) continue;
      const key = (item.key || '').trim();
      if (!key) continue;

      let rawVal: unknown;
      let source: EnvelopeVariableSnapshot['source'] = item.mode;

      const envVal = envMap[key];
      if (item.allowEnvOverride && envVal !== undefined && envVal !== null && String(envVal) !== '') {
        rawVal = envVal;
        source = 'env';
      } else if (item.mode === 'static') {
        rawVal = item.value ?? '';
        source = 'static';
      } else if (item.mode === 'script') {
        const scriptCode = (item.value || '').trim();
        if (!scriptCode) {
          rawVal = '';
        } else {
          const scopeObj = await getObjectVariable(runningVars);
          const wrappedCode = buildSandboxedScriptWrapper(scriptCode);
          const execRes = await execCode(wrappedCode, scopeObj);
          if (execRes.code !== 0) {
            throw new Error(`自定义变量 "${key}" 脚本执行失败：${execRes.msg}`);
          }
          rawVal = execRes.data;
        }
        source = 'script';
      } else {
        rawVal = await getCompiledTemplate(item.value ?? '', runningVars, builtInContext);
        source = 'template';
      }

      const coerced = coerceVariableValue(rawVal, item.valueType || 'string', key);
      upsertVariable(runningVars, toApidocVariable(key, coerced, params.apidoc.projectId || ''));
      variableSnapshots.push({
        key,
        value: formatPreviewString(coerced),
        rawValue: coerced,
        valueType: item.valueType || 'string',
        source,
      });
    }
  }

  // 前置脚本写入的单次请求临时变量保持最高优先级
  if (Array.isArray(params.temporaryVariables)) {
    for (const item of params.temporaryVariables) {
      upsertVariable(runningVars, item);
    }
  }

  // 在完整变量快照就绪后渲染封装联动 HTTP 请求头
  if (shouldWrap) {
    for (const h of normalizedConfig.httpHeaders) {
      if (!h || h.enabled === false) continue;
      const rawKey = (h.key || '').trim();
      if (!rawKey) continue;
      const compiledKey = String(await getCompiledTemplate(rawKey, runningVars, builtInContext)).trim();
      if (!compiledKey) continue;
      const compiledVal = await getCompiledTemplate(h.value ?? '', runningVars, builtInContext);
      const valStr = compiledVal === null || compiledVal === undefined
        ? ''
        : (typeof compiledVal === 'object' ? JSON.stringify(compiledVal) : String(compiledVal));
      envelopeHttpHeaders.push({
        key: compiledKey,
        value: valStr.replace(/[\r\n]+/g, ''),
        overrideExisting: Boolean(h.overrideExisting),
      });
    }
  }

  return {
    now,
    timezone,
    apiPath,
    shouldWrap,
    envelopeConfig: normalizedConfig,
    builtInContext,
    mergedVariables: runningVars,
    variableSnapshots,
    envelopeHttpHeaders,
  };
};

// 递归编译 JSON 对象中的所有字符串模板占位符（支持替换 {{$bizBody}} / {{__bizBody}}）
const compileTemplateObject = async (
  target: unknown,
  variables: ApidocVariable[],
  builtInCtx: BuiltInFunctionContext,
  bizBodyObj?: unknown,
  allowBizBodyToken = false
): Promise<unknown> => {
  if (typeof target === 'string') {
    if (allowBizBodyToken && PURE_BIZ_BODY_REGEX.test(target)) {
      return bizBodyObj;
    }
    return getCompiledTemplate(target, variables, builtInCtx);
  }
  if (Array.isArray(target)) {
    const out: unknown[] = [];
    for (const item of target) {
      out.push(await compileTemplateObject(item, variables, builtInCtx, bizBodyObj, allowBizBodyToken));
    }
    return out;
  }
  if (isPlainObject(target)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(target)) {
      out[key] = await compileTemplateObject(val, variables, builtInCtx, bizBodyObj, allowBizBodyToken);
    }
    return out;
  }
  return target;
};

// 使用 json5.parse 解析外壳模板（兼容注释）并编译变量
const parseAndCompileHeaderTemplate = async (
  templateStr: string,
  label: string,
  variables: ApidocVariable[],
  builtInCtx: BuiltInFunctionContext,
  bizBodyObj?: unknown,
  allowBizBodyToken = false
): Promise<Record<string, unknown>> => {
  const trimmed = (templateStr || '').trim();
  if (!trimmed) {
    return {};
  }
  let parsed: unknown;
  try {
    parsed = json5.parse(trimmed);
  } catch (error) {
    throw new Error(`公共报文封装失败（${label} JSON5 解析错误）：${(error as Error).message}`);
  }
  if (!isPlainObject(parsed)) {
    throw new Error(`公共报文封装失败：${label} 必须为 JSON 对象`);
  }
  try {
    const compiled = await compileTemplateObject(parsed, variables, builtInCtx, bizBodyObj, allowBizBodyToken);
    if (!isPlainObject(compiled)) {
      throw new Error(`${label} 编译结果不是 JSON 对象`);
    }
    return compiled;
  } catch (error) {
    throw new Error(`公共报文封装失败（${label} 变量编译异常）：${(error as Error).message}`);
  }
};

const isAlreadyWrappedBody = (
  bizBodyObj: unknown,
  envelopeConfig: Required<ProjectEnvelopeConfig>
): boolean => {
  if (!isPlainObject(bizBodyObj)) return false;

  if (envelopeConfig.mode === 'customTemplate') {
    const tplStr = (envelopeConfig.customEnvelopeTemplate || '').trim();
    if (tplStr) {
      try {
        const parsedTpl = json5.parse(tplStr);
        if (isPlainObject(parsedTpl)) {
          const tplKeys = Object.keys(parsedTpl);
          if (tplKeys.length >= 2 && tplKeys.every(k => k in bizBodyObj)) {
            return true;
          }
        }
      } catch {
        // 忽略解析异常，回退默认检测
      }
    }
  }

  const bodyField = (envelopeConfig.bodyField || 'bizBody').trim() || 'bizBody';
  const commonHeaderField = envelopeConfig.commonHeaderField.trim();
  const bizHeaderField = envelopeConfig.bizHeaderField.trim();
  const hasBody = bodyField in bizBodyObj;
  const hasHeader =
    (commonHeaderField && commonHeaderField in bizBodyObj) ||
    (bizHeaderField && bizHeaderField in bizBodyObj) ||
    'commonHeader' in bizBodyObj;
  return Boolean(hasBody && hasHeader);
};

export interface ApplyEnvelopeResult {
  wrapped: boolean;
  body: HttpRequestOptions['body'];
  envelopeHeaders: RenderedEnvelopeHttpHeader[];
  variableSnapshots: EnvelopeVariableSnapshot[];
}

// 在线调试发送前应用项目级公共报文自动加壳（支持自定义字段名与自由外壳模板）
export const applyProjectEnvelope = async (params: {
  apidoc: HttpNode;
  body: HttpRequestOptions['body'];
  envelopeConfig: ProjectEnvelopeConfig;
  variables: ApidocVariable[];
  context?: RequestEnvelopeContext;
  envVariableMap?: Record<string, unknown>;
  temporaryVariables?: ApidocVariable[];
  forceEnabled?: boolean;
}): Promise<ApplyEnvelopeResult> => {
  const { apidoc, body, envelopeConfig, variables } = params;
  const context = params.context || await createRequestEnvelopeContext({
    apidoc,
    envelopeConfig,
    baseVariables: variables,
    envVariableMap: params.envVariableMap,
    temporaryVariables: params.temporaryVariables,
    forceEnabled: params.forceEnabled,
  });

  if (!context.shouldWrap) {
    return {
      wrapped: false,
      body,
      envelopeHeaders: [],
      variableSnapshots: [],
    };
  }

  // 仅对 JSON 或空请求体自动加壳（不破坏 formdata / urlencoded / binary / raw）
  if (body && body.type !== 'json') {
    return {
      wrapped: false,
      body,
      envelopeHeaders: [],
      variableSnapshots: [],
    };
  }

  let bizBodyObj: unknown = {};
  if (body?.type === 'json' && body.value && body.value.trim()) {
    try {
      bizBodyObj = json5.parse(body.value);
    } catch (error) {
      throw new Error(`公共报文封装失败（业务体 JSON 解析错误）：${(error as Error).message}`);
    }
  }

  const cfg = context.envelopeConfig;
  // 防重复加壳：顶层已包含外壳结构时直接原样发送，仍保留联动变量和头
  if (cfg.autoDetectWrapped && isAlreadyWrappedBody(bizBodyObj, cfg)) {
    return {
      wrapped: false,
      body,
      envelopeHeaders: context.envelopeHttpHeaders,
      variableSnapshots: context.variableSnapshots,
    };
  }

  if (cfg.mode === 'customTemplate') {
    const customTpl = (cfg.customEnvelopeTemplate || '').trim();
    if (!customTpl) {
      throw new Error('公共报文封装失败：自由外壳模板不能为空');
    }
    const envelopePayload = await parseAndCompileHeaderTemplate(
      customTpl,
      '自由外壳模板',
      context.mergedVariables,
      context.builtInContext,
      bizBodyObj,
      true
    );
    return {
      wrapped: true,
      body: {
        type: 'json',
        value: JSON.stringify(envelopePayload),
      },
      envelopeHeaders: context.envelopeHttpHeaders,
      variableSnapshots: context.variableSnapshots,
    };
  }

  const bodyField = (cfg.bodyField || 'bizBody').trim() || 'bizBody';
  const commonHeaderField = cfg.commonHeaderField.trim();
  const bizHeaderField = cfg.bizHeaderField.trim();
  const envelopePayload: Record<string, unknown> = {};

  if (commonHeaderField) {
    envelopePayload[commonHeaderField] = await parseAndCompileHeaderTemplate(
      cfg.commonHeaderTemplate,
      `${commonHeaderField} 模板`,
      context.mergedVariables,
      context.builtInContext
    );
  }
  if (bizHeaderField) {
    envelopePayload[bizHeaderField] = await parseAndCompileHeaderTemplate(
      cfg.bizHeaderTemplate,
      `${bizHeaderField} 模板`,
      context.mergedVariables,
      context.builtInContext
    );
  }
  envelopePayload[bodyField] = bizBodyObj;

  return {
    wrapped: true,
    body: {
      type: 'json',
      value: JSON.stringify(envelopePayload),
    },
    envelopeHeaders: context.envelopeHttpHeaders,
    variableSnapshots: context.variableSnapshots,
  };
};

export interface PreviewEnvelopeResult {
  wrapped: boolean;
  bodyText: string;
  headers: RenderedEnvelopeHttpHeader[];
  variableSnapshots: EnvelopeVariableSnapshot[];
  resolvedSceneCode: string;
  samplePath: string;
}

const buildPreviewMockNode = (params: {
  sampleBizBody?: Record<string, unknown>;
  sampleSceneCode?: string;
  sampleApiPath?: string;
  sampleNode?: HttpNode | null;
}): { node: HttpNode; rawBodyText: string } => {
  if (params.sampleNode) {
    const rawJson = params.sampleNode.item?.requestBody?.rawJson?.trim()
      || JSON.stringify(params.sampleBizBody || { orderNo: 'ORD001', amount: 100 });
    return {
      node: params.sampleNode,
      rawBodyText: rawJson,
    };
  }
  const sampleBizBody = params.sampleBizBody || {
    sceneCode: '{{__sceneCode}}',
    orderNo: 'ORD001',
    amount: 100,
  };
  const rawBodyText = JSON.stringify(sampleBizBody);
  const mockNode = {
    _id: 'preview',
    projectId: '',
    pid: '',
    sort: 0,
    info: {
      name: '示例业务接口',
      description: '',
      version: '1.0',
      type: 'http' as const,
      creator: '',
      maintainer: '',
      deletePerson: '',
    },
    syncMeta: {
      managed: true,
      rawSummary: params.sampleSceneCode || 'base_common_holidayQry',
      lastSyncedSummary: '节假日查询',
    },
    item: {
      method: 'post' as const,
      url: { prefix: '', path: params.sampleApiPath || '/acmp/base_common_holidayQry' },
      paths: [],
      queryParams: [],
      headers: [],
      contentType: 'application/json' as const,
      requestBody: {
        mode: 'json' as const,
        rawJson: rawBodyText,
        formdata: [],
        urlencoded: [],
        raw: { data: '', dataType: 'text/plain' as const },
        binary: { mode: 'file' as const, varValue: '', binaryValue: { path: '', raw: '', id: '' } },
      },
      responseParams: [],
    },
    preRequest: { raw: '' },
    afterRequest: { raw: '' },
    createdAt: '',
    updatedAt: '',
    isDeleted: false,
  } as HttpNode;
  return { node: mockNode, rawBodyText };
};

// 增强实时预览：同时输出自定义变量求值明细、联动 HTTP Headers 与最终封装 JSON Body
export const previewProjectEnvelope = async (params: {
  envelopeConfig: ProjectEnvelopeConfig;
  variables: ApidocVariable[];
  envVariableMap?: Record<string, unknown>;
  sampleBizBody?: Record<string, unknown>;
  sampleSceneCode?: string;
  sampleApiPath?: string;
  sampleNode?: HttpNode | null;
}): Promise<PreviewEnvelopeResult> => {
  const { node, rawBodyText } = buildPreviewMockNode(params);
  const context = await createRequestEnvelopeContext({
    apidoc: node,
    envelopeConfig: { ...params.envelopeConfig, enabled: true },
    baseVariables: params.variables,
    envVariableMap: params.envVariableMap,
    forceEnabled: true,
  });

  // 业务体内部也采用同一份上下文编译占位符（验证全链路一致性）
  let compiledBodyStr = rawBodyText;
  try {
    const parsedSample = json5.parse(rawBodyText || '{}');
    const compiledSample = await compileTemplateObject(
      parsedSample,
      context.mergedVariables,
      context.builtInContext
    );
    compiledBodyStr = JSON.stringify(compiledSample);
  } catch {
    compiledBodyStr = rawBodyText;
  }

  const res = await applyProjectEnvelope({
    apidoc: node,
    body: {
      type: 'json',
      value: compiledBodyStr,
    },
    envelopeConfig: { ...params.envelopeConfig, enabled: true },
    variables: params.variables,
    context,
    forceEnabled: true,
  });

  let bodyText = '{}';
  if (res.body?.type === 'json') {
    bodyText = JSON.stringify(JSON.parse(res.body.value), null, 2);
  }

  return {
    wrapped: res.wrapped,
    bodyText,
    headers: res.envelopeHeaders,
    variableSnapshots: res.variableSnapshots,
    resolvedSceneCode: resolveSceneCode(node),
    samplePath: node.item?.url?.path || '',
  };
};

// 保留兼容导出：返回预览 JSON 字符串
export const previewProjectEnvelopeJson = async (params: {
  envelopeConfig: ProjectEnvelopeConfig;
  variables: ApidocVariable[];
  envVariableMap?: Record<string, unknown>;
  sampleBizBody?: Record<string, unknown>;
  sampleSceneCode?: string;
  sampleApiPath?: string;
}): Promise<string> => {
  const res = await previewProjectEnvelope(params);
  return res.bodyText;
};

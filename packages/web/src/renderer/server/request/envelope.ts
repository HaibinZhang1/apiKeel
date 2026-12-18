import json5 from 'json5';
import { nanoid } from 'nanoid/non-secure';
import type { ApidocVariable, HttpNode, HttpRequestOptions } from '@src/types';
import type { ProjectEnvelopeConfig } from '@src/types/project';
import { getCompiledTemplate } from '@/helper';

const isPlainObject = (val: unknown): val is Record<string, unknown> => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

const createBuiltInVariables = (apidoc: HttpNode): ApidocVariable[] => {
  const now = Date.now();
  const uuid = typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : nanoid();
  const sceneCode = apidoc.syncMeta?.lastSyncedSummary?.trim() || apidoc.info?.name || '';
  const entries: Array<{ name: string; type: ApidocVariable['type']; value: string }> = [
    { name: '__sceneCode', type: 'string', value: sceneCode },
    { name: '__apiName', type: 'string', value: apidoc.info?.name || '' },
    { name: '__apiPath', type: 'string', value: apidoc.item?.url?.path || '' },
    { name: '__timestamp', type: 'number', value: String(now) },
    { name: '__isoTime', type: 'string', value: new Date(now).toISOString() },
    { name: '__uuid', type: 'string', value: uuid },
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

// 递归编译 JSON 对象中的所有字符串模板占位符
const compileTemplateObject = async (
  target: unknown,
  variables: ApidocVariable[]
): Promise<unknown> => {
  if (typeof target === 'string') {
    return getCompiledTemplate(target, variables);
  }
  if (Array.isArray(target)) {
    const out: unknown[] = [];
    for (const item of target) {
      out.push(await compileTemplateObject(item, variables));
    }
    return out;
  }
  if (isPlainObject(target)) {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(target)) {
      out[key] = await compileTemplateObject(val, variables);
    }
    return out;
  }
  return target;
};

// 使用 json5.parse 解析外壳模板（兼容注释）并编译变量
const parseAndCompileHeaderTemplate = async (
  templateStr: string,
  label: string,
  variables: ApidocVariable[]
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
    const compiled = await compileTemplateObject(parsed, variables);
    if (!isPlainObject(compiled)) {
      throw new Error(`${label} 编译结果不是 JSON 对象`);
    }
    return compiled;
  } catch (error) {
    throw new Error(`公共报文封装失败（${label} 变量编译异常）：${(error as Error).message}`);
  }
};

export interface ApplyEnvelopeResult {
  wrapped: boolean;
  body: HttpRequestOptions['body'];
}

// 在线调试发送前应用项目级三层报文自动加壳（commonHeader + bizHeader + bizBody）
export const applyProjectEnvelope = async (params: {
  apidoc: HttpNode;
  body: HttpRequestOptions['body'];
  envelopeConfig: ProjectEnvelopeConfig;
  variables: ApidocVariable[];
}): Promise<ApplyEnvelopeResult> => {
  const { apidoc, body, envelopeConfig, variables } = params;
  if (!envelopeConfig?.enabled) {
    return { wrapped: false, body };
  }
  if (apidoc.envelopeMode === 'disabled') {
    return { wrapped: false, body };
  }

  const method = (apidoc.item?.method || 'GET').toUpperCase();
  const allowedMethods = (envelopeConfig.onlyMethods && envelopeConfig.onlyMethods.length > 0
    ? envelopeConfig.onlyMethods
    : ['POST']).map(m => m.toUpperCase());
  if (!allowedMethods.includes(method)) {
    return { wrapped: false, body };
  }

  // 仅对 JSON 或空请求体自动加壳（不破坏 formdata / urlencoded / binary / raw）
  const bodyMode = apidoc.item?.requestBody?.mode;
  if (body && body.type !== 'json') {
    return { wrapped: false, body };
  }
  if (!body && bodyMode !== 'json' && bodyMode !== 'none') {
    return { wrapped: false, body };
  }

  const bodyField = (envelopeConfig.bodyField || 'bizBody').trim() || 'bizBody';
  let bizBodyObj: unknown = {};
  if (body?.type === 'json' && body.value && body.value.trim()) {
    try {
      bizBodyObj = json5.parse(body.value);
    } catch (error) {
      throw new Error(`公共报文封装失败（业务体 JSON 解析错误）：${(error as Error).message}`);
    }
  }

  // 防重复加壳：顶层已包含 commonHeader 与 bodyField 时直接原样发送
  if (
    envelopeConfig.autoDetectWrapped !== false &&
    isPlainObject(bizBodyObj) &&
    'commonHeader' in bizBodyObj &&
    bodyField in bizBodyObj
  ) {
    return { wrapped: false, body };
  }

  const mergedVariables = variables.concat(createBuiltInVariables(apidoc));
  const commonHeader = await parseAndCompileHeaderTemplate(
    envelopeConfig.commonHeaderTemplate,
    'commonHeader 模板',
    mergedVariables
  );
  const bizHeader = await parseAndCompileHeaderTemplate(
    envelopeConfig.bizHeaderTemplate,
    'bizHeader 模板',
    mergedVariables
  );

  const envelopePayload: Record<string, unknown> = {
    commonHeader,
    bizHeader,
    [bodyField]: bizBodyObj,
  };

  return {
    wrapped: true,
    body: {
      type: 'json',
      value: JSON.stringify(envelopePayload),
    },
  };
};

// 用于配置页面实时预览最终三层报文 JSON
export const previewProjectEnvelopeJson = async (params: {
  envelopeConfig: ProjectEnvelopeConfig;
  variables: ApidocVariable[];
  sampleBizBody?: Record<string, unknown>;
  sampleSceneCode?: string;
  sampleApiPath?: string;
}): Promise<string> => {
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
      lastSyncedSummary: params.sampleSceneCode || 'ORDER_CREATE_V1',
    },
    item: {
      method: 'post' as const,
      url: { prefix: '', path: params.sampleApiPath || '/api/order/create' },
      paths: [],
      queryParams: [],
      headers: [],
      contentType: 'application/json' as const,
      requestBody: {
        mode: 'json' as const,
        rawJson: JSON.stringify(params.sampleBizBody || { orderNo: 'ORD001' }),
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

  const res = await applyProjectEnvelope({
    apidoc: mockNode,
    body: {
      type: 'json',
      value: JSON.stringify(params.sampleBizBody || { orderNo: 'ORD001', amount: 100 }),
    },
    envelopeConfig: { ...params.envelopeConfig, enabled: true },
    variables: params.variables,
  });
  if (res.body?.type === 'json') {
    return JSON.stringify(JSON.parse(res.body.value), null, 2);
  }
  return '{}';
};

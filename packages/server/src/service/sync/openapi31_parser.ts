import { createHash } from 'node:crypto';
import { got } from 'got';
import type { PlainResponse } from 'got';
import stableStringify from 'json-stable-stringify';
import JSON5 from 'json5';
import { nanoid } from 'nanoid';
import { validateTargetUrl } from '../../utils/url_security.js';
import type { RequestMethod } from '../../types/types.js';

export const MAX_OPENAPI_RESPONSE_BYTES = 20 * 1024 * 1024; // 20MB
const MAX_SCHEMA_DEPTH = 8;
const MAX_EXTRACT_FIELD_DEPTH = 8;
const MAX_EXTRACT_FIELDS = 500;
const MAX_ENUM_DISPLAY_ITEMS = 50;
const MAX_PRESERVED_ARRAY_ITEMS = 20;
const JSON_INDENT = '  ';
const HTTP_METHODS = ['get', 'post', 'put', 'delete', 'patch', 'head', 'options'] as const;

type PlainObject = Record<string, unknown>;

export interface ParsedParamItem {
  _id: string;
  key: string;
  type: 'string' | 'number' | 'boolean' | 'array' | 'object' | 'file';
  description: string;
  value: string;
  required: boolean;
  select: boolean;
}

export interface ParsedResponseItem {
  _id: string;
  title: string;
  statusCode: number;
  value: {
    dataType: string;
    strJson: string;
    text: string;
    file: { url: string; raw: string };
  };
}

export interface ParsedSchemaField {
  path: string;
  type: string;
  format?: string;
  required: boolean;
  nullable?: boolean;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  pattern?: string;
  enumValues?: string[];
  defaultValue?: string;
  description: string;
  example: string;
  deprecated?: boolean;
  readOnly?: boolean;
  writeOnly?: boolean;
}

export interface ParsedResponseSchemaGroup {
  statusCode: number;
  title: string;
  contentType: string;
  fields: ParsedSchemaField[];
}

export interface ParsedOperation {
  operationKey: string;
  operationId: string;
  deprecated: boolean;
  requestBodyRequired?: boolean;
  operationHash: string;
  method: RequestMethod;
  path: string;
  tag: string;
  rawSummary: string;
  summary: string;
  description: string;
  contentType: string;
  bodyMode: 'json' | 'raw' | 'formdata' | 'urlencoded' | 'binary' | 'none';
  rawJson: string;
  requestSchema?: PlainObject;
  pathFields: ParsedSchemaField[];
  queryFields: ParsedSchemaField[];
  headerFields: ParsedSchemaField[];
  formFields: ParsedSchemaField[];
  requestFields: ParsedSchemaField[];
  responseFields: ParsedResponseSchemaGroup[];
  formdata: ParsedParamItem[];
  urlencoded: ParsedParamItem[];
  rawBody: { data: string; dataType: string };
  paths: ParsedParamItem[];
  queryParams: ParsedParamItem[];
  headers: ParsedParamItem[];
  responseParams: ParsedResponseItem[];
}

export interface ParsedOpenApiResult {
  openApiVersion: string;
  title: string;
  docHash: string;
  totalOperations: number;
  filteredOperations: number;
  tags: string[];
  operations: ParsedOperation[];
  rawDocument: PlainObject;
}

const isPlainObject = (val: unknown): val is PlainObject => {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
};

const getIndent = (depth: number): string => JSON_INDENT.repeat(depth);

const normalizeComment = (text: string): string => {
  return text.replace(/\r?\n+/g, ' ').replace(/\*\//g, '* /').trim();
};

const makeSnippet = (text: string, maxLen = 200): string => {
  const compact = text.replace(/\s+/g, ' ').trim();
  return compact.length > maxLen ? `${compact.slice(0, maxLen)}...` : compact;
};

// 规范化路径前缀过滤规则
export const normalizePathPrefixes = (prefixes?: string[]): string[] => {
  if (!Array.isArray(prefixes)) return [];
  const normalized = prefixes
    .map(item => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean)
    .map(item => {
      let p = item.startsWith('/') ? item : `/${item}`;
      if (p.length > 1 && p.endsWith('/')) {
        p = p.slice(0, -1);
      }
      return p;
    });
  return Array.from(new Set(normalized)).sort();
};

export const shouldExcludePath = (path: string, normalizedPrefixes: string[]): boolean => {
  if (normalizedPrefixes.length === 0) return false;
  const target = path.startsWith('/') ? path : `/${path}`;
  return normalizedPrefixes.some(prefix => {
    if (prefix === '/') return true;
    return target === prefix || target.startsWith(`${prefix}/`);
  });
};

// 从 sourceUrl 与可选 baseUrlOverride 计算项目最终 BaseURL
export const resolveEffectiveBaseUrl = (sourceUrl: string, baseUrlOverride?: string): string => {
  const override = (baseUrlOverride || '').trim();
  if (override) {
    return override.replace(/\/+$/, '');
  }
  const parsed = new URL(sourceUrl.trim());
  return parsed.origin.replace(/\/+$/, '');
};

// 规范化 OpenAPI 3.1.0 Schema type（支持 ["string", "null"] 数组语法）
const normalizeSchemaType = (rawType: unknown): string | undefined => {
  if (typeof rawType === 'string') {
    return rawType;
  }
  if (Array.isArray(rawType)) {
    const nonNull = rawType.find(item => typeof item === 'string' && item !== 'null');
    if (typeof nonNull === 'string') return nonNull;
    if (rawType.includes('null')) return 'null';
  }
  return undefined;
};

const isNullOnlySchema = (schema: PlainObject): boolean => {
  if (schema.type === 'null') return true;
  if (Array.isArray(schema.type) && schema.type.length > 0 && schema.type.every(item => item === 'null')) {
    return true;
  }
  return false;
};

// 读取本地 JSON Pointer (#/components/schemas/...)
const getLocalPointer = (document: PlainObject, ref: string): unknown => {
  if (!ref.startsWith('#/')) return undefined;
  const segments = ref
    .slice(2)
    .split('/')
    .map(seg => seg.replace(/~1/g, '/').replace(/~0/g, '~'));
  let current: unknown = document;
  for (const seg of segments) {
    if (!isPlainObject(current) || !(seg in current)) {
      return undefined;
    }
    current = current[seg];
  }
  return current;
};

interface ResolvedSchemaResult {
  schema?: PlainObject;
  circular: boolean;
  visitedRefs: Set<string>;
}

// 解析 $ref，并保留 OpenAPI 3.1.0 旁路字段（如同级 description / example / examples / default）
const resolveRefWithSiblings = (
  value: unknown,
  document: PlainObject,
  visitedRefs: Set<string>
): ResolvedSchemaResult => {
  if (!isPlainObject(value)) {
    return { schema: undefined, circular: false, visitedRefs };
  }
  if (typeof value.$ref !== 'string') {
    return { schema: value, circular: false, visitedRefs };
  }
  const ref = value.$ref;
  if (visitedRefs.has(ref)) {
    return { schema: undefined, circular: true, visitedRefs };
  }
  const target = getLocalPointer(document, ref);
  if (!isPlainObject(target)) {
    return { schema: undefined, circular: false, visitedRefs };
  }
  const nextVisited = new Set(visitedRefs);
  nextVisited.add(ref);

  const nested = resolveRefWithSiblings(target, document, nextVisited);
  if (nested.circular || !nested.schema) {
    return nested;
  }

  // OpenAPI 3.1.0 允许 $ref 同级附带 description/summary/default/example/examples 等旁路元数据
  const merged: PlainObject = { ...nested.schema };
  for (const [key, siblingVal] of Object.entries(value)) {
    if (key === '$ref' || siblingVal === undefined) continue;
    merged[key] = siblingVal;
  }
  return {
    schema: merged,
    circular: false,
    visitedRefs: nested.visitedRefs,
  };
};

// 解析 Schema（含 $ref 旁路字段、allOf 合并、oneOf/anyOf 去 null 分支）
const resolveSchema = (
  rawSchema: unknown,
  document: PlainObject,
  visitedRefs: Set<string> = new Set()
): ResolvedSchemaResult => {
  const refResult = resolveRefWithSiblings(rawSchema, document, visitedRefs);
  if (refResult.circular || !refResult.schema) {
    return refResult;
  }
  const schema = refResult.schema;
  const activeVisited = refResult.visitedRefs;

  // 合并 allOf
  if (Array.isArray(schema.allOf) && schema.allOf.length > 0) {
    const merged: PlainObject = { ...schema };
    delete merged.allOf;
    const mergedProps: PlainObject = isPlainObject(merged.properties)
      ? { ...merged.properties }
      : {};
    const requiredSet = new Set<string>(
      Array.isArray(merged.required) ? merged.required.filter((r): r is string => typeof r === 'string') : []
    );
    let combinedVisited = activeVisited;

    for (const sub of schema.allOf) {
      const subRes = resolveSchema(sub, document, combinedVisited);
      combinedVisited = subRes.visitedRefs;
      if (!subRes.schema) continue;
      if (isPlainObject(subRes.schema.properties)) {
        Object.assign(mergedProps, subRes.schema.properties);
      }
      if (Array.isArray(subRes.schema.required)) {
        for (const reqKey of subRes.schema.required) {
          if (typeof reqKey === 'string') requiredSet.add(reqKey);
        }
      }
      if (!merged.type && subRes.schema.type) {
        merged.type = subRes.schema.type;
      }
      const inheritableKeys = [
        'format',
        'description',
        'example',
        'examples',
        'default',
        'const',
        'enum',
        'minLength',
        'maxLength',
        'minimum',
        'maximum',
        'exclusiveMinimum',
        'exclusiveMaximum',
        'multipleOf',
        'minItems',
        'maxItems',
        'uniqueItems',
        'pattern',
        'nullable',
        'deprecated',
        'readOnly',
        'writeOnly',
        'items',
        'contentMediaType',
      ] as const;
      for (const k of inheritableKeys) {
        if (merged[k] === undefined && subRes.schema[k] !== undefined) {
          merged[k] = subRes.schema[k];
        }
      }
    }
    if (Object.keys(mergedProps).length > 0) {
      merged.properties = mergedProps;
    }
    if (requiredSet.size > 0) {
      merged.required = Array.from(requiredSet);
    }
    return { schema: merged, circular: false, visitedRefs: combinedVisited };
  }

  // 处理 oneOf / anyOf：过滤纯 null 分支后取首个有效候选，并保留 nullable 与外层约束
  const unionCandidates = Array.isArray(schema.oneOf)
    ? schema.oneOf
    : Array.isArray(schema.anyOf)
      ? schema.anyOf
      : undefined;

  if (unionCandidates && unionCandidates.length > 0) {
    let hasNullBranch = false;
    let firstValidCandidate: ResolvedSchemaResult | undefined;

    for (const candidate of unionCandidates) {
      const candidateRes = resolveSchema(candidate, document, activeVisited);
      if (candidateRes.circular || !candidateRes.schema) continue;
      if (isNullOnlySchema(candidateRes.schema)) {
        hasNullBranch = true;
        continue;
      }
      if (!firstValidCandidate) {
        firstValidCandidate = candidateRes;
      }
    }

    if (firstValidCandidate?.schema) {
      const mergedCandidate: PlainObject = { ...firstValidCandidate.schema };
      if (hasNullBranch && mergedCandidate.nullable === undefined) {
        mergedCandidate.nullable = true;
      }
      const outerFallbackKeys = [
        'description',
        'example',
        'examples',
        'default',
        'deprecated',
        'readOnly',
        'writeOnly',
        'minLength',
        'maxLength',
        'minimum',
        'maximum',
        'exclusiveMinimum',
        'exclusiveMaximum',
        'multipleOf',
        'minItems',
        'maxItems',
        'uniqueItems',
        'pattern',
        'nullable',
      ] as const;
      for (const k of outerFallbackKeys) {
        if (schema[k] !== undefined && mergedCandidate[k] === undefined) {
          mergedCandidate[k] = schema[k];
        }
      }
      return {
        schema: mergedCandidate,
        circular: false,
        visitedRefs: firstValidCandidate.visitedRefs,
      };
    }
  }

  return { schema, circular: false, visitedRefs: activeVisited };
};

// 提取 OpenAPI 3.1.0 Schema 示例值（支持 const / example / examples[] / default / enum）
const getSchemaExampleValue = (schema: PlainObject): unknown => {
  if ('const' in schema && schema.const !== undefined) {
    return schema.const;
  }
  if ('example' in schema && schema.example !== undefined) {
    return schema.example;
  }
  if (Array.isArray(schema.examples) && schema.examples.length > 0 && schema.examples[0] !== undefined) {
    return schema.examples[0];
  }
  if ('default' in schema && schema.default !== undefined) {
    return schema.default;
  }
  if (Array.isArray(schema.enum) && schema.enum.length > 0 && schema.enum[0] !== undefined) {
    return schema.enum[0];
  }
  return undefined;
};

const getSchemaExampleAsString = (rawSchema: unknown, document: PlainObject): string => {
  const { schema } = resolveSchema(rawSchema, document);
  if (!schema) return '';
  const example = getSchemaExampleValue(schema);
  if (example === undefined || example === null) return '';
  return typeof example === 'string' ? example : JSON.stringify(example);
};

// 宽松匹配 JSON 媒体类型（兼容 application/json;charset=UTF-8 / *+json / */*）
const selectPreferredMediaEntry = (
  content: PlainObject | undefined
): { contentType: string; mediaType: PlainObject } | undefined => {
  if (!isPlainObject(content)) return undefined;
  const entries = Object.entries(content).filter(([, val]) => isPlainObject(val)) as Array<[string, PlainObject]>;
  if (entries.length === 0) return undefined;

  const exactJson = entries.find(([ct]) => ct.toLowerCase().trim() === 'application/json');
  if (exactJson) return { contentType: 'application/json', mediaType: exactJson[1] };

  const jsonWithCharset = entries.find(([ct]) => /^application\/json\s*;/i.test(ct.trim()));
  if (jsonWithCharset) return { contentType: 'application/json', mediaType: jsonWithCharset[1] };

  const plusJson = entries.find(([ct]) => /^application\/[a-z0-9.+-]+\+json(?:\s*;|$)/i.test(ct.trim()));
  if (plusJson) return { contentType: 'application/json', mediaType: plusJson[1] };

  const formData = entries.find(([ct]) => ct.toLowerCase().startsWith('multipart/form-data'));
  if (formData) return { contentType: 'multipart/form-data', mediaType: formData[1] };

  const urlencoded = entries.find(([ct]) => ct.toLowerCase().startsWith('application/x-www-form-urlencoded'));
  if (urlencoded) return { contentType: 'application/x-www-form-urlencoded', mediaType: urlencoded[1] };

  const wildcard = entries.find(([ct]) => ct.trim() === '*/*');
  if (wildcard) return { contentType: 'application/json', mediaType: wildcard[1] };

  const [firstCt, firstMedia] = entries[0];
  const baseCt = firstCt.split(';')[0].trim();
  return { contentType: baseCt, mediaType: firstMedia };
};

const formatJsonValueWithIndent = (value: unknown, depth: number): string => {
  const serialized = JSON.stringify(value, null, 2);
  if (serialized === undefined) return 'null';
  if (!serialized.includes('\n')) return serialized;
  return serialized
    .split('\n')
    .map((line, idx) => (idx === 0 ? line : `${getIndent(depth)}${line}`))
    .join('\n');
};

const isPrimitiveCompatible = (schemaType: string | undefined, value: unknown): boolean => {
  if (value === undefined) return false;
  switch (schemaType) {
  case 'string':
    return typeof value === 'string';
  case 'number':
  case 'integer':
    return typeof value === 'number' && Number.isFinite(value);
  case 'boolean':
    return typeof value === 'boolean';
  default:
    return false;
  }
};

const isValueCustomized = (existingVal: unknown, prevDefaultVal: unknown, newDefaultVal: unknown): boolean => {
  if (existingVal === undefined) return false;
  if (prevDefaultVal !== undefined) {
    return JSON.stringify(existingVal) !== JSON.stringify(prevDefaultVal);
  }
  return JSON.stringify(existingVal) !== JSON.stringify(newDefaultVal);
};

interface RenderJson5Options {
  depth?: number;
  maxDepth?: number;
  visitedRefs?: Set<string>;
  exampleValue?: unknown;
  existingValue?: unknown;
  prevDefaultValue?: unknown;
}

// 将 OpenAPI 3.1.0 Schema 渲染为带 @Schema 行内注释的 JSON5，支持对象与数组（含 arr[0] 及嵌套）递归保留人工调试值
export const renderSchemaToCommentedJson5 = (
  rawSchema: unknown,
  document: PlainObject,
  options: RenderJson5Options = {}
): string => {
  const depth = options.depth ?? 0;
  const maxDepth = options.maxDepth ?? MAX_SCHEMA_DEPTH;
  const visitedRefs = options.visitedRefs ?? new Set<string>();

  if (depth >= maxDepth) {
    return '{}';
  }

  const resolved = resolveSchema(rawSchema, document, visitedRefs);
  if (resolved.circular) {
    return '{} /* 循环引用 */';
  }
  const schema = resolved.schema;
  if (!schema) {
    return 'null';
  }

  const schemaType = normalizeSchemaType(schema.type);
  const schemaExample = options.exampleValue !== undefined
    ? options.exampleValue
    : getSchemaExampleValue(schema);

  // 1. Object 类型
  if (schemaType === 'object' || isPlainObject(schema.properties)) {
    const props = isPlainObject(schema.properties) ? Object.entries(schema.properties) : [];
    if (props.length === 0) {
      if (isPlainObject(options.existingValue) && Object.keys(options.existingValue).length > 0) {
        return formatJsonValueWithIndent(options.existingValue, depth);
      }
      if (schemaExample !== undefined) {
        return formatJsonValueWithIndent(schemaExample, depth);
      }
      return '{}';
    }

    const existingObj = isPlainObject(options.existingValue) ? options.existingValue : undefined;
    const prevObj = isPlainObject(options.prevDefaultValue) ? options.prevDefaultValue : undefined;
    const exampleObj = isPlainObject(schemaExample) ? schemaExample : undefined;

    const lines = props.map(([key, propSchemaRaw], idx) => {
      const propResolved = resolveSchema(propSchemaRaw, document, resolved.visitedRefs);
      const propDesc = typeof propResolved.schema?.description === 'string'
        ? propResolved.schema.description
        : isPlainObject(propSchemaRaw) && typeof propSchemaRaw.description === 'string'
          ? propSchemaRaw.description
          : '';
      const childValueText = renderSchemaToCommentedJson5(propSchemaRaw, document, {
        depth: depth + 1,
        maxDepth,
        visitedRefs: resolved.visitedRefs,
        exampleValue: exampleObj ? exampleObj[key] : undefined,
        existingValue: existingObj ? existingObj[key] : undefined,
        prevDefaultValue: prevObj ? prevObj[key] : undefined,
      });
      const suffix = idx === props.length - 1 ? '' : ',';
      const comment = propDesc ? ` // ${normalizeComment(propDesc)}` : '';
      return `${getIndent(depth + 1)}${JSON.stringify(key)}: ${childValueText}${suffix}${comment}`;
    });
    return `{\n${lines.join('\n')}\n${getIndent(depth)}}`;
  }

  // 2. Array 类型（递归保留已有数组元素，至少 arr[0]，并保留 Schema 注释）
  if (schemaType === 'array' || schema.items !== undefined) {
    const itemSchema = schema.items;
    if (!itemSchema) {
      if (Array.isArray(options.existingValue)) {
        return formatJsonValueWithIndent(options.existingValue, depth);
      }
      return '[]';
    }

    const existingArr = Array.isArray(options.existingValue) ? options.existingValue : undefined;
    const prevArr = Array.isArray(options.prevDefaultValue) ? options.prevDefaultValue : undefined;
    const exampleArr = Array.isArray(schemaExample) ? schemaExample : undefined;

    // 若人工显式将数组清空，保留空数组
    if (existingArr && existingArr.length === 0 && prevArr && prevArr.length > 0) {
      return '[]';
    }

    const itemResolved = resolveSchema(itemSchema, document, resolved.visitedRefs);
    const itemDesc = typeof itemResolved.schema?.description === 'string'
      ? itemResolved.schema.description
      : '';

    if (existingArr && existingArr.length > 0) {
      const limitedItems = existingArr.slice(0, MAX_PRESERVED_ARRAY_ITEMS);
      const renderedItems = limitedItems.map((el, idx) => {
        const itemText = renderSchemaToCommentedJson5(itemSchema, document, {
          depth: depth + 1,
          maxDepth,
          visitedRefs: resolved.visitedRefs,
          exampleValue: exampleArr ? exampleArr[idx] ?? exampleArr[0] : undefined,
          existingValue: el,
          prevDefaultValue: prevArr ? prevArr[idx] ?? prevArr[0] : undefined,
        });
        const suffix = idx === limitedItems.length - 1 ? '' : ',';
        const comment = idx === 0 && itemDesc ? ` // ${normalizeComment(itemDesc)}` : '';
        return `${getIndent(depth + 1)}${itemText}${suffix}${comment}`;
      });
      return `[\n${renderedItems.join('\n')}\n${getIndent(depth)}]`;
    }

    const firstItemText = renderSchemaToCommentedJson5(itemSchema, document, {
      depth: depth + 1,
      maxDepth,
      visitedRefs: resolved.visitedRefs,
      exampleValue: exampleArr ? exampleArr[0] : undefined,
    });
    const itemComment = itemDesc ? ` // ${normalizeComment(itemDesc)}` : '';
    return `[\n${getIndent(depth + 1)}${firstItemText}${itemComment}\n${getIndent(depth)}]`;
  }

  // 3. 基础类型（全部通过 JSON.stringify 序列化，避免未转义引号/换行）
  let defaultVal: unknown;
  if (schemaExample !== undefined) {
    defaultVal = schemaExample;
  } else {
    switch (schemaType) {
    case 'string':
      defaultVal = '';
      break;
    case 'number':
    case 'integer':
      defaultVal = 0;
      break;
    case 'boolean':
      defaultVal = false;
      break;
    default:
      defaultVal = null;
      break;
    }
  }

  if (
    isPrimitiveCompatible(schemaType, options.existingValue) &&
    isValueCustomized(options.existingValue, options.prevDefaultValue, defaultVal)
  ) {
    return JSON.stringify(options.existingValue);
  }

  if (typeof defaultVal === 'object' && defaultVal !== null) {
    return formatJsonValueWithIndent(defaultVal, depth);
  }
  return JSON.stringify(defaultVal);
};

const isFiniteNumber = (val: unknown): val is number => {
  return typeof val === 'number' && Number.isFinite(val);
};

const formatScalarValue = (val: unknown, maxLen = 200): string => {
  if (val === undefined || val === null) return '';
  const text = typeof val === 'string' ? val : JSON.stringify(val);
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
};

const extractSchemaNullable = (rawSchema: unknown, resolvedSchema?: PlainObject): boolean | undefined => {
  const check = (obj: unknown): boolean | undefined => {
    if (!isPlainObject(obj)) return undefined;
    if (Array.isArray(obj.type) && obj.type.includes('null')) return true;
    if (obj.type === 'null') return true;
    if (typeof obj.nullable === 'boolean') return obj.nullable;
    return undefined;
  };
  const fromResolved = check(resolvedSchema);
  if (fromResolved !== undefined) return fromResolved;
  return check(rawSchema);
};

const getSchemaExplicitExample = (schema: PlainObject): unknown => {
  if ('example' in schema && schema.example !== undefined) {
    return schema.example;
  }
  if (Array.isArray(schema.examples) && schema.examples.length > 0 && schema.examples[0] !== undefined) {
    return schema.examples[0];
  }
  if ('const' in schema && schema.const !== undefined) {
    return schema.const;
  }
  return undefined;
};

const extractParameterExample = (paramOrMedia: PlainObject): unknown => {
  if ('example' in paramOrMedia && paramOrMedia.example !== undefined) {
    return paramOrMedia.example;
  }
  if (isPlainObject(paramOrMedia.examples)) {
    for (const entry of Object.values(paramOrMedia.examples)) {
      if (isPlainObject(entry) && 'value' in entry && entry.value !== undefined) {
        return entry.value;
      }
    }
  }
  return undefined;
};

const mapOpenApiTypeToParamType = (
  schemaType: string | undefined,
  isFile = false
): ParsedParamItem['type'] => {
  if (isFile) return 'file';
  switch (schemaType) {
  case 'integer':
  case 'number':
    return 'number';
  case 'boolean':
    return 'boolean';
  case 'array':
    return 'array';
  case 'object':
    return 'object';
  default:
    return 'string';
  }
};

interface BuildSchemaFieldExtraMeta {
  description?: string;
  example?: unknown;
  deprecated?: boolean;
}

// 将单个 OpenAPI 3.1.0 Schema 构建为带完整约束信息的 ParsedSchemaField
const buildSchemaField = (
  fieldPath: string,
  rawSchema: unknown,
  document: PlainObject,
  visitedRefs: Set<string>,
  required: boolean,
  extraMeta?: BuildSchemaFieldExtraMeta
): { field: ParsedSchemaField; resolved: ResolvedSchemaResult; baseType: string } => {
  const propResolved = resolveSchema(rawSchema, document, visitedRefs);
  const propSchema = propResolved.schema;

  const isBinaryFile = Boolean(
    !propResolved.circular &&
    propSchema &&
    ((normalizeSchemaType(propSchema.type) === 'string' && propSchema.format === 'binary') ||
      Boolean(propSchema.contentMediaType))
  );

  const propType = propResolved.circular
    ? 'object'
    : isBinaryFile
      ? 'file'
      : (normalizeSchemaType(propSchema?.type) ||
        (isPlainObject(propSchema?.properties)
          ? 'object'
          : propSchema?.items !== undefined
            ? 'array'
            : isPlainObject(propSchema?.additionalProperties)
              ? 'object'
              : 'any'));

  let displayType = propType;
  let itemSchemaForConstraints: PlainObject | undefined;

  if (propType === 'array' && propSchema?.items !== undefined) {
    const itemRes = resolveSchema(propSchema.items, document, propResolved.visitedRefs);
    const itemSchema = itemRes.schema;
    const itemType = itemRes.circular
      ? 'object'
      : (normalizeSchemaType(itemSchema?.type) ||
        (isPlainObject(itemSchema?.properties)
          ? 'object'
          : itemSchema?.items !== undefined
            ? 'array'
            : 'any'));
    const itemFormat = !itemRes.circular && typeof itemSchema?.format === 'string' && itemSchema.format.trim()
      ? itemSchema.format.trim()
      : '';
    displayType = itemFormat ? `array<${itemType} (${itemFormat})>` : `array<${itemType}>`;
    if (!itemRes.circular && itemSchema && itemType !== 'object' && !isPlainObject(itemSchema.properties)) {
      itemSchemaForConstraints = itemSchema;
    }
  } else if (
    propType === 'object' &&
    !propResolved.circular &&
    propSchema &&
    !isPlainObject(propSchema.properties) &&
    isPlainObject(propSchema.additionalProperties)
  ) {
    const valRes = resolveSchema(propSchema.additionalProperties, document, propResolved.visitedRefs);
    const valSchema = valRes.schema;
    let valType = valRes.circular
      ? 'object'
      : (normalizeSchemaType(valSchema?.type) ||
        (isPlainObject(valSchema?.properties)
          ? 'object'
          : valSchema?.items !== undefined
            ? 'array'
            : 'any'));
    if (!valRes.circular && valType === 'array' && valSchema?.items !== undefined) {
      const arrItemRes = resolveSchema(valSchema.items, document, valRes.visitedRefs);
      const arrItemType = arrItemRes.circular
        ? 'object'
        : (normalizeSchemaType(arrItemRes.schema?.type) ||
          (isPlainObject(arrItemRes.schema?.properties) ? 'object' : 'any'));
      valType = `array<${arrItemType}>`;
    }
    displayType = `map<${valType}>`;
  }

  const format = !propResolved.circular && propSchema
    ? (typeof propSchema.format === 'string' && propSchema.format.trim()
      ? propSchema.format.trim()
      : typeof propSchema.contentMediaType === 'string' && propSchema.contentMediaType.trim()
        ? propSchema.contentMediaType.trim()
        : '')
    : '';

  const nullable = propResolved.circular ? undefined : extractSchemaNullable(rawSchema, propSchema);

  const minLength = propSchema && isFiniteNumber(propSchema.minLength) ? propSchema.minLength : undefined;
  const maxLength = propSchema && isFiniteNumber(propSchema.maxLength) ? propSchema.maxLength : undefined;

  let minimum = propSchema && isFiniteNumber(propSchema.minimum) ? propSchema.minimum : undefined;
  let maximum = propSchema && isFiniteNumber(propSchema.maximum) ? propSchema.maximum : undefined;
  let exclusiveMinimum = propSchema && isFiniteNumber(propSchema.exclusiveMinimum) ? propSchema.exclusiveMinimum : undefined;
  let exclusiveMaximum = propSchema && isFiniteNumber(propSchema.exclusiveMaximum) ? propSchema.exclusiveMaximum : undefined;

  // 兼容 OpenAPI 3.0.x boolean 形态的 exclusiveMinimum / exclusiveMaximum
  if (propSchema?.exclusiveMinimum === true && minimum !== undefined) {
    exclusiveMinimum = minimum;
    minimum = undefined;
  }
  if (propSchema?.exclusiveMaximum === true && maximum !== undefined) {
    exclusiveMaximum = maximum;
    maximum = undefined;
  }

  const multipleOf = propSchema && isFiniteNumber(propSchema.multipleOf) ? propSchema.multipleOf : undefined;
  const minItems = propSchema && isFiniteNumber(propSchema.minItems) ? propSchema.minItems : undefined;
  const maxItems = propSchema && isFiniteNumber(propSchema.maxItems) ? propSchema.maxItems : undefined;
  const uniqueItems = propSchema?.uniqueItems === true ? true : undefined;
  const pattern = propSchema && typeof propSchema.pattern === 'string' ? propSchema.pattern : '';

  let enumValues: string[] = [];
  const rawEnumSource = Array.isArray(propSchema?.enum) && propSchema.enum.length > 0
    ? propSchema.enum
    : Array.isArray(itemSchemaForConstraints?.enum) && itemSchemaForConstraints.enum.length > 0
      ? itemSchemaForConstraints.enum
      : undefined;
  if (rawEnumSource) {
    enumValues = rawEnumSource
      .filter(v => v !== undefined)
      .slice(0, MAX_ENUM_DISPLAY_ITEMS)
      .map(v => (typeof v === 'string' ? v : JSON.stringify(v)));
  } else if (propSchema && 'const' in propSchema && propSchema.const !== undefined) {
    enumValues = [formatScalarValue(propSchema.const)];
  }

  const defaultValue = propSchema && 'default' in propSchema && propSchema.default !== undefined
    ? formatScalarValue(propSchema.default)
    : '';

  const explicitExample = extraMeta?.example !== undefined
    ? extraMeta.example
    : propSchema
      ? getSchemaExplicitExample(propSchema)
      : undefined;
  const example = formatScalarValue(explicitExample);

  const rawDesc = extraMeta?.description && extraMeta.description.trim()
    ? extraMeta.description
    : typeof propSchema?.description === 'string'
      ? propSchema.description
      : isPlainObject(rawSchema) && typeof rawSchema.description === 'string'
        ? rawSchema.description
        : '';

  const deprecated = Boolean(
    extraMeta?.deprecated ||
    propSchema?.deprecated ||
    (isPlainObject(rawSchema) && rawSchema.deprecated)
  );
  const readOnly = Boolean(propSchema?.readOnly);
  const writeOnly = Boolean(propSchema?.writeOnly);

  const field: ParsedSchemaField = {
    path: fieldPath,
    type: displayType,
    format,
    required,
    nullable,
    minLength,
    maxLength,
    minimum,
    maximum,
    exclusiveMinimum,
    exclusiveMaximum,
    multipleOf,
    minItems,
    maxItems,
    uniqueItems,
    pattern,
    enumValues,
    defaultValue,
    description: normalizeComment(rawDesc),
    example,
    deprecated,
    readOnly,
    writeOnly,
  };

  return { field, resolved: propResolved, baseType: propType };
};

// 从 OpenAPI 3.1.0 Schema 提取扁平化字段清单（含长度/范围/枚举/正则/默认值等约束，供只读接口文档表格展示）
export const extractSchemaFields = (
  rawSchema: unknown,
  document: PlainObject
): ParsedSchemaField[] => {
  const fields: ParsedSchemaField[] = [];
  const walk = (
    nodeSchema: unknown,
    prefix: string,
    depth: number,
    visitedRefs: Set<string>
  ): void => {
    if (depth > MAX_EXTRACT_FIELD_DEPTH || fields.length >= MAX_EXTRACT_FIELDS) {
      return;
    }
    const resolved = resolveSchema(nodeSchema, document, visitedRefs);
    if (resolved.circular || !resolved.schema) {
      return;
    }
    const schema = resolved.schema;
    const schemaType = normalizeSchemaType(schema.type);
    if (schemaType === 'object' || isPlainObject(schema.properties)) {
      const props = isPlainObject(schema.properties) ? Object.entries(schema.properties) : [];
      const requiredList = Array.isArray(schema.required)
        ? schema.required.filter((item): item is string => typeof item === 'string')
        : [];
      for (const [key, propSchemaRaw] of props) {
        if (fields.length >= MAX_EXTRACT_FIELDS) break;
        const fieldPath = prefix ? `${prefix}.${key}` : key;
        const built = buildSchemaField(
          fieldPath,
          propSchemaRaw,
          document,
          resolved.visitedRefs,
          requiredList.includes(key)
        );
        fields.push(built.field);
        const propSchema = built.resolved.schema;
        if (!built.resolved.circular && propSchema) {
          if (built.baseType === 'object' || isPlainObject(propSchema.properties)) {
            walk(propSchema, fieldPath, depth + 1, built.resolved.visitedRefs);
          } else if (built.baseType === 'array' && propSchema.items !== undefined) {
            walk(propSchema.items, `${fieldPath}[]`, depth + 1, built.resolved.visitedRefs);
          }
        }
      }
      if (props.length === 0 && isPlainObject(schema.additionalProperties)) {
        const valRes = resolveSchema(schema.additionalProperties, document, resolved.visitedRefs);
        if (!valRes.circular && valRes.schema) {
          const valType = normalizeSchemaType(valRes.schema.type);
          if (valType === 'object' || isPlainObject(valRes.schema.properties) || isPlainObject(valRes.schema.additionalProperties)) {
            walk(valRes.schema, prefix ? `${prefix}.*` : '*', depth + 1, valRes.visitedRefs);
          } else if (valType === 'array' && valRes.schema.items !== undefined) {
            walk(valRes.schema.items, prefix ? `${prefix}.*[]` : '*[]', depth + 1, valRes.visitedRefs);
          }
        }
      }
    } else if (schemaType === 'array' && schema.items !== undefined) {
      const itemRes = resolveSchema(schema.items, document, resolved.visitedRefs);
      const itemSchema = itemRes.schema;
      const itemType = itemRes.circular ? 'object' : normalizeSchemaType(itemSchema?.type);
      const itemIsObject = Boolean(
        !itemRes.circular &&
        itemSchema &&
        (isPlainObject(itemSchema.properties) || itemType === 'object' || isPlainObject(itemSchema.additionalProperties))
      );
      const itemIsArray = Boolean(!itemRes.circular && itemSchema && (itemType === 'array' || itemSchema.items !== undefined));
      if (!prefix) {
        const hasArrayMeta =
          isFiniteNumber(schema.minItems) ||
          isFiniteNumber(schema.maxItems) ||
          schema.uniqueItems === true ||
          (!itemIsObject && !itemIsArray);
        if (hasArrayMeta) {
          const rootArr = buildSchemaField('[]', schema, document, resolved.visitedRefs, false);
          fields.push(rootArr.field);
        }
      }
      if (itemIsObject || itemIsArray) {
        walk(schema.items, prefix ? `${prefix}[]` : '[]', depth + 1, resolved.visitedRefs);
      }
    } else if (!prefix) {
      const rootScalar = buildSchemaField('(root)', schema, document, resolved.visitedRefs, false);
      fields.push(rootScalar.field);
    }
  };
  walk(rawSchema, '', 0, new Set());
  return fields;
};

// 从 renderSchemaToCommentedJson5 生成的模板提取各路径行尾注释
const extractTemplateComments = (templateJson5: string): Map<string, string> => {
  const comments = new Map<string, string>();
  const lines = (templateJson5 || '').split(/\r?\n/);
  const stack: Array<{ kind: 'object' | 'array'; key: string }> = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // 分离字符串外的 // 行尾注释
    let inString = false;
    let escaped = false;
    let commentIdx = -1;
    for (let i = 0; i < trimmed.length - 1; i++) {
      const ch = trimmed[i];
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\' && inString) {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = !inString;
        continue;
      }
      if (!inString && ch === '/' && trimmed[i + 1] === '/') {
        commentIdx = i;
        break;
      }
    }

    const codePart = (commentIdx >= 0 ? trimmed.slice(0, commentIdx) : trimmed).trim();
    const commentPart = commentIdx >= 0 ? trimmed.slice(commentIdx + 2).trim() : '';

    if (codePart.startsWith('}') || codePart.startsWith(']')) {
      if (stack.length > 0) stack.pop();
      continue;
    }

    const keyMatch = codePart.match(/^"((?:\\.|[^"\\])*)"\s*:\s*(.*)$/);
    if (keyMatch) {
      let keyName = keyMatch[1];
      try {
        keyName = JSON.parse(`"${keyMatch[1]}"`);
      } catch {
        // 保持原始键名
      }
      const rest = keyMatch[2].trim();
      const parentPath = stack
        .map(frame => frame.key)
        .filter(Boolean)
        .join('.')
        .replace(/\.\[\]/g, '[]');
      const fullPath = parentPath ? `${parentPath}.${keyName}` : keyName;
      if (commentPart) {
        comments.set(fullPath, commentPart);
      }
      if (rest.startsWith('{') && !rest.endsWith('}') && !rest.endsWith('},')) {
        stack.push({ kind: 'object', key: keyName });
      } else if (rest.startsWith('[') && !rest.endsWith(']') && !rest.endsWith('],')) {
        stack.push({ kind: 'array', key: `${keyName}[]` });
      }
    } else if (codePart.startsWith('{') && !codePart.endsWith('}') && !codePart.endsWith('},')) {
      stack.push({ kind: 'object', key: '' });
    } else if (codePart.startsWith('[') && !codePart.endsWith(']') && !codePart.endsWith('],')) {
      stack.push({ kind: 'array', key: '[]' });
    }
  }
  return comments;
};

const isValueTypeCompatible = (templateVal: unknown, existingVal: unknown): boolean => {
  if (existingVal === undefined) return false;
  if (templateVal === null) return true;
  if (Array.isArray(templateVal)) return Array.isArray(existingVal);
  if (isPlainObject(templateVal)) return isPlainObject(existingVal);
  return typeof templateVal === typeof existingVal;
};

// 按最新接口文档 JSON5 模板对齐用户调试用例请求体（保留兼容字段的用户取值与最新注释）
export const alignJson5WithDocTemplate = (
  templateJson5: string,
  existingJson5?: string,
  fieldDescriptions?: Array<{ path: string; description: string }>
): string => {
  const cleanTemplate = (templateJson5 || '').trim();
  if (!cleanTemplate) {
    return existingJson5 || '';
  }
  if (!existingJson5 || !existingJson5.trim()) {
    return templateJson5;
  }

  let templateObj: unknown;
  try {
    templateObj = JSON5.parse(cleanTemplate);
  } catch {
    return templateJson5;
  }

  let existingObj: unknown;
  try {
    existingObj = JSON5.parse(existingJson5);
  } catch (err) {
    throw new Error(`当前请求体 JSON 格式有误，请修正后再同步字段：${(err as Error).message}`);
  }

  const commentMap = extractTemplateComments(templateJson5);
  for (const field of fieldDescriptions || []) {
    if (field?.path && field.description && !commentMap.has(field.path)) {
      commentMap.set(field.path, normalizeComment(field.description));
    }
  }

  const renderNode = (
    tVal: unknown,
    eVal: unknown,
    fieldPath: string,
    depth: number
  ): string => {
    if (depth >= MAX_SCHEMA_DEPTH) {
      return formatJsonValueWithIndent(isValueTypeCompatible(tVal, eVal) ? eVal : tVal, depth);
    }

    if (isPlainObject(tVal)) {
      const entries = Object.entries(tVal);
      if (entries.length === 0) {
        if (isPlainObject(eVal) && Object.keys(eVal).length > 0) {
          return formatJsonValueWithIndent(eVal, depth);
        }
        return '{}';
      }
      const existingMap = isPlainObject(eVal) ? eVal : undefined;
      const lines = entries.map(([key, childTemplate], idx) => {
        const childPath = fieldPath ? `${fieldPath}.${key}` : key;
        const childExisting = existingMap ? existingMap[key] : undefined;
        const rendered = renderNode(childTemplate, childExisting, childPath, depth + 1);
        const suffix = idx === entries.length - 1 ? '' : ',';
        const comment = commentMap.get(childPath);
        const commentSuffix = comment ? ` // ${comment}` : '';
        return `${getIndent(depth + 1)}${JSON.stringify(key)}: ${rendered}${suffix}${commentSuffix}`;
      });
      return `{\n${lines.join('\n')}\n${getIndent(depth)}}`;
    }

    if (Array.isArray(tVal)) {
      if (tVal.length === 0) {
        return Array.isArray(eVal) ? formatJsonValueWithIndent(eVal, depth) : '[]';
      }
      const itemTemplate = tVal[0];
      const arrayPath = `${fieldPath}[]`;
      if (Array.isArray(eVal)) {
        if (eVal.length === 0) return '[]';
        const limited = eVal.slice(0, MAX_PRESERVED_ARRAY_ITEMS);
        const lines = limited.map((el, idx) => {
          const rendered = renderNode(itemTemplate, el, arrayPath, depth + 1);
          const suffix = idx === limited.length - 1 ? '' : ',';
          return `${getIndent(depth + 1)}${rendered}${suffix}`;
        });
        return `[\n${lines.join('\n')}\n${getIndent(depth)}]`;
      }
      const single = renderNode(itemTemplate, undefined, arrayPath, depth + 1);
      return `[\n${getIndent(depth + 1)}${single}\n${getIndent(depth)}]`;
    }

    if (isValueTypeCompatible(tVal, eVal)) {
      return JSON.stringify(eVal);
    }
    return JSON.stringify(tVal);
  };

  return renderNode(templateObj, existingObj, '', 0);
};

// 安全地用旧 rawJson + 上次同步基线与新 Schema 合并出保留人工调试值的 JSON5
export const mergeRawJsonWithExistingValues = (
  requestSchema: PlainObject | undefined,
  document: PlainObject,
  freshRawJson: string,
  existingRawJson?: string,
  lastSyncedRawJson?: string
): string => {
  if (!requestSchema || !existingRawJson || !existingRawJson.trim()) {
    return freshRawJson;
  }
  try {
    const existingObj = JSON5.parse(existingRawJson);
    let prevDefaultObj: unknown = undefined;
    if (lastSyncedRawJson && lastSyncedRawJson.trim()) {
      try {
        prevDefaultObj = JSON5.parse(lastSyncedRawJson);
      } catch {
        prevDefaultObj = undefined;
      }
    }
    return renderSchemaToCommentedJson5(requestSchema, document, {
      existingValue: existingObj,
      prevDefaultValue: prevDefaultObj,
    });
  } catch {
    // 若旧 rawJson 本身语法损坏，安全降级为最新 Schema 重建
    return freshRawJson;
  }
};

const createParamProperty = (
  key: string,
  value = '',
  description = '',
  required = false,
  type: ParsedParamItem['type'] = 'string'
): ParsedParamItem => ({
  _id: nanoid(),
  key,
  type,
  description,
  value,
  required,
  select: true,
});

const normalizeResponseStatusCode = (rawCode: string): number | undefined => {
  if (/^\d{3}$/.test(rawCode)) return Number(rawCode);
  if (rawCode === 'default') return 200;
  return undefined;
};

// 带 SSRF 防护、无重定向、20MB 上限与“假 200”校验的拉取器
export const fetchAndValidateOpenApi = async (options: {
  sourceUrl: string;
  headers?: Array<{ key: string; value: string; enabled?: boolean }>;
  timeoutMs?: number;
}): Promise<PlainObject> => {
  const sourceUrl = (options.sourceUrl || '').trim();
  if (!sourceUrl) {
    throw new Error('请填写 OpenAPI 文档地址（/v3/api-docs）');
  }
  const security = validateTargetUrl(sourceUrl);
  if (!security.valid) {
    throw new Error(security.error || '目标地址未通过安全校验');
  }

  const reqHeaders: Record<string, string> = {
    accept: 'application/json, */*;q=0.8',
    'user-agent': 'ApiKeel-OpenApiSync/1.0',
  };
  for (const item of options.headers || []) {
    if (item.enabled === false) continue;
    const key = (item.key || '').trim();
    if (!key) continue;
    reqHeaders[key] = item.value ?? '';
  }

  const timeoutMs = Math.min(Math.max(options.timeoutMs || 15000, 1000), 60000);
  const stream = got.stream(sourceUrl, {
    method: 'GET',
    headers: reqHeaders,
    followRedirect: false,
    throwHttpErrors: false,
    retry: { limit: 0 },
    timeout: { request: timeoutMs },
  });

  let statusCode = 0;
  let contentType = '';
  const chunks: Buffer[] = [];
  let totalBytes = 0;

  await new Promise<void>((resolve, reject) => {
    let settled = false;
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      stream.destroy();
      reject(err);
    };

    stream.on('response', (res: PlainResponse) => {
      statusCode = res.statusCode;
      contentType = String(res.headers['content-type'] || '');
      const declaredLength = Number(res.headers['content-length'] || 0);
      if (declaredLength > MAX_OPENAPI_RESPONSE_BYTES) {
        fail(new Error(`OpenAPI 文档体积超过限制（最大 20MB，响应声明 ${(declaredLength / 1024 / 1024).toFixed(1)}MB）`));
      }
    });

    stream.on('data', (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > MAX_OPENAPI_RESPONSE_BYTES) {
        fail(new Error('OpenAPI 文档体积超过限制（最大 20MB）'));
        return;
      }
      chunks.push(chunk);
    });

    stream.on('end', () => {
      if (settled) return;
      settled = true;
      resolve();
    });

    stream.on('error', (err: Error) => {
      fail(new Error(`拉取 OpenAPI 文档失败: ${err.message}`));
    });
  });

  const rawText = Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '').trim();

  if (statusCode >= 300 && statusCode < 400) {
    throw new Error(`目标地址返回重定向（HTTP ${statusCode}），出于 SSRF 安全策略已禁止跟随重定向，请填写最终直连地址`);
  }
  if (statusCode < 200 || statusCode >= 300) {
    throw new Error(`目标服务返回异常状态码 HTTP ${statusCode}${rawText ? `，响应摘要：${makeSnippet(rawText)}` : ''}`);
  }
  if (!rawText) {
    throw new Error('目标服务返回空响应体');
  }
  if (rawText.startsWith('<')) {
    throw new Error(`目标服务返回 HTML/XML 页面而非 OpenAPI JSON（疑似网关错误页或未接入 springdoc，Content-Type: ${contentType || 'unknown'}）`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error(`目标服务返回非合法 JSON（Content-Type: ${contentType || 'unknown'}，摘要：${makeSnippet(rawText)}）`);
  }

  if (!isPlainObject(parsed)) {
    throw new Error('OpenAPI 响应根节点必须为 JSON 对象');
  }
  if (typeof parsed.swagger === 'string') {
    throw new Error(`检测到 Swagger ${parsed.swagger}，当前同步仅支持 OpenAPI 3.x（推荐 3.1.0）`);
  }
  if (typeof parsed.openapi !== 'string' || !/^3\.\d+(\.\d+)?$/.test(parsed.openapi.trim())) {
    throw new Error(`响应缺少合法的 openapi 3.x 字段（疑似假 200 业务错误响应，摘要：${makeSnippet(rawText)}）`);
  }
  if (!isPlainObject(parsed.paths) || Object.keys(parsed.paths).length === 0) {
    throw new Error('OpenAPI 文档缺少有效的 paths 字段或接口列表为空');
  }

  return parsed;
};

// 解析 OpenAPI 3.1.0 文档并计算文档级 / 接口级去重哈希
const HAS_CHINESE_REGEX = /[\u4e00-\u9fff]/;

// 若 OpenAPI summary 为英文场景码而 description 为中文名称，自动互换使中文作为主标题
export const resolveOperationTitleAndDescription = (
  rawSummary: string,
  rawDescription: string,
  operationId: string,
  operationKey: string
): { summary: string; description: string } => {
  const trimmedSummary = (rawSummary || '').trim();
  const trimmedDesc = (rawDescription || '').trim();
  const descLines = trimmedDesc
    ? trimmedDesc.split(/\r?\n/).map(line => line.trim()).filter(Boolean)
    : [];

  if (!trimmedSummary && descLines.length > 0) {
    return {
      summary: descLines[0],
      description: descLines.slice(1).join('\n'),
    };
  }

  if (trimmedSummary && !HAS_CHINESE_REGEX.test(trimmedSummary) && HAS_CHINESE_REGEX.test(trimmedDesc) && descLines.length > 0) {
    const restLines = descLines.slice(1);
    return {
      summary: descLines[0],
      description: [trimmedSummary, ...restLines].filter(Boolean).join('\n'),
    };
  }

  return {
    summary: trimmedSummary || operationId || operationKey,
    description: trimmedDesc,
  };
};

export const parseOpenApi31Document = (
  rawDocument: PlainObject,
  options: {
    effectiveBaseUrl: string;
    excludePathPrefixes?: string[];
    defaultFolderName?: string;
  }
): ParsedOpenApiResult => {
  const normalizedPrefixes = normalizePathPrefixes(options.excludePathPrefixes);
  const defaultFolderName = (options.defaultFolderName || '未分组').trim() || '未分组';
  const openApiVersion = String(rawDocument.openapi || '3.1.0').trim();
  const title = isPlainObject(rawDocument.info) && typeof rawDocument.info.title === 'string'
    ? rawDocument.info.title
    : '';

  // 文档级去重哈希：剔除易变 servers，并纳入 effectiveBaseUrl 与过滤规则
  const specWithoutServers: PlainObject = { ...rawDocument };
  delete specWithoutServers.servers;
  const docHashPayload = stableStringify({
    parserVersion: 4,
    spec: specWithoutServers,
    effectiveBaseUrl: options.effectiveBaseUrl,
    excludePathPrefixes: normalizedPrefixes,
    defaultFolderName,
  });
  const docHash = createHash('sha256').update(docHashPayload || '').digest('hex');

  const pathsObj = isPlainObject(rawDocument.paths) ? rawDocument.paths : {};
  const operations: ParsedOperation[] = [];
  const tagSet = new Set<string>();
  let totalOperations = 0;
  let filteredOperations = 0;

  for (const [rawPath, rawPathItem] of Object.entries(pathsObj)) {
    if (!isPlainObject(rawPathItem)) continue;
    const normalizedPath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
    const excluded = shouldExcludePath(normalizedPath, normalizedPrefixes);
    const pathLevelParams = Array.isArray(rawPathItem.parameters) ? rawPathItem.parameters : [];

    for (const lowerMethod of HTTP_METHODS) {
      const op = rawPathItem[lowerMethod];
      if (!isPlainObject(op)) continue;
      totalOperations += 1;
      if (excluded) {
        filteredOperations += 1;
        continue;
      }

      const method = lowerMethod.toUpperCase() as RequestMethod;
      const operationKey = `${method} ${normalizedPath}`;
      const operationId = typeof op.operationId === 'string' ? op.operationId.trim() : '';
      const deprecated = Boolean(op.deprecated);
      const rawTags = Array.isArray(op.tags) ? op.tags : [];
      const firstTag = rawTags.find(t => typeof t === 'string' && t.trim().length > 0);
      const tag = typeof firstTag === 'string' ? firstTag.trim() : defaultFolderName;
      tagSet.add(tag);

      const rawSummary = typeof op.summary === 'string' ? op.summary : '';
      const rawDescription = typeof op.description === 'string' ? op.description : '';
      const { summary, description } = resolveOperationTitleAndDescription(
        rawSummary,
        rawDescription,
        operationId,
        operationKey
      );

      // 解析 parameters（path / query / header），接口级参数覆盖同名路径级参数
      const paths: ParsedParamItem[] = [];
      const queryParams: ParsedParamItem[] = [];
      const headers: ParsedParamItem[] = [];
      const pathFields: ParsedSchemaField[] = [];
      const queryFields: ParsedSchemaField[] = [];
      const headerFields: ParsedSchemaField[] = [];
      const dedupParams = new Map<string, PlainObject>();
      const allParams = [
        ...pathLevelParams,
        ...(Array.isArray(op.parameters) ? op.parameters : []),
      ];

      for (const rawParam of allParams) {
        const paramRes = resolveRefWithSiblings(rawParam, rawDocument, new Set());
        const param = paramRes.schema;
        if (!param || typeof param.name !== 'string' || typeof param.in !== 'string') continue;
        dedupParams.set(`${param.in}:${param.name}`, param);
      }

      for (const param of dedupParams.values()) {
        const paramName = String(param.name);
        const paramIn = String(param.in);
        if (paramIn !== 'query' && paramIn !== 'path' && paramIn !== 'header') continue;

        const isRequired = paramIn === 'path' ? true : Boolean(param.required);
        const paramExplicitExample = extractParameterExample(param);
        const paramDesc = typeof param.description === 'string' ? param.description : '';
        const builtField = buildSchemaField(
          paramName,
          param.schema,
          rawDocument,
          new Set(),
          isRequired,
          {
            description: paramDesc,
            example: paramExplicitExample,
            deprecated: Boolean(param.deprecated),
          }
        );

        const sampleValue = paramExplicitExample !== undefined
          ? formatScalarValue(paramExplicitExample)
          : getSchemaExampleAsString(param.schema, rawDocument);
        const prop = createParamProperty(
          paramName,
          sampleValue,
          builtField.field.description,
          isRequired,
          mapOpenApiTypeToParamType(builtField.baseType, builtField.baseType === 'file')
        );

        if (paramIn === 'query') {
          queryParams.push(prop);
          queryFields.push(builtField.field);
        } else if (paramIn === 'path') {
          paths.push(prop);
          pathFields.push(builtField.field);
        } else if (paramIn === 'header') {
          headers.push(prop);
          headerFields.push(builtField.field);
        }
      }

      // 解析 requestBody
      let contentType = '';
      let bodyMode: ParsedOperation['bodyMode'] = 'none';
      let rawJson = '';
      let requestBodyRequired: boolean | undefined;
      let requestSchema: PlainObject | undefined;
      let requestFields: ParsedSchemaField[] = [];
      let formFields: ParsedSchemaField[] = [];
      let formdata: ParsedParamItem[] = [];
      let urlencoded: ParsedParamItem[] = [];
      const rawBody = { data: '', dataType: 'text/plain' };

      if (op.requestBody) {
        const bodyRes = resolveRefWithSiblings(op.requestBody, rawDocument, new Set());
        const bodyObj = bodyRes.schema;
        if (bodyObj && typeof bodyObj.required === 'boolean') {
          requestBodyRequired = bodyObj.required;
        }
        if (bodyObj && isPlainObject(bodyObj.content)) {
          const preferred = selectPreferredMediaEntry(bodyObj.content);
          if (preferred) {
            contentType = preferred.contentType;
            const mediaSchema = isPlainObject(preferred.mediaType.schema)
              ? preferred.mediaType.schema
              : undefined;
            const mediaExample = extractParameterExample(preferred.mediaType);

            if (contentType === 'application/json') {
              bodyMode = 'json';
              requestSchema = mediaSchema;
              if (mediaSchema) {
                requestFields = extractSchemaFields(mediaSchema, rawDocument);
                rawJson = renderSchemaToCommentedJson5(mediaSchema, rawDocument, {
                  exampleValue: mediaExample,
                });
              } else if (mediaExample !== undefined) {
                rawJson = JSON.stringify(mediaExample, null, 2);
              } else {
                rawJson = '{}';
              }
            } else if (contentType === 'multipart/form-data') {
              bodyMode = 'formdata';
              const resolvedForm = resolveSchema(mediaSchema, rawDocument);
              const formProps = resolvedForm.schema && isPlainObject(resolvedForm.schema.properties)
                ? resolvedForm.schema.properties
                : {};
              const reqKeys = Array.isArray(resolvedForm.schema?.required)
                ? (resolvedForm.schema?.required as string[])
                : [];
              formdata = [];
              formFields = [];
              for (const [k, v] of Object.entries(formProps)) {
                const isReq = reqKeys.includes(k);
                const builtField = buildSchemaField(k, v, rawDocument, resolvedForm.visitedRefs, isReq);
                const isFile = builtField.baseType === 'file';
                formFields.push(builtField.field);
                formdata.push(
                  createParamProperty(
                    k,
                    isFile ? '' : getSchemaExampleAsString(v, rawDocument),
                    builtField.field.description,
                    isReq,
                    mapOpenApiTypeToParamType(builtField.baseType, isFile)
                  )
                );
              }
            } else if (contentType === 'application/x-www-form-urlencoded') {
              bodyMode = 'urlencoded';
              const resolvedUrlEnc = resolveSchema(mediaSchema, rawDocument);
              const urlEncProps = resolvedUrlEnc.schema && isPlainObject(resolvedUrlEnc.schema.properties)
                ? resolvedUrlEnc.schema.properties
                : {};
              const reqKeys = Array.isArray(resolvedUrlEnc.schema?.required)
                ? (resolvedUrlEnc.schema?.required as string[])
                : [];
              urlencoded = [];
              formFields = [];
              for (const [k, v] of Object.entries(urlEncProps)) {
                const isReq = reqKeys.includes(k);
                const builtField = buildSchemaField(k, v, rawDocument, resolvedUrlEnc.visitedRefs, isReq);
                formFields.push(builtField.field);
                urlencoded.push(
                  createParamProperty(
                    k,
                    getSchemaExampleAsString(v, rawDocument),
                    builtField.field.description,
                    isReq,
                    mapOpenApiTypeToParamType(builtField.baseType)
                  )
                );
              }
            } else if (contentType === 'application/octet-stream') {
              bodyMode = 'binary';
            } else {
              bodyMode = 'raw';
              rawBody.dataType = contentType || 'text/plain';
              rawBody.data = typeof mediaExample === 'string'
                ? mediaExample
                : mediaExample !== undefined
                  ? JSON.stringify(mediaExample, null, 2)
                  : '';
            }
          }
        }
      }

      // 解析 responses（同时提取返回数据结构字段明细）
      const responseParams: ParsedResponseItem[] = [];
      const responseFields: ParsedResponseSchemaGroup[] = [];
      if (isPlainObject(op.responses)) {
        for (const [rawCode, rawResp] of Object.entries(op.responses)) {
          const statusCode = normalizeResponseStatusCode(rawCode);
          if (statusCode === undefined) continue;
          const respRes = resolveRefWithSiblings(rawResp, rawDocument, new Set());
          const respObj = respRes.schema;
          if (!respObj) continue;
          const respTitle = typeof respObj.description === 'string' && respObj.description.trim()
            ? respObj.description.trim()
            : `HTTP ${rawCode}`;
          const preferredResp = isPlainObject(respObj.content)
            ? selectPreferredMediaEntry(respObj.content)
            : undefined;
          const dataType = preferredResp?.contentType || 'application/json';
          const respSchema = preferredResp && isPlainObject(preferredResp.mediaType.schema)
            ? preferredResp.mediaType.schema
            : undefined;
          const respExample = preferredResp ? extractParameterExample(preferredResp.mediaType) : undefined;

          let strJson = '';
          let text = '';
          let respSchemaFields: ParsedSchemaField[] = [];
          if (dataType === 'application/json') {
            if (respSchema) {
              respSchemaFields = extractSchemaFields(respSchema, rawDocument);
              strJson = renderSchemaToCommentedJson5(respSchema, rawDocument, {
                exampleValue: respExample,
              });
            } else if (respExample !== undefined) {
              strJson = typeof respExample === 'string'
                ? respExample
                : JSON.stringify(respExample, null, 2);
            }
          } else if (respExample !== undefined) {
            text = typeof respExample === 'string' ? respExample : JSON.stringify(respExample, null, 2);
          }

          responseParams.push({
            _id: nanoid(),
            title: respTitle,
            statusCode,
            value: {
              dataType,
              strJson,
              text,
              file: { url: '', raw: '' },
            },
          });
          responseFields.push({
            statusCode,
            title: respTitle,
            contentType: dataType,
            fields: respSchemaFields,
          });
        }
      }

      if (responseParams.length === 0) {
        responseParams.push({
          _id: nanoid(),
          title: '成功返回',
          statusCode: 200,
          value: {
            dataType: 'application/json',
            strJson: '',
            text: '',
            file: { url: '', raw: '' },
          },
        });
        responseFields.push({
          statusCode: 200,
          title: '成功返回',
          contentType: 'application/json',
          fields: [],
        });
      }

      // 计算单接口哈希（含展开后的 Schema 快照与字段约束，仅改长度/范围/枚举/废弃也能自动感知更新）
      const stripParamId = (list: ParsedParamItem[]) =>
        list.map(item => ({
          key: item.key,
          type: item.type,
          description: item.description,
          value: item.value,
          required: item.required,
          select: item.select,
        }));
      const opHashInput = stableStringify({
        method,
        path: normalizedPath,
        operationId,
        deprecated,
        requestBodyRequired,
        tag,
        rawSummary: rawSummary.trim(),
        summary,
        description,
        contentType,
        bodyMode,
        rawJson,
        pathFields,
        queryFields,
        headerFields,
        formFields,
        requestFields,
        responseFields,
        formdata: stripParamId(formdata),
        urlencoded: stripParamId(urlencoded),
        rawBody,
        paths: stripParamId(paths),
        queryParams: stripParamId(queryParams),
        headers: stripParamId(headers),
        responseParams: responseParams.map(resp => ({
          title: resp.title,
          statusCode: resp.statusCode,
          value: resp.value,
        })),
      });
      const operationHash = createHash('sha256').update(opHashInput || '').digest('hex');

      operations.push({
        operationKey,
        operationId,
        deprecated,
        requestBodyRequired,
        operationHash,
        method,
        path: normalizedPath,
        tag,
        rawSummary: rawSummary.trim(),
        summary,
        description,
        contentType,
        bodyMode,
        rawJson,
        requestSchema,
        pathFields,
        queryFields,
        headerFields,
        formFields,
        requestFields,
        responseFields,
        formdata,
        urlencoded,
        rawBody,
        paths,
        queryParams,
        headers,
        responseParams,
      });
    }
  }

  if (totalOperations === 0) {
    throw new Error('OpenAPI paths 中未解析到任何合法的 HTTP 接口定义');
  }

  return {
    openApiVersion,
    title,
    docHash,
    totalOperations,
    filteredOperations,
    tags: Array.from(tagSet),
    operations,
    rawDocument,
  };
};

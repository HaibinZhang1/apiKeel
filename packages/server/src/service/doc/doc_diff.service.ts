import { Provide, Scope, ScopeEnum } from '@midwayjs/core';
import JSON5 from 'json5';
import type {
  BaseProperty,
  Doc,
  DocResponseSchemaGroup,
  DocSchemaField,
} from '../../entity/doc/doc.js';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocFieldChangeItem,
  DocFieldLocation,
} from '../../entity/doc/doc_change_log.js';
import type { ParsedOperation } from '../sync/openapi31_parser.js';

export const MAX_FIELD_CHANGES_PER_LOG = 300;
const MAX_VALUE_PREVIEW_LEN = 240;
const MAX_JSON_DEPTH = 8;
const MAX_JSON_FIELDS = 400;

export interface DocDiffResult {
  changed: boolean;
  impactLevel: DocChangeImpactLevel;
  hasBreakingChange: boolean;
  summary: string;
  fieldChangeCount: number;
  fieldChangesTruncated: boolean;
  fieldChanges: DocFieldChangeItem[];
}

const IMPACT_WEIGHT: Record<DocChangeImpactLevel, number> = {
  doc: 1,
  structural: 2,
  breaking: 3,
};

const clampPreview = (value: unknown, maxLen = MAX_VALUE_PREVIEW_LEN): string => {
  if (value === undefined || value === null) return '';
  const text = typeof value === 'string' ? value.trim() : JSON.stringify(value);
  if (!text) return '';
  return text.length > maxLen ? `${text.slice(0, maxLen)}...` : text;
};

const normalizeStr = (val?: string | null): string => {
  return typeof val === 'string' ? val.trim() : '';
};

const normalizeEnumList = (list?: string[]): string[] => {
  if (!Array.isArray(list)) return [];
  return Array.from(new Set(list.map(item => String(item)))).sort();
};

const resolveImpactFromList = (
  changes: DocFieldChangeItem[],
  fallback: DocChangeImpactLevel = 'doc'
): DocChangeImpactLevel => {
  let highest: DocChangeImpactLevel = fallback;
  for (const item of changes) {
    if (IMPACT_WEIGHT[item.impactLevel] > IMPACT_WEIGHT[highest]) {
      highest = item.impactLevel;
      if (highest === 'breaking') break;
    }
  }
  return highest;
};

export const buildSummaryFromFieldChanges = (
  action: DocChangeAction,
  changes: DocFieldChangeItem[],
  fallbackDetail?: string
): string => {
  if (action === 'added') {
    return fallbackDetail || '新增接口';
  }
  if (action === 'deleted') {
    return fallbackDetail || '删除接口';
  }
  if (action === 'archived') {
    return fallbackDetail || '接口已从 OpenAPI 下线并归档';
  }
  if (action === 'restored') {
    return fallbackDetail || '接口重新上线并已恢复';
  }
  if (action === 'renamed') {
    const first = changes[0];
    if (first && first.before && first.after) {
      return `接口名称由「${first.before}」修改为「${first.after}」`;
    }
    return fallbackDetail || '接口重命名';
  }
  if (changes.length === 0) {
    return fallbackDetail || '接口定义更新';
  }

  let added = 0;
  let removed = 0;
  let typeChanged = 0;
  let requiredChanged = 0;
  let constraintChanged = 0;
  let docOnly = 0;
  let otherModified = 0;
  let breakingCount = 0;

  for (const ch of changes) {
    if (ch.impactLevel === 'breaking') breakingCount += 1;
    switch (ch.changeType) {
    case 'added':
      added += 1;
      break;
    case 'removed':
      removed += 1;
      break;
    case 'type_changed':
      typeChanged += 1;
      break;
    case 'required_changed':
      requiredChanged += 1;
      break;
    case 'constraint_changed':
      constraintChanged += 1;
      break;
    case 'description_changed':
    case 'example_changed':
      docOnly += 1;
      break;
    default:
      otherModified += 1;
      break;
    }
  }

  const parts: string[] = [];
  if (added > 0) parts.push(`新增 ${added} 处`);
  if (removed > 0) parts.push(`删除 ${removed} 处`);
  if (typeChanged > 0) parts.push(`类型变更 ${typeChanged} 处`);
  if (requiredChanged > 0) parts.push(`必填变更 ${requiredChanged} 处`);
  if (constraintChanged > 0) parts.push(`约束变更 ${constraintChanged} 处`);
  if (otherModified > 0) parts.push(`配置/属性变更 ${otherModified} 处`);
  if (docOnly > 0) parts.push(`说明/示例变更 ${docOnly} 处`);

  const baseText = parts.join('，') || `共 ${changes.length} 处变动`;
  return breakingCount > 0 ? `${baseText}（含 ${breakingCount} 处破坏性变更）` : baseText;
};

interface ExtractedJsonField {
  path: string;
  type: string;
  example: string;
  comment: string;
}

const getJsonValueType = (value: unknown): string => {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    if (value.length === 0) return 'array';
    const firstType = getJsonValueType(value[0]);
    return `array<${firstType}>`;
  }
  return typeof value;
};

const extractLineCommentsMap = (rawText: string): Map<string, string> => {
  const map = new Map<string, string>();
  if (!rawText) return map;
  const lines = rawText.split(/\r?\n/);
  const propLineRegex = /^\s*["']?([A-Za-z0-9_$-]+)["']?\s*:\s*.*?\/\/\s*(.+)$/;
  for (const line of lines) {
    const match = line.match(propLineRegex);
    if (match) {
      const key = match[1];
      const comment = match[2].trim();
      if (key && comment && !map.has(key)) {
        map.set(key, comment);
      }
    }
  }
  return map;
};

const extractFlatJsonFields = (
  rawJson: string
): { ok: boolean; fields: ExtractedJsonField[] } => {
  const trimmed = normalizeStr(rawJson);
  if (!trimmed) {
    return { ok: true, fields: [] };
  }
  let parsed: unknown;
  try {
    parsed = JSON5.parse(trimmed);
  } catch {
    return { ok: false, fields: [] };
  }

  const commentByKey = extractLineCommentsMap(trimmed);
  const fields: ExtractedJsonField[] = [];

  const walk = (value: unknown, currentPath: string, depth: number) => {
    if (fields.length >= MAX_JSON_FIELDS || depth > MAX_JSON_DEPTH) return;

    if (Array.isArray(value)) {
      if (currentPath) {
        const lastKey = currentPath.split('.').pop()?.replace(/\[\]$/, '') || '';
        fields.push({
          path: currentPath,
          type: getJsonValueType(value),
          example: value.length > 0 && typeof value[0] !== 'object' ? clampPreview(value) : '',
          comment: commentByKey.get(lastKey) || '',
        });
      }
      if (value.length > 0 && typeof value[0] === 'object' && value[0] !== null) {
        const nextPrefix = currentPath ? `${currentPath}[]` : '[]';
        walk(value[0], nextPrefix, depth + 1);
      }
      return;
    }

    if (typeof value === 'object' && value !== null) {
      if (currentPath) {
        const lastKey = currentPath.split('.').pop()?.replace(/\[\]$/, '') || '';
        fields.push({
          path: currentPath,
          type: 'object',
          example: '',
          comment: commentByKey.get(lastKey) || '',
        });
      }
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        if (fields.length >= MAX_JSON_FIELDS) break;
        const nextPath = currentPath ? `${currentPath}.${k}` : k;
        walk(v, nextPath, depth + 1);
      }
      return;
    }

    const fieldPath = currentPath || '$root';
    const lastKey = fieldPath.split('.').pop()?.replace(/\[\]$/, '') || '';
    fields.push({
      path: fieldPath,
      type: getJsonValueType(value),
      example: clampPreview(value),
      comment: commentByKey.get(lastKey) || '',
    });
  };

  walk(parsed, '', 0);
  return { ok: true, fields };
};

@Provide()
@Scope(ScopeEnum.Singleton)
export class DocDiffService {
  /**
   * 构造结果对象（含上限截断与摘要汇总）
   */
  public finalizeDiffResult(
    action: DocChangeAction,
    allChanges: DocFieldChangeItem[],
    fallbackImpact: DocChangeImpactLevel = 'structural',
    fallbackSummary?: string
  ): DocDiffResult {
    const hasActionChange = action !== 'updated';
    const changed = hasActionChange || allChanges.length > 0;
    const impactLevel =
      allChanges.length > 0 ? resolveImpactFromList(allChanges, fallbackImpact) : fallbackImpact;
    const fieldChangesTruncated = allChanges.length > MAX_FIELD_CHANGES_PER_LOG;
    const fieldChanges = fieldChangesTruncated
      ? allChanges.slice(0, MAX_FIELD_CHANGES_PER_LOG)
      : allChanges;
    const summary = buildSummaryFromFieldChanges(action, allChanges, fallbackSummary);

    return {
      changed,
      impactLevel,
      hasBreakingChange: impactLevel === 'breaking',
      summary,
      fieldChangeCount: allChanges.length,
      fieldChangesTruncated,
      fieldChanges,
    };
  }

  /**
   * OpenAPI 自动同步 HTTP 接口精细字段级 Diff
   */
  public diffManagedHttpDoc(
    prevDoc: Pick<Doc, 'info' | 'item' | 'syncMeta'>,
    nextOp: ParsedOperation,
    nextHost: string
  ): DocDiffResult {
    const changes: DocFieldChangeItem[] = [];
    const prevMeta = prevDoc.syncMeta;

    // 1. 接口基础信息比对
    const prevName = normalizeStr(prevDoc.info?.name);
    const nextName = normalizeStr(nextOp.summary);
    if (prevName !== nextName) {
      changes.push({
        location: 'basic',
        fieldPath: '接口名称',
        changeType: 'description_changed',
        impactLevel: 'doc',
        before: clampPreview(prevName),
        after: clampPreview(nextName),
        detail: `接口名称由「${prevName || '-'}」变更为「${nextName || '-'}」`,
      });
    }

    const prevDesc = normalizeStr(prevDoc.info?.description);
    const nextDesc = normalizeStr(nextOp.description);
    if (prevDesc !== nextDesc) {
      changes.push({
        location: 'basic',
        fieldPath: '接口描述',
        changeType: 'description_changed',
        impactLevel: 'doc',
        before: clampPreview(prevDesc),
        after: clampPreview(nextDesc),
        detail: '接口扫描描述已更新',
      });
    }

    const prevTag = normalizeStr(prevMeta?.tagName);
    const nextTag = normalizeStr(nextOp.tag);
    if (prevTag !== nextTag) {
      changes.push({
        location: 'basic',
        fieldPath: '所属分组',
        changeType: 'modified',
        impactLevel: 'structural',
        before: prevTag || '-',
        after: nextTag || '-',
        detail: `所属分组由「${prevTag || '-'}」调整为「${nextTag || '-'}」`,
      });
    }

    const prevHost = normalizeStr(prevDoc.item?.url?.host);
    const normalizedNextHost = normalizeStr(nextHost);
    if (prevHost && normalizedNextHost && prevHost !== normalizedNextHost) {
      changes.push({
        location: 'basic',
        fieldPath: '服务地址',
        changeType: 'modified',
        impactLevel: 'structural',
        before: prevHost,
        after: normalizedNextHost,
        detail: `服务地址由 ${prevHost} 变更为 ${normalizedNextHost}`,
      });
    }

    const prevDeprecated = Boolean(prevMeta?.deprecated);
    const nextDeprecated = Boolean(nextOp.deprecated);
    if (prevDeprecated !== nextDeprecated) {
      changes.push({
        location: 'basic',
        fieldPath: '废弃状态',
        changeType: 'deprecated_changed',
        impactLevel: nextDeprecated ? 'breaking' : 'structural',
        before: prevDeprecated ? '已废弃' : '正常',
        after: nextDeprecated ? '已废弃' : '正常',
        detail: nextDeprecated ? '接口已标记为废弃 (deprecated)' : '接口已取消废弃标记',
      });
    }

    const prevContentType = normalizeStr(prevDoc.item?.contentType);
    const nextContentType = normalizeStr(nextOp.contentType);
    if (prevContentType !== nextContentType) {
      changes.push({
        location: 'basic',
        fieldPath: 'Content-Type',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevContentType || 'none',
        after: nextContentType || 'none',
        detail: `Content-Type 由 ${prevContentType || 'none'} 变更为 ${nextContentType || 'none'}`,
      });
    }

    const prevBodyMode = normalizeStr(prevDoc.item?.requestBody?.mode || 'none');
    const nextBodyMode = normalizeStr(nextOp.bodyMode || 'none');
    if (prevBodyMode !== nextBodyMode) {
      changes.push({
        location: 'basic',
        fieldPath: '请求体模式',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevBodyMode,
        after: nextBodyMode,
        detail: `请求体模式由 ${prevBodyMode} 变更为 ${nextBodyMode}`,
      });
    }

    const prevBodyRequired = Boolean(prevMeta?.requestBodyRequired);
    const nextBodyRequired = Boolean(nextOp.requestBodyRequired);
    if (prevBodyRequired !== nextBodyRequired) {
      changes.push({
        location: 'basic',
        fieldPath: '请求体必填',
        changeType: 'required_changed',
        impactLevel: nextBodyRequired ? 'breaking' : 'structural',
        before: prevBodyRequired ? '必填' : '可选',
        after: nextBodyRequired ? '必填' : '可选',
        detail: nextBodyRequired ? '请求体变更为必填' : '请求体变更为可选',
      });
    }

    // 2. 五类请求字段数组比对
    this.diffSchemaFieldArray('path', prevMeta?.pathFields || [], nextOp.pathFields || [], 'request', changes);
    this.diffSchemaFieldArray('query', prevMeta?.queryFields || [], nextOp.queryFields || [], 'request', changes);
    this.diffSchemaFieldArray('header', prevMeta?.headerFields || [], nextOp.headerFields || [], 'request', changes);
    this.diffSchemaFieldArray('form', prevMeta?.formFields || [], nextOp.formFields || [], 'request', changes);
    this.diffSchemaFieldArray('requestBody', prevMeta?.requestFields || [], nextOp.requestFields || [], 'request', changes);

    // 3. 响应状态码与响应字段比对
    this.diffResponseSchemaGroups(prevMeta?.responseFields || [], nextOp.responseFields || [], changes);

    return this.finalizeDiffResult('updated', changes, 'doc');
  }

  /**
   * 手工维护 HTTP 接口比对（含基础信息、键值参数、JSON5 请求体与返回体）
   */
  public diffManualHttpDoc(
    prevDoc: Pick<Doc, 'info' | 'item' | 'envelopeMode'>,
    nextDoc: {
      info?: Partial<Doc['info']>;
      item?: Partial<Doc['item']> & { url?: { host?: string; prefix?: string; path?: string } };
      envelopeMode?: 'inherit' | 'disabled';
    }
  ): DocDiffResult {
    const changes: DocFieldChangeItem[] = [];
    const prevItem = prevDoc.item;
    const nextItem = nextDoc.item || prevItem;

    // 1. 基础信息
    const prevName = normalizeStr(prevDoc.info?.name);
    const nextName = normalizeStr(nextDoc.info?.name ?? prevName);
    if (prevName !== nextName) {
      changes.push({
        location: 'basic',
        fieldPath: '接口名称',
        changeType: 'description_changed',
        impactLevel: 'doc',
        before: clampPreview(prevName),
        after: clampPreview(nextName),
        detail: `接口名称由「${prevName || '-'}」变更为「${nextName || '-'}」`,
      });
    }

    const prevDesc = normalizeStr(prevDoc.info?.description);
    const nextDesc = normalizeStr(nextDoc.info?.description ?? prevDesc);
    if (prevDesc !== nextDesc) {
      changes.push({
        location: 'basic',
        fieldPath: '接口描述',
        changeType: 'description_changed',
        impactLevel: 'doc',
        before: clampPreview(prevDesc),
        after: clampPreview(nextDesc),
        detail: '接口备注说明已更新',
      });
    }

    const prevMethod = normalizeStr(prevItem?.method || 'GET').toUpperCase();
    const nextMethod = normalizeStr(nextItem?.method || prevMethod).toUpperCase();
    if (prevMethod !== nextMethod) {
      changes.push({
        location: 'basic',
        fieldPath: '请求方法',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevMethod,
        after: nextMethod,
        detail: `请求方法由 ${prevMethod} 变更为 ${nextMethod}`,
      });
    }

    const prevPath = normalizeStr(prevItem?.url?.path);
    const nextPath = normalizeStr(nextItem?.url?.path ?? prevPath);
    if (prevPath !== nextPath) {
      changes.push({
        location: 'basic',
        fieldPath: '请求路径',
        changeType: 'modified',
        impactLevel: 'breaking',
        before: prevPath || '/',
        after: nextPath || '/',
        detail: `请求路径由 ${prevPath || '/'} 变更为 ${nextPath || '/'}`,
      });
    }

    const prevHost = normalizeStr(prevItem?.url?.host);
    const nextRawUrl = nextItem?.url as { host?: string; prefix?: string } | undefined;
    const nextHost = normalizeStr(
      typeof nextRawUrl?.prefix === 'string'
        ? nextRawUrl.prefix
        : (nextRawUrl?.host ?? prevHost)
    );
    if (prevHost !== nextHost) {
      changes.push({
        location: 'basic',
        fieldPath: '服务前缀',
        changeType: 'modified',
        impactLevel: 'structural',
        before: prevHost || '-',
        after: nextHost || '-',
        detail: `服务前缀由 ${prevHost || '-'} 变更为 ${nextHost || '-'}`,
      });
    }

    const prevContentType = normalizeStr(prevItem?.contentType);
    const nextContentType = normalizeStr(nextItem?.contentType ?? prevContentType);
    if (prevContentType !== nextContentType) {
      changes.push({
        location: 'basic',
        fieldPath: 'Content-Type',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevContentType || 'none',
        after: nextContentType || 'none',
        detail: `Content-Type 由 ${prevContentType || 'none'} 变更为 ${nextContentType || 'none'}`,
      });
    }

    const prevMode = normalizeStr(prevItem?.requestBody?.mode || 'json');
    const nextMode = normalizeStr(nextItem?.requestBody?.mode || prevMode);
    if (prevMode !== nextMode) {
      changes.push({
        location: 'basic',
        fieldPath: '请求体模式',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevMode,
        after: nextMode,
        detail: `请求体模式由 ${prevMode} 变更为 ${nextMode}`,
      });
    }

    const prevEnvelope = prevDoc.envelopeMode || 'inherit';
    const nextEnvelope = nextDoc.envelopeMode || prevEnvelope;
    if (prevEnvelope !== nextEnvelope) {
      changes.push({
        location: 'basic',
        fieldPath: '报文封装模式',
        changeType: 'modified',
        impactLevel: 'structural',
        before: prevEnvelope,
        after: nextEnvelope,
        detail: `报文封装模式由 ${prevEnvelope} 变更为 ${nextEnvelope}`,
      });
    }

    // 2. Path / Query / Header 键值参数
    this.diffBaseProperties('path', prevItem?.paths || [], nextItem?.paths || [], changes);
    this.diffBaseProperties('query', prevItem?.queryParams || [], nextItem?.queryParams || [], changes);
    this.diffBaseProperties('header', prevItem?.headers || [], nextItem?.headers || [], changes);

    // 3. RequestBody
    if (prevMode === 'formdata' || nextMode === 'formdata') {
      this.diffBaseProperties(
        'form',
        prevItem?.requestBody?.formdata || [],
        nextItem?.requestBody?.formdata || [],
        changes
      );
    }
    if (prevMode === 'urlencoded' || nextMode === 'urlencoded') {
      this.diffBaseProperties(
        'form',
        prevItem?.requestBody?.urlencoded || [],
        nextItem?.requestBody?.urlencoded || [],
        changes
      );
    }
    if (prevMode === 'json' || nextMode === 'json') {
      this.diffJsonTextFields(
        'requestBody',
        0,
        prevItem?.requestBody?.rawJson || '',
        nextItem?.requestBody?.rawJson || '',
        'request',
        changes
      );
    }
    if (prevMode === 'raw' || nextMode === 'raw') {
      const prevRaw = normalizeStr(prevItem?.requestBody?.raw?.data);
      const nextRaw = normalizeStr(nextItem?.requestBody?.raw?.data);
      const prevRawType = normalizeStr(prevItem?.requestBody?.raw?.dataType);
      const nextRawType = normalizeStr(nextItem?.requestBody?.raw?.dataType);
      if (prevRawType !== nextRawType) {
        changes.push({
          location: 'requestBody',
          fieldPath: 'raw.dataType',
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: prevRawType,
          after: nextRawType,
          detail: `Raw 数据类型由 ${prevRawType} 变更为 ${nextRawType}`,
        });
      }
      if (prevRaw !== nextRaw) {
        changes.push({
          location: 'requestBody',
          fieldPath: 'raw',
          changeType: 'modified',
          impactLevel: 'structural',
          before: clampPreview(prevRaw, 120),
          after: clampPreview(nextRaw, 120),
          detail: 'Raw 请求体内容已更新',
        });
      }
    }

    // 4. ResponseParams
    this.diffManualResponses(prevItem?.responseParams || [], nextItem?.responseParams || [], changes);

    return this.finalizeDiffResult('updated', changes, 'doc');
  }

  /**
   * 手工 WebSocket 接口比对
   */
  public diffWebsocketDoc(
    prevDoc: Pick<Doc, 'info' | 'websocketItem'>,
    nextDoc: {
      info?: Partial<Doc['info']>;
      websocketItem?: Doc['websocketItem'];
    }
  ): DocDiffResult {
    const changes: DocFieldChangeItem[] = [];
    const prevWs = prevDoc.websocketItem?.item;
    const nextWs = nextDoc.websocketItem?.item || prevWs;

    const prevDesc = normalizeStr(prevDoc.info?.description);
    const nextDesc = normalizeStr(nextDoc.info?.description ?? prevDesc);
    if (prevDesc !== nextDesc) {
      changes.push({
        location: 'basic',
        fieldPath: '接口描述',
        changeType: 'description_changed',
        impactLevel: 'doc',
        before: clampPreview(prevDesc),
        after: clampPreview(nextDesc),
        detail: '接口备注说明已更新',
      });
    }

    const prevProto = normalizeStr(prevWs?.protocol || 'ws');
    const nextProto = normalizeStr(nextWs?.protocol || prevProto);
    if (prevProto !== nextProto) {
      changes.push({
        location: 'basic',
        fieldPath: '协议',
        changeType: 'type_changed',
        impactLevel: 'breaking',
        before: prevProto,
        after: nextProto,
        detail: `WebSocket 协议由 ${prevProto} 变更为 ${nextProto}`,
      });
    }

    const prevPath = normalizeStr(prevWs?.url?.path);
    const nextPath = normalizeStr(nextWs?.url?.path ?? prevPath);
    if (prevPath !== nextPath) {
      changes.push({
        location: 'basic',
        fieldPath: '连接路径',
        changeType: 'modified',
        impactLevel: 'breaking',
        before: prevPath,
        after: nextPath,
        detail: `连接路径由 ${prevPath || '/'} 变更为 ${nextPath || '/'}`,
      });
    }

    this.diffBaseProperties('query', prevWs?.queryParams || [], nextWs?.queryParams || [], changes);
    this.diffBaseProperties('header', prevWs?.headers || [], nextWs?.headers || [], changes);

    const prevBlocks = prevWs?.messageBlocks || [];
    const nextBlocks = nextWs?.messageBlocks || [];
    const prevBlockMap = new Map(prevBlocks.map((b, idx) => [b.id || b.name || `block_${idx}`, b]));
    const nextBlockMap = new Map(nextBlocks.map((b, idx) => [b.id || b.name || `block_${idx}`, b]));

    for (const [key, nb] of nextBlockMap.entries()) {
      const pb = prevBlockMap.get(key);
      const label = nb.name || key;
      if (!pb) {
        changes.push({
          location: 'requestBody',
          fieldPath: `消息块:${label}`,
          changeType: 'added',
          impactLevel: 'structural',
          after: clampPreview(nb.content, 120),
          detail: `新增 WebSocket 消息块「${label}」`,
        });
      } else {
        if (nb.messageType !== pb.messageType) {
          changes.push({
            location: 'requestBody',
            fieldPath: `消息块:${label}`,
            changeType: 'type_changed',
            impactLevel: 'breaking',
            before: pb.messageType,
            after: nb.messageType,
            detail: `消息块「${label}」类型由 ${pb.messageType} 变更为 ${nb.messageType}`,
          });
        }
        if (normalizeStr(nb.content) !== normalizeStr(pb.content)) {
          if (nb.messageType === 'json' && pb.messageType === 'json') {
            this.diffJsonTextFields('requestBody', 0, pb.content || '', nb.content || '', 'request', changes);
          } else {
            changes.push({
              location: 'requestBody',
              fieldPath: `消息块:${label}`,
              changeType: 'modified',
              impactLevel: 'structural',
              before: clampPreview(pb.content, 120),
              after: clampPreview(nb.content, 120),
              detail: `消息块「${label}」内容已更新`,
            });
          }
        }
      }
    }

    for (const [key, pb] of prevBlockMap.entries()) {
      if (!nextBlockMap.has(key)) {
        const label = pb.name || key;
        changes.push({
          location: 'requestBody',
          fieldPath: `消息块:${label}`,
          changeType: 'removed',
          impactLevel: 'breaking',
          before: clampPreview(pb.content, 120),
          detail: `删除 WebSocket 消息块「${label}」`,
        });
      }
    }

    return this.finalizeDiffResult('updated', changes, 'doc');
  }

  private diffSchemaFieldArray(
    location: DocFieldLocation,
    prevFields: DocSchemaField[],
    nextFields: DocSchemaField[],
    direction: 'request' | 'response',
    out: DocFieldChangeItem[],
    statusCode = 0
  ) {
    const prevMap = new Map<string, DocSchemaField>();
    const nextMap = new Map<string, DocSchemaField>();
    for (const f of prevFields) {
      if (f?.path) prevMap.set(f.path, f);
    }
    for (const f of nextFields) {
      if (f?.path) nextMap.set(f.path, f);
    }

    // 新增与变更
    for (const [path, nf] of nextMap.entries()) {
      const pf = prevMap.get(path);
      if (!pf) {
        const isBreaking = direction === 'request' && Boolean(nf.required);
        const typeDesc = nf.format ? `${nf.type} (${nf.format})` : nf.type;
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'added',
          impactLevel: isBreaking ? 'breaking' : 'structural',
          after: `${typeDesc}${nf.required ? ' [必填]' : ''}`,
          detail: isBreaking
            ? `新增必填字段 ${path}（${typeDesc}）`
            : `新增字段 ${path}（${typeDesc}）`,
        });
        continue;
      }

      // 1. 类型与格式
      const prevType = pf.format ? `${pf.type} (${pf.format})` : pf.type;
      const nextType = nf.format ? `${nf.type} (${nf.format})` : nf.type;
      if (prevType !== nextType) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: prevType,
          after: nextType,
          detail: `字段 ${path} 类型由 ${prevType} 变更为 ${nextType}`,
        });
      }

      // 2. 必填变更
      if (Boolean(pf.required) !== Boolean(nf.required)) {
        const isBreaking =
          (direction === 'request' && Boolean(nf.required)) ||
          (direction === 'response' && Boolean(pf.required) && !nf.required);
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'required_changed',
          impactLevel: isBreaking ? 'breaking' : 'structural',
          before: pf.required ? '必填' : '可选',
          after: nf.required ? '必填' : '可选',
          detail: `字段 ${path} 由${pf.required ? '必填' : '可选'}变更为${nf.required ? '必填' : '可选'}`,
        });
      }

      // 3. 可空变更
      if (Boolean(pf.nullable) !== Boolean(nf.nullable)) {
        const isBreaking =
          (direction === 'request' && Boolean(pf.nullable) && !nf.nullable) ||
          (direction === 'response' && !pf.nullable && Boolean(nf.nullable));
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'constraint_changed',
          impactLevel: isBreaking ? 'breaking' : 'structural',
          before: pf.nullable ? '可空(nullable)' : '非空',
          after: nf.nullable ? '可空(nullable)' : '非空',
          detail: `字段 ${path} 可空性由 ${pf.nullable ? '可空' : '非空'} 变更为 ${nf.nullable ? '可空' : '非空'}`,
        });
      }

      // 4. 枚举值变更
      const prevEnums = normalizeEnumList(pf.enumValues);
      const nextEnums = normalizeEnumList(nf.enumValues);
      if (JSON.stringify(prevEnums) !== JSON.stringify(nextEnums)) {
        const nextSet = new Set(nextEnums);
        const removedEnums = prevEnums.filter(v => !nextSet.has(v));
        const isBreaking =
          (direction === 'request' && (removedEnums.length > 0 || (prevEnums.length === 0 && nextEnums.length > 0))) ||
          (direction === 'response' && removedEnums.length > 0);
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'constraint_changed',
          impactLevel: isBreaking ? 'breaking' : 'structural',
          before: clampPreview(prevEnums.join(', ') || '无限制'),
          after: clampPreview(nextEnums.join(', ') || '无限制'),
          detail: `字段 ${path} 枚举值已变更`,
        });
      }

      // 5. 长度 / 数值 / 正则 / 默认值 / 读写约束
      const constraintDiffs: Array<{ label: string; before: string; after: string; breaking: boolean }> = [];
      const checkNumericBound = (
        key: keyof DocSchemaField,
        label: string,
        tighterWhenGreater: boolean
      ) => {
        const b = pf[key] as number | undefined;
        const a = nf[key] as number | undefined;
        if (b !== a) {
          let isTighter = false;
          if (direction === 'request') {
            if (b === undefined && a !== undefined) isTighter = true;
            else if (b !== undefined && a !== undefined) {
              isTighter = tighterWhenGreater ? a > b : a < b;
            }
          }
          constraintDiffs.push({
            label,
            before: b === undefined ? '无' : String(b),
            after: a === undefined ? '无' : String(a),
            breaking: isTighter,
          });
        }
      };

      checkNumericBound('minLength', '最小长度', true);
      checkNumericBound('maxLength', '最大长度', false);
      checkNumericBound('minimum', '最小值', true);
      checkNumericBound('maximum', '最大值', false);
      checkNumericBound('exclusiveMinimum', '开区间最小值', true);
      checkNumericBound('exclusiveMaximum', '开区间最大值', false);
      checkNumericBound('minItems', '最少元素数', true);
      checkNumericBound('maxItems', '最多元素数', false);

      if (pf.multipleOf !== nf.multipleOf) {
        constraintDiffs.push({
          label: '倍数约束',
          before: pf.multipleOf === undefined ? '无' : String(pf.multipleOf),
          after: nf.multipleOf === undefined ? '无' : String(nf.multipleOf),
          breaking: direction === 'request' && nf.multipleOf !== undefined,
        });
      }
      if (Boolean(pf.uniqueItems) !== Boolean(nf.uniqueItems)) {
        constraintDiffs.push({
          label: '元素唯一',
          before: pf.uniqueItems ? '是' : '否',
          after: nf.uniqueItems ? '是' : '否',
          breaking: direction === 'request' && Boolean(nf.uniqueItems),
        });
      }
      if (normalizeStr(pf.pattern) !== normalizeStr(nf.pattern)) {
        constraintDiffs.push({
          label: '正则格式',
          before: normalizeStr(pf.pattern) || '无',
          after: normalizeStr(nf.pattern) || '无',
          breaking: direction === 'request' && Boolean(normalizeStr(nf.pattern)),
        });
      }
      if (normalizeStr(pf.defaultValue) !== normalizeStr(nf.defaultValue)) {
        constraintDiffs.push({
          label: '默认值',
          before: clampPreview(pf.defaultValue || '无', 80),
          after: clampPreview(nf.defaultValue || '无', 80),
          breaking: false,
        });
      }
      if (Boolean(pf.readOnly) !== Boolean(nf.readOnly) || Boolean(pf.writeOnly) !== Boolean(nf.writeOnly)) {
        constraintDiffs.push({
          label: '读写权限',
          before: `${pf.readOnly ? 'readOnly' : ''}${pf.writeOnly ? 'writeOnly' : ''}` || '默认',
          after: `${nf.readOnly ? 'readOnly' : ''}${nf.writeOnly ? 'writeOnly' : ''}` || '默认',
          breaking: direction === 'request' && Boolean(nf.readOnly),
        });
      }

      if (constraintDiffs.length > 0) {
        const hasBreaking = constraintDiffs.some(d => d.breaking);
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'constraint_changed',
          impactLevel: hasBreaking ? 'breaking' : 'structural',
          before: constraintDiffs.map(d => `${d.label}:${d.before}`).join('; '),
          after: constraintDiffs.map(d => `${d.label}:${d.after}`).join('; '),
          detail: `字段 ${path} 约束变化：${constraintDiffs.map(d => d.label).join('、')}`,
        });
      }

      // 6. 废弃标记
      if (Boolean(pf.deprecated) !== Boolean(nf.deprecated)) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'deprecated_changed',
          impactLevel: nf.deprecated ? 'breaking' : 'structural',
          before: pf.deprecated ? '已废弃' : '正常',
          after: nf.deprecated ? '已废弃' : '正常',
          detail: nf.deprecated ? `字段 ${path} 已标记为废弃` : `字段 ${path} 已取消废弃标记`,
        });
      }

      // 7. 字段说明
      if (normalizeStr(pf.description) !== normalizeStr(nf.description)) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'description_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.description),
          after: clampPreview(nf.description),
          detail: `字段 ${path} 说明已更新`,
        });
      }

      // 8. 示例值
      if (normalizeStr(pf.example) !== normalizeStr(nf.example)) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'example_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.example),
          after: clampPreview(nf.example),
          detail: `字段 ${path} 示例值已更新`,
        });
      }
    }

    // 删除字段
    for (const [path, pf] of prevMap.entries()) {
      if (!nextMap.has(path)) {
        const typeDesc = pf.format ? `${pf.type} (${pf.format})` : pf.type;
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'removed',
          impactLevel: 'breaking',
          before: `${typeDesc}${pf.required ? ' [必填]' : ''}`,
          detail: `删除字段 ${path}（${typeDesc}）`,
        });
      }
    }
  }

  private diffResponseSchemaGroups(
    prevGroups: DocResponseSchemaGroup[],
    nextGroups: DocResponseSchemaGroup[],
    out: DocFieldChangeItem[]
  ) {
    const prevByCode = new Map<number, DocResponseSchemaGroup>();
    const nextByCode = new Map<number, DocResponseSchemaGroup>();
    for (const g of prevGroups) {
      prevByCode.set(Number(g.statusCode) || 200, g);
    }
    for (const g of nextGroups) {
      nextByCode.set(Number(g.statusCode) || 200, g);
    }

    for (const [code, ng] of nextByCode.entries()) {
      const pg = prevByCode.get(code);
      if (!pg) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code}`,
          changeType: 'added',
          impactLevel: 'structural',
          after: `${ng.title || `HTTP ${code}`} (${ng.contentType || 'application/json'})`,
          detail: `新增 HTTP ${code} 返回定义`,
        });
        continue;
      }
      if (normalizeStr(pg.contentType) !== normalizeStr(ng.contentType)) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} Content-Type`,
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: pg.contentType || '',
          after: ng.contentType || '',
          detail: `HTTP ${code} 返回类型由 ${pg.contentType} 变更为 ${ng.contentType}`,
        });
      }
      if (normalizeStr(pg.title) !== normalizeStr(ng.title)) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} 说明`,
          changeType: 'description_changed',
          impactLevel: 'doc',
          before: clampPreview(pg.title),
          after: clampPreview(ng.title),
          detail: `HTTP ${code} 返回说明已更新`,
        });
      }
      this.diffSchemaFieldArray('responseBody', pg.fields || [], ng.fields || [], 'response', out, code);
    }

    for (const [code, pg] of prevByCode.entries()) {
      if (!nextByCode.has(code)) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code}`,
          changeType: 'removed',
          impactLevel: code >= 200 && code < 300 ? 'breaking' : 'structural',
          before: `${pg.title || `HTTP ${code}`} (${pg.contentType || 'application/json'})`,
          detail: `移除 HTTP ${code} 返回定义`,
        });
      }
    }
  }

  private diffBaseProperties(
    location: DocFieldLocation,
    prevList: BaseProperty[],
    nextList: BaseProperty[],
    out: DocFieldChangeItem[]
  ) {
    const toMap = (list: BaseProperty[]) => {
      const m = new Map<string, BaseProperty>();
      for (const item of list || []) {
        const k = normalizeStr(item?.key);
        if (!k) continue;
        m.set(k, item);
      }
      return m;
    };

    const prevMap = toMap(prevList);
    const nextMap = toMap(nextList);

    for (const [key, nf] of nextMap.entries()) {
      const pf = prevMap.get(key);
      if (!pf) {
        const isBreaking = Boolean(nf.required);
        out.push({
          location,
          fieldPath: key,
          changeType: 'added',
          impactLevel: isBreaking ? 'breaking' : 'structural',
          after: `${nf.type || 'string'}${nf.required ? ' [必填]' : ''}`,
          detail: `新增参数 ${key}（${nf.type || 'string'}）`,
        });
        continue;
      }

      const prevType = pf.type || 'string';
      const nextType = nf.type || 'string';
      if (prevType !== nextType) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: prevType,
          after: nextType,
          detail: `参数 ${key} 类型由 ${prevType} 变更为 ${nextType}`,
        });
      }

      if (Boolean(pf.required) !== Boolean(nf.required)) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'required_changed',
          impactLevel: nf.required ? 'breaking' : 'structural',
          before: pf.required ? '必填' : '可选',
          after: nf.required ? '必填' : '可选',
          detail: `参数 ${key} 由${pf.required ? '必填' : '可选'}变更为${nf.required ? '必填' : '可选'}`,
        });
      }

      if (Boolean(pf.select ?? true) !== Boolean(nf.select ?? true)) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'modified',
          impactLevel: 'structural',
          before: (pf.select ?? true) ? '启用' : '停用',
          after: (nf.select ?? true) ? '启用' : '停用',
          detail: `参数 ${key} 启用状态已变更`,
        });
      }

      if (normalizeStr(pf.description) !== normalizeStr(nf.description)) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'description_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.description),
          after: clampPreview(nf.description),
          detail: `参数 ${key} 说明已更新`,
        });
      }

      if (normalizeStr(pf.value) !== normalizeStr(nf.value)) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'example_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.value),
          after: clampPreview(nf.value),
          detail: `参数 ${key} 示例值已更新`,
        });
      }
    }

    for (const [key, pf] of prevMap.entries()) {
      if (!nextMap.has(key)) {
        out.push({
          location,
          fieldPath: key,
          changeType: 'removed',
          impactLevel: 'breaking',
          before: `${pf.type || 'string'}${pf.required ? ' [必填]' : ''}`,
          detail: `删除参数 ${key}`,
        });
      }
    }
  }

  private diffJsonTextFields(
    location: DocFieldLocation,
    statusCode: number,
    prevJson: string,
    nextJson: string,
    direction: 'request' | 'response',
    out: DocFieldChangeItem[]
  ) {
    const prevNorm = normalizeStr(prevJson);
    const nextNorm = normalizeStr(nextJson);
    if (prevNorm === nextNorm) return;

    const prevParsed = extractFlatJsonFields(prevNorm);
    const nextParsed = extractFlatJsonFields(nextNorm);

    if (!prevParsed.ok || !nextParsed.ok) {
      out.push({
        location,
        statusCode,
        fieldPath: direction === 'request' ? 'JSON 请求体' : `HTTP ${statusCode || 200} 返回体`,
        changeType: 'modified',
        impactLevel: 'structural',
        before: clampPreview(prevNorm, 120),
        after: clampPreview(nextNorm, 120),
        detail: 'JSON 报文正文已更新（含非标准 JSON 语法，按文本记录）',
      });
      return;
    }

    const prevMap = new Map(prevParsed.fields.map(f => [f.path, f]));
    const nextMap = new Map(nextParsed.fields.map(f => [f.path, f]));

    for (const [path, nf] of nextMap.entries()) {
      const pf = prevMap.get(path);
      if (!pf) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'added',
          impactLevel: 'structural',
          after: nf.type,
          detail: `新增字段 ${path}（${nf.type}）`,
        });
        continue;
      }
      if (pf.type !== nf.type) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: pf.type,
          after: nf.type,
          detail: `字段 ${path} 类型由 ${pf.type} 变更为 ${nf.type}`,
        });
      }
      if (pf.comment !== nf.comment) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'description_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.comment),
          after: clampPreview(nf.comment),
          detail: `字段 ${path} 注释说明已更新`,
        });
      }
      if (pf.example !== nf.example && pf.type === nf.type) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'example_changed',
          impactLevel: 'doc',
          before: clampPreview(pf.example),
          after: clampPreview(nf.example),
          detail: `字段 ${path} 示例值已更新`,
        });
      }
    }

    for (const [path, pf] of prevMap.entries()) {
      if (!nextMap.has(path)) {
        out.push({
          location,
          statusCode,
          fieldPath: path,
          changeType: 'removed',
          impactLevel: 'breaking',
          before: pf.type,
          detail: `删除字段 ${path}（${pf.type}）`,
        });
      }
    }
  }

  private diffManualResponses(
    prevList: Doc['item']['responseParams'],
    nextList: Doc['item']['responseParams'],
    out: DocFieldChangeItem[]
  ) {
    type RespItem = NonNullable<Doc['item']['responseParams']>[number];
    const buildKey = (item: RespItem, idx: number) =>
      item._id || `${item.statusCode || 200}:${item.title || idx}`;

    const prevMap = new Map<string, RespItem>();
    const nextMap = new Map<string, RespItem>();
    (prevList || []).forEach((item, idx) => prevMap.set(buildKey(item, idx), item));
    (nextList || []).forEach((item, idx) => nextMap.set(buildKey(item, idx), item));

    for (const [key, nr] of nextMap.entries()) {
      const pr = prevMap.get(key);
      const code = Number(nr.statusCode) || 200;
      if (!pr) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} (${nr.title || '返回'})`,
          changeType: 'added',
          impactLevel: 'structural',
          after: nr.value?.dataType || 'application/json',
          detail: `新增返回定义「${nr.title || `HTTP ${code}`}」`,
        });
        continue;
      }

      if (Number(pr.statusCode) !== code) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: '返回状态码',
          changeType: 'modified',
          impactLevel: 'breaking',
          before: String(pr.statusCode),
          after: String(code),
          detail: `返回状态码由 ${pr.statusCode} 变更为 ${code}`,
        });
      }

      if (normalizeStr(pr.title) !== normalizeStr(nr.title)) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} 名称`,
          changeType: 'description_changed',
          impactLevel: 'doc',
          before: clampPreview(pr.title),
          after: clampPreview(nr.title),
          detail: `HTTP ${code} 返回名称已更新`,
        });
      }

      const prevDt = normalizeStr(pr.value?.dataType || 'application/json');
      const nextDt = normalizeStr(nr.value?.dataType || 'application/json');
      if (prevDt !== nextDt) {
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} Content-Type`,
          changeType: 'type_changed',
          impactLevel: 'breaking',
          before: prevDt,
          after: nextDt,
          detail: `HTTP ${code} 返回数据类型由 ${prevDt} 变更为 ${nextDt}`,
        });
      }

      if (prevDt.includes('json') || nextDt.includes('json')) {
        this.diffJsonTextFields(
          'responseBody',
          code,
          pr.value?.strJson || '',
          nr.value?.strJson || '',
          'response',
          out
        );
      } else {
        const prevText = normalizeStr(pr.value?.text);
        const nextText = normalizeStr(nr.value?.text);
        if (prevText !== nextText) {
          out.push({
            location: 'responseBody',
            statusCode: code,
            fieldPath: `HTTP ${code} 返回内容`,
            changeType: 'modified',
            impactLevel: 'structural',
            before: clampPreview(prevText, 120),
            after: clampPreview(nextText, 120),
            detail: `HTTP ${code} 返回正文已更新`,
          });
        }
      }
    }

    for (const [key, pr] of prevMap.entries()) {
      if (!nextMap.has(key)) {
        const code = Number(pr.statusCode) || 200;
        out.push({
          location: 'responseBody',
          statusCode: code,
          fieldPath: `HTTP ${code} (${pr.title || '返回'})`,
          changeType: 'removed',
          impactLevel: code >= 200 && code < 300 ? 'breaking' : 'structural',
          before: pr.value?.dataType || 'application/json',
          detail: `删除返回定义「${pr.title || `HTTP ${code}`}」`,
        });
      }
    }
  }
}

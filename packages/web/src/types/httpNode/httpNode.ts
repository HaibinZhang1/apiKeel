// ============================================================================
// HTTP节点核心类型
// 包含 HttpNode, FolderNode, ApiNode 等核心节点定义
// ============================================================================

import type { WebSocketNode } from "../websocketNode";
import type { HttpMockNode, WebSocketMockNode } from "../mockNode";

// 从其他 httpNode 子模块导入
import type {
  ApidocBaseInfo,
  ApidocProperty,
  HttpNodeRequestMethod,
  HttpNodeBodyParams,
  HttpNodeResponseParams,
  HttpNodeContentType,
  HttpNodeBodyMode
} from './types';

/*
|--------------------------------------------------------------------------
| 核心节点类型
|   HttpNode
|   WebsocketNode
|   FolderNode
|  
|--------------------------------------------------------------------------
*/

export type MockFolderRole = '' | 'root' | 'local';

export type DocMockMeta = {
  folderRole?: MockFolderRole;
  sourceDocId?: string;
  sourceOperationKey?: string;
  sourceFolderPath?: string[];
};

export type DocSchemaField = {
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
};

export type DocResponseSchemaGroup = {
  statusCode: number;
  title: string;
  contentType: string;
  fields: DocSchemaField[];
};

export type DocManualFieldNoteScope = 'path' | 'query' | 'header' | 'form' | 'request' | 'response';

export type DocManualFieldNoteItem = {
  scope: DocManualFieldNoteScope;
  statusCode: number;
  fieldPath: string;
  note: string;
  updatedBy?: string;
  updatedAt?: string;
};

export type DocManualNote = {
  description: string;
  fieldNotes: DocManualFieldNoteItem[];
  updatedBy?: string;
  updatedAt?: string | null;
};

export type DocDebugCaseResponseExample = {
  statusCode: number;
  contentType: string;
  body: string;
  savedAt?: string;
};

export type DocDebugCaseItem = {
  paths: ApidocProperty<'string'>[];
  queryParams: ApidocProperty<'string'>[];
  headers: ApidocProperty<'string'>[];
  contentType: HttpNodeContentType;
  requestBody: HttpNodeBodyParams;
};

export type DocDebugCase = {
  _id: string;
  projectId: string;
  docId: string;
  operationKey: string;
  name: string;
  description: string;
  sort: number;
  baseContractHash: string;
  ignoredContractHash: string;
  envelopeMode: 'inherit' | 'disabled';
  item: DocDebugCaseItem;
  preRequest: {
    raw: string;
  };
  afterRequest: {
    raw: string;
  };
  responseExample?: DocDebugCaseResponseExample | null;
  isDefaultMock?: boolean;
  creator: string;
  maintainer: string;
  createdAt?: string;
  updatedAt?: string;
};

export type ApiNode = HttpNode | WebSocketNode | HttpMockNode | FolderNode | WebSocketMockNode;
export type HttpNode = {
  /**
   * 当前文档id
   */
  _id: string;
  /**
   * 父元素id
   */
  pid: string;
  /**
   * 项目id
   */
  projectId: string;
  /**
   * 排序
   */
  sort: number;
  /**
   * 基本信息
   */
  info: ApidocBaseInfo;
  /**
   * 接口信息
   */
  item: {
    /**
     * 请求方法
     */
    method: HttpNodeRequestMethod;
    /**
     * 请求地址
     */
    url: {
      /**
       * 接口前缀
       */
      prefix: string;
      /**
       * 请求路径
       */
      path: string;
    };
    /**
     * restful请求路径
     */
    paths: ApidocProperty<'string'>[];
    /**
     * 查询字符串
     */
    queryParams: ApidocProperty<'string'>[];
    /**
     * 请求body
     */
    requestBody: HttpNodeBodyParams;
    /**
     * 返回参数
     */
    responseParams: HttpNodeResponseParams[];
    /**
     * 请求头
     */
    headers: ApidocProperty<'string'>[];
    /**
     * ContentType类型
     */
    contentType: HttpNodeContentType;
  };
  /**
   * 前置脚本
   */
  preRequest: {
    raw: string;
  };
  /**
   * 后置脚本
   */
  afterRequest: {
    raw: string;
  };
  /**
   * OpenAPI 自动同步元数据（只读展示、版本比对与场景码占位符使用）
   */
  syncMeta?: {
    managed?: boolean;
    folderRole?: '' | 'tag' | 'archive';
    tagName?: string;
    operationKey?: string;
    operationId?: string;
    deprecated?: boolean;
    requestBodyRequired?: boolean;
    lastOperationHash?: string;
    rawSummary?: string;
    lastSyncedSummary?: string;
    lastSyncedDescription?: string;
    archived?: boolean;
    legacyCaseMigrated?: boolean;
    pathFields?: DocSchemaField[];
    queryFields?: DocSchemaField[];
    headerFields?: DocSchemaField[];
    formFields?: DocSchemaField[];
    requestFields?: DocSchemaField[];
    responseFields?: DocResponseSchemaGroup[];
    archivedAt?: string;
    lastSyncedAt?: string;
  };
  /**
   * 管理员手动补充的接口描述与字段备注（独立持久化，自动同步不覆盖）
   */
  manualNote?: DocManualNote;
  /**
   * 单接口公共报文封装开关
   */
  envelopeMode?: 'inherit' | 'disabled';
  /**
   * 创建时间
   */
  createdAt: string;
  /**
   * 更新时间
   */
  updatedAt: string;
  isDeleted: boolean;
};

export type FolderNode = {
  /**
   * 当前文档id
   */
  _id: string;
  /**
   * 父元素id
   */
  pid: string;
  /**
   * 项目id
   */
  projectId: string;
  /**
   * 排序
   */
  sort: number;
  /**
   * 基本信息
   */
  info: ApidocBaseInfo;
  /**
   * 公共请求头
   */
  commonHeaders?: ApidocProperty<'string'>[];
  /**
   * Mock 容器元数据
   */
  mockMeta?: DocMockMeta;
  /**
   * 创建时间
   */
  createdAt: string;
  /**
   * 更新时间
   */
  updatedAt: string;
  /**
   * 是否被删除
   */
  isDeleted: boolean;
};

export type HttpNodeConfig = {
  maxTextBodySize: number;
  maxRawBodySize: number;
  maxSendFileSize: number;
  userAgent: string;
  followRedirect: boolean;
  maxRedirects: number;
  maxHeaderValueDisplayLength: number;
  bodyModeOrder: HttpNodeBodyMode[];
  tempFileSizeThreshold: number;
  autoConvertLocalhostToIp: boolean;
}

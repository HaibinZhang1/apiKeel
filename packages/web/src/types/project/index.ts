// ============================================================================
// 项目管理相关类型
// 整合了 project.ts 和 apidoc/base-info.ts 的所有项目相关类型
// ============================================================================

import type { ApidocProperty, ApidocVariable, HttpNodePropertyType } from '../httpNode/types';

// ============================================================================
// 基础响应类型
// ============================================================================

// 基础返回类型
export type CommonResponse<T = null> = {
  /**
   * 状态码
   */
  code: number;
  /**
   * 登录名称
   */
  msg: string;
  /**
   * 返回数据
   */
  data: T;
};

// 表单返回
export type ResponseTable<T> = {
  /**
   * 状态码
   */
  code: number;
  /**
   * 登录名称
   */
  msg: string;
  /**
   * 返回数据
   */
  data: {
    rows: T;
    total: number;
  };
};

// ============================================================================
// 权限相关类型
// ============================================================================

// 顶部导航菜单
export type PermissionMenu = {
  name: string;
  path: string;
};

// 角色枚举信息
export type PermissionRoleEnum = { _id: string; roleName: string }[];

// 用户信息
export type PermissionUserInfo = {
  /**
   * 用户id
   */
  id: string;
  /**
   * 登录名称
   */
  loginName: string;
  /**
   * 角色id列表
   */
  roleIds: string[];
  /**
   * 用户角色
   */
  role: 'user' | 'admin';
  token: string;
  /**
   * 用户头像（base64字符串）
   */
  avatar: string;
  /**
   * 注册时间（ISO格式字符串）
   */
  registerTime?: string;
  /**
   * 最后登录时间（ISO格式字符串）
   */
  lastLoginTime?: string;
  /**
   * 邮箱地址
   */
  email?: string;
  /**
   * 登录后是否需要强制修改密码
   */
  mustChangePassword?: boolean;
};

// 用户基本信息
export type PermissionUserBaseInfo = {
  /**
   * 登录名称
   */
  userName: string;
  /**
   * 用户id
   */
  userId: string;
};

// 前端路由列表
export type PermissionClientRoute = {
  /**
   * 分组名称
   */
  groupName: string;
  /**
   * 路由名称
   */
  name: string;
  /**
   * 路径
   */
  path: string;
  /**
   * 路由id
   */
  _id: string;
};

// 后端路由列表
export type PermissionServerRoute = {
  /**
   * 分组名称
   */
  groupName: string;
  /**
   * 路由名称
   */
  name: string;
  /**
   * 路径
   */
  path: string;
  /**
   * 路由id
   */
  _id: string;
};

// ============================================================================
// 项目基础类型
// ============================================================================

// 项目枚举信息
export type ApidocProjectEnum = {
  projectName: string;
  _id: string;
};

// 项目权限枚举
export type ApidocProjectPermission = 'readAndWrite' | 'readOnly' | 'admin';

// 项目成员基本信息
export type ApidocProjectMemberInfo = {
  /**
   * 用户或组名称
   */
  name: string;
  /**
   * 用户权限 "readAndWrite" | "readOnly" | "admin"
   */
  permission?: ApidocProjectPermission;
  /**
   * 类型
   */
  type: "user" | "group",
  /**
   * 用户或组id
   */
  id: string;
};

// 项目成员基本信息
export type ApidocProjectInfo = {
  /**
   * 项目id
   */
  _id: string;
  /**
   * 项目接口数量
   */
  docNum: number;
  /**
   * 项目创建者
   */
  owner: {
    id: string;
    name: string;
  };
  /**
   * 项目成员信息
   */
  members: ApidocProjectMemberInfo[];
  /**
   * 项目名称
   */
  projectName: string;
  /**
   * 备注
   */
  remark: string;
  /**
   * 创建日期
   */
  createdAt: string;
  /**
   * 最近一次更新日期
   */
  updatedAt: string;
  /**
   * 是否被收藏
   */
  isStared: boolean;
  /**
   * 是否被删除
   */
  isDeleted: boolean;
  /**
   * 归属团队id
   */
  ownerGroupId?: string;
  /**
   * 归属团队名称
   */
  ownerGroupName?: string;
  /**
   * 是否对外开放
   */
  isPublic?: boolean;
  /**
   * 当前用户在该模块的实时有效权限
   */
  permission?: ApidocProjectPermission;
  /**
   * 当前用户是否属于归属团队
   */
  isOwnerTeamMember?: boolean;
  /**
   * 删除时间戳
   */
  deletedAt?: number;
};

// 项目列表信息
export type ApidocProjectListInfo = {
  /**
   * 项目列表
   */
  list: ApidocProjectInfo[];
  /**
   * 跨团队收藏的模块列表（后端已按当前用户权限过滤）
   */
  starList?: ApidocProjectInfo[];
  /**
   * 最近访问项目ids
   */
  recentVisitProjects: string[];
  /**
   * 用户star的项目ids
   */
  starProjects: string[];
};

// ============================================================================
// 项目详细配置类型（来自 base-info.ts）
// ============================================================================

// 项目变量
export type ApidocProjectVariable = {
  /**
   * 变量id
  */
  _id: string,
  /**
   * 变量名称
  */
  name: string,
  /**
   * 变量值类型
  */
  type: HttpNodePropertyType,
  /**
   * 变量值
  */
  value: string,
}

// 请求方法规则信息
export type ApidocCookieInfo = {
  /**
     * cookie键
     */
  name: string,
  /**
     * cookie值
     */
  value: string,
  /**
     * 有效域
     */
  domain: string,
  /**
     * path
     */
  path: string,
  /**
     * expires
     */
  expires: string,
  /**
     * httpOnly
     */
  httpOnly: boolean,
  /**
     * secure
     */
  secure: boolean,
  /**
     * sameSite
     */
  sameSite: string,
}

// 公共请求头信息
export type ApidocProjectCommonHeader = {
  /**
     * _id值
     */
  _id: string,
  /**
   * 名称
   */
  name?: string;
  /**
   * pid
   */
  pid: string,
  /**
   * 类型
   */
  type: 'folder',
  /**
     * 公共请求头信息
     */
  commonHeaders: Pick<ApidocProperty, '_id' | 'key' | 'value' | 'description' | 'select'>[],
  /**
     * 子元素
     */
  children: ApidocProjectCommonHeader[]
}

export type EnvelopeVariableMode = 'static' | 'template' | 'script';
export type EnvelopeVariableValueType = 'string' | 'number' | 'boolean' | 'json' | 'auto';

export type EnvelopeHttpHeaderItem = {
  key: string;
  value: string;
  enabled: boolean;
  overrideExisting?: boolean;
};

export type EnvelopeCustomVariable = {
  key: string;
  mode: EnvelopeVariableMode;
  value: string;
  valueType: EnvelopeVariableValueType;
  allowEnvOverride?: boolean;
  enabled: boolean;
  description?: string;
};

// 项目公共报文加壳配置（支持三层/双层可改字段名与自由外壳模板）
export type ProjectEnvelopeConfig = {
  enabled: boolean;
  mode?: 'threeLayer' | 'customTemplate';
  timezone?: string;
  commonHeaderField?: string;
  bizHeaderField?: string;
  bodyField: string;
  commonHeaderTemplate: string;
  bizHeaderTemplate: string;
  customEnvelopeTemplate?: string;
  httpHeaders?: EnvelopeHttpHeaderItem[];
  customVariables?: EnvelopeCustomVariable[];
  onlyMethods: string[];
  autoDetectWrapped: boolean;
};

// 项目 OpenAPI 同步状态摘要
export type ProjectSyncStatusSummary = {
  enabled: boolean;
  lastSyncStatus: 'idle' | 'success' | 'skipped' | 'failed';
  lastSyncAt: string | null;
  lastErrorMessage: string;
  consecutiveFailures: number;
};

export type ProjectSyncHeaderItem = {
  key: string;
  value: string;
  enabled: boolean;
};

export type ProjectSyncConfigData = {
  projectId: string;
  enabled: boolean;
  sourceUrl: string;
  baseUrlOverride: string;
  cronExpression: string;
  timezone: string;
  timeoutMs: number;
  headers: ProjectSyncHeaderItem[];
  headersMasked: boolean;
  excludePathPrefixes: string[];
  defaultFolderName: string;
  archiveFolderName: string;
  archiveFolderId: string;
  boundEnvironmentId: string;
  lastDocHash: string;
  lastSyncStatus: 'idle' | 'success' | 'skipped' | 'failed';
  lastSyncAt: string | null;
  lastSuccessAt: string | null;
  lastErrorMessage: string;
  consecutiveFailures: number;
  nextRunAt: string | null;
  canEditConfig: boolean;
  canTriggerSync: boolean;
  envelopeConfig: ProjectEnvelopeConfig;
};

export type ProjectSyncChangeItem = {
  action: 'added' | 'updated' | 'archived' | 'restored';
  docId: string;
  method: string;
  path: string;
  name: string;
  summary: string;
  detail?: string;
  changeLogId?: string;
  hasBreakingChange?: boolean;
};

export type ProjectSyncLogItem = {
  _id: string;
  projectId: string;
  triggerType: 'manual' | 'cron';
  operator: string;
  status: 'success' | 'skipped' | 'failed';
  durationMs: number;
  docHash: string;
  totalOperations: number;
  filteredOperations: number;
  addedCount: number;
  updatedCount: number;
  archivedCount: number;
  restoredCount: number;
  unchangedCount: number;
  errorMessage: string;
  changesTruncated: boolean;
  changes: ProjectSyncChangeItem[];
  createdAt: string;
};

export type MockResponseHeaderItem = {
  key: string;
  value: string;
  enabled: boolean;
};

export type MockResponseCustomVariable = {
  key: string;
  mode: 'static' | 'template';
  value: string;
  valueType: EnvelopeVariableValueType;
  enabled: boolean;
  description?: string;
};

// 项目服务端 Mock 响应外框配置
export type ProjectMockResponseEnvelopeConfig = {
  enabled: boolean;
  mode?: 'threeLayer' | 'customTemplate';
  timezone?: string;
  commonHeaderField?: string;
  bizHeaderField?: string;
  bodyField: string;
  commonHeaderTemplate: string;
  bizHeaderTemplate: string;
  customEnvelopeTemplate?: string;
  httpHeaders?: MockResponseHeaderItem[];
  customVariables?: MockResponseCustomVariable[];
  autoDetectWrapped: boolean;
};

// 项目服务端 Mock 摘要（由 project_full_info 下发）
export type ProjectMockSummary = {
  enabled: boolean;
  hasToken: boolean;
  responseEnvelopeEnabled: boolean;
};

// 项目服务端 Mock 完整配置
export type ProjectMockConfigData = {
  projectId: string;
  enabled: boolean;
  token: string;
  hasToken: boolean;
  tokenMasked: boolean;
  fallbackToDebugCase: boolean;
  fallbackToDocSchema: boolean;
  responseEnvelope: ProjectMockResponseEnvelopeConfig;
  permissions: {
    canEditConfig: boolean;
    canClearLogs: boolean;
  };
};

// 服务端 Mock 调用日志项
export type ServerMockLogItem = {
  _id: string;
  projectId: string;
  mockNodeId: string;
  docId: string;
  method: string;
  requestPath: string;
  queryString: string;
  clientIp: string;
  statusCode: number;
  matchedSource: 'mockNode' | 'debugCase' | 'docSchema' | 'miss' | 'authFailed' | 'disabled';
  matchedTargetName: string;
  matchedBranchName: string;
  envelopeApplied: boolean;
  delayMs: number;
  durationMs: number;
  requestHeadersJson: string;
  requestBodySummary: string;
  responseBodySummary: string;
  note: string;
  createdAt: string;
};

// 项目基本信息状态
export type ApidocProjectBaseInfoState = {
  /**
     * 项目id
     */
  _id: string,
  /**
     * 项目名称
     */
  projectName: string,
  /**
     * 项目变量信息
     */
  variables: ApidocVariable[],
  /**
     * 临时变量，主要用于脚本中
     */
  tempVariables: Omit<ApidocVariable, '_id'>[],
  /**
     * 布局
     */
  layout: 'vertical' | 'horizontal',
  /**
     * 当前用户在项目内的角色权限
     */
  permission?: ApidocProjectPermission,
  /**
     * 归属团队ID
     */
  ownerGroupId?: string,
  /**
     * 归属团队名称
     */
  ownerGroupName?: string,
  /**
     * 是否对外开放
     */
  isPublic?: boolean,
  /**
     * 是否归属团队成员
     */
  isOwnerTeamMember?: boolean,
  /**
     * 公共请求体封装配置
     */
  envelopeConfig?: ProjectEnvelopeConfig,
  /**
     * OpenAPI 同步状态摘要
     */
  syncStatus?: ProjectSyncStatusSummary,
  /**
     * 服务端 Mock 摘要
     */
  mockSummary?: ProjectMockSummary,
  /**
     * 代理服务器信息
     */
  proxy: {
    /**
         * 代理服务器地址
         */
    path: string,
    /**
         * 是否启用代理
         */
    isEnabled: boolean
  },
  /**
     * 模式，view,edit
     */
  mode: 'view' | 'edit',
  /**
     * 公共请求头
     */
  commonHeaders: ApidocProjectCommonHeader[]
};

// ============================================================================
// 组管理相关类型
// ============================================================================

// 组成员信息
export type ApidocGroupUser = {
  /**
   * 用户名称
   */
  userName: string;
  /**
   * 用户id
   */
  userId: string;
  /**
   * 权限
   */
  permission: "admin" | "readOnly" | "readAndWrite",
  /**
   * 过期时间
   */
  expireAt?: string;
  /**
   * 是否系统管理员（由后端团队列表附带，用于前端明显区分身份）
   */
  isSystemAdmin?: boolean;
  /**
   * 当前操作者是否允许重置该成员密码
   */
  canResetPassword?: boolean;
  /**
   * 不可重置密码时的说明
   */
  resetPasswordDisabledReason?: string;
}

// 组信息
export type ApidocGroupItem = {
  /**
   * 组id
   */
  _id: string;
  /**
   * 组名称
   */
  groupName: string;
  /**
   * 组描述
   */
  description: string;
  /**
   * 创建者
   */
  creator: {
    userId: string;
    userName: string;
    _id: string;
  },
  /**
   * 更新者
   */
  updator: {
    userId: string;
    userName: string;
    _id: string;
  },
  /**
   * 创建时间
   */
  createdAt: string;
  /**
   * 更新时间
   */
  updatedAt: string;
  /**
   * 成员列表
   */
  members: ApidocGroupUser[];
  /**
   * 是否允许邀请
   */
  isAllowInvite: boolean;
  /**
   * 当前用户在该团队的角色权限
   */
  myPermission?: ApidocProjectPermission | null;
  /**
   * 当前用户是否可管理该团队
   */
  canManage?: boolean;
  /**
   * 团队下模块总数
   */
  totalModuleCount?: number;
  /**
   * 团队下对外开放模块数
   */
  publicModuleCount?: number;
}

// 首页团队目录项
export type GroupDirectoryItem = {
  _id: string;
  groupName: string;
  description: string;
  memberCount: number;
  totalModuleCount: number;
  publicModuleCount: number;
  myPermission: ApidocProjectPermission | null;
  canCreateModule: boolean;
  canManage: boolean;
};

// 首页团队目录响应
export type GroupDirectoryResponse = {
  isSystemAdmin: boolean;
  myGroups: GroupDirectoryItem[];
  otherGroups: GroupDirectoryItem[];
};

// 团队下归属模块简要项
export type GroupModuleItem = {
  _id: string;
  projectName: string;
  remark?: string;
  docNum?: number;
  isPublic: boolean;
  owner?: {
    id: string;
    name: string;
  };
  updatedAt?: string;
  createdAt?: string;
};

// ============================================================================
// 全局配置相关类型
// ============================================================================

// 全局配置信息
export type GlobalConfig = {
  /**
   * 工具标题
   */
  title: string;
  /**
   * 版本信息
   */
  version: string;
};

// 系统功能开关配置
export type SystemFeatureConfig = {
  enableGuest: boolean;
  enableRegister: boolean;
  enableForgotPassword: boolean;
  enableExternalLinks: boolean;
  isOfficial: boolean;
};

export type DocChangeSource = 'openapi_sync' | 'manual' | 'import';
export type DocChangeAction =
  | 'added'
  | 'updated'
  | 'deleted'
  | 'archived'
  | 'restored'
  | 'renamed';
export type DocChangeImpactLevel = 'breaking' | 'structural' | 'doc';
export type DocFieldLocation =
  | 'basic'
  | 'path'
  | 'query'
  | 'header'
  | 'form'
  | 'requestBody'
  | 'responseBody';
export type DocFieldChangeType =
  | 'added'
  | 'removed'
  | 'type_changed'
  | 'required_changed'
  | 'constraint_changed'
  | 'description_changed'
  | 'example_changed'
  | 'deprecated_changed'
  | 'modified';

export interface DocFieldChangeItem {
  location: DocFieldLocation;
  statusCode?: number;
  fieldPath: string;
  changeType: DocFieldChangeType;
  impactLevel: DocChangeImpactLevel;
  before?: string;
  after?: string;
  detail: string;
}

export interface DocChangeLogItem {
  _id: string;
  projectId: string;
  docId: string;
  operationKey: string;
  docType: string;
  source: DocChangeSource;
  syncLogId?: string;
  action: DocChangeAction;
  impactLevel: DocChangeImpactLevel;
  hasBreakingChange: boolean;
  method: string;
  path: string;
  name: string;
  tagName: string;
  folderId: string;
  folderName: string;
  isManaged: boolean;
  summary: string;
  fieldChangeCount: number;
  fieldChangesTruncated: boolean;
  fieldChanges: DocFieldChangeItem[];
  operator: string;
  operatorId: string;
  createdAt: string;
  updatedAt?: string;
}

export interface DocChangeLogListResponse {
  total: number;
  pageNum: number;
  pageSize: number;
  rows: DocChangeLogItem[];
}

export interface DocChangeLogQueryParams {
  projectId: string;
  docId?: string;
  syncLogId?: string;
  source?: '' | DocChangeSource;
  action?: '' | DocChangeAction;
  impactLevel?: '' | DocChangeImpactLevel;
  breakingOnly?: boolean;
  keyword?: string;
  startTime?: number;
  endTime?: number;
  pageNum?: number;
  pageSize?: number;
}

export type SubscriptionTargetType = 'project' | 'folder' | 'doc';
export type SubscriptionNotifyLevel = 'all' | 'structural' | 'breaking';

export interface FolderSubscriptionEntry {
  _id: string;
  targetId: string;
  tagName: string;
  notifyLevel: SubscriptionNotifyLevel;
}

export interface DocSubscriptionEntry {
  _id: string;
  targetId: string;
  operationKey: string;
  notifyLevel: SubscriptionNotifyLevel;
}

export interface ProjectSubscriptionStatus {
  projectId: string;
  projectSubscribed: boolean;
  projectNotifyLevel: SubscriptionNotifyLevel;
  folderSubscriptions: FolderSubscriptionEntry[];
  docSubscriptions: DocSubscriptionEntry[];
}

export interface MySubscriptionItem {
  _id: string;
  projectId: string;
  projectName: string;
  targetType: SubscriptionTargetType;
  targetId: string;
  targetName: string;
  method: string;
  path: string;
  operationKey: string;
  tagName: string;
  notifyLevel: SubscriptionNotifyLevel;
  isArchived: boolean;
  targetMissing: boolean;
  createdAt: string;
}

export interface MySubscriptionListResponse {
  total: number;
  pageNum: number;
  pageSize: number;
  rows: MySubscriptionItem[];
}

export interface InboxChangeStats {
  added: number;
  updated: number;
  removed: number;
  restored: number;
  breaking: number;
  total: number;
}

export interface InboxChangePreviewItem {
  docId: string;
  changeLogId: string;
  action: DocChangeAction;
  impactLevel: DocChangeImpactLevel;
  hasBreakingChange: boolean;
  method: string;
  path: string;
  name: string;
  summary: string;
}

export interface UserInboxMessageItem {
  _id: string;
  userId: string;
  category: 'api_change';
  level: 'info' | 'important' | 'urgent';
  title: string;
  summary: string;
  projectId: string;
  projectName: string;
  source: DocChangeSource;
  syncLogId?: string;
  primaryDocId?: string;
  primaryChangeLogId?: string;
  hasBreakingChange: boolean;
  stats: InboxChangeStats;
  items: InboxChangePreviewItem[];
  operator: string;
  isRead: boolean;
  readAt?: string | null;
  createdAt: string;
}

export interface UserInboxListResponse {
  total: number;
  pageNum: number;
  pageSize: number;
  rows: UserInboxMessageItem[];
}

export interface UserInboxQueryParams {
  pageNum?: number;
  pageSize?: number;
  unreadOnly?: boolean;
  readStatus?: '' | 'all' | 'read' | 'unread';
  level?: '' | 'info' | 'important' | 'urgent';
  breakingOnly?: boolean;
  keyword?: string;
}

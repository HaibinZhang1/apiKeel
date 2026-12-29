export type AnnouncementTargetType = 'all' | 'groups' | 'users';
export type AnnouncementReplyTargetType = 'all' | 'users';
export type AnnouncementLevel = 'info' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'revoked';
export type AnnouncementPublishMode = 'draft' | 'now' | 'scheduled';
export type AnnouncementConfirmMode = 'none' | 'optional' | 'required';
export type AnnouncementReplyMode = 'disabled' | 'optional' | 'required';
export type AnnouncementResponseVisibility = 'all_recipients' | 'admin_only';
export type AnnouncementConfirmStatus =
  | ''
  | 'confirmed'
  | 'issue'
  | 'not_applicable';

export type InteractiveColumnRole = 'display' | 'fillable';
export type FillableFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'multiSelect'
  | 'date'
  | 'number'
  | 'boolean';
export type TableRowResponseMode = 'multi_user' | 'single_claim';
export type TableRowResponseStatus = 'confirmed' | 'issue';
export type TableFieldValue = string | number | boolean | string[];

export interface AnnouncementOperator {
  userId: string;
  userName: string;
}

export interface AnnouncementGroupSnapshot {
  groupId: string;
  groupName: string;
}

export interface AnnouncementAttachmentItem {
  fileId: string;
  fileName: string;
  size: number;
  mimeType: string;
  uploadedAt?: string;
}

export interface InteractiveTableColumn {
  colId: string;
  label: string;
  role: InteractiveColumnRole;
  fieldType?: FillableFieldType;
  required?: boolean;
  options?: string[];
  placeholder?: string;
  width?: number;
}

export interface InteractiveTableRow {
  rowId: string;
  cells: Record<string, string>;
  assigneeUserIds?: string[];
  assigneeUserSnapshots?: AnnouncementOperator[];
  isArchived?: boolean;
  updatedAt?: string;
}

export interface AnnouncementInteractiveTable {
  tableId: string;
  title: string;
  description?: string;
  rowResponseMode: TableRowResponseMode;
  requireReplyOnIssue: boolean;
  responderTargetType?: AnnouncementReplyTargetType;
  responderUserIds?: string[];
  responderUserSnapshots?: AnnouncementOperator[];
  columns: InteractiveTableColumn[];
  rows: InteractiveTableRow[];
}

export interface AnnouncementResponseUsage {
  tableIds: string[];
  rowKeys: string[];
  colKeys: string[];
}

export interface AnnouncementPublicReplyItem {
  userId: string;
  userName: string;
  groupNames: string[];
  confirmStatus: AnnouncementConfirmStatus;
  replyText: string;
  confirmedAt?: string | null;
  updatedAt?: string | null;
  isMe?: boolean;
}

export interface TableRowResponseItem {
  _id: string;
  tableId: string;
  rowId: string;
  userId: string;
  userName: string;
  groupNames: string[];
  status: TableRowResponseStatus;
  replyText: string;
  fieldValues: Record<string, TableFieldValue>;
  version: number;
  submittedAt?: string | null;
  updatedAt?: string | null;
  isMe?: boolean;
}

export interface AdminGroupOption {
  _id: string;
  groupName: string;
  description: string;
  memberCount: number;
}

export interface AnnouncementCandidateUser {
  userId: string;
  userName: string;
  email?: string;
  groupNames: string[];
}

export interface AdminAnnouncementItem {
  _id: string;
  title: string;
  summary: string;
  contentMd?: string;
  attachments?: AnnouncementAttachmentItem[];
  targetType: AnnouncementTargetType;
  targetGroupIds: string[];
  targetGroupSnapshots: AnnouncementGroupSnapshot[];
  targetUserIds?: string[];
  targetUserSnapshots?: AnnouncementOperator[];
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt?: string | null;
  forcePopup: boolean;
  confirmMode: AnnouncementConfirmMode;
  replyMode: AnnouncementReplyMode;
  replyTargetType?: AnnouncementReplyTargetType;
  replyTargetUserIds?: string[];
  replyTargetUserSnapshots?: AnnouncementOperator[];
  responseVisibility: AnnouncementResponseVisibility;
  deadlineAt?: string | null;
  allowEditAfterSubmit?: boolean;
  isCollectionLocked?: boolean;
  interactiveTables?: AnnouncementInteractiveTable[];
  tableCount?: number;
  hasInteractiveTables?: boolean;
  status: AnnouncementStatus;
  scheduledAt?: string | null;
  publishedAt?: string | null;
  revokedAt?: string | null;
  creator: AnnouncementOperator;
  updator: AnnouncementOperator;
  publisher?: AnnouncementOperator;
  createdAt?: string;
  updatedAt?: string;
  readCount: number;
  confirmedCount: number;
  issueCount?: number;
  tableResponseCount?: number;
  responseUsage?: AnnouncementResponseUsage;
  canManage?: boolean;
}

export interface AdminAnnouncementListResponse {
  total: number;
  pageNum: number;
  pageSize: number;
  rows: AdminAnnouncementItem[];
}

export interface UserAnnouncementItem {
  _id: string;
  title: string;
  summary: string;
  attachments?: AnnouncementAttachmentItem[];
  level: AnnouncementLevel;
  targetType: AnnouncementTargetType;
  targetGroupSnapshots: AnnouncementGroupSnapshot[];
  targetUserSnapshots?: AnnouncementOperator[];
  showBanner: boolean;
  forcePopup: boolean;
  confirmMode?: AnnouncementConfirmMode;
  replyMode?: AnnouncementReplyMode;
  replyTargetType?: AnnouncementReplyTargetType;
  replyTargetUserIds?: string[];
  replyTargetUserSnapshots?: AnnouncementOperator[];
  isReplyTarget?: boolean;
  responseVisibility?: AnnouncementResponseVisibility;
  deadlineAt?: string | null;
  allowEditAfterSubmit?: boolean;
  isCollectionLocked?: boolean;
  hasInteractiveTables?: boolean;
  tableCount?: number;
  publishedAt?: string | null;
  publisher?: AnnouncementOperator;
  isRead: boolean;
  readAt?: string | null;
  isPopupConfirmed: boolean;
  popupConfirmedAt?: string | null;
  isConfirmed?: boolean;
  confirmedAt?: string | null;
  confirmStatus?: AnnouncementConfirmStatus;
  myReplyText?: string;
  myTableRespondedCount?: number;
}

export interface UserAnnouncementDetail extends UserAnnouncementItem {
  contentMd: string;
  bannerExpireAt?: string | null;
  canSubmit?: boolean;
  interactiveTables?: AnnouncementInteractiveTable[];
  announcementReplies?: AnnouncementPublicReplyItem[];
  tableResponses?: TableRowResponseItem[];
  serverTime?: string;
}

export interface AnnouncementResponsesRefreshPayload {
  isCollectionLocked: boolean;
  deadlineAt?: string | null;
  isReplyTarget?: boolean;
  canSubmit: boolean;
  announcementReplies: AnnouncementPublicReplyItem[];
  tableResponses: TableRowResponseItem[];
  serverTime: string;
}

export interface BannerAnnouncementItem {
  _id: string;
  title: string;
  summary: string;
  level: AnnouncementLevel;
  targetType: AnnouncementTargetType;
  targetGroupSnapshots: AnnouncementGroupSnapshot[];
  targetUserSnapshots?: AnnouncementOperator[];
  forcePopup: boolean;
  confirmMode?: AnnouncementConfirmMode;
  replyMode?: AnnouncementReplyMode;
  replyTargetType?: AnnouncementReplyTargetType;
  replyTargetUserSnapshots?: AnnouncementOperator[];
  isReplyTarget?: boolean;
  deadlineAt?: string | null;
  isConfirmed?: boolean;
  hasInteractiveTables?: boolean;
  tableCount?: number;
  publishedAt?: string | null;
  isRead: boolean;
  attachmentCount?: number;
}

export interface UserAnnouncementQueryParams {
  pageNum?: number;
  pageSize?: number;
  unreadOnly?: boolean;
  readStatus?: '' | 'all' | 'read' | 'unread';
  confirmFilter?: '' | 'all' | 'pending' | 'confirmed';
  level?: '' | AnnouncementLevel;
  targetType?: '' | AnnouncementTargetType;
  hasAttachment?: boolean;
  keyword?: string;
}

export interface UserAnnouncementListResponse {
  total: number;
  pageNum: number;
  pageSize: number;
  rows: UserAnnouncementItem[];
}

export interface NotificationSummaryResponse {
  totalUnread: number;
  announcementUnread: number;
  apiChangeUnread?: number;
  pendingConfirmCount?: number;
  hasUrgent: boolean;
  activeBanners: BannerAnnouncementItem[];
  pendingForcePopups: UserAnnouncementDetail[];
}

export interface NotificationUnreadPayload {
  totalUnread: number;
  hasUrgent: boolean;
}

export interface SaveAnnouncementPayload {
  _id?: string;
  title: string;
  summary?: string;
  contentMd: string;
  targetType: AnnouncementTargetType;
  targetGroupIds: string[];
  targetUserIds?: string[];
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt?: string | null;
  forcePopup: boolean;
  confirmMode: AnnouncementConfirmMode;
  replyMode: AnnouncementReplyMode;
  replyTargetType: AnnouncementReplyTargetType;
  replyTargetUserIds?: string[];
  responseVisibility: AnnouncementResponseVisibility;
  deadlineAt?: string | null;
  allowEditAfterSubmit: boolean;
  interactiveTables: AnnouncementInteractiveTable[];
  publishMode: AnnouncementPublishMode;
  scheduledAt?: string | null;
  attachmentIds?: string[];
}

export interface ConfirmAnnouncementPayload {
  _id: string;
  confirmStatus: Exclude<AnnouncementConfirmStatus, ''>;
  replyText?: string;
}

export interface ConfirmAnnouncementResult {
  readAt: string;
  confirmedAt: string;
  popupConfirmedAt: string;
  confirmStatus: Exclude<AnnouncementConfirmStatus, ''>;
  replyText: string;
}

export interface RespondTableRowPayload {
  announcementId: string;
  tableId: string;
  rowId: string;
  status: TableRowResponseStatus;
  replyText?: string;
  fieldValues?: Record<string, TableFieldValue>;
  expectedVersion?: number;
}

export interface RevokeTableRowPayload {
  announcementId: string;
  tableId: string;
  rowId: string;
}

export interface SummaryMemberItem {
  userId: string;
  userName: string;
  groupNames: string[];
  isReplyTarget: boolean;
  isRead: boolean;
  readAt?: string | null;
  isConfirmed: boolean;
  confirmedAt?: string | null;
  confirmStatus: AnnouncementConfirmStatus;
  replyText: string;
  tableRespondedCount: number;
  tableIssueCount: number;
}

export interface SummaryTableRowItem extends InteractiveTableRow {
  confirmedCount: number;
  issueCount: number;
  responseCount: number;
  responses: TableRowResponseItem[];
}

export interface SummaryTableItem extends Omit<AnnouncementInteractiveTable, 'rows'> {
  totalRowCount: number;
  respondedRowCount: number;
  issueRowCount: number;
  rows: SummaryTableRowItem[];
}

export interface AnnouncementSummaryResponse {
  announcement: {
    _id: string;
    title: string;
    status: AnnouncementStatus;
    level: AnnouncementLevel;
    targetType: AnnouncementTargetType;
    targetGroupSnapshots: AnnouncementGroupSnapshot[];
    targetUserSnapshots?: AnnouncementOperator[];
    confirmMode: AnnouncementConfirmMode;
    replyMode: AnnouncementReplyMode;
    replyTargetType?: AnnouncementReplyTargetType;
    replyTargetUserSnapshots?: AnnouncementOperator[];
    responseVisibility: AnnouncementResponseVisibility;
    deadlineAt?: string | null;
    allowEditAfterSubmit: boolean;
    isCollectionLocked: boolean;
    publishedAt?: string | null;
  };
  stats: {
    targetUserCount: number;
    replyTargetCount?: number;
    readCount: number;
    confirmedCount: number;
    unconfirmedCount: number;
    issueUserCount: number;
    notApplicableCount: number;
    tableParticipantCount: number;
    totalTableResponses: number;
  };
  tables: SummaryTableItem[];
  members: SummaryMemberItem[];
}

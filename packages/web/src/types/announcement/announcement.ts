export type AnnouncementTargetType = 'all' | 'groups';
export type AnnouncementLevel = 'info' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'revoked';
export type AnnouncementPublishMode = 'draft' | 'now' | 'scheduled';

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

export interface AdminGroupOption {
  _id: string;
  groupName: string;
  description: string;
  memberCount: number;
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
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt?: string | null;
  forcePopup: boolean;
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
  showBanner: boolean;
  forcePopup: boolean;
  publishedAt?: string | null;
  publisher?: AnnouncementOperator;
  isRead: boolean;
  readAt?: string | null;
  isPopupConfirmed: boolean;
  popupConfirmedAt?: string | null;
}

export interface UserAnnouncementDetail extends UserAnnouncementItem {
  contentMd: string;
  bannerExpireAt?: string | null;
}

export interface BannerAnnouncementItem {
  _id: string;
  title: string;
  summary: string;
  level: AnnouncementLevel;
  targetType: AnnouncementTargetType;
  targetGroupSnapshots: AnnouncementGroupSnapshot[];
  forcePopup: boolean;
  publishedAt?: string | null;
  isRead: boolean;
  attachmentCount?: number;
}

export interface UserAnnouncementQueryParams {
  pageNum?: number;
  pageSize?: number;
  unreadOnly?: boolean;
  readStatus?: '' | 'all' | 'read' | 'unread';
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
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt?: string | null;
  forcePopup: boolean;
  publishMode: AnnouncementPublishMode;
  scheduledAt?: string | null;
  attachmentIds?: string[];
}

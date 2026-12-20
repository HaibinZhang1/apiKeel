import { request } from '@/api/api';
import type { CommonResponse } from '@src/types';
import type {
  AdminAnnouncementItem,
  AdminAnnouncementListResponse,
  AdminGroupOption,
  NotificationSummaryResponse,
  SaveAnnouncementPayload,
  UserAnnouncementDetail,
  UserAnnouncementListResponse,
} from '@src/types/announcement/announcement';

// ==================== 用户端通知与公告接口 ====================

export const fetchNotificationSummary = () => {
  return request.get<
    CommonResponse<NotificationSummaryResponse>,
    CommonResponse<NotificationSummaryResponse>
  >('/api/notification/summary');
};

export const fetchUserAnnouncements = (params: {
  pageNum?: number;
  pageSize?: number;
  unreadOnly?: boolean;
}) => {
  return request.get<
    CommonResponse<UserAnnouncementListResponse>,
    CommonResponse<UserAnnouncementListResponse>
  >('/api/notification/announcements', { params });
};

export const fetchUserAnnouncementDetail = (_id: string) => {
  return request.get<
    CommonResponse<UserAnnouncementDetail>,
    CommonResponse<UserAnnouncementDetail>
  >('/api/notification/announcement/detail', { params: { _id } });
};

export const markAnnouncementReadApi = (_id: string) => {
  return request.post<
    CommonResponse<{ readAt: string }>,
    CommonResponse<{ readAt: string }>
  >('/api/notification/announcement/read', { _id });
};

export const markAllAnnouncementsReadApi = () => {
  return request.post<
    CommonResponse<{ markedCount: number }>,
    CommonResponse<{ markedCount: number }>
  >('/api/notification/announcement/read_all');
};

export const dismissAnnouncementBannerApi = (_id: string) => {
  return request.post<
    CommonResponse<{ bannerDismissedAt: string }>,
    CommonResponse<{ bannerDismissedAt: string }>
  >('/api/notification/announcement/dismiss_banner', { _id });
};

export const confirmForceAnnouncementPopupApi = (_id: string) => {
  return request.post<
    CommonResponse<{ popupConfirmedAt: string; readAt: string }>,
    CommonResponse<{ popupConfirmedAt: string; readAt: string }>
  >('/api/notification/announcement/confirm_popup', { _id });
};

// ==================== 管理员公告推送与历史接口 ====================

export const fetchAdminAnnouncementGroups = () => {
  return request.get<
    CommonResponse<AdminGroupOption[]>,
    CommonResponse<AdminGroupOption[]>
  >('/api/admin/announcement/groups');
};

export const fetchAdminAnnouncementList = (params: {
  pageNum?: number;
  pageSize?: number;
  status?: string;
  targetType?: string;
  keyword?: string;
}) => {
  return request.get<
    CommonResponse<AdminAnnouncementListResponse>,
    CommonResponse<AdminAnnouncementListResponse>
  >('/api/admin/announcement/list', { params });
};

export const fetchAdminAnnouncementDetail = (_id: string) => {
  return request.get<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/admin/announcement/detail', { params: { _id } });
};

export const createAdminAnnouncement = (payload: SaveAnnouncementPayload) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/admin/announcement/create', payload);
};

export const updateAdminAnnouncement = (payload: SaveAnnouncementPayload & { _id: string }) => {
  return request.put<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/admin/announcement/update', payload);
};

export const publishAdminAnnouncement = (payload: { _id: string; scheduledAt?: string | null }) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/admin/announcement/publish', payload);
};

export const revokeAdminAnnouncement = (_id: string) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/admin/announcement/revoke', { _id });
};

export const deleteAdminAnnouncement = (_id: string) => {
  return request.delete<CommonResponse<null>, CommonResponse<null>>(
    '/api/admin/announcement/delete',
    { data: { _id } }
  );
};

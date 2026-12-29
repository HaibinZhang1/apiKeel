import { request } from '@/api/api';
import { isDesktop } from '@/helper';
import type { CommonResponse } from '@src/types';
import type {
  AdminAnnouncementItem,
  AdminAnnouncementListResponse,
  AdminGroupOption,
  AnnouncementAttachmentItem,
  AnnouncementCandidateUser,
  AnnouncementResponsesRefreshPayload,
  AnnouncementSummaryResponse,
  ConfirmAnnouncementPayload,
  ConfirmAnnouncementResult,
  NotificationSummaryResponse,
  RespondTableRowPayload,
  RevokeTableRowPayload,
  SaveAnnouncementPayload,
  TableRowResponseItem,
  UserAnnouncementDetail,
  UserAnnouncementListResponse,
  UserAnnouncementQueryParams,
} from '@src/types/announcement/announcement';

export const ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_BYTES = 200 * 1024 * 1024;
export const ANNOUNCEMENT_ATTACHMENT_MAX_COUNT = 10;
export const ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS = [
  '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
  '.wps', '.et', '.dps', '.odt', '.ods', '.odp', '.rtf',
  '.txt', '.md', '.markdown', '.csv', '.json', '.yaml', '.yml',
  '.xml', '.sql', '.log', '.properties', '.conf', '.ini', '.toml',
  '.har', '.proto', '.graphql', '.wsdl',
  '.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz',
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.ico',
  '.mp4', '.mov', '.webm', '.mkv', '.mp3', '.wav',
] as const;

export const formatAttachmentFileSize = (bytes?: number): string => {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
};

export const isAllowedAttachmentFileName = (fileName: string): boolean => {
  const lower = fileName.trim().toLowerCase();
  return ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS.some(ext => lower.endsWith(ext));
};

// ==================== 用户端通知与公告接口 ====================

export const fetchNotificationSummary = () => {
  return request.get<
    CommonResponse<NotificationSummaryResponse>,
    CommonResponse<NotificationSummaryResponse>
  >('/api/notification/summary');
};

export const fetchUserAnnouncements = (params: UserAnnouncementQueryParams) => {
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

export const fetchUserAnnouncementResponsesApi = (_id: string) => {
  return request.get<
    CommonResponse<AnnouncementResponsesRefreshPayload>,
    CommonResponse<AnnouncementResponsesRefreshPayload>
  >('/api/notification/announcement/responses', { params: { _id } });
};

export const confirmAnnouncementApi = (payload: ConfirmAnnouncementPayload) => {
  return request.post<
    CommonResponse<ConfirmAnnouncementResult>,
    CommonResponse<ConfirmAnnouncementResult>
  >('/api/notification/announcement/confirm', payload);
};

export const respondAnnouncementTableRowApi = (payload: RespondTableRowPayload) => {
  return request.post<
    CommonResponse<TableRowResponseItem>,
    CommonResponse<TableRowResponseItem>
  >('/api/notification/announcement/table_row/respond', payload);
};

export const revokeAnnouncementTableRowApi = (payload: RevokeTableRowPayload) => {
  return request.delete<
    CommonResponse<{ revoked: boolean }>,
    CommonResponse<{ revoked: boolean }>
  >('/api/notification/announcement/table_row/respond', { data: payload });
};

// ==================== 管理员公告推送与历史接口 ====================

export const fetchAdminAnnouncementGroups = () => {
  return request.get<
    CommonResponse<AdminGroupOption[]>,
    CommonResponse<AdminGroupOption[]>
  >('/api/admin/announcement/groups');
};

export const fetchAdminAnnouncementUsers = (params?: {
  keyword?: string;
  groupIds?: string[];
  limit?: number;
}) => {
  return request.get<
    CommonResponse<AnnouncementCandidateUser[]>,
    CommonResponse<AnnouncementCandidateUser[]>
  >('/api/admin/announcement/users', {
    params: {
      keyword: params?.keyword || undefined,
      groupIds: params?.groupIds && params.groupIds.length > 0 ? params.groupIds.join(',') : undefined,
      limit: params?.limit ?? 200,
    },
  });
};

export const fetchTeamAnnouncementUsers = (params: {
  groupId: string;
  keyword?: string;
  limit?: number;
}) => {
  return request.get<
    CommonResponse<AnnouncementCandidateUser[]>,
    CommonResponse<AnnouncementCandidateUser[]>
  >('/api/group/announcement/users', {
    params: {
      groupId: params.groupId,
      keyword: params.keyword || undefined,
      limit: params.limit ?? 200,
    },
  });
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

export const setAdminAnnouncementLockApi = (_id: string, locked: boolean) => {
  return request.post<
    CommonResponse<{ _id: string; isCollectionLocked: boolean }>,
    CommonResponse<{ _id: string; isCollectionLocked: boolean }>
  >('/api/admin/announcement/lock', { _id, locked });
};

export const fetchAdminAnnouncementSummaryApi = (_id: string) => {
  return request.get<
    CommonResponse<AnnouncementSummaryResponse>,
    CommonResponse<AnnouncementSummaryResponse>
  >('/api/admin/announcement/summary', { params: { _id } });
};

// ==================== 团队管理员公告接口（按所管团队隔离） ====================

export const fetchTeamAnnouncementList = (params: {
  groupId: string;
  pageNum?: number;
  pageSize?: number;
  status?: string;
  keyword?: string;
}) => {
  return request.get<
    CommonResponse<AdminAnnouncementListResponse>,
    CommonResponse<AdminAnnouncementListResponse>
  >('/api/group/announcement/list', { params });
};

export const fetchTeamAnnouncementDetail = (_id: string, groupId?: string) => {
  return request.get<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/group/announcement/detail', { params: { _id, groupId } });
};

export const createTeamAnnouncement = (payload: SaveAnnouncementPayload) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/group/announcement/create', payload);
};

export const updateTeamAnnouncement = (payload: SaveAnnouncementPayload & { _id: string }) => {
  return request.put<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/group/announcement/update', payload);
};

export const publishTeamAnnouncement = (payload: { _id: string; scheduledAt?: string | null }) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/group/announcement/publish', payload);
};

export const revokeTeamAnnouncement = (_id: string) => {
  return request.post<
    CommonResponse<AdminAnnouncementItem>,
    CommonResponse<AdminAnnouncementItem>
  >('/api/group/announcement/revoke', { _id });
};

export const deleteTeamAnnouncement = (_id: string) => {
  return request.delete<CommonResponse<null>, CommonResponse<null>>(
    '/api/group/announcement/delete',
    { data: { _id } }
  );
};

export const setTeamAnnouncementLockApi = (_id: string, locked: boolean) => {
  return request.post<
    CommonResponse<{ _id: string; isCollectionLocked: boolean }>,
    CommonResponse<{ _id: string; isCollectionLocked: boolean }>
  >('/api/group/announcement/lock', { _id, locked });
};

export const fetchTeamAnnouncementSummaryApi = (_id: string, groupId?: string) => {
  return request.get<
    CommonResponse<AnnouncementSummaryResponse>,
    CommonResponse<AnnouncementSummaryResponse>
  >('/api/group/announcement/summary', { params: { _id, groupId } });
};

export const exportAnnouncementSummaryExcel = async (options: {
  scope: 'admin' | 'team';
  announcementId: string;
  groupId?: string;
  fallbackFileName?: string;
}) => {
  const url = options.scope === 'team'
    ? '/api/group/announcement/summary/export'
    : '/api/admin/announcement/summary/export';
  const params: Record<string, string> = { _id: options.announcementId };
  if (options.scope === 'team' && options.groupId) {
    params.groupId = options.groupId;
  }

  if (!isDesktop()) {
    const ticketRes = await request.get<
      CommonResponse<{ ticket: string; fileName: string; size: number }>,
      CommonResponse<{ ticket: string; fileName: string; size: number }>
    >(url, {
      params: { ...params, mode: 'ticket' },
    });
    const ticket = ticketRes.data?.ticket;
    if (!ticket) {
      throw new Error('Failed to issue export ticket');
    }
    const baseUrl = String(request.defaults.baseURL || '').replace(/\/+$/, '');
    const streamUrl = `${baseUrl}/api/announcement/export/stream?ticket=${encodeURIComponent(ticket)}`;
    const downloadElement = document.createElement('a');
    downloadElement.href = streamUrl;
    downloadElement.download = ticketRes.data.fileName || options.fallbackFileName || 'summary.xlsx';
    downloadElement.style.display = 'none';
    document.body.appendChild(downloadElement);
    downloadElement.click();
    document.body.removeChild(downloadElement);
    return;
  }

  const res = await request.get<DownloadAttachmentResponse, DownloadAttachmentResponse>(url, {
    params,
    responseType: 'blob',
    timeout: 0,
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
  const blobUrl = URL.createObjectURL(blob);
  const downloadElement = document.createElement('a');
  downloadElement.href = blobUrl;
  downloadElement.download = res.fileName || options.fallbackFileName || 'summary.xlsx';
  document.body.appendChild(downloadElement);
  downloadElement.click();
  document.body.removeChild(downloadElement);
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 1000);
};

// ==================== 公告附件上传与下载接口 ====================

export const uploadAdminAnnouncementAttachment = (
  file: File,
  onProgress?: (percent: number) => void
) => {
  return request.post<
    CommonResponse<AnnouncementAttachmentItem>,
    CommonResponse<AnnouncementAttachmentItem>
  >('/api/admin/announcement/attachment/upload', file, {
    params: { fileName: file.name },
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 0,
    onUploadProgress: (progressEvent) => {
      if (!onProgress) return;
      const total = progressEvent.total || file.size || 0;
      if (total > 0) {
        onProgress(Math.min(100, Math.round((progressEvent.loaded / total) * 100)));
      }
    },
  });
};

export const uploadTeamAnnouncementAttachment = (
  file: File,
  groupId: string,
  onProgress?: (percent: number) => void
) => {
  return request.post<
    CommonResponse<AnnouncementAttachmentItem>,
    CommonResponse<AnnouncementAttachmentItem>
  >('/api/group/announcement/attachment/upload', file, {
    params: { groupId, fileName: file.name },
    headers: { 'Content-Type': 'application/octet-stream' },
    timeout: 0,
    onUploadProgress: (progressEvent) => {
      if (!onProgress) return;
      const total = progressEvent.total || file.size || 0;
      if (total > 0) {
        onProgress(Math.min(100, Math.round((progressEvent.loaded / total) * 100)));
      }
    },
  });
};

type DownloadAttachmentResponse = {
  fileName?: string;
  contentType?: string;
  data: Blob;
};

type DownloadTicketResponse = {
  ticket: string;
  fileName: string;
  size: number;
};

export const downloadAnnouncementAttachment = async (options: {
  scope: 'user' | 'admin' | 'team';
  fileId: string;
  fileName: string;
  announcementId?: string;
  groupId?: string;
}) => {
  let url = '/api/notification/announcement/attachment/download';
  const params: Record<string, string> = { fileId: options.fileId };

  if (options.scope === 'admin') {
    url = '/api/admin/announcement/attachment/download';
  } else if (options.scope === 'team') {
    url = '/api/group/announcement/attachment/download';
    if (options.announcementId) {
      params.announcementId = options.announcementId;
    }
    if (options.groupId) {
      params.groupId = options.groupId;
    }
  } else if (options.announcementId) {
    params.announcementId = options.announcementId;
  }

  // 浏览器环境通过鉴权换取 60s 短期凭证，交由浏览器原生流式下载，避免 >50MB 大文件占用页面内存
  if (!isDesktop()) {
    const ticketRes = await request.get<
      CommonResponse<DownloadTicketResponse>,
      CommonResponse<DownloadTicketResponse>
    >(url, {
      params: { ...params, mode: 'ticket' },
    });
    const ticket = ticketRes.data?.ticket;
    if (!ticket) {
      throw new Error('Failed to issue download ticket');
    }
    const baseUrl = String(request.defaults.baseURL || '').replace(/\/+$/, '');
    const streamUrl = `${baseUrl}/api/announcement/attachment/stream?ticket=${encodeURIComponent(ticket)}`;
    const downloadElement = document.createElement('a');
    downloadElement.href = streamUrl;
    downloadElement.download = options.fileName || ticketRes.data.fileName || 'attachment';
    downloadElement.style.display = 'none';
    document.body.appendChild(downloadElement);
    downloadElement.click();
    document.body.removeChild(downloadElement);
    return;
  }

  const res = await request.get<DownloadAttachmentResponse, DownloadAttachmentResponse>(url, {
    params,
    responseType: 'blob',
    timeout: 0,
  });
  const blob = res.data instanceof Blob ? res.data : new Blob([res.data]);
  const blobUrl = URL.createObjectURL(blob);
  const downloadElement = document.createElement('a');
  downloadElement.href = blobUrl;
  downloadElement.download = options.fileName || res.fileName || 'attachment';
  document.body.appendChild(downloadElement);
  downloadElement.click();
  document.body.removeChild(downloadElement);
  setTimeout(() => {
    URL.revokeObjectURL(blobUrl);
  }, 1000);
};

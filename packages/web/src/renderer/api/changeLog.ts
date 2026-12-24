import { request } from '@/api/api';
import type { CommonResponse } from '@src/types';
import type {
  DocChangeLogItem,
  DocChangeLogListResponse,
  DocChangeLogQueryParams,
  MySubscriptionListResponse,
  ProjectSubscriptionStatus,
  SubscriptionNotifyLevel,
  SubscriptionTargetType,
  UserInboxListResponse,
  UserInboxQueryParams,
} from '@src/types/changeLog/changeLog';

// ==================== 接口变更历史 ====================

export const fetchDocChangeLogList = (params: DocChangeLogQueryParams) => {
  return request.get<
    CommonResponse<DocChangeLogListResponse>,
    CommonResponse<DocChangeLogListResponse>
  >('/api/project/change_log/list', { params });
};

export const fetchDocChangeLogDetail = (projectId: string, _id: string) => {
  return request.get<
    CommonResponse<DocChangeLogItem>,
    CommonResponse<DocChangeLogItem>
  >('/api/project/change_log/detail', { params: { projectId, _id } });
};

// ==================== 多粒度订阅 ====================

export const fetchProjectSubscriptionStatus = (projectId: string) => {
  return request.get<
    CommonResponse<ProjectSubscriptionStatus>,
    CommonResponse<ProjectSubscriptionStatus>
  >('/api/project/subscription/status', { params: { projectId } });
};

export const toggleApiSubscription = (payload: {
  projectId: string;
  targetType: SubscriptionTargetType;
  targetId: string;
  subscribed: boolean;
  notifyLevel?: SubscriptionNotifyLevel;
}) => {
  return request.post<
    CommonResponse<{ subscribed: boolean }>,
    CommonResponse<{ subscribed: boolean }>
  >('/api/project/subscription/toggle', payload);
};

export const updateApiSubscriptionPreference = (payload: {
  projectId: string;
  targetType: SubscriptionTargetType;
  targetId: string;
  notifyLevel: SubscriptionNotifyLevel;
}) => {
  return request.put<CommonResponse<unknown>, CommonResponse<unknown>>(
    '/api/project/subscription/preference',
    payload
  );
};

export const fetchMySubscriptions = (params?: {
  pageNum?: number;
  pageSize?: number;
  projectId?: string;
  targetType?: '' | SubscriptionTargetType;
  keyword?: string;
}) => {
  return request.get<
    CommonResponse<MySubscriptionListResponse>,
    CommonResponse<MySubscriptionListResponse>
  >('/api/subscription/my', { params });
};

export const removeMySubscription = (_id: string) => {
  return request.delete<CommonResponse<{ removed: boolean }>, CommonResponse<{ removed: boolean }>>(
    '/api/subscription/remove',
    { data: { _id } }
  );
};

// ==================== 接口变更站内信 ====================

export const fetchUserInboxMessages = (params?: UserInboxQueryParams) => {
  return request.get<
    CommonResponse<UserInboxListResponse>,
    CommonResponse<UserInboxListResponse>
  >('/api/notification/inbox', { params });
};

export const markInboxMessageReadApi = (_id: string) => {
  return request.post<
    CommonResponse<{ readAt: string }>,
    CommonResponse<{ readAt: string }>
  >('/api/notification/inbox/read', { _id });
};

export const markAllInboxMessagesReadApi = () => {
  return request.post<
    CommonResponse<{ markedCount: number }>,
    CommonResponse<{ markedCount: number }>
  >('/api/notification/inbox/read_all');
};

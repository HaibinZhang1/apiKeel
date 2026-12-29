import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  confirmAnnouncementApi,
  dismissAnnouncementBannerApi,
  fetchNotificationSummary,
  fetchUserAnnouncementDetail,
  fetchUserAnnouncementResponsesApi,
  fetchUserAnnouncements,
  markAllAnnouncementsReadApi,
  markAnnouncementReadApi,
  respondAnnouncementTableRowApi,
  revokeAnnouncementTableRowApi,
} from '@/api/announcement';
import {
  fetchUserInboxMessages,
  markAllInboxMessagesReadApi,
  markInboxMessageReadApi,
} from '@/api/changeLog';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore';
import { isDesktop } from '@/helper';
import { IPC_EVENTS } from '@src/types/ipc';
import type {
  BannerAnnouncementItem,
  ConfirmAnnouncementPayload,
  RespondTableRowPayload,
  RevokeTableRowPayload,
  UserAnnouncementDetail,
  UserAnnouncementItem,
} from '@src/types/announcement/announcement';
import type { UserInboxMessageItem } from '@src/types/changeLog/changeLog';

const POLL_INTERVAL_MS = 60_000;
const DEFERRED_FORCE_STORAGE_PREFIX = 'apikeel:deferred_force_popups:';

export type NotificationCenterTab = 'all' | 'announcement' | 'api_change';

const readDeferredIdsFromSession = (userId: string): string[] => {
  if (!userId || typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(`${DEFERRED_FORCE_STORAGE_PREFIX}${userId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map(item => String(item || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
};

const writeDeferredIdsToSession = (userId: string, ids: string[]) => {
  if (!userId || typeof window === 'undefined') return;
  try {
    const key = `${DEFERRED_FORCE_STORAGE_PREFIX}${userId}`;
    if (ids.length === 0) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, JSON.stringify(ids));
    }
  } catch {
    // 忽略浏览器隐身模式或存储限制异常
  }
};

export const useNotificationStore = defineStore('notification', () => {
  const runtimeStore = useRuntime();

  const totalUnread = ref(0);
  const announcementUnread = ref(0);
  const apiChangeUnread = ref(0);
  const pendingConfirmCount = ref(0);
  const hasUrgent = ref(false);
  const activeBanners = ref<BannerAnnouncementItem[]>([]);
  const pendingForcePopups = ref<UserAnnouncementDetail[]>([]);
  const deferredForcePopupIds = ref<string[]>([]);
  const prioritizedForcePopupId = ref('');

  const panelVisible = ref(false);
  const activeTab = ref<NotificationCenterTab>('all');
  const unreadOnly = ref(false);
  const announcements = ref<UserAnnouncementItem[]>([]);
  const announcementsTotal = ref(0);
  const announcementsPageNum = ref(1);
  const announcementsPageSize = ref(20);
  const inboxMessages = ref<UserInboxMessageItem[]>([]);
  const inboxTotal = ref(0);
  const inboxPageNum = ref(1);
  const inboxPageSize = ref(20);
  const loadingList = ref(false);

  const detailDialogVisible = ref(false);
  const loadingDetail = ref(false);
  const currentDetail = ref<UserAnnouncementDetail | null>(null);
  const confirmingPopup = ref(false);
  const lastStateChange = ref<{
    type: 'read' | 'read_all' | 'confirm' | 'table_respond';
    id?: string;
    readAt?: string;
    popupConfirmedAt?: string;
    confirmStatus?: string;
    ts: number;
  } | null>(null);

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let listenersBound = false;
  let summaryInFlight = false;
  let hydratedDeferredUserId = '';

  const isOnlineLoggedIn = computed(() => {
    return (
      runtimeStore.networkMode === 'online' &&
      Boolean(runtimeStore.userInfo.id) &&
      Boolean(runtimeStore.userInfo.token)
    );
  });

  const ensureDeferredHydrated = () => {
    const uid = runtimeStore.userInfo.id || '';
    if (uid && hydratedDeferredUserId !== uid) {
      deferredForcePopupIds.value = readDeferredIdsFromSession(uid);
      hydratedDeferredUserId = uid;
    }
  };

  // 当前待自动弹出的强制确认队列（剔除用户点了“稍后处理”的公告）
  const activeForcePopupQueue = computed<UserAnnouncementDetail[]>(() => {
    const deferredSet = new Set(deferredForcePopupIds.value);
    const list = pendingForcePopups.value.filter(item => !deferredSet.has(item._id));
    if (prioritizedForcePopupId.value) {
      const idx = list.findIndex(item => item._id === prioritizedForcePopupId.value);
      if (idx > 0) {
        const [target] = list.splice(idx, 1);
        list.unshift(target);
      }
    }
    return list;
  });

  // 被用户点“稍后处理”暂缓的强制确认公告，固定显示在顶部不可关闭的提醒条中
  const deferredForceBanners = computed<UserAnnouncementDetail[]>(() => {
    const deferredSet = new Set(deferredForcePopupIds.value);
    return pendingForcePopups.value.filter(item => deferredSet.has(item._id));
  });

  const hasMoreAnnouncements = computed(() => {
    return announcements.value.length < announcementsTotal.value;
  });

  const hasMoreInboxMessages = computed(() => {
    return inboxMessages.value.length < inboxTotal.value;
  });

  const syncUnreadToTopBar = () => {
    if (!isDesktop()) return;
    window.desktopAPI?.ipcManager.sendToMain(
      IPC_EVENTS.apikeel.contentToTopBar.notificationUnreadChanged,
      {
        totalUnread: totalUnread.value,
        hasUrgent: hasUrgent.value,
      }
    );
  };

  const fetchSummary = async () => {
    if (!isOnlineLoggedIn.value || summaryInFlight) return;
    ensureDeferredHydrated();
    summaryInFlight = true;
    try {
      const res = await fetchNotificationSummary();
      const data = res.data;
      totalUnread.value = data.totalUnread || 0;
      announcementUnread.value = data.announcementUnread || 0;
      apiChangeUnread.value = data.apiChangeUnread || 0;
      pendingConfirmCount.value = data.pendingConfirmCount || 0;
      hasUrgent.value = Boolean(data.hasUrgent);
      activeBanners.value = data.activeBanners || [];
      pendingForcePopups.value = data.pendingForcePopups || [];

      // 清理已完成或已被撤回/过期的暂缓 ID
      const liveIds = new Set(pendingForcePopups.value.map(item => item._id));
      const nextDeferred = deferredForcePopupIds.value.filter(id => liveIds.has(id));
      if (nextDeferred.length !== deferredForcePopupIds.value.length) {
        deferredForcePopupIds.value = nextDeferred;
        writeDeferredIdsToSession(runtimeStore.userInfo.id || '', nextDeferred);
      }
      if (prioritizedForcePopupId.value && !liveIds.has(prioritizedForcePopupId.value)) {
        prioritizedForcePopupId.value = '';
      }

      syncUnreadToTopBar();
    } catch {
      // 静默忽略轮询期间的瞬时异常
    } finally {
      summaryInFlight = false;
    }
  };

  const deferForcePopup = (id: string) => {
    ensureDeferredHydrated();
    if (!deferredForcePopupIds.value.includes(id)) {
      deferredForcePopupIds.value = [...deferredForcePopupIds.value, id];
      writeDeferredIdsToSession(runtimeStore.userInfo.id || '', deferredForcePopupIds.value);
    }
    if (prioritizedForcePopupId.value === id) {
      prioritizedForcePopupId.value = '';
    }
  };

  const resumeDeferredForcePopup = (id: string) => {
    ensureDeferredHydrated();
    if (deferredForcePopupIds.value.includes(id)) {
      deferredForcePopupIds.value = deferredForcePopupIds.value.filter(item => item !== id);
      writeDeferredIdsToSession(runtimeStore.userInfo.id || '', deferredForcePopupIds.value);
    }
    prioritizedForcePopupId.value = id;
  };

  const fetchAnnouncements = async (options?: { reset?: boolean }) => {
    if (!isOnlineLoggedIn.value) return;
    const reset = options?.reset !== false;
    const targetPage = reset ? 1 : announcementsPageNum.value + 1;
    loadingList.value = true;
    try {
      const res = await fetchUserAnnouncements({
        pageNum: targetPage,
        pageSize: announcementsPageSize.value,
        unreadOnly: unreadOnly.value,
      });
      const data = res.data;
      announcementsTotal.value = data.total || 0;
      announcementsPageNum.value = targetPage;
      if (reset) {
        announcements.value = data.rows || [];
      } else {
        const existingIds = new Set(announcements.value.map(item => item._id));
        const appended = (data.rows || []).filter(item => !existingIds.has(item._id));
        announcements.value = [...announcements.value, ...appended];
      }
    } finally {
      loadingList.value = false;
    }
  };

  const fetchInboxMessages = async (options?: { reset?: boolean }) => {
    if (!isOnlineLoggedIn.value) return;
    const reset = options?.reset !== false;
    const targetPage = reset ? 1 : inboxPageNum.value + 1;
    loadingList.value = true;
    try {
      const res = await fetchUserInboxMessages({
        pageNum: targetPage,
        pageSize: inboxPageSize.value,
        unreadOnly: unreadOnly.value,
      });
      const data = res.data;
      inboxTotal.value = data.total || 0;
      inboxPageNum.value = targetPage;
      if (reset) {
        inboxMessages.value = data.rows || [];
      } else {
        const existingIds = new Set(inboxMessages.value.map(item => item._id));
        const appended = (data.rows || []).filter(item => !existingIds.has(item._id));
        inboxMessages.value = [...inboxMessages.value, ...appended];
      }
    } finally {
      loadingList.value = false;
    }
  };

  const markInboxAsRead = async (id: string) => {
    if (!isOnlineLoggedIn.value) return;
    const target = inboxMessages.value.find(item => item._id === id);
    const wasUnread = target ? !target.isRead : true;
    try {
      const res = await markInboxMessageReadApi(id);
      const readAt = res.data?.readAt || new Date().toISOString();
      if (target && !target.isRead) {
        target.isRead = true;
        target.readAt = readAt;
        if (unreadOnly.value) {
          inboxMessages.value = inboxMessages.value.filter(item => item._id !== id);
          inboxTotal.value = Math.max(0, inboxTotal.value - 1);
        }
      }
      lastStateChange.value = { type: 'read', id, readAt, ts: Date.now() };
      if (wasUnread) {
        await fetchSummary();
      }
    } catch {
      // 交由全局拦截器处理
    }
  };

  const markAllInboxRead = async () => {
    if (!isOnlineLoggedIn.value) return;
    await markAllInboxMessagesReadApi();
    const now = new Date().toISOString();
    inboxMessages.value = unreadOnly.value
      ? []
      : inboxMessages.value.map(item => ({
          ...item,
          isRead: true,
          readAt: item.readAt || now,
        }));
    if (unreadOnly.value) {
      inboxTotal.value = 0;
    }
    lastStateChange.value = { type: 'read_all', readAt: now, ts: Date.now() };
    await fetchSummary();
  };

  const markAsRead = async (id: string) => {
    if (!isOnlineLoggedIn.value) return;
    const target = announcements.value.find(item => item._id === id);
    const wasUnread = target ? !target.isRead : true;
    try {
      const res = await markAnnouncementReadApi(id);
      const readAt = res.data?.readAt || new Date().toISOString();
      if (target && !target.isRead) {
        target.isRead = true;
        target.readAt = readAt;
        if (unreadOnly.value) {
          announcements.value = announcements.value.filter(item => item._id !== id);
          announcementsTotal.value = Math.max(0, announcementsTotal.value - 1);
        }
      }
      if (currentDetail.value && currentDetail.value._id === id) {
        currentDetail.value = {
          ...currentDetail.value,
          isRead: true,
          readAt,
        };
      }
      const banner = activeBanners.value.find(item => item._id === id);
      if (banner) {
        banner.isRead = true;
      }
      lastStateChange.value = { type: 'read', id, readAt, ts: Date.now() };
      if (wasUnread) {
        await fetchSummary();
      }
    } catch {
      // 交由全局拦截器处理
    }
  };

  const openAnnouncementDetail = async (id: string) => {
    if (!isOnlineLoggedIn.value) return;
    detailDialogVisible.value = true;
    loadingDetail.value = true;
    try {
      const res = await fetchUserAnnouncementDetail(id);
      currentDetail.value = res.data;
      if (!res.data.isRead) {
        await markAsRead(id);
      }
    } catch {
      detailDialogVisible.value = false;
    } finally {
      loadingDetail.value = false;
    }
  };

  const refreshCurrentDetailResponses = async (id?: string) => {
    const targetId = id || currentDetail.value?._id;
    if (!isOnlineLoggedIn.value || !targetId) return null;
    try {
      const res = await fetchUserAnnouncementResponsesApi(targetId);
      const payload = res.data;
      if (currentDetail.value && currentDetail.value._id === targetId) {
        currentDetail.value = {
          ...currentDetail.value,
          isCollectionLocked: payload.isCollectionLocked,
          deadlineAt: payload.deadlineAt ?? currentDetail.value.deadlineAt,
          isReplyTarget: payload.isReplyTarget ?? currentDetail.value.isReplyTarget,
          canSubmit: payload.canSubmit,
          announcementReplies: payload.announcementReplies,
          tableResponses: payload.tableResponses,
          serverTime: payload.serverTime,
        };
      }
      return payload;
    } catch {
      return null;
    }
  };

  const closeDetailDialog = () => {
    detailDialogVisible.value = false;
  };

  const markAllRead = async () => {
    if (!isOnlineLoggedIn.value) return;
    await Promise.all([markAllAnnouncementsReadApi(), markAllInboxMessagesReadApi()]);
    const now = new Date().toISOString();
    announcements.value = unreadOnly.value
      ? []
      : announcements.value.map(item => ({
          ...item,
          isRead: true,
          readAt: item.readAt || now,
        }));
    inboxMessages.value = unreadOnly.value
      ? []
      : inboxMessages.value.map(item => ({
          ...item,
          isRead: true,
          readAt: item.readAt || now,
        }));
    if (unreadOnly.value) {
      announcementsTotal.value = 0;
      inboxTotal.value = 0;
    }
    activeBanners.value = activeBanners.value.map(item => ({
      ...item,
      isRead: true,
    }));
    lastStateChange.value = { type: 'read_all', readAt: now, ts: Date.now() };
    await fetchSummary();
  };

  const dismissBanner = async (id: string) => {
    if (!isOnlineLoggedIn.value) return;
    activeBanners.value = activeBanners.value.filter(item => item._id !== id);
    try {
      await dismissAnnouncementBannerApi(id);
    } catch {
      await fetchSummary();
    }
  };

  const confirmAnnouncement = async (payload: ConfirmAnnouncementPayload) => {
    if (!isOnlineLoggedIn.value || confirmingPopup.value) return null;
    confirmingPopup.value = true;
    try {
      const res = await confirmAnnouncementApi(payload);
      const data = res.data;
      const readAt = data?.readAt || new Date().toISOString();
      const confirmedAt = data?.confirmedAt || data?.popupConfirmedAt || readAt;
      const id = payload._id;

      pendingForcePopups.value = pendingForcePopups.value.filter(item => item._id !== id);
      if (deferredForcePopupIds.value.includes(id)) {
        deferredForcePopupIds.value = deferredForcePopupIds.value.filter(item => item !== id);
        writeDeferredIdsToSession(runtimeStore.userInfo.id || '', deferredForcePopupIds.value);
      }
      if (prioritizedForcePopupId.value === id) {
        prioritizedForcePopupId.value = '';
      }

      const target = announcements.value.find(item => item._id === id);
      if (target) {
        target.isRead = true;
        target.readAt = target.readAt || readAt;
        target.isPopupConfirmed = true;
        target.popupConfirmedAt = confirmedAt;
        target.isConfirmed = true;
        target.confirmedAt = confirmedAt;
        target.confirmStatus = data?.confirmStatus || payload.confirmStatus;
        target.myReplyText = data?.replyText ?? payload.replyText ?? '';
      }
      if (currentDetail.value && currentDetail.value._id === id) {
        currentDetail.value = {
          ...currentDetail.value,
          isRead: true,
          readAt: currentDetail.value.readAt || readAt,
          isPopupConfirmed: true,
          popupConfirmedAt: confirmedAt,
          isConfirmed: true,
          confirmedAt,
          confirmStatus: data?.confirmStatus || payload.confirmStatus,
          myReplyText: data?.replyText ?? payload.replyText ?? '',
        };
        void refreshCurrentDetailResponses(id);
      }
      lastStateChange.value = {
        type: 'confirm',
        id,
        readAt,
        popupConfirmedAt: confirmedAt,
        confirmStatus: data?.confirmStatus || payload.confirmStatus,
        ts: Date.now(),
      };
      await fetchSummary();
      return data;
    } finally {
      confirmingPopup.value = false;
    }
  };

  const confirmForcePopup = async (id: string) => {
    await confirmAnnouncement({
      _id: id,
      confirmStatus: 'confirmed',
    });
  };

  const respondTableRow = async (payload: RespondTableRowPayload) => {
    if (!isOnlineLoggedIn.value) return null;
    const res = await respondAnnouncementTableRowApi(payload);
    const refreshed = await refreshCurrentDetailResponses(payload.announcementId);
    const listItem = announcements.value.find(item => item._id === payload.announcementId);
    if (listItem && refreshed) {
      listItem.isRead = true;
      listItem.myTableRespondedCount = refreshed.tableResponses.filter(r => r.isMe).length;
    }
    lastStateChange.value = {
      type: 'table_respond',
      id: payload.announcementId,
      ts: Date.now(),
    };
    return res.data;
  };

  const revokeTableRow = async (payload: RevokeTableRowPayload) => {
    if (!isOnlineLoggedIn.value) return;
    await revokeAnnouncementTableRowApi(payload);
    const refreshed = await refreshCurrentDetailResponses(payload.announcementId);
    const listItem = announcements.value.find(item => item._id === payload.announcementId);
    if (listItem && refreshed) {
      listItem.myTableRespondedCount = refreshed.tableResponses.filter(r => r.isMe).length;
    }
    lastStateChange.value = {
      type: 'table_respond',
      id: payload.announcementId,
      ts: Date.now(),
    };
  };

  const openPanel = async () => {
    if (!isOnlineLoggedIn.value) return;
    panelVisible.value = true;
    await Promise.all([
      fetchSummary(),
      fetchAnnouncements({ reset: true }),
      fetchInboxMessages({ reset: true }),
    ]);
  };

  const closePanel = () => {
    panelVisible.value = false;
  };

  const togglePanel = () => {
    if (panelVisible.value) {
      closePanel();
    } else {
      void openPanel();
    }
  };

  const setUnreadOnly = async (nextValue: boolean) => {
    unreadOnly.value = nextValue;
    await Promise.all([
      fetchAnnouncements({ reset: true }),
      fetchInboxMessages({ reset: true }),
    ]);
  };

  const handleVisibilityOrFocus = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (isOnlineLoggedIn.value) {
      void fetchSummary();
    }
  };

  const startPolling = () => {
    if (!isOnlineLoggedIn.value) return;
    ensureDeferredHydrated();
    void fetchSummary();
    if (!pollTimer) {
      pollTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void fetchSummary();
      }, POLL_INTERVAL_MS);
    }
    if (!listenersBound && typeof window !== 'undefined') {
      listenersBound = true;
      window.addEventListener('focus', handleVisibilityOrFocus);
      document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    }
  };

  const stopPolling = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (listenersBound && typeof window !== 'undefined') {
      listenersBound = false;
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    }
  };

  const reset = () => {
    stopPolling();
    useSubscriptionStore().reset();
    totalUnread.value = 0;
    announcementUnread.value = 0;
    apiChangeUnread.value = 0;
    pendingConfirmCount.value = 0;
    hasUrgent.value = false;
    activeBanners.value = [];
    pendingForcePopups.value = [];
    deferredForcePopupIds.value = [];
    prioritizedForcePopupId.value = '';
    hydratedDeferredUserId = '';
    panelVisible.value = false;
    unreadOnly.value = false;
    announcements.value = [];
    announcementsTotal.value = 0;
    announcementsPageNum.value = 1;
    inboxMessages.value = [];
    inboxTotal.value = 0;
    inboxPageNum.value = 1;
    detailDialogVisible.value = false;
    currentDetail.value = null;
    lastStateChange.value = null;
    syncUnreadToTopBar();
  };

  return {
    totalUnread,
    announcementUnread,
    apiChangeUnread,
    pendingConfirmCount,
    hasUrgent,
    activeBanners,
    pendingForcePopups,
    activeForcePopupQueue,
    deferredForceBanners,
    deferredForcePopupIds,
    panelVisible,
    activeTab,
    unreadOnly,
    announcements,
    announcementsTotal,
    inboxMessages,
    inboxTotal,
    loadingList,
    hasMoreAnnouncements,
    hasMoreInboxMessages,
    detailDialogVisible,
    loadingDetail,
    currentDetail,
    confirmingPopup,
    lastStateChange,
    isOnlineLoggedIn,
    syncUnreadToTopBar,
    fetchSummary,
    deferForcePopup,
    resumeDeferredForcePopup,
    fetchAnnouncements,
    fetchInboxMessages,
    openAnnouncementDetail,
    refreshCurrentDetailResponses,
    closeDetailDialog,
    markAsRead,
    markAllRead,
    markInboxAsRead,
    markAllInboxRead,
    dismissBanner,
    confirmAnnouncement,
    confirmForcePopup,
    respondTableRow,
    revokeTableRow,
    openPanel,
    closePanel,
    togglePanel,
    setUnreadOnly,
    startPolling,
    stopPolling,
    reset,
  };
});

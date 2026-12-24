import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  confirmForceAnnouncementPopupApi,
  dismissAnnouncementBannerApi,
  fetchNotificationSummary,
  fetchUserAnnouncementDetail,
  fetchUserAnnouncements,
  markAllAnnouncementsReadApi,
  markAnnouncementReadApi,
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
  UserAnnouncementDetail,
  UserAnnouncementItem,
} from '@src/types/announcement/announcement';
import type { UserInboxMessageItem } from '@src/types/changeLog/changeLog';

const POLL_INTERVAL_MS = 60_000;

export type NotificationCenterTab = 'all' | 'announcement' | 'api_change';

export const useNotificationStore = defineStore('notification', () => {
  const runtimeStore = useRuntime();

  const totalUnread = ref(0);
  const announcementUnread = ref(0);
  const apiChangeUnread = ref(0);
  const hasUrgent = ref(false);
  const activeBanners = ref<BannerAnnouncementItem[]>([]);
  const pendingForcePopups = ref<UserAnnouncementDetail[]>([]);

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
    type: 'read' | 'read_all' | 'confirm';
    id?: string;
    readAt?: string;
    popupConfirmedAt?: string;
    ts: number;
  } | null>(null);

  let pollTimer: ReturnType<typeof setInterval> | null = null;
  let listenersBound = false;
  let summaryInFlight = false;

  const isOnlineLoggedIn = computed(() => {
    return (
      runtimeStore.networkMode === 'online' &&
      Boolean(runtimeStore.userInfo.id) &&
      Boolean(runtimeStore.userInfo.token)
    );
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
    summaryInFlight = true;
    try {
      const res = await fetchNotificationSummary();
      const data = res.data;
      totalUnread.value = data.totalUnread || 0;
      announcementUnread.value = data.announcementUnread || 0;
      apiChangeUnread.value = data.apiChangeUnread || 0;
      hasUrgent.value = Boolean(data.hasUrgent);
      activeBanners.value = data.activeBanners || [];
      pendingForcePopups.value = data.pendingForcePopups || [];
      syncUnreadToTopBar();
    } catch {
      // 静默忽略轮询期间的瞬时异常
    } finally {
      summaryInFlight = false;
    }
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

  const confirmForcePopup = async (id: string) => {
    if (!isOnlineLoggedIn.value || confirmingPopup.value) return;
    confirmingPopup.value = true;
    try {
      const res = await confirmForceAnnouncementPopupApi(id);
      const readAt = res.data?.readAt || new Date().toISOString();
      const popupConfirmedAt = res.data?.popupConfirmedAt || readAt;
      pendingForcePopups.value = pendingForcePopups.value.filter(item => item._id !== id);
      const target = announcements.value.find(item => item._id === id);
      if (target) {
        target.isRead = true;
        target.readAt = target.readAt || readAt;
        target.isPopupConfirmed = true;
        target.popupConfirmedAt = popupConfirmedAt;
      }
      if (currentDetail.value && currentDetail.value._id === id) {
        currentDetail.value = {
          ...currentDetail.value,
          isRead: true,
          readAt: currentDetail.value.readAt || readAt,
          isPopupConfirmed: true,
          popupConfirmedAt,
        };
      }
      lastStateChange.value = {
        type: 'confirm',
        id,
        readAt,
        popupConfirmedAt,
        ts: Date.now(),
      };
      await fetchSummary();
    } finally {
      confirmingPopup.value = false;
    }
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
    hasUrgent.value = false;
    activeBanners.value = [];
    pendingForcePopups.value = [];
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
    hasUrgent,
    activeBanners,
    pendingForcePopups,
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
    fetchAnnouncements,
    fetchInboxMessages,
    openAnnouncementDetail,
    closeDetailDialog,
    markAsRead,
    markAllRead,
    markInboxAsRead,
    markAllInboxRead,
    dismissBanner,
    confirmForcePopup,
    openPanel,
    closePanel,
    togglePanel,
    setUnreadOnly,
    startPolling,
    stopPolling,
    reset,
  };
});

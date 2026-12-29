<template>
  <el-drawer
    v-model="notificationStore.panelVisible"
    direction="rtl"
    size="460px"
    :with-header="false"
    append-to-body
    class="notification-center-drawer"
  >
    <div class="notification-panel">
      <div class="panel-header">
        <div class="header-left">
          <Bell :size="17" class="header-icon" />
          <span class="header-title">{{ t('消息中心') }}</span>
          <span v-if="notificationStore.totalUnread > 0" class="unread-pill">
            {{ notificationStore.totalUnread > 99 ? '99+' : notificationStore.totalUnread }}
          </span>
        </div>
        <div class="header-actions">
          <el-tooltip :content="t('刷新')" placement="bottom">
            <button type="button" class="action-icon-btn" @click="handleRefresh">
              <RefreshCw :size="14" :class="{ spinning: notificationStore.loadingList }" />
            </button>
          </el-tooltip>
          <el-button
            link
            type="primary"
            size="small"
            :disabled="currentTabUnreadCount === 0"
            @click="handleMarkAllRead"
          >
            <CheckCheck :size="14" class="mr-1" />
            <span>{{ t('全部已读') }}</span>
          </el-button>
          <button type="button" class="action-icon-btn" :aria-label="t('关闭')" @click="notificationStore.closePanel()">
            <X :size="16" />
          </button>
        </div>
      </div>

      <div class="panel-filter-bar">
        <div class="category-tabs">
          <button
            type="button"
            class="cat-tab"
            :class="{ active: notificationStore.activeTab === 'all' }"
            @click="notificationStore.activeTab = 'all'"
          >
            <span>{{ t('全部') }}</span>
            <span v-if="notificationStore.totalUnread > 0" class="tab-count">
              {{ notificationStore.totalUnread > 99 ? '99+' : notificationStore.totalUnread }}
            </span>
          </button>
          <button
            type="button"
            class="cat-tab"
            :class="{ active: notificationStore.activeTab === 'api_change' }"
            @click="notificationStore.activeTab = 'api_change'"
          >
            <GitCommitHorizontal :size="13" />
            <span>{{ t('接口变更') }}</span>
            <span v-if="notificationStore.apiChangeUnread > 0" class="tab-count">
              {{ notificationStore.apiChangeUnread > 99 ? '99+' : notificationStore.apiChangeUnread }}
            </span>
          </button>
          <button
            type="button"
            class="cat-tab"
            :class="{ active: notificationStore.activeTab === 'announcement' }"
            @click="notificationStore.activeTab = 'announcement'"
          >
            <Megaphone :size="13" />
            <span>{{ t('系统公告') }}</span>
            <span v-if="notificationStore.announcementUnread > 0" class="tab-count">
              {{ notificationStore.announcementUnread > 99 ? '99+' : notificationStore.announcementUnread }}
            </span>
          </button>
        </div>
        <el-checkbox
          :model-value="notificationStore.unreadOnly"
          size="small"
          @update:model-value="handleToggleUnreadOnly"
        >
          {{ t('仅看未读') }}
        </el-checkbox>
      </div>

      <div class="panel-body">
        <el-skeleton
          v-if="notificationStore.loadingList && visibleItems.length === 0"
          :rows="5"
          animated
          class="panel-skeleton"
        />

        <div v-else-if="visibleItems.length === 0" class="empty-state">
          <BellOff :size="36" class="empty-icon" />
          <p class="empty-text">{{ emptyText }}</p>
        </div>

        <div v-else class="announcement-list">
          <template v-for="entry in visibleItems" :key="entry.key">
            <!-- 公告卡片 -->
            <div
              v-if="entry.kind === 'announcement'"
              class="announcement-card"
              :class="{ 'is-unread': !entry.data.isRead, [`level-${entry.data.level}`]: true }"
              @click="handleOpenAnnouncement(entry.data)"
            >
              <div class="card-top">
                <div class="card-title-wrap">
                  <span v-if="!entry.data.isRead" class="unread-dot" :class="{ urgent: entry.data.level === 'urgent' }"></span>
                  <el-tag :type="getLevelTagType(entry.data.level)" size="small" effect="light" class="card-level-tag">
                    {{ getLevelLabel(entry.data.level) }}
                  </el-tag>
                  <span class="card-title" :title="entry.data.title">{{ entry.data.title }}</span>
                </div>
                <el-tag
                  v-if="isPendingConfirm(entry.data)"
                  :type="getConfirmMode(entry.data) === 'required' ? 'danger' : 'warning'"
                  size="small"
                  effect="plain"
                  class="flex-shrink-0"
                >
                  {{ getConfirmMode(entry.data) === 'required' ? t('待强制确认') : t('待确认') }}
                </el-tag>
                <el-tag
                  v-else-if="entry.data.isConfirmed || entry.data.isPopupConfirmed"
                  :type="entry.data.confirmStatus === 'issue' ? 'danger' : 'success'"
                  size="small"
                  effect="plain"
                  class="flex-shrink-0"
                >
                  {{ entry.data.confirmStatus === 'issue' ? t('已报问题') : t('已确认') }}
                </el-tag>
              </div>

              <p v-if="entry.data.summary" class="card-summary">{{ entry.data.summary }}</p>

              <div class="card-footer">
                <div class="footer-meta-left">
                  <span class="scope-text">
                    <Users :size="12" />
                    <span>{{ formatTargetScope(entry.data) }}</span>
                  </span>
                  <span
                    v-if="entry.data.attachments && entry.data.attachments.length > 0"
                    class="attachment-pill"
                    :title="t('{count} 个附件', { count: entry.data.attachments.length })"
                  >
                    <Paperclip :size="11" />
                    <span>{{ entry.data.attachments.length }}</span>
                  </span>
                  <span
                    v-if="entry.data.hasInteractiveTables || (entry.data.tableCount || 0) > 0"
                    class="attachment-pill"
                    :title="t('{count} 张可回填表格', { count: entry.data.tableCount || 1 })"
                  >
                    <Table2 :size="11" />
                    <span>{{ t('回填表') }}</span>
                  </span>
                </div>
                <span class="time-text">{{ formatTime(entry.data.publishedAt) }}</span>
              </div>
            </div>

            <!-- 接口变更站内信卡片 -->
            <div
              v-else
              class="announcement-card inbox-card"
              :class="{
                'is-unread': !entry.data.isRead,
                'has-breaking': entry.data.hasBreakingChange,
              }"
              @click="handleOpenInboxMessage(entry.data)"
            >
              <div class="card-top">
                <div class="card-title-wrap">
                  <span
                    v-if="!entry.data.isRead"
                    class="unread-dot"
                    :class="{ urgent: entry.data.hasBreakingChange }"
                  ></span>
                  <el-tag
                    :type="entry.data.hasBreakingChange ? 'danger' : 'warning'"
                    size="small"
                    effect="light"
                    class="card-level-tag"
                  >
                    {{ entry.data.hasBreakingChange ? t('破坏性变更') : t('接口变更') }}
                  </el-tag>
                  <span class="card-title" :title="entry.data.title">{{ entry.data.title }}</span>
                </div>
              </div>

              <p v-if="entry.data.summary" class="card-summary">{{ entry.data.summary }}</p>

              <div v-if="entry.data.items && entry.data.items.length > 0" class="inbox-preview-list">
                <button
                  v-for="(preview, pIdx) in entry.data.items.slice(0, 3)"
                  :key="`${preview.changeLogId}-${pIdx}`"
                  type="button"
                  class="inbox-preview-item"
                  @click.stop="handleOpenPreviewItem(entry.data, preview)"
                >
                  <span class="preview-method mono">{{ preview.method || 'API' }}</span>
                  <span class="preview-name">{{ preview.name || preview.path }}</span>
                  <span v-if="preview.hasBreakingChange" class="preview-breaking-dot" :title="t('破坏性变更')"></span>
                </button>
              </div>

              <div class="card-footer">
                <div class="footer-meta-left">
                  <span class="scope-text">
                    <FolderGit2 :size="12" />
                    <span>{{ entry.data.projectName }}</span>
                  </span>
                  <span class="source-pill">{{ sourceLabel(entry.data.source) }}</span>
                </div>
                <span class="time-text">{{ formatTime(entry.data.createdAt) }}</span>
              </div>
            </div>
          </template>

          <div v-if="canLoadMore" class="load-more-wrap">
            <el-button
              text
              type="primary"
              size="small"
              :loading="notificationStore.loadingList"
              @click="handleLoadMore"
            >
              {{ t('加载更多') }}
            </el-button>
          </div>
        </div>
      </div>

      <div class="panel-footer">
        <button
          type="button"
          class="history-entry-btn"
          data-testid="notification-view-history-btn"
          @click="handleOpenHistory('announcements')"
        >
          <span class="history-entry-left">
            <History :size="14" />
            <span>{{ t('消息与订阅中心') }}</span>
          </span>
          <ArrowRight :size="14" class="history-entry-arrow" />
        </button>
        <button
          type="button"
          class="sub-manage-btn"
          @click="handleOpenHistory('subscriptions')"
        >
          <BellRing :size="13" />
          <span>{{ t('我的订阅') }}</span>
        </button>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  ArrowRight,
  Bell,
  BellOff,
  BellRing,
  CheckCheck,
  FolderGit2,
  GitCommitHorizontal,
  History,
  Megaphone,
  Paperclip,
  RefreshCw,
  Table2,
  Users,
  X,
} from 'lucide-vue-next';
import { useNotificationStore } from '@/store/notification/notificationStore';
import type { AnnouncementLevel, UserAnnouncementItem } from '@src/types/announcement/announcement';
import type {
  DocChangeSource,
  InboxChangePreviewItem,
  UserInboxMessageItem,
} from '@src/types/changeLog/changeLog';

type DrawerFeedItem =
  | { kind: 'announcement'; key: string; sortTime: number; data: UserAnnouncementItem }
  | { kind: 'inbox'; key: string; sortTime: number; data: UserInboxMessageItem };

const { t } = useI18n();
const router = useRouter();
const notificationStore = useNotificationStore();

const visibleItems = computed<DrawerFeedItem[]>(() => {
  const announcementItems: DrawerFeedItem[] = notificationStore.announcements.map(item => ({
    kind: 'announcement',
    key: `ann:${item._id}`,
    sortTime: item.publishedAt ? new Date(item.publishedAt).getTime() : 0,
    data: item,
  }));
  const inboxItems: DrawerFeedItem[] = notificationStore.inboxMessages.map(item => ({
    kind: 'inbox',
    key: `inbox:${item._id}`,
    sortTime: item.createdAt ? new Date(item.createdAt).getTime() : 0,
    data: item,
  }));

  if (notificationStore.activeTab === 'announcement') {
    return announcementItems;
  }
  if (notificationStore.activeTab === 'api_change') {
    return inboxItems;
  }
  return [...announcementItems, ...inboxItems].sort((a, b) => b.sortTime - a.sortTime);
});

const currentTabUnreadCount = computed(() => {
  if (notificationStore.activeTab === 'announcement') return notificationStore.announcementUnread;
  if (notificationStore.activeTab === 'api_change') return notificationStore.apiChangeUnread;
  return notificationStore.totalUnread;
});

const canLoadMore = computed(() => {
  if (notificationStore.activeTab === 'announcement') return notificationStore.hasMoreAnnouncements;
  if (notificationStore.activeTab === 'api_change') return notificationStore.hasMoreInboxMessages;
  return notificationStore.hasMoreAnnouncements || notificationStore.hasMoreInboxMessages;
});

const emptyText = computed(() => {
  if (notificationStore.activeTab === 'api_change') {
    return notificationStore.unreadOnly ? t('暂无未读接口变更消息') : t('暂无接口变更消息');
  }
  if (notificationStore.activeTab === 'announcement') {
    return notificationStore.unreadOnly ? t('暂无未读公告') : t('暂无系统公告');
  }
  return notificationStore.unreadOnly ? t('暂无未读消息') : t('暂无消息');
});

const getLevelTagType = (level: AnnouncementLevel) => {
  if (level === 'urgent') return 'danger';
  if (level === 'important') return 'warning';
  return 'primary';
};

const getLevelLabel = (level: AnnouncementLevel) => {
  if (level === 'urgent') return t('紧急');
  if (level === 'important') return t('重要');
  return t('公告');
};

const sourceLabel = (source: DocChangeSource) => {
  if (source === 'openapi_sync') return t('OpenAPI 同步');
  if (source === 'import') return t('导入');
  return t('手工');
};

const getConfirmMode = (item: UserAnnouncementItem) => {
  if (item.confirmMode) return item.confirmMode;
  return item.forcePopup ? 'required' : 'none';
};

const isPendingConfirm = (item: UserAnnouncementItem) => {
  if (item.isReplyTarget === false) return false;
  const mode = getConfirmMode(item);
  if (mode === 'none') return false;
  return !(item.isConfirmed || item.isPopupConfirmed);
};

const formatTime = (value?: string | null) => {
  if (!value) return '';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatTargetScope = (item: UserAnnouncementItem) => {
  if (item.targetType === 'all') return t('全员');
  if (item.targetType === 'users') {
    const names = (item.targetUserSnapshots || []).map(u => u.userName).filter(Boolean);
    if (names.length === 0) return t('指定成员');
    if (names.length <= 2) return names.join('、');
    return `${names.slice(0, 2).join('、')} +${names.length - 2}`;
  }
  const names = (item.targetGroupSnapshots || []).map(g => g.groupName).filter(Boolean);
  if (names.length === 0) return t('指定团队');
  if (names.length <= 2) return names.join('、');
  return `${names.slice(0, 2).join('、')} +${names.length - 2}`;
};

const handleRefresh = async () => {
  await Promise.all([
    notificationStore.fetchSummary(),
    notificationStore.fetchAnnouncements({ reset: true }),
    notificationStore.fetchInboxMessages({ reset: true }),
  ]);
};

const handleMarkAllRead = async () => {
  try {
    if (notificationStore.activeTab === 'api_change') {
      await notificationStore.markAllInboxRead();
    } else {
      await notificationStore.markAllRead();
    }
    ElMessage.success(t('已全部标记为已读'));
  } catch {
    // 交由全局拦截器提示
  }
};

const handleToggleUnreadOnly = (value: string | number | boolean) => {
  void notificationStore.setUnreadOnly(Boolean(value));
};

const handleOpenAnnouncement = (item: UserAnnouncementItem) => {
  void notificationStore.openAnnouncementDetail(item._id);
};

const navigateToWorkbenchChange = (
  projectId: string,
  options?: { docId?: string; changeLogId?: string; syncLogId?: string }
) => {
  notificationStore.closePanel();
  const query: Record<string, string> = { id: projectId };
  if (options?.docId) {
    query.docId = options.docId;
    query.subTab = 'changes';
    if (options.changeLogId) {
      query.changeLogId = options.changeLogId;
    }
  } else {
    query.tab = 'history';
    if (options?.syncLogId) {
      query.syncLogId = options.syncLogId;
    }
  }
  void router.push({ path: '/workbench', query });
};

const handleOpenInboxMessage = async (msg: UserInboxMessageItem) => {
  if (!msg.isRead) {
    void notificationStore.markInboxAsRead(msg._id);
  }
  if (msg.primaryDocId) {
    navigateToWorkbenchChange(msg.projectId, {
      docId: msg.primaryDocId,
      changeLogId: msg.primaryChangeLogId,
    });
  } else {
    navigateToWorkbenchChange(msg.projectId, {
      syncLogId: msg.syncLogId,
    });
  }
};

const handleOpenPreviewItem = (msg: UserInboxMessageItem, preview: InboxChangePreviewItem) => {
  if (!msg.isRead) {
    void notificationStore.markInboxAsRead(msg._id);
  }
  navigateToWorkbenchChange(msg.projectId, {
    docId: preview.docId,
    changeLogId: preview.changeLogId,
  });
};

const handleLoadMore = () => {
  if (notificationStore.activeTab === 'announcement') {
    void notificationStore.fetchAnnouncements({ reset: false });
  } else if (notificationStore.activeTab === 'api_change') {
    void notificationStore.fetchInboxMessages({ reset: false });
  } else {
    if (notificationStore.hasMoreAnnouncements) {
      void notificationStore.fetchAnnouncements({ reset: false });
    }
    if (notificationStore.hasMoreInboxMessages) {
      void notificationStore.fetchInboxMessages({ reset: false });
    }
  }
};

const handleOpenHistory = (tab: 'announcements' | 'inbox' | 'subscriptions') => {
  notificationStore.closePanel();
  const resolvedTab =
    tab === 'announcements' && notificationStore.activeTab === 'api_change'
      ? 'inbox'
      : tab;
  void router.push({ path: '/announcements', query: { tab: resolvedTab } });
};
</script>

<style lang="scss" scoped>
.notification-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  color: var(--text-primary);
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;

    .header-icon {
      color: var(--el-color-primary);
    }

    .header-title {
      font-size: 15px;
      font-weight: 600;
    }

    .unread-pill {
      padding: 1px 7px;
      border-radius: 10px;
      font-size: 11px;
      font-weight: 600;
      background: var(--el-color-danger);
      color: #fff;
      line-height: 16px;
    }
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;

    .action-icon-btn {
      width: 28px;
      height: 28px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--text-secondary);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color 0.15s, color 0.15s;

      &:hover {
        background: var(--el-fill-color-light);
        color: var(--text-primary);
      }
    }

    .spinning {
      animation: notif-spin 0.9s linear infinite;
    }
  }
}

.panel-filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 16px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  gap: 8px;

  .category-tabs {
    display: flex;
    align-items: center;
    gap: 4px;

    .cat-tab {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      height: 28px;
      padding: 0 8px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 12.5px;
      cursor: pointer;
      transition: all 0.15s;

      &:hover {
        background: var(--el-fill-color-light);
        color: var(--text-primary);
      }

      &.active {
        background: var(--el-color-primary-light-9);
        color: var(--el-color-primary);
        font-weight: 500;
      }

      .tab-count {
        font-size: 11px;
        padding: 0 5px;
        border-radius: 8px;
        background: var(--el-color-primary-light-7);
        color: var(--el-color-primary);
      }
    }
  }
}

.panel-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px 16px;
}

.panel-skeleton {
  padding: 8px 0;
}

.empty-state {
  height: 280px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--text-tertiary);
  gap: 10px;

  .empty-icon {
    opacity: 0.45;
  }

  .empty-text {
    margin: 0;
    font-size: 13px;
  }
}

.announcement-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.announcement-card {
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--bg-primary);
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s, background-color 0.15s;

  &:hover {
    border-color: var(--el-color-primary-light-5);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.05);
  }

  &.is-unread {
    background: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary-light-7);
  }

  &.level-urgent.is-unread,
  &.has-breaking.is-unread {
    background: var(--el-color-danger-light-9);
    border-color: var(--el-color-danger-light-7);
  }

  .card-top {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    margin-bottom: 6px;
  }

  .card-title-wrap {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    flex: 1;
  }

  .unread-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--el-color-primary);
    flex-shrink: 0;

    &.urgent {
      background: var(--el-color-danger);
    }
  }

  .card-level-tag {
    flex-shrink: 0;
  }

  .card-title {
    font-size: 13.5px;
    font-weight: 500;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  &.is-unread .card-title {
    font-weight: 600;
  }

  .card-summary {
    margin: 0 0 8px;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--text-secondary);
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    word-break: break-word;
  }

  .inbox-preview-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-bottom: 8px;
  }

  .inbox-preview-item {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    border-radius: 5px;
    border: 1px solid var(--el-border-color-lighter);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 12px;
    cursor: pointer;
    text-align: left;
    transition: border-color 0.15s, color 0.15s;

    &:hover {
      border-color: var(--el-color-primary-light-5);
      color: var(--el-color-primary);
    }

    .preview-method {
      font-size: 10.5px;
      font-weight: 600;
      color: var(--el-color-primary);
      flex-shrink: 0;
    }

    .preview-name {
      flex: 1;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .preview-breaking-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--el-color-danger);
      flex-shrink: 0;
    }
  }

  .card-footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    color: var(--text-tertiary);
    gap: 8px;

    .footer-meta-left {
      display: flex;
      align-items: center;
      gap: 8px;
      min-width: 0;
      flex: 1;
    }

    .scope-text {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .source-pill,
    .attachment-pill {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 1px 6px;
      border-radius: 10px;
      font-size: 11px;
      color: var(--el-color-primary);
      background: var(--el-color-primary-light-9);
      border: 1px solid var(--el-color-primary-light-7);
      flex-shrink: 0;
    }

    .time-text {
      flex-shrink: 0;
    }
  }
}

.load-more-wrap {
  display: flex;
  justify-content: center;
  padding: 6px 0 12px;
}

.panel-footer {
  padding: 12px 16px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 8px;

  .history-entry-btn {
    flex: 1;
    height: 36px;
    padding: 0 14px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    transition: border-color 0.15s, color 0.15s, background-color 0.15s;

    &:hover {
      border-color: var(--el-color-primary);
      color: var(--el-color-primary);
      background: var(--el-color-primary-light-9);

      .history-entry-arrow {
        transform: translateX(2px);
      }
    }

    .history-entry-left {
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }

    .history-entry-arrow {
      transition: transform 0.15s ease;
    }
  }

  .sub-manage-btn {
    height: 36px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 12.5px;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
    transition: border-color 0.15s, color 0.15s, background-color 0.15s;

    &:hover {
      border-color: var(--el-color-primary);
      color: var(--el-color-primary);
      background: var(--el-color-primary-light-9);
    }
  }
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.flex-shrink-0 {
  flex-shrink: 0;
}

@keyframes notif-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>

<style lang="scss">
.notification-center-drawer .el-drawer__body {
  padding: 0;
}
</style>

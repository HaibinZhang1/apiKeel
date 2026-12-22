<template>
  <el-drawer
    v-model="notificationStore.panelVisible"
    direction="rtl"
    size="440px"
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
            :disabled="notificationStore.totalUnread === 0"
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
        <el-skeleton v-if="notificationStore.loadingList && notificationStore.announcements.length === 0" :rows="5" animated class="panel-skeleton" />

        <div v-else-if="notificationStore.announcements.length === 0" class="empty-state">
          <BellOff :size="36" class="empty-icon" />
          <p class="empty-text">
            {{ notificationStore.unreadOnly ? t('暂无未读公告') : t('暂无系统公告') }}
          </p>
        </div>

        <div v-else class="announcement-list">
          <div
            v-for="item in notificationStore.announcements"
            :key="item._id"
            class="announcement-card"
            :class="{ 'is-unread': !item.isRead, [`level-${item.level}`]: true }"
            @click="handleOpenDetail(item)"
          >
            <div class="card-top">
              <div class="card-title-wrap">
                <span v-if="!item.isRead" class="unread-dot" :class="{ urgent: item.level === 'urgent' }"></span>
                <el-tag :type="getLevelTagType(item.level)" size="small" effect="light" class="card-level-tag">
                  {{ getLevelLabel(item.level) }}
                </el-tag>
                <span class="card-title" :title="item.title">{{ item.title }}</span>
              </div>
              <el-tag
                v-if="item.forcePopup && !item.isPopupConfirmed"
                type="danger"
                size="small"
                effect="plain"
                class="flex-shrink-0"
              >
                {{ t('待确认') }}
              </el-tag>
            </div>

            <p v-if="item.summary" class="card-summary">{{ item.summary }}</p>

            <div class="card-footer">
              <div class="footer-meta-left">
                <span class="scope-text">
                  <Users :size="12" />
                  <span>{{ formatTargetScope(item) }}</span>
                </span>
                <span
                  v-if="item.attachments && item.attachments.length > 0"
                  class="attachment-pill"
                  :title="t('{count} 个附件', { count: item.attachments.length })"
                >
                  <Paperclip :size="11" />
                  <span>{{ item.attachments.length }}</span>
                </span>
              </div>
              <span class="time-text">{{ formatTime(item.publishedAt) }}</span>
            </div>
          </div>

          <div v-if="notificationStore.hasMoreAnnouncements" class="load-more-wrap">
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
          @click="handleOpenHistory"
        >
          <span class="history-entry-left">
            <History :size="14" />
            <span>{{ t('查看公告历史') }}</span>
          </span>
          <ArrowRight :size="14" class="history-entry-arrow" />
        </button>
      </div>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  ArrowRight,
  Bell,
  BellOff,
  CheckCheck,
  History,
  Megaphone,
  Paperclip,
  RefreshCw,
  Users,
  X,
} from 'lucide-vue-next';
import { useNotificationStore } from '@/store/notification/notificationStore';
import type { AnnouncementLevel, UserAnnouncementItem } from '@src/types/announcement/announcement';

const { t } = useI18n();
const router = useRouter();
const notificationStore = useNotificationStore();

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

const formatTime = (value?: string | null) => {
  if (!value) return '';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatTargetScope = (item: UserAnnouncementItem) => {
  if (item.targetType === 'all') return t('全员');
  const names = (item.targetGroupSnapshots || []).map(g => g.groupName).filter(Boolean);
  if (names.length === 0) return t('指定团队');
  if (names.length <= 2) return names.join('、');
  return `${names.slice(0, 2).join('、')} +${names.length - 2}`;
};

const handleRefresh = async () => {
  await Promise.all([
    notificationStore.fetchSummary(),
    notificationStore.fetchAnnouncements({ reset: true }),
  ]);
};

const handleMarkAllRead = async () => {
  try {
    await notificationStore.markAllRead();
    ElMessage.success(t('已全部标记为已读'));
  } catch {
    // 交由全局拦截器提示
  }
};

const handleToggleUnreadOnly = (value: string | number | boolean) => {
  void notificationStore.setUnreadOnly(Boolean(value));
};

const handleOpenDetail = (item: UserAnnouncementItem) => {
  void notificationStore.openAnnouncementDetail(item._id);
};

const handleLoadMore = () => {
  void notificationStore.fetchAnnouncements({ reset: false });
};

const handleOpenHistory = () => {
  notificationStore.closePanel();
  void router.push('/announcements');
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

  .category-tabs {
    display: flex;
    align-items: center;
    gap: 6px;

    .cat-tab {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      height: 28px;
      padding: 0 10px;
      border: none;
      border-radius: 6px;
      background: transparent;
      color: var(--text-secondary);
      font-size: 13px;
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

  &.level-urgent.is-unread {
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
    font-size: 14px;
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

  .history-entry-btn {
    width: 100%;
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

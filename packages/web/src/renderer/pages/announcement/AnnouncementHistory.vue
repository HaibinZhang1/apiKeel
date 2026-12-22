<template>
  <div class="announcement-history-page">
    <div class="page-header">
      <div class="header-left">
        <el-button class="back-btn" @click="handleGoBack">
          <ArrowLeft :size="15" class="mr-1" />
          <span>{{ t('返回') }}</span>
        </el-button>
        <div class="title-block">
          <div class="title-row">
            <History :size="20" class="title-icon" />
            <h2 class="page-title">{{ t('公告历史') }}</h2>
            <span v-if="notificationStore.totalUnread > 0" class="unread-badge">
              {{ t('未读 {count}', { count: notificationStore.totalUnread }) }}
            </span>
          </div>
          <p class="page-desc">
            {{ t('查看历史系统公告与团队公告，支持按关键词筛选、查阅正文及下载历史公告附件') }}
          </p>
        </div>
      </div>

      <div class="header-actions">
        <el-button
          :disabled="!notificationStore.isOnlineLoggedIn || notificationStore.totalUnread === 0"
          @click="handleMarkAllRead"
        >
          <CheckCheck :size="14" class="mr-1" />
          <span>{{ t('全部已读') }}</span>
        </el-button>
        <el-button :loading="loading" :disabled="!notificationStore.isOnlineLoggedIn" @click="handleRefresh">
          <RefreshCw :size="14" class="mr-1" />
          <span>{{ t('刷新') }}</span>
        </el-button>
      </div>
    </div>

    <div v-if="!notificationStore.isOnlineLoggedIn" class="offline-empty">
      <BellOff :size="40" class="offline-icon" />
      <p class="offline-text">{{ t('请先登录联网模式后查看公告历史') }}</p>
      <el-button type="primary" @click="router.push('/home')">{{ t('返回主页面') }}</el-button>
    </div>

    <template v-else>
      <div class="filter-bar">
        <el-input
          v-model="filters.keyword"
          clearable
          :placeholder="t('搜索公告标题、简介或附件名')"
          class="filter-keyword"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        >
          <template #prefix>
            <Search :size="14" />
          </template>
        </el-input>

        <el-select
          v-model="filters.readStatus"
          clearable
          :placeholder="t('全部阅读状态')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('未读')" value="unread" />
          <el-option :label="t('已读')" value="read" />
        </el-select>

        <el-select
          v-model="filters.level"
          clearable
          :placeholder="t('全部级别')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('普通通知')" value="info" />
          <el-option :label="t('重要提醒')" value="important" />
          <el-option :label="t('紧急公告')" value="urgent" />
        </el-select>

        <el-select
          v-model="filters.targetType"
          clearable
          :placeholder="t('全部范围')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('全员公告')" value="all" />
          <el-option :label="t('团队公告')" value="groups" />
        </el-select>

        <el-checkbox
          v-model="filters.hasAttachment"
          @change="handleSearch"
        >
          {{ t('仅看含附件') }}
        </el-checkbox>

        <div class="filter-buttons">
          <el-button type="primary" @click="handleSearch">
            <Search :size="14" class="mr-1" />
            <span>{{ t('查询') }}</span>
          </el-button>
          <el-button @click="handleResetFilters">
            {{ t('重置') }}
          </el-button>
        </div>
      </div>

      <el-table
        v-loading="loading"
        :data="rows"
        border
        stripe
        class="history-table"
        row-class-name="history-table-row"
        :empty-text="t('暂无符合条件的历史公告')"
        @row-click="handleRowClick"
      >
        <el-table-column :label="t('公告标题与简介')" min-width="300">
          <template #default="{ row }">
            <div class="title-cell" :class="{ 'is-unread': !row.isRead }">
              <div class="title-line">
                <span
                  v-if="!row.isRead"
                  class="unread-dot"
                  :class="{ urgent: row.level === 'urgent' }"
                ></span>
                <el-tag :type="getLevelTagType(row.level)" size="small" effect="light" class="flex-shrink-0">
                  {{ getLevelLabel(row.level) }}
                </el-tag>
                <span class="title-text" :title="row.title">{{ row.title }}</span>
                <el-tag
                  v-if="row.forcePopup && !row.isPopupConfirmed"
                  type="danger"
                  size="small"
                  effect="plain"
                  class="flex-shrink-0"
                >
                  {{ t('待确认') }}
                </el-tag>
              </div>
              <div v-if="row.summary" class="summary-line" :title="row.summary">
                {{ row.summary }}
              </div>
            </div>
          </template>
        </el-table-column>

        <el-table-column :label="t('公告附件')" min-width="250">
          <template #default="{ row }">
            <div v-if="row.attachments && row.attachments.length > 0" class="attachment-cell">
              <button
                v-for="file in row.attachments.slice(0, 2)"
                :key="file.fileId"
                type="button"
                class="history-file-chip"
                :disabled="isDownloading(row._id, file.fileId)"
                :title="`${file.fileName} (${formatAttachmentFileSize(file.size)})`"
                @click.stop="handleDownloadAttachment(row, file)"
              >
                <Paperclip :size="12" class="chip-icon" />
                <span class="chip-name">{{ file.fileName }}</span>
                <span class="chip-size">{{ formatAttachmentFileSize(file.size) }}</span>
                <Download :size="12" class="chip-download-icon" />
              </button>
              <button
                v-if="row.attachments.length > 2"
                type="button"
                class="more-files-btn"
                @click.stop="handleOpenDetail(row)"
              >
                {{ t('+{count} 个附件', { count: row.attachments.length - 2 }) }}
              </button>
            </div>
            <span v-else class="empty-cell">-</span>
          </template>
        </el-table-column>

        <el-table-column :label="t('发布范围')" width="175">
          <template #default="{ row }">
            <el-tag v-if="row.targetType === 'all'" size="small" type="success" effect="light">
              {{ t('全员公告') }}
            </el-tag>
            <div v-else class="group-tags">
              <el-tag
                v-for="group in (row.targetGroupSnapshots || []).slice(0, 2)"
                :key="group.groupId"
                size="small"
                effect="plain"
              >
                {{ group.groupName }}
              </el-tag>
              <el-tooltip
                v-if="(row.targetGroupSnapshots || []).length > 2"
                :content="formatGroupNames(row.targetGroupSnapshots)"
                placement="top"
              >
                <el-tag size="small" type="info" effect="plain">
                  +{{ row.targetGroupSnapshots.length - 2 }}
                </el-tag>
              </el-tooltip>
            </div>
          </template>
        </el-table-column>

        <el-table-column :label="t('阅读状态')" width="115" align="center">
          <template #default="{ row }">
            <div class="read-status-cell">
              <el-tag
                :type="row.isRead ? 'info' : (row.level === 'urgent' ? 'danger' : 'primary')"
                size="small"
                :effect="row.isRead ? 'plain' : 'light'"
              >
                {{ row.isRead ? t('已读') : t('未读') }}
              </el-tag>
              <span v-if="row.forcePopup" class="confirm-sub">
                {{ row.isPopupConfirmed ? t('已确认') : t('待确认') }}
              </span>
            </div>
          </template>
        </el-table-column>

        <el-table-column :label="t('发布时间 / 发布人')" width="175" align="center">
          <template #default="{ row }">
            <div class="time-cell">
              <span>{{ formatDateTime(row.publishedAt) }}</span>
              <span class="operator-name">{{ row.publisher?.userName || '-' }}</span>
            </div>
          </template>
        </el-table-column>

        <el-table-column :label="t('操作')" width="110" fixed="right" align="center">
          <template #default="{ row }">
            <el-button link type="primary" size="small" @click.stop="handleOpenDetail(row)">
              {{ t('查看详情') }}
            </el-button>
          </template>
        </el-table-column>
      </el-table>

      <div class="pagination-wrap">
        <el-pagination
          v-model:current-page="pagination.pageNum"
          v-model:page-size="pagination.pageSize"
          :total="pagination.total"
          :page-sizes="[10, 20, 50]"
          layout="total, sizes, prev, pager, next"
          @size-change="handlePageChange"
          @current-change="handlePageChange"
        />
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  ArrowLeft,
  BellOff,
  CheckCheck,
  Download,
  History,
  Paperclip,
  RefreshCw,
  Search,
} from 'lucide-vue-next';
import {
  downloadAnnouncementAttachment,
  fetchUserAnnouncements,
  formatAttachmentFileSize,
} from '@/api/announcement';
import { useNotificationStore } from '@/store/notification/notificationStore';
import type {
  AnnouncementAttachmentItem,
  AnnouncementLevel,
  AnnouncementTargetType,
  UserAnnouncementItem,
} from '@src/types/announcement/announcement';

const { t } = useI18n();
const router = useRouter();
const notificationStore = useNotificationStore();

const loading = ref(false);
const rows = ref<UserAnnouncementItem[]>([]);
const downloadingKeys = ref<string[]>([]);

const filters = reactive<{
  keyword: string;
  readStatus: '' | 'read' | 'unread';
  level: '' | AnnouncementLevel;
  targetType: '' | AnnouncementTargetType;
  hasAttachment: boolean;
}>({
  keyword: '',
  readStatus: '',
  level: '',
  targetType: '',
  hasAttachment: false,
});

const pagination = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

const formatDateTime = (value?: string | null) => {
  if (!value) return '-';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatGroupNames = (groups?: Array<{ groupName: string }>) => {
  return (groups || []).map(item => item.groupName).filter(Boolean).join('、');
};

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

const getDownloadKey = (announcementId: string, fileId: string) => `${announcementId}:${fileId}`;

const isDownloading = (announcementId: string, fileId: string) => {
  return downloadingKeys.value.includes(getDownloadKey(announcementId, fileId));
};

const loadHistory = async () => {
  if (!notificationStore.isOnlineLoggedIn) {
    rows.value = [];
    pagination.total = 0;
    return;
  }
  loading.value = true;
  try {
    const res = await fetchUserAnnouncements({
      pageNum: pagination.pageNum,
      pageSize: pagination.pageSize,
      readStatus: filters.readStatus || undefined,
      level: filters.level || undefined,
      targetType: filters.targetType || undefined,
      hasAttachment: filters.hasAttachment || undefined,
      keyword: filters.keyword.trim() || undefined,
    });
    rows.value = res.data?.rows || [];
    pagination.total = res.data?.total || 0;
  } catch {
    // 交由全局拦截器提示
  } finally {
    loading.value = false;
  }
};

const handleSearch = () => {
  pagination.pageNum = 1;
  void loadHistory();
};

const handleResetFilters = () => {
  filters.keyword = '';
  filters.readStatus = '';
  filters.level = '';
  filters.targetType = '';
  filters.hasAttachment = false;
  pagination.pageNum = 1;
  void loadHistory();
};

const handleRefresh = () => {
  void Promise.all([notificationStore.fetchSummary(), loadHistory()]);
};

const handlePageChange = () => {
  void loadHistory();
};

const handleOpenDetail = (row: UserAnnouncementItem) => {
  void notificationStore.openAnnouncementDetail(row._id);
};

const handleRowClick = (row: UserAnnouncementItem) => {
  handleOpenDetail(row);
};

const handleMarkAllRead = async () => {
  try {
    await notificationStore.markAllRead();
    ElMessage.success(t('已全部标记为已读'));
  } catch {
    // 交由全局拦截器提示
  }
};

const handleDownloadAttachment = async (
  row: UserAnnouncementItem,
  file: AnnouncementAttachmentItem
) => {
  const key = getDownloadKey(row._id, file.fileId);
  if (downloadingKeys.value.includes(key)) return;
  downloadingKeys.value = [...downloadingKeys.value, key];
  try {
    await downloadAnnouncementAttachment({
      scope: 'user',
      announcementId: row._id,
      fileId: file.fileId,
      fileName: file.fileName,
    });
  } catch {
    // 交由全局拦截器提示
  } finally {
    downloadingKeys.value = downloadingKeys.value.filter(item => item !== key);
  }
};

const handleGoBack = () => {
  if (window.history.length > 1) {
    router.back();
  } else {
    void router.push('/home');
  }
};

watch(
  () => notificationStore.lastStateChange,
  (event) => {
    if (!event) return;
    if (event.type === 'read_all') {
      const now = event.readAt || new Date().toISOString();
      rows.value = rows.value.map(row => ({
        ...row,
        isRead: true,
        readAt: row.readAt || now,
      }));
      return;
    }
    if (!event.id) return;
    const target = rows.value.find(row => row._id === event.id);
    if (!target) return;
    target.isRead = true;
    target.readAt = target.readAt || event.readAt || new Date().toISOString();
    if (event.type === 'confirm') {
      target.isPopupConfirmed = true;
      target.popupConfirmedAt = event.popupConfirmedAt || target.readAt;
    }
  }
);

watch(
  () => notificationStore.isOnlineLoggedIn,
  (loggedIn) => {
    if (loggedIn) {
      pagination.pageNum = 1;
      void loadHistory();
    } else {
      rows.value = [];
      pagination.total = 0;
    }
  }
);

onMounted(() => {
  void Promise.all([notificationStore.fetchSummary(), loadHistory()]);
});
</script>

<style lang="scss" scoped>
.announcement-history-page {
  width: min(1440px, 92%);
  margin: 0 auto;
  padding: 20px 0 32px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;

  .header-left {
    display: flex;
    align-items: flex-start;
    gap: 14px;
    flex-wrap: wrap;
  }

  .back-btn {
    margin-top: 2px;
  }

  .title-block {
    .title-row {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }

    .title-icon {
      color: var(--el-color-primary);
    }

    .page-title {
      margin: 0;
      font-size: 20px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .unread-badge {
      padding: 2px 8px;
      border-radius: 10px;
      font-size: 12px;
      font-weight: 500;
      color: var(--el-color-danger);
      background: var(--el-color-danger-light-9);
    }

    .page-desc {
      margin: 0;
      font-size: 13px;
      color: var(--text-secondary);
    }
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.offline-empty {
  height: 360px;
  border-radius: 10px;
  border: 1px dashed var(--el-border-color);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  color: var(--text-secondary);

  .offline-icon {
    opacity: 0.45;
  }

  .offline-text {
    margin: 0;
    font-size: 14px;
  }
}

.filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);

  .filter-keyword {
    width: 260px;
  }

  .filter-select {
    width: 145px;
  }

  .filter-buttons {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.history-table {
  width: 100%;

  :deep(.history-table-row) {
    cursor: pointer;
  }

  .title-cell {
    display: flex;
    flex-direction: column;
    gap: 4px;

    .title-line {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 0;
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

    .title-text {
      font-size: 13.5px;
      font-weight: 500;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    &.is-unread .title-text {
      font-weight: 600;
    }

    .summary-line {
      font-size: 12px;
      color: var(--text-secondary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }

  .attachment-cell {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
  }

  .history-file-chip {
    max-width: 100%;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 3px 8px;
    border-radius: 5px;
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-lighter);
    color: var(--text-primary);
    font-size: 12px;
    cursor: pointer;
    transition: border-color 0.15s, color 0.15s, background-color 0.15s;

    &:hover:not(:disabled) {
      border-color: var(--el-color-primary-light-5);
      color: var(--el-color-primary);
      background: var(--el-color-primary-light-9);
    }

    &:disabled {
      opacity: 0.6;
      cursor: wait;
    }

    .chip-icon,
    .chip-download-icon {
      flex-shrink: 0;
      color: var(--el-color-primary);
    }

    .chip-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 160px;
    }

    .chip-size {
      flex-shrink: 0;
      font-size: 11px;
      color: var(--text-tertiary);
    }
  }

  .more-files-btn {
    border: none;
    background: transparent;
    padding: 0 4px;
    font-size: 12px;
    color: var(--el-color-primary);
    cursor: pointer;

    &:hover {
      text-decoration: underline;
    }
  }

  .empty-cell {
    color: var(--text-tertiary);
  }

  .group-tags {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
  }

  .read-status-cell,
  .time-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    font-size: 12px;
  }

  .confirm-sub,
  .operator-name {
    font-size: 11.5px;
    color: var(--text-secondary);
  }
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}

.flex-shrink-0 {
  flex-shrink: 0;
}

@media only screen and (max-width: 720px) {
  .announcement-history-page {
    width: 100%;
    padding: 16px;
  }

  .filter-bar {
    .filter-keyword,
    .filter-select {
      width: 100%;
    }

    .filter-buttons {
      margin-left: 0;
    }
  }
}
</style>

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
            <h2 class="page-title">{{ t('消息与订阅中心') }}</h2>
            <span v-if="notificationStore.totalUnread > 0" class="unread-badge">
              {{ t('未读 {count}', { count: notificationStore.totalUnread }) }}
            </span>
          </div>
          <p class="page-desc">
            {{ t('集中查阅系统公告、接口变更站内信，并管理你的模块、目录与接口订阅偏好') }}
          </p>
        </div>
      </div>

      <div class="header-actions">
        <el-button
          v-if="activePageTab !== 'subscriptions'"
          :disabled="!notificationStore.isOnlineLoggedIn || notificationStore.totalUnread === 0"
          @click="handleMarkAllRead"
        >
          <CheckCheck :size="14" class="mr-1" />
          <span>{{ t('全部已读') }}</span>
        </el-button>
        <el-button :loading="currentLoading" :disabled="!notificationStore.isOnlineLoggedIn" @click="handleRefresh">
          <RefreshCw :size="14" class="mr-1" />
          <span>{{ t('刷新') }}</span>
        </el-button>
      </div>
    </div>

    <div v-if="!notificationStore.isOnlineLoggedIn" class="offline-empty">
      <BellOff :size="40" class="offline-icon" />
      <p class="offline-text">{{ t('请先登录联网模式后查看消息与订阅中心') }}</p>
      <el-button type="primary" @click="router.push('/home')">{{ t('返回主页面') }}</el-button>
    </div>

    <template v-else>
      <el-tabs v-model="activePageTab" class="center-tabs" @tab-change="handleTabChange">
        <!-- Tab 1: 接口变更站内信 -->
        <el-tab-pane name="inbox">
          <template #label>
            <span class="tab-label-wrap">
              <GitCommitHorizontal :size="14" />
              <span>{{ t('接口变更消息') }}</span>
              <span v-if="notificationStore.apiChangeUnread > 0" class="tab-badge">
                {{ notificationStore.apiChangeUnread > 99 ? '99+' : notificationStore.apiChangeUnread }}
              </span>
            </span>
          </template>

          <div class="tab-panel-body">
            <div class="filter-bar">
              <el-input
                v-model="inboxFilters.keyword"
                clearable
                :placeholder="t('搜索模块名、接口名称或路径')"
                class="filter-keyword"
                @keyup.enter="handleInboxSearch"
                @clear="handleInboxSearch"
              >
                <template #prefix>
                  <Search :size="14" />
                </template>
              </el-input>

              <el-select
                v-model="inboxFilters.readStatus"
                clearable
                :placeholder="t('全部阅读状态')"
                class="filter-select"
                @change="handleInboxSearch"
              >
                <el-option :label="t('未读')" value="unread" />
                <el-option :label="t('已读')" value="read" />
              </el-select>

              <el-checkbox v-model="inboxFilters.breakingOnly" @change="handleInboxSearch">
                {{ t('仅看破坏性变更') }}
              </el-checkbox>

              <div class="filter-buttons">
                <el-button type="primary" @click="handleInboxSearch">
                  <Search :size="14" class="mr-1" />
                  <span>{{ t('查询') }}</span>
                </el-button>
                <el-button @click="handleResetInboxFilters">{{ t('重置') }}</el-button>
              </div>
            </div>

            <el-table
              v-loading="inboxLoading"
              :data="inboxRows"
              border
              stripe
              class="history-table"
              row-class-name="history-table-row"
              :empty-text="t('暂无接口变更站内信')"
              @row-click="handleInboxRowClick"
            >
              <el-table-column :label="t('变更消息')" min-width="340">
                <template #default="{ row }">
                  <div class="title-cell" :class="{ 'is-unread': !row.isRead }">
                    <div class="title-line">
                      <span v-if="!row.isRead" class="unread-dot" :class="{ urgent: row.hasBreakingChange }"></span>
                      <el-tag
                        :type="row.hasBreakingChange ? 'danger' : 'warning'"
                        size="small"
                        effect="light"
                        class="flex-shrink-0"
                      >
                        {{ row.hasBreakingChange ? t('破坏性变更') : t('接口变更') }}
                      </el-tag>
                      <span class="title-text" :title="row.title">{{ row.title }}</span>
                    </div>
                    <div v-if="row.summary" class="summary-line" :title="row.summary">
                      {{ row.summary }}
                    </div>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('所属模块')" width="180" show-overflow-tooltip>
                <template #default="{ row }">{{ row.projectName || '-' }}</template>
              </el-table-column>

              <el-table-column :label="t('来源 / 操作人')" width="150" align="center">
                <template #default="{ row }">
                  <div class="read-status-cell">
                    <el-tag size="small" effect="plain" type="info">{{ sourceLabel(row.source) }}</el-tag>
                    <span class="operator-name">{{ row.operator || 'system' }}</span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('状态')" width="100" align="center">
                <template #default="{ row }">
                  <el-tag :type="row.isRead ? 'info' : 'primary'" size="small" effect="plain">
                    {{ row.isRead ? t('已读') : t('未读') }}
                  </el-tag>
                </template>
              </el-table-column>

              <el-table-column :label="t('时间')" width="160" align="center">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>

              <el-table-column :label="t('操作')" width="110" align="center">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click.stop="handleInboxRowClick(row)">
                    {{ t('查看变更') }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>

            <div v-if="inboxPagination.total > 0" class="pagination-wrap">
              <el-pagination
                v-model:current-page="inboxPagination.pageNum"
                v-model:page-size="inboxPagination.pageSize"
                :total="inboxPagination.total"
                :page-sizes="[10, 20, 50]"
                layout="total, sizes, prev, pager, next"
                @size-change="loadInbox"
                @current-change="loadInbox"
              />
            </div>
          </div>
        </el-tab-pane>

        <!-- Tab 2: 系统公告历史 -->
        <el-tab-pane name="announcements">
          <template #label>
            <span class="tab-label-wrap">
              <Megaphone :size="14" />
              <span>{{ t('系统公告') }}</span>
              <span v-if="notificationStore.announcementUnread > 0" class="tab-badge">
                {{ notificationStore.announcementUnread > 99 ? '99+' : notificationStore.announcementUnread }}
              </span>
            </span>
          </template>

          <div class="tab-panel-body">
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
                v-model="filters.confirmFilter"
                clearable
                :placeholder="t('全部确认状态')"
                class="filter-select"
                @change="handleSearch"
              >
                <el-option :label="t('待确认')" value="pending" />
                <el-option :label="t('已确认')" value="confirmed" />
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
                <el-option :label="t('指定成员')" value="users" />
              </el-select>

              <el-checkbox v-model="filters.hasAttachment" @change="handleSearch">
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
              <el-table-column :label="t('公告标题')" min-width="280">
                <template #default="{ row }">
                  <div class="title-cell" :class="{ 'is-unread': !row.isRead }">
                    <div class="title-line">
                      <span v-if="!row.isRead" class="unread-dot" :class="{ urgent: row.level === 'urgent' }"></span>
                      <el-tag :type="getLevelTagType(row.level)" size="small" effect="light" class="flex-shrink-0">
                        {{ getLevelLabel(row.level) }}
                      </el-tag>
                      <el-tag
                        v-if="row.hasInteractiveTables || (row.tableCount || 0) > 0"
                        type="primary"
                        size="small"
                        effect="plain"
                        class="flex-shrink-0"
                      >
                        {{ t('含回填表') }}
                      </el-tag>
                      <span class="title-text" :title="row.title">{{ row.title }}</span>
                    </div>
                    <div v-if="row.summary" class="summary-line" :title="row.summary">
                      {{ row.summary }}
                    </div>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('附件')" min-width="220">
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

              <el-table-column :label="t('范围')" width="180">
                <template #default="{ row }">
                  <el-tag v-if="row.targetType === 'all'" size="small" effect="plain">
                    {{ t('全员') }}
                  </el-tag>
                  <div
                    v-else-if="row.targetType === 'users'"
                    class="group-tags"
                    :title="formatUserNames(row.targetUserSnapshots)"
                  >
                    <el-tag
                      v-for="user in (row.targetUserSnapshots || []).slice(0, 2)"
                      :key="user.userId"
                      size="small"
                      type="warning"
                      effect="plain"
                    >
                      {{ user.userName }}
                    </el-tag>
                    <el-tag
                      v-if="(row.targetUserSnapshots || []).length > 2"
                      size="small"
                      type="info"
                      effect="plain"
                    >
                      +{{ row.targetUserSnapshots.length - 2 }}
                    </el-tag>
                  </div>
                  <div v-else class="group-tags" :title="formatGroupNames(row.targetGroupSnapshots)">
                    <el-tag
                      v-for="group in (row.targetGroupSnapshots || []).slice(0, 2)"
                      :key="group.groupId"
                      size="small"
                      type="info"
                      effect="plain"
                    >
                      {{ group.groupName }}
                    </el-tag>
                    <el-tag
                      v-if="(row.targetGroupSnapshots || []).length > 2"
                      size="small"
                      type="info"
                      effect="plain"
                    >
                      +{{ row.targetGroupSnapshots.length - 2 }}
                    </el-tag>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('状态')" width="136" align="center">
                <template #default="{ row }">
                  <div class="read-status-cell">
                    <el-tag :type="row.isRead ? 'info' : 'primary'" size="small" effect="plain">
                      {{ row.isRead ? t('已读') : t('未读') }}
                    </el-tag>
                    <el-tag
                      v-if="row.isReplyTarget === false"
                      type="info"
                      size="small"
                      effect="plain"
                    >
                      {{ t('仅阅览') }}
                    </el-tag>
                    <el-tag
                      v-else-if="row.isConfirmed || row.isPopupConfirmed"
                      :type="row.confirmStatus === 'issue' ? 'danger' : 'success'"
                      size="small"
                      effect="plain"
                    >
                      {{ row.confirmStatus === 'issue' ? t('有问题') : t('已确认') }}
                    </el-tag>
                    <span
                      v-else-if="(row.confirmMode || (row.forcePopup ? 'required' : 'none')) !== 'none'"
                      class="confirm-sub"
                    >
                      {{ (row.confirmMode || (row.forcePopup ? 'required' : 'none')) === 'required' ? t('待强制确认') : t('待确认') }}
                    </span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('发布时间 / 发布人')" width="170" align="center">
                <template #default="{ row }">
                  <div class="time-cell">
                    <span>{{ formatDateTime(row.publishedAt) }}</span>
                    <span class="operator-name">{{ row.publisher?.userName || '-' }}</span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('操作')" width="100" align="center">
                <template #default="{ row }">
                  <el-button link type="primary" size="small" @click.stop="handleOpenDetail(row)">
                    {{ t('查看') }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>

            <div v-if="pagination.total > 0" class="pagination-wrap">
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
          </div>
        </el-tab-pane>

        <!-- Tab 3: 我的订阅管理 -->
        <el-tab-pane name="subscriptions">
          <template #label>
            <span class="tab-label-wrap">
              <BellRing :size="14" />
              <span>{{ t('我的订阅') }}</span>
            </span>
          </template>

          <div class="tab-panel-body">
            <div class="filter-bar">
              <el-input
                v-model="subFilters.keyword"
                clearable
                :placeholder="t('搜索模块、目录或接口名称/路径')"
                class="filter-keyword"
                @keyup.enter="handleSubSearch"
                @clear="handleSubSearch"
              >
                <template #prefix>
                  <Search :size="14" />
                </template>
              </el-input>

              <el-select
                v-model="subFilters.targetType"
                clearable
                :placeholder="t('全部订阅粒度')"
                class="filter-select"
                @change="handleSubSearch"
              >
                <el-option :label="t('整个模块')" value="project" />
                <el-option :label="t('目录/分组')" value="folder" />
                <el-option :label="t('单个接口')" value="doc" />
              </el-select>

              <div class="filter-buttons">
                <el-button type="primary" @click="handleSubSearch">
                  <Search :size="14" class="mr-1" />
                  <span>{{ t('查询') }}</span>
                </el-button>
                <el-button @click="handleResetSubFilters">{{ t('重置') }}</el-button>
              </div>
            </div>

            <el-table
              v-loading="subLoading"
              :data="subRows"
              border
              stripe
              class="history-table"
              :empty-text="t('暂无订阅记录，可在模块变更历史、目录树或接口顶部开启订阅')"
            >
              <el-table-column :label="t('订阅粒度')" width="110" align="center">
                <template #default="{ row }">
                  <el-tag
                    size="small"
                    effect="plain"
                    :type="row.targetType === 'project' ? 'primary' : row.targetType === 'folder' ? 'warning' : 'success'"
                  >
                    {{ targetTypeLabel(row.targetType) }}
                  </el-tag>
                </template>
              </el-table-column>

              <el-table-column :label="t('所属模块')" width="180" show-overflow-tooltip>
                <template #default="{ row }">{{ row.projectName }}</template>
              </el-table-column>

              <el-table-column :label="t('订阅目标')" min-width="260">
                <template #default="{ row }">
                  <div class="sub-target-cell">
                    <span v-if="row.targetType === 'doc' && row.method" class="sub-method mono">
                      {{ row.method }}
                    </span>
                    <span class="sub-name">{{ row.targetName }}</span>
                    <el-tag v-if="row.targetMissing" type="info" size="small" effect="plain">
                      {{ t('已删除') }}
                    </el-tag>
                    <el-tag v-else-if="row.isArchived" type="warning" size="small" effect="plain">
                      {{ t('已归档') }}
                    </el-tag>
                  </div>
                  <div v-if="row.path" class="summary-line mono">{{ row.path }}</div>
                </template>
              </el-table-column>

              <el-table-column :label="t('通知范围')" width="210">
                <template #default="{ row }">
                  <el-select
                    :model-value="row.notifyLevel"
                    size="small"
                    :disabled="row.targetMissing"
                    @change="(val: SubscriptionNotifyLevel) => handleChangeSubLevel(row, val)"
                  >
                    <el-option :label="t('全部变更（含说明/示例）')" value="all" />
                    <el-option :label="t('仅结构与破坏性变更')" value="structural" />
                    <el-option :label="t('仅破坏性变更')" value="breaking" />
                  </el-select>
                </template>
              </el-table-column>

              <el-table-column :label="t('订阅时间')" width="160" align="center">
                <template #default="{ row }">{{ formatDateTime(row.createdAt) }}</template>
              </el-table-column>

              <el-table-column :label="t('操作')" width="150" align="center">
                <template #default="{ row }">
                  <el-button
                    v-if="!row.targetMissing"
                    link
                    type="primary"
                    size="small"
                    @click="handleJumpSubTarget(row)"
                  >
                    {{ t('打开') }}
                  </el-button>
                  <el-button link type="danger" size="small" @click="handleRemoveSub(row)">
                    {{ t('取消订阅') }}
                  </el-button>
                </template>
              </el-table-column>
            </el-table>

            <div v-if="subPagination.total > 0" class="pagination-wrap">
              <el-pagination
                v-model:current-page="subPagination.pageNum"
                v-model:page-size="subPagination.pageSize"
                :total="subPagination.total"
                :page-sizes="[10, 20, 50]"
                layout="total, sizes, prev, pager, next"
                @size-change="loadSubscriptions"
                @current-change="loadSubscriptions"
              />
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  ArrowLeft,
  BellOff,
  BellRing,
  CheckCheck,
  Download,
  GitCommitHorizontal,
  History,
  Megaphone,
  Paperclip,
  RefreshCw,
  Search,
} from 'lucide-vue-next';
import {
  downloadAnnouncementAttachment,
  fetchUserAnnouncements,
  formatAttachmentFileSize,
} from '@/api/announcement';
import {
  fetchMySubscriptions,
  fetchUserInboxMessages,
  removeMySubscription,
  updateApiSubscriptionPreference,
} from '@/api/changeLog';
import { useNotificationStore } from '@/store/notification/notificationStore';
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore';
import type {
  AnnouncementAttachmentItem,
  AnnouncementLevel,
  AnnouncementTargetType,
  UserAnnouncementItem,
} from '@src/types/announcement/announcement';
import type {
  DocChangeSource,
  MySubscriptionItem,
  SubscriptionNotifyLevel,
  SubscriptionTargetType,
  UserInboxMessageItem,
} from '@src/types/changeLog/changeLog';

type PageTab = 'inbox' | 'announcements' | 'subscriptions';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const notificationStore = useNotificationStore();
const subscriptionStore = useSubscriptionStore();

const resolveInitialTab = (): PageTab => {
  const q = String(route.query.tab || '');
  if (q === 'inbox' || q === 'subscriptions' || q === 'announcements') return q;
  return 'announcements';
};

const activePageTab = ref<PageTab>(resolveInitialTab());

// ==================== 公告列表 ====================
const loading = ref(false);
const rows = ref<UserAnnouncementItem[]>([]);
const downloadingKeys = ref<string[]>([]);

const filters = reactive<{
  keyword: string;
  readStatus: '' | 'read' | 'unread';
  confirmFilter: '' | 'pending' | 'confirmed';
  level: '' | AnnouncementLevel;
  targetType: '' | AnnouncementTargetType;
  hasAttachment: boolean;
}>({
  keyword: '',
  readStatus: '',
  confirmFilter: '',
  level: '',
  targetType: '',
  hasAttachment: false,
});

const pagination = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

// ==================== 接口变更站内信 ====================
const inboxLoading = ref(false);
const inboxRows = ref<UserInboxMessageItem[]>([]);
const inboxFilters = reactive<{
  keyword: string;
  readStatus: '' | 'read' | 'unread';
  breakingOnly: boolean;
}>({
  keyword: '',
  readStatus: '',
  breakingOnly: false,
});
const inboxPagination = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

// ==================== 我的订阅 ====================
const subLoading = ref(false);
const subRows = ref<MySubscriptionItem[]>([]);
const subFilters = reactive<{
  keyword: string;
  targetType: '' | SubscriptionTargetType;
}>({
  keyword: '',
  targetType: '',
});
const subPagination = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

const currentLoading = computed(() => {
  if (activePageTab.value === 'inbox') return inboxLoading.value;
  if (activePageTab.value === 'subscriptions') return subLoading.value;
  return loading.value;
});

const formatDateTime = (value?: string | null) => {
  if (!value) return '-';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatGroupNames = (groups?: Array<{ groupName: string }>) => {
  return (groups || []).map(item => item.groupName).filter(Boolean).join('、');
};

const formatUserNames = (users?: Array<{ userName: string }>) => {
  return (users || []).map(item => item.userName).filter(Boolean).join('、');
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

const sourceLabel = (source: DocChangeSource) => {
  if (source === 'openapi_sync') return t('OpenAPI 同步');
  if (source === 'import') return t('文档导入');
  return t('手工维护');
};

const targetTypeLabel = (type: SubscriptionTargetType) => {
  if (type === 'project') return t('模块');
  if (type === 'folder') return t('目录');
  return t('接口');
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
      confirmFilter: filters.confirmFilter || undefined,
      level: filters.level || undefined,
      targetType: filters.targetType || undefined,
      hasAttachment: filters.hasAttachment || undefined,
      keyword: filters.keyword.trim() || undefined,
    });
    rows.value = res.data?.rows || [];
    pagination.total = res.data?.total || 0;
  } catch {
    // 拦截器提示
  } finally {
    loading.value = false;
  }
};

const loadInbox = async () => {
  if (!notificationStore.isOnlineLoggedIn) {
    inboxRows.value = [];
    inboxPagination.total = 0;
    return;
  }
  inboxLoading.value = true;
  try {
    const res = await fetchUserInboxMessages({
      pageNum: inboxPagination.pageNum,
      pageSize: inboxPagination.pageSize,
      readStatus: inboxFilters.readStatus || undefined,
      breakingOnly: inboxFilters.breakingOnly || undefined,
      keyword: inboxFilters.keyword.trim() || undefined,
    });
    inboxRows.value = res.data?.rows || [];
    inboxPagination.total = res.data?.total || 0;
  } catch {
    // 拦截器提示
  } finally {
    inboxLoading.value = false;
  }
};

const loadSubscriptions = async () => {
  if (!notificationStore.isOnlineLoggedIn) {
    subRows.value = [];
    subPagination.total = 0;
    return;
  }
  subLoading.value = true;
  try {
    const res = await fetchMySubscriptions({
      pageNum: subPagination.pageNum,
      pageSize: subPagination.pageSize,
      targetType: subFilters.targetType || undefined,
      keyword: subFilters.keyword.trim() || undefined,
    });
    subRows.value = res.data?.rows || [];
    subPagination.total = res.data?.total || 0;
  } catch {
    // 拦截器提示
  } finally {
    subLoading.value = false;
  }
};

const handleTabChange = () => {
  if (activePageTab.value === 'inbox') {
    void loadInbox();
  } else if (activePageTab.value === 'subscriptions') {
    void loadSubscriptions();
  } else {
    void loadHistory();
  }
};

const handleSearch = () => {
  pagination.pageNum = 1;
  void loadHistory();
};

const handleResetFilters = () => {
  filters.keyword = '';
  filters.readStatus = '';
  filters.confirmFilter = '';
  filters.level = '';
  filters.targetType = '';
  filters.hasAttachment = false;
  pagination.pageNum = 1;
  void loadHistory();
};

const handleInboxSearch = () => {
  inboxPagination.pageNum = 1;
  void loadInbox();
};

const handleResetInboxFilters = () => {
  inboxFilters.keyword = '';
  inboxFilters.readStatus = '';
  inboxFilters.breakingOnly = false;
  inboxPagination.pageNum = 1;
  void loadInbox();
};

const handleSubSearch = () => {
  subPagination.pageNum = 1;
  void loadSubscriptions();
};

const handleResetSubFilters = () => {
  subFilters.keyword = '';
  subFilters.targetType = '';
  subPagination.pageNum = 1;
  void loadSubscriptions();
};

const handleRefresh = () => {
  void notificationStore.fetchSummary();
  handleTabChange();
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

const handleInboxRowClick = (row: UserInboxMessageItem) => {
  if (!row.isRead) {
    row.isRead = true;
    void notificationStore.markInboxAsRead(row._id);
  }
  const query: Record<string, string> = { id: row.projectId };
  if (row.primaryDocId) {
    query.docId = row.primaryDocId;
    query.subTab = 'changes';
    if (row.primaryChangeLogId) query.changeLogId = row.primaryChangeLogId;
  } else {
    query.tab = 'history';
    if (row.syncLogId) query.syncLogId = row.syncLogId;
  }
  void router.push({ path: '/workbench', query });
};

const handleChangeSubLevel = async (row: MySubscriptionItem, nextLevel: SubscriptionNotifyLevel) => {
  try {
    await updateApiSubscriptionPreference({
      projectId: row.projectId,
      targetType: row.targetType,
      targetId: row.targetId,
      notifyLevel: nextLevel,
    });
    row.notifyLevel = nextLevel;
    void subscriptionStore.loadProjectSubscriptions(row.projectId, true);
    ElMessage.success(t('已更新订阅通知范围'));
  } catch {
    // 拦截器提示
  }
};

const handleRemoveSub = async (row: MySubscriptionItem) => {
  try {
    await removeMySubscription(row._id);
    subRows.value = subRows.value.filter(item => item._id !== row._id);
    subPagination.total = Math.max(0, subPagination.total - 1);
    void subscriptionStore.loadProjectSubscriptions(row.projectId, true);
    ElMessage.success(t('已取消订阅'));
  } catch {
    // 拦截器提示
  }
};

const handleJumpSubTarget = (row: MySubscriptionItem) => {
  const query: Record<string, string> = { id: row.projectId };
  if (row.targetType === 'doc') {
    query.docId = row.targetId;
    query.subTab = 'changes';
  } else {
    query.tab = 'history';
  }
  void router.push({ path: '/workbench', query });
};

const handleMarkAllRead = async () => {
  try {
    if (activePageTab.value === 'inbox') {
      await notificationStore.markAllInboxRead();
      inboxRows.value = inboxRows.value.map(r => ({ ...r, isRead: true }));
    } else {
      await notificationStore.markAllRead();
    }
    ElMessage.success(t('已全部标记为已读'));
  } catch {
    // 拦截器提示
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
    // 拦截器提示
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
  () => route.query.tab,
  (val) => {
    const q = String(val || '');
    if (q === 'inbox' || q === 'subscriptions' || q === 'announcements') {
      activePageTab.value = q;
      handleTabChange();
    }
  }
);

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
      inboxRows.value = inboxRows.value.map(row => ({
        ...row,
        isRead: true,
        readAt: row.readAt || now,
      }));
      return;
    }
    if (!event.id) return;
    const target = rows.value.find(row => row._id === event.id);
    if (target) {
      target.isRead = true;
      target.readAt = target.readAt || event.readAt || new Date().toISOString();
      if (event.type === 'confirm') {
        target.isPopupConfirmed = true;
        target.isConfirmed = true;
        target.popupConfirmedAt = event.popupConfirmedAt || target.readAt;
        target.confirmedAt = event.popupConfirmedAt || target.readAt;
        if (event.confirmStatus) {
          target.confirmStatus = event.confirmStatus as UserAnnouncementItem['confirmStatus'];
        }
      }
    }
    const inboxTarget = inboxRows.value.find(row => row._id === event.id);
    if (inboxTarget) {
      inboxTarget.isRead = true;
      inboxTarget.readAt = inboxTarget.readAt || event.readAt || new Date().toISOString();
    }
  }
);

watch(
  () => notificationStore.isOnlineLoggedIn,
  (loggedIn) => {
    if (loggedIn) {
      handleTabChange();
    } else {
      rows.value = [];
      inboxRows.value = [];
      subRows.value = [];
    }
  }
);

onMounted(() => {
  void notificationStore.fetchSummary();
  handleTabChange();
});
</script>

<style lang="scss" scoped>
.announcement-history-page {
  width: min(1440px, 92%);
  margin: 0 auto;
  padding: 20px 0 32px;
  display: flex;
  flex-direction: column;
  gap: 14px;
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

.tab-label-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.tab-badge {
  padding: 0 6px;
  border-radius: 10px;
  font-size: 11px;
  line-height: 16px;
  font-weight: 600;
  background: var(--el-color-danger);
  color: #fff;
}

.tab-panel-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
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
    width: 150px;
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

  .sub-target-cell {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;

    .sub-method {
      font-size: 11px;
      font-weight: 600;
      color: var(--el-color-primary);
    }

    .sub-name {
      font-size: 13px;
      font-weight: 500;
      color: var(--text-primary);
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

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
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

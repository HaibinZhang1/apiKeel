<template>
  <div class="admin-announcement">
    <div class="page-header">
      <div class="header-info">
        <div class="page-title-row">
          <h3 class="page-title">{{ isTeamScoped ? t('团队公告管理') : t('系统公告管理') }}</h3>
          <el-tooltip
            :content="
              isTeamScoped
                ? t('仅向「{name}」成员发布 Markdown 团队公告，支持定时发布、顶部横幅与强制弹窗确认', { name: scopedGroupName || '' })
                : t('支持向全员或指定团队发布 Markdown 系统公告，支持定时发布、顶部横幅与强制弹窗确认')
            "
            placement="right"
          >
            <CircleAlert :size="15" class="page-tip-icon" />
          </el-tooltip>
        </div>
      </div>
      <el-button type="primary" @click="handleOpenCreate">
        <Plus :size="15" class="mr-1" />
        <span>{{ isTeamScoped ? t('新建团队公告') : t('新建公告') }}</span>
      </el-button>
    </div>

    <div class="filter-bar">
      <el-select
        v-model="filters.status"
        clearable
        :placeholder="t('全部状态')"
        class="filter-select"
        @change="handleSearch"
      >
        <el-option :label="t('草稿')" value="draft" />
        <el-option :label="t('定时待发')" value="scheduled" />
        <el-option :label="t('已发布')" value="published" />
        <el-option :label="t('已撤回')" value="revoked" />
      </el-select>

      <el-select
        v-if="!isTeamScoped"
        v-model="filters.targetType"
        clearable
        :placeholder="t('全部范围')"
        class="filter-select"
        @change="handleSearch"
      >
        <el-option :label="t('全员推送')" value="all" />
        <el-option :label="t('指定团队')" value="groups" />
        <el-option :label="t('指定成员')" value="users" />
      </el-select>

      <el-input
        v-model="filters.keyword"
        clearable
        :placeholder="t('搜索公告标题或简介')"
        class="filter-keyword"
        @keyup.enter="handleSearch"
        @clear="handleSearch"
      />

      <el-button @click="handleSearch">
        <Search :size="14" class="mr-1" />
        <span>{{ t('查询') }}</span>
      </el-button>
      <el-button @click="handleReset">
        <RefreshCw :size="14" class="mr-1" />
        <span>{{ t('刷新') }}</span>
      </el-button>
    </div>

    <el-table
      v-loading="loading"
      :data="rows"
      border
      stripe
      class="history-table"
    >
      <el-table-column :label="t('公告标题与简介')" min-width="280">
        <template #default="{ row }">
          <div class="title-cell">
            <div class="title-line">
              <el-tag :type="getLevelTagType(row.level)" size="small" effect="light">
                {{ getLevelLabel(row.level) }}
              </el-tag>
              <span class="title-text" :title="row.title">{{ row.title }}</span>
            </div>
            <div v-if="row.summary" class="summary-line" :title="row.summary">
              {{ row.summary }}
            </div>
            <div
              v-if="row.showBanner || getRowConfirmMode(row) !== 'none' || row.replyMode !== 'disabled' || row.replyTargetType === 'users' || (row.tableCount || 0) > 0 || row.isCollectionLocked || (row.attachments && row.attachments.length > 0)"
              class="strategy-tags"
            >
              <el-tag v-if="row.showBanner" size="small" type="info" effect="plain">
                {{ t('顶部横幅') }}
              </el-tag>
              <el-tag v-if="getRowConfirmMode(row) === 'required'" size="small" type="danger" effect="plain">
                {{ t('强制确认') }}
              </el-tag>
              <el-tag v-else-if="getRowConfirmMode(row) === 'optional'" size="small" type="warning" effect="plain">
                {{ t('支持确认') }}
              </el-tag>
              <el-tag v-if="row.replyMode && row.replyMode !== 'disabled'" size="small" type="success" effect="plain">
                {{ row.replyMode === 'required' ? t('必填回复') : t('支持回复') }}
              </el-tag>
              <el-tooltip
                v-if="row.replyTargetType === 'users' && (row.replyTargetUserSnapshots || []).length > 0"
                :content="formatUserNames(row.replyTargetUserSnapshots)"
                placement="top"
              >
                <el-tag size="small" type="warning" effect="light">
                  {{ t('指定 {count} 人答复', { count: row.replyTargetUserSnapshots.length }) }}
                </el-tag>
              </el-tooltip>
              <el-tag v-if="(row.tableCount || 0) > 0" size="small" type="primary" effect="light">
                {{ t('{count} 张回填表', { count: row.tableCount }) }}
              </el-tag>
              <el-tag v-if="row.isCollectionLocked" size="small" type="info" effect="dark">
                {{ t('已结束收集') }}
              </el-tag>
              <el-tag v-if="row.attachments && row.attachments.length > 0" size="small" type="primary" effect="plain">
                <span class="attachment-tag-inner">
                  <Paperclip :size="11" />
                  <span>{{ t('{count} 个附件', { count: row.attachments.length }) }}</span>
                </span>
              </el-tag>
            </div>
          </div>
        </template>
      </el-table-column>

      <el-table-column :label="t('推送对象')" width="200">
        <template #default="{ row }">
          <el-tag v-if="row.targetType === 'all'" size="small" type="success" effect="light">
            {{ t('全员推送') }}
          </el-tag>
          <div v-else-if="row.targetType === 'users'" class="group-tags">
            <el-tag
              v-for="user in (row.targetUserSnapshots || []).slice(0, 2)"
              :key="user.userId"
              size="small"
              type="warning"
              effect="plain"
            >
              {{ user.userName }}
            </el-tag>
            <el-tooltip
              v-if="(row.targetUserSnapshots || []).length > 2"
              :content="formatUserNames(row.targetUserSnapshots)"
              placement="top"
            >
              <el-tag size="small" type="info" effect="plain">
                +{{ row.targetUserSnapshots.length - 2 }}
              </el-tag>
            </el-tooltip>
          </div>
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

      <el-table-column :label="t('状态')" width="165" align="center">
        <template #default="{ row }">
          <div class="status-cell">
            <el-tag :type="getStatusTagType(row.status)" size="small">
              {{ getStatusLabel(row.status) }}
            </el-tag>
            <span v-if="row.status === 'scheduled' && row.scheduledAt" class="sub-time">
              {{ formatDateTime(row.scheduledAt) }}
            </span>
          </div>
        </template>
      </el-table-column>

      <el-table-column :label="t('触达统计')" width="142" align="center">
        <template #default="{ row }">
          <div class="stats-cell">
            <span>{{ t('已读 {count}', { count: row.readCount || 0 }) }}</span>
            <span v-if="getRowConfirmMode(row) !== 'none' || (row.confirmedCount || 0) > 0" class="confirmed-stat">
              {{ t('已确认 {count}', { count: row.confirmedCount || 0 }) }}
            </span>
            <span v-if="(row.issueCount || 0) > 0" class="issue-stat">
              {{ t('有问题 {count}', { count: row.issueCount }) }}
            </span>
            <span v-if="(row.tableResponseCount || 0) > 0" class="confirmed-stat">
              {{ t('表格反馈 {count}', { count: row.tableResponseCount }) }}
            </span>
          </div>
        </template>
      </el-table-column>

      <el-table-column :label="t('发布时间 / 发布人')" width="175" align="center">
        <template #default="{ row }">
          <div class="time-cell">
            <span>{{ row.publishedAt ? formatDateTime(row.publishedAt) : '-' }}</span>
            <span class="operator-name">{{ row.publisher?.userName || row.creator?.userName || '-' }}</span>
          </div>
        </template>
      </el-table-column>

      <el-table-column :label="t('操作')" width="290" fixed="right" align="center">
        <template #default="{ row }">
          <div class="action-links">
            <el-button link type="primary" size="small" @click="handlePreview(row)">
              {{ t('预览') }}
            </el-button>
            <el-button
              v-if="row.status === 'published' || row.status === 'revoked'"
              link
              type="primary"
              size="small"
              @click="handleOpenSummary(row)"
            >
              {{ t('汇总统计') }}
            </el-button>
            <el-button v-if="canOperateRow(row)" link type="primary" size="small" @click="handleEdit(row)">
              {{ t('编辑') }}
            </el-button>
            <el-button
              v-if="canOperateRow(row) && (row.status === 'draft' || row.status === 'scheduled')"
              link
              type="success"
              size="small"
              @click="handlePublishNow(row)"
            >
              {{ t('立即发布') }}
            </el-button>
            <el-button
              v-if="canOperateRow(row) && (row.status === 'published' || row.status === 'scheduled')"
              link
              type="warning"
              size="small"
              @click="handleRevoke(row)"
            >
              {{ t('撤回') }}
            </el-button>
            <el-button link type="primary" size="small" @click="handleCopy(row)">
              {{ t('复制') }}
            </el-button>
            <el-button v-if="canOperateRow(row)" link type="danger" size="small" @click="handleDelete(row)">
              {{ t('删除') }}
            </el-button>
          </div>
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

    <AnnouncementEditorDrawer
      v-model="editorVisible"
      :mode="editorMode"
      :announcement-id="editorAnnouncementId"
      :group-options="groupOptions"
      :scoped-group-id="scopedGroupId"
      :scoped-group-name="scopedGroupName"
      @saved="handleEditorSaved"
    />

    <el-dialog
      v-model="previewVisible"
      :title="t('公告详情预览')"
      :width="previewDetail?.interactiveTables?.length ? '960px' : '780px'"
      top="6vh"
      append-to-body
      destroy-on-close
    >
      <div class="preview-dialog-body">
        <el-skeleton v-if="previewLoading" :rows="6" animated />
        <AnnouncementArticle
          v-else-if="previewDetail"
          :announcement="previewDetail"
          :preview-mode="true"
          :download-scope="isTeamScoped ? 'team' : 'admin'"
          :scoped-group-id="scopedGroupId"
        />
      </div>
      <template #footer>
        <el-button @click="previewVisible = false">{{ t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <AnnouncementSummaryDrawer
      v-model="summaryVisible"
      :announcement-id="summaryAnnouncementId"
      :scoped-group-id="scopedGroupId"
      :can-manage="summaryCanManage"
      @updated="loadList"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import { CircleAlert, Paperclip, Plus, RefreshCw, Search } from 'lucide-vue-next';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import {
  deleteAdminAnnouncement,
  deleteTeamAnnouncement,
  fetchAdminAnnouncementDetail,
  fetchAdminAnnouncementGroups,
  fetchAdminAnnouncementList,
  fetchTeamAnnouncementDetail,
  fetchTeamAnnouncementList,
  publishAdminAnnouncement,
  publishTeamAnnouncement,
  revokeAdminAnnouncement,
  revokeTeamAnnouncement,
} from '@/api/announcement';
import { useNotificationStore } from '@/store/notification/notificationStore';
import AnnouncementArticle, {
  type AnnouncementArticleData,
} from '@/components/common/notification/AnnouncementArticle.vue';
import AnnouncementEditorDrawer from './AnnouncementEditorDrawer.vue';
import AnnouncementSummaryDrawer from './AnnouncementSummaryDrawer.vue';
import type {
  AdminAnnouncementItem,
  AdminGroupOption,
  AnnouncementLevel,
  AnnouncementStatus,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  scopedGroupId?: string;
  scopedGroupName?: string;
}>(), {
  scopedGroupId: '',
  scopedGroupName: '',
});

const isTeamScoped = computed(() => Boolean(props.scopedGroupId));
const canOperateRow = (row: AdminAnnouncementItem) => {
  if (!isTeamScoped.value) return true;
  return row.canManage !== false;
};

const { t } = useI18n();
const notificationStore = useNotificationStore();

const loading = ref(false);
const rows = ref<AdminAnnouncementItem[]>([]);
const groupOptions = ref<AdminGroupOption[]>([]);

const filters = reactive({
  status: '',
  targetType: '',
  keyword: '',
});

const pagination = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

const editorVisible = ref(false);
const editorMode = ref<'create' | 'edit' | 'copy'>('create');
const editorAnnouncementId = ref('');

const previewVisible = ref(false);
const previewLoading = ref(false);
const previewDetail = ref<AnnouncementArticleData | null>(null);

const summaryVisible = ref(false);
const summaryAnnouncementId = ref('');
const summaryCanManage = ref(true);

const getRowConfirmMode = (row: AdminAnnouncementItem) => {
  if (row.confirmMode) return row.confirmMode;
  return row.forcePopup ? 'required' : 'none';
};

const handleOpenSummary = (row: AdminAnnouncementItem) => {
  summaryAnnouncementId.value = row._id;
  summaryCanManage.value = canOperateRow(row);
  summaryVisible.value = true;
};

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
  return t('普通');
};

const getStatusTagType = (status: AnnouncementStatus): 'primary' | 'success' | 'warning' | 'info' | 'danger' => {
  if (status === 'published') return 'success';
  if (status === 'scheduled') return 'warning';
  if (status === 'revoked') return 'danger';
  return 'info';
};

const getStatusLabel = (status: AnnouncementStatus) => {
  if (status === 'published') return t('已发布');
  if (status === 'scheduled') return t('定时待发');
  if (status === 'revoked') return t('已撤回');
  return t('草稿');
};

const loadGroups = async () => {
  if (isTeamScoped.value) {
    groupOptions.value = props.scopedGroupId
      ? [{ _id: props.scopedGroupId, groupName: props.scopedGroupName || props.scopedGroupId, description: '', memberCount: 0 }]
      : [];
    return;
  }
  try {
    const res = await fetchAdminAnnouncementGroups();
    groupOptions.value = res.data || [];
  } catch {
    groupOptions.value = [];
  }
};

const loadList = async () => {
  loading.value = true;
  try {
    const res = isTeamScoped.value
      ? await fetchTeamAnnouncementList({
        groupId: props.scopedGroupId,
        pageNum: pagination.pageNum,
        pageSize: pagination.pageSize,
        status: filters.status || undefined,
        keyword: filters.keyword.trim() || undefined,
      })
      : await fetchAdminAnnouncementList({
        pageNum: pagination.pageNum,
        pageSize: pagination.pageSize,
        status: filters.status || undefined,
        targetType: filters.targetType || undefined,
        keyword: filters.keyword.trim() || undefined,
      });
    rows.value = res.data?.rows || [];
    pagination.total = res.data?.total || 0;
  } finally {
    loading.value = false;
  }
};

const handleSearch = () => {
  pagination.pageNum = 1;
  void loadList();
};

const handleReset = () => {
  void Promise.all([loadGroups(), loadList()]);
};

const handlePageChange = () => {
  void loadList();
};

const handleOpenCreate = () => {
  editorMode.value = 'create';
  editorAnnouncementId.value = '';
  editorVisible.value = true;
};

const handleEdit = (row: AdminAnnouncementItem) => {
  editorMode.value = 'edit';
  editorAnnouncementId.value = row._id;
  editorVisible.value = true;
};

const handleCopy = (row: AdminAnnouncementItem) => {
  editorMode.value = 'copy';
  editorAnnouncementId.value = row._id;
  editorVisible.value = true;
};

const handlePreview = async (row: AdminAnnouncementItem) => {
  previewVisible.value = true;
  previewLoading.value = true;
  previewDetail.value = null;
  try {
    const res = isTeamScoped.value
      ? await fetchTeamAnnouncementDetail(row._id, props.scopedGroupId)
      : await fetchAdminAnnouncementDetail(row._id);
    const data = res.data;
    previewDetail.value = {
      _id: data._id,
      title: data.title,
      summary: data.summary,
      contentMd: data.contentMd || '',
      attachments: data.attachments || [],
      level: data.level,
      targetType: data.targetType,
      targetGroupSnapshots: data.targetGroupSnapshots || [],
      targetUserSnapshots: data.targetUserSnapshots || [],
      forcePopup: data.forcePopup,
      confirmMode: data.confirmMode,
      replyMode: data.replyMode,
      replyTargetType: data.replyTargetType || 'all',
      replyTargetUserSnapshots: data.replyTargetUserSnapshots || [],
      responseVisibility: data.responseVisibility,
      deadlineAt: data.deadlineAt || null,
      allowEditAfterSubmit: data.allowEditAfterSubmit,
      isCollectionLocked: data.isCollectionLocked,
      interactiveTables: data.interactiveTables || [],
      publishedAt: data.publishedAt || data.scheduledAt || data.createdAt || null,
      publisher: data.publisher || data.creator,
    };
  } catch {
    previewVisible.value = false;
  } finally {
    previewLoading.value = false;
  }
};

const handlePublishNow = async (row: AdminAnnouncementItem) => {
  try {
    await ClConfirm({
      title: t('确认立即发布'),
      content: t('确定要立即发布公告「{title}」吗？', { title: row.title }),
      confirmButtonText: t('确定'),
      cancelButtonText: t('取消'),
      type: 'warning',
    });
    if (isTeamScoped.value) {
      await publishTeamAnnouncement({ _id: row._id });
    } else {
      await publishAdminAnnouncement({ _id: row._id });
    }
    ElMessage.success(t('公告已发布推送'));
    await Promise.all([loadList(), notificationStore.fetchSummary()]);
  } catch {
    // 取消或拦截器已提示
  }
};

const handleRevoke = async (row: AdminAnnouncementItem) => {
  try {
    await ClConfirm({
      title: t('确认撤回公告'),
      content: t('撤回后目标用户将不再看到该公告及其横幅/强制弹窗，确定撤回「{title}」吗？', {
        title: row.title,
      }),
      confirmButtonText: t('确定'),
      cancelButtonText: t('取消'),
      type: 'warning',
    });
    if (isTeamScoped.value) {
      await revokeTeamAnnouncement(row._id);
    } else {
      await revokeAdminAnnouncement(row._id);
    }
    ElMessage.success(t('公告已撤回'));
    await Promise.all([loadList(), notificationStore.fetchSummary()]);
  } catch {
    // 取消或拦截器已提示
  }
};

const handleDelete = async (row: AdminAnnouncementItem) => {
  try {
    await ClConfirm({
      title: t('确认删除公告'),
      content: t('删除后无法恢复，确定删除公告「{title}」吗？', { title: row.title }),
      confirmButtonText: t('确定'),
      cancelButtonText: t('取消'),
      type: 'warning',
    });
    if (isTeamScoped.value) {
      await deleteTeamAnnouncement(row._id);
    } else {
      await deleteAdminAnnouncement(row._id);
    }
    ElMessage.success(t('公告已删除'));
    await Promise.all([loadList(), notificationStore.fetchSummary()]);
  } catch {
    // 取消或拦截器已提示
  }
};

const handleEditorSaved = () => {
  editorVisible.value = false;
  void Promise.all([loadList(), notificationStore.fetchSummary()]);
};

watch(
  () => props.scopedGroupId,
  (nextId, prevId) => {
    if (nextId && nextId !== prevId) {
      pagination.pageNum = 1;
      void Promise.all([loadGroups(), loadList()]);
    }
  }
);

onMounted(() => {
  void Promise.all([loadGroups(), loadList()]);
});
</script>

<style lang="scss" scoped>
.admin-announcement {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;

  .page-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    flex-wrap: wrap;

    .page-title-row {
      display: flex;
      align-items: center;
      gap: 6px;
    }

    .page-title {
      margin: 0;
      font-size: 18px;
      font-weight: 600;
      color: var(--text-primary);
    }

    .page-tip-icon {
      color: var(--text-tertiary);
      cursor: help;
      transition: color 0.15s;

      &:hover {
        color: var(--el-color-primary);
      }
    }
  }

  .filter-bar {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;

    .filter-select {
      width: 140px;
    }

    .filter-keyword {
      width: 240px;
    }
  }

  .history-table {
    width: 100%;

    .title-cell {
      display: flex;
      flex-direction: column;
      gap: 4px;

      .title-line {
        display: flex;
        align-items: center;
        gap: 6px;

        .title-text {
          font-weight: 500;
          color: var(--text-primary);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }

      .summary-line {
        font-size: 12px;
        color: var(--text-secondary);
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .strategy-tags {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 2px;

        .attachment-tag-inner {
          display: inline-flex;
          align-items: center;
          gap: 3px;
        }
      }
    }

    .group-tags {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
    }

    .status-cell,
    .stats-cell,
    .time-cell {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 3px;
      font-size: 12px;
    }

    .sub-time,
    .operator-name,
    .confirmed-stat {
      font-size: 11.5px;
      color: var(--text-secondary);
    }

    .issue-stat {
      font-size: 11.5px;
      color: var(--el-color-danger);
      font-weight: 500;
    }

    .action-links {
      display: flex;
      align-items: center;
      justify-content: center;
      flex-wrap: wrap;
      gap: 2px 6px;
    }
  }

  .pagination-wrap {
    display: flex;
    justify-content: flex-end;
    padding-top: 4px;
  }
}

.preview-dialog-body {
  max-height: 68vh;
  overflow-y: auto;
  padding-right: 4px;
}
</style>

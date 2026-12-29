<template>
  <el-drawer
    :model-value="modelValue"
    :title="t('公告确认与表格回填汇总')"
    size="86%"
    direction="rtl"
    append-to-body
    destroy-on-close
    class="announcement-summary-drawer"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div v-loading="loading" class="summary-container">
      <template v-if="summary">
        <!-- 顶部标题与操作条 -->
        <div class="summary-top-bar">
          <div class="top-left">
            <h3 class="ann-title">{{ summary.announcement.title }}</h3>
            <div class="ann-tags">
              <el-tag
                size="small"
                :type="summary.announcement.confirmMode === 'required' ? 'danger' : summary.announcement.confirmMode === 'optional' ? 'warning' : 'info'"
                effect="light"
              >
                {{
                  summary.announcement.confirmMode === 'required'
                    ? t('必须强制确认')
                    : summary.announcement.confirmMode === 'optional'
                      ? t('可选确认')
                      : t('无需确认')
                }}
              </el-tag>
              <el-tag
                size="small"
                :type="summary.announcement.responseVisibility === 'all_recipients' ? 'success' : 'info'"
                effect="plain"
              >
                {{
                  summary.announcement.responseVisibility === 'all_recipients'
                    ? t('接收人互相可见')
                    : t('仅管理员与本人可见')
                }}
              </el-tag>
              <el-tag
                v-if="summary.announcement.replyTargetType === 'users' && (summary.announcement.replyTargetUserSnapshots || []).length > 0"
                size="small"
                type="warning"
                effect="plain"
              >
                {{ t('指定 {count} 人答复', { count: summary.announcement.replyTargetUserSnapshots!.length }) }}
              </el-tag>
              <el-tag
                v-if="summary.announcement.isCollectionLocked"
                size="small"
                type="warning"
                effect="dark"
              >
                {{ t('已结束收集（只读）') }}
              </el-tag>
              <span v-if="summary.announcement.deadlineAt" class="deadline-text">
                {{ t('截止时间：{time}', { time: formatDateTime(summary.announcement.deadlineAt) }) }}
              </span>
            </div>
          </div>

          <div class="top-actions">
            <el-button
              v-if="canManage"
              size="small"
              :type="summary.announcement.isCollectionLocked ? 'success' : 'warning'"
              plain
              :loading="togglingLock"
              @click="handleToggleLock"
            >
              <Lock v-if="!summary.announcement.isCollectionLocked" :size="13" class="mr-1" />
              <Unlock v-else :size="13" class="mr-1" />
              <span>{{ summary.announcement.isCollectionLocked ? t('恢复收集') : t('结束收集') }}</span>
            </el-button>
            <el-button size="small" :loading="loading" @click="loadSummary">
              <RefreshCw :size="13" class="mr-1" />
              <span>{{ t('刷新') }}</span>
            </el-button>
            <el-button
              size="small"
              type="primary"
              :loading="exporting"
              @click="handleExportExcel"
            >
              <Download :size="13" class="mr-1" />
              <span>{{ t('导出汇总 Excel') }}</span>
            </el-button>
          </div>
        </div>

        <!-- KPI 统计卡片 -->
        <div class="kpi-grid">
          <div class="kpi-card" @click="jumpToMemberFilter('all')">
            <span class="kpi-label">{{ t('应触达成员') }}</span>
            <span class="kpi-value">{{ summary.stats.targetUserCount }}</span>
          </div>
          <div
            v-if="summary.announcement.replyTargetType === 'users'"
            class="kpi-card"
            @click="jumpToMemberFilter('unconfirmed')"
          >
            <span class="kpi-label">{{ t('指定答复人') }}</span>
            <span class="kpi-value primary">{{ summary.stats.replyTargetCount ?? 0 }}</span>
          </div>
          <div class="kpi-card" @click="jumpToMemberFilter('all')">
            <span class="kpi-label">{{ t('已读人数') }}</span>
            <span class="kpi-value primary">{{ summary.stats.readCount }}</span>
          </div>
          <div class="kpi-card" @click="jumpToMemberFilter('confirmed')">
            <span class="kpi-label">{{ t('已完成确认') }}</span>
            <div class="kpi-val-line">
              <span class="kpi-value success">{{ summary.stats.confirmedCount }}</span>
              <span class="kpi-rate">{{ confirmRateText }}</span>
            </div>
          </div>
          <div class="kpi-card clickable" @click="jumpToMemberFilter('unconfirmed')">
            <span class="kpi-label">{{ t('未确认人数') }}</span>
            <span class="kpi-value danger">{{ summary.stats.unconfirmedCount }}</span>
          </div>
          <div class="kpi-card clickable" @click="jumpToIssueView">
            <span class="kpi-label">{{ t('有问题 / 需沟通') }}</span>
            <span class="kpi-value warning">{{ summary.stats.issueUserCount }}</span>
          </div>
          <div v-if="summary.tables.length > 0" class="kpi-card" @click="activeTab = 'tables'">
            <span class="kpi-label">{{ t('表格核对反馈数') }}</span>
            <span class="kpi-value primary">{{ summary.stats.totalTableResponses }}</span>
          </div>
        </div>

        <!-- 双维度汇总 Tabs -->
        <el-tabs v-model="activeTab" class="summary-tabs">
          <!-- Tab 1: 按表格条目汇总 -->
          <el-tab-pane v-if="summary.tables.length > 0" name="tables">
            <template #label>
              <span class="tab-label">
                <Table2 :size="14" />
                <span>{{ t('表格核对汇总') }}</span>
                <span class="tab-count">{{ summary.tables.length }}</span>
              </span>
            </template>

            <div class="tab-toolbar">
              <el-select
                v-if="summary.tables.length > 1"
                v-model="selectedTableId"
                size="small"
                class="table-selector"
              >
                <el-option
                  v-for="tbl in summary.tables"
                  :key="tbl.tableId"
                  :label="`${tbl.title} (${tbl.respondedRowCount}/${tbl.totalRowCount})`"
                  :value="tbl.tableId"
                />
              </el-select>

              <el-input
                v-model="tableKeyword"
                size="small"
                clearable
                :placeholder="t('搜索条目内容、反馈人或回复')"
                class="search-input"
              >
                <template #prefix>
                  <Search :size="13" />
                </template>
              </el-input>

              <el-radio-group v-model="tableRowFilter" size="small">
                <el-radio-button value="all">{{ t('全部条目') }}</el-radio-button>
                <el-radio-button value="issue">{{ t('仅看有问题') }}</el-radio-button>
                <el-radio-button value="empty">{{ t('仅看无人确认') }}</el-radio-button>
                <el-radio-button value="responded">{{ t('已有反馈') }}</el-radio-button>
              </el-radio-group>

              <div v-if="activeTable" class="table-stat-summary">
                <el-tooltip
                  v-if="activeTable.responderTargetType === 'users' && (activeTable.responderUserSnapshots || []).length > 0"
                  :content="(activeTable.responderUserSnapshots || []).map(u => u.userName).join('、')"
                  placement="top"
                >
                  <el-tag size="small" type="warning" effect="plain" class="mr-2">
                    {{ t('本表指定 {count} 人答复', { count: activeTable.responderUserSnapshots!.length }) }}
                  </el-tag>
                </el-tooltip>
                <span>
                  {{ t('有效行 {total} · 已覆盖 {done} · 有问题 {issue}', {
                    total: activeTable.totalRowCount,
                    done: activeTable.respondedRowCount,
                    issue: activeTable.issueRowCount,
                  }) }}
                </span>
              </div>
            </div>

            <el-table
              v-if="activeTable"
              :data="filteredTableRows"
              border
              stripe
              size="small"
              class="summary-data-table"
              :empty-text="t('暂无符合条件的数据行')"
            >
              <el-table-column type="index" :label="t('行')" width="48" align="center" />

              <el-table-column
                v-for="col in activeTableDisplayColumns"
                :key="col.colId"
                :label="col.label"
                :min-width="col.width || 130"
              >
                <template #default="{ row }">
                  <div class="cell-text" :class="{ 'is-archived': row.isArchived }">
                    {{ row.cells?.[col.colId] || '-' }}
                  </div>
                </template>
              </el-table-column>

              <el-table-column
                v-if="activeTableHasAssignees"
                :label="t('指定答复人')"
                min-width="155"
              >
                <template #default="{ row }">
                  <div v-if="(row.assigneeUserIds || []).length === 0" class="empty-muted">
                    {{ activeTable.responderTargetType === 'users' ? t('本表指定成员') : t('不限') }}
                  </div>
                  <div v-else class="summary-assignee-cell">
                    <div class="assignee-tags">
                      <el-tag
                        v-for="u in getSummaryRowAssignees(row)"
                        :key="u.userId"
                        size="small"
                        :type="hasAssigneeResponded(row, u.userId) ? 'success' : 'danger'"
                        effect="plain"
                      >
                        {{ u.userName }}
                      </el-tag>
                    </div>
                    <span
                      v-if="getPendingAssigneeNames(row).length > 0"
                      class="pending-assignee-hint"
                    >
                      {{ t('待答复：{names}', { names: getPendingAssigneeNames(row).join('、') }) }}
                    </span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('核对进度')" width="128" align="center">
                <template #default="{ row }">
                  <div class="row-progress-tags">
                    <el-tag v-if="row.isArchived" size="small" type="info" effect="plain">
                      {{ t('已归档') }}
                    </el-tag>
                    <el-tag
                      v-if="row.confirmedCount > 0"
                      size="small"
                      type="success"
                      effect="light"
                    >
                      {{ t('{n} 确认', { n: row.confirmedCount }) }}
                    </el-tag>
                    <el-tag
                      v-if="row.issueCount > 0"
                      size="small"
                      type="danger"
                      effect="light"
                    >
                      {{ t('{n} 有问题', { n: row.issueCount }) }}
                    </el-tag>
                    <span v-if="row.responseCount === 0" class="empty-muted">{{ t('无人确认') }}</span>
                  </div>
                </template>
              </el-table-column>

              <el-table-column :label="t('成员回填与回复明细')" min-width="340">
                <template #default="{ row }">
                  <div v-if="row.responses.length === 0" class="empty-muted">
                    {{ t('暂无人员确认') }}
                  </div>
                  <div v-else class="summary-resp-list">
                    <div
                      v-for="resp in row.responses"
                      :key="resp._id"
                      class="summary-resp-card"
                      :class="{ 'is-issue': resp.status === 'issue' }"
                    >
                      <div class="resp-head">
                        <el-tag
                          size="small"
                          :type="resp.status === 'issue' ? 'danger' : 'success'"
                          effect="light"
                          class="mini-tag"
                        >
                          {{ resp.status === 'issue' ? t('有问题') : t('已确认') }}
                        </el-tag>
                        <span class="resp-name">{{ resp.userName }}</span>
                        <span v-if="resp.groupNames.length > 0" class="resp-group">
                          {{ resp.groupNames.slice(0, 2).join('、') }}
                        </span>
                        <span class="resp-time">{{ formatShortTime(resp.updatedAt) }}</span>
                      </div>

                      <div
                        v-if="activeTableFillableColumns.length > 0 && hasFilledValues(resp, activeTableFillableColumns)"
                        class="resp-fields"
                      >
                        <span
                          v-for="col in activeTableFillableColumns"
                          :key="col.colId"
                          v-show="isValueFilled(resp.fieldValues?.[col.colId])"
                          class="kv-tag"
                        >
                          <span class="k">{{ col.label }}：</span>
                          <span class="v">{{ formatFieldVal(resp.fieldValues?.[col.colId], col) }}</span>
                        </span>
                      </div>

                      <div v-if="resp.replyText" class="resp-reply">
                        {{ resp.replyText }}
                      </div>
                    </div>
                  </div>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>

          <!-- Tab 2: 按人员进度与未确认名单 -->
          <el-tab-pane name="members">
            <template #label>
              <span class="tab-label">
                <Users :size="14" />
                <span>{{ t('人员进度与未确认名单') }}</span>
                <span class="tab-count">{{ summary.members.length }}</span>
              </span>
            </template>

            <div class="tab-toolbar">
              <el-input
                v-model="memberKeyword"
                size="small"
                clearable
                :placeholder="t('搜索用户名、团队或答复内容')"
                class="search-input"
              >
                <template #prefix>
                  <Search :size="13" />
                </template>
              </el-input>

              <el-radio-group v-model="memberFilter" size="small">
                <el-radio-button value="all">{{ t('全部') }}</el-radio-button>
                <el-radio-button value="unconfirmed">
                  {{ t('未确认 ({n})', { n: summary.stats.unconfirmedCount }) }}
                </el-radio-button>
                <el-radio-button value="read_unconfirmed">{{ t('已读未确认') }}</el-radio-button>
                <el-radio-button value="confirmed">{{ t('已确认') }}</el-radio-button>
                <el-radio-button value="issue">{{ t('有问题') }}</el-radio-button>
              </el-radio-group>

              <el-button
                size="small"
                type="warning"
                plain
                :disabled="unconfirmedMemberNames.length === 0"
                class="copy-unconfirmed-btn"
                @click="handleCopyUnconfirmedNames"
              >
                <Copy :size="13" class="mr-1" />
                <span>{{ t('一键复制未确认名单 ({n})', { n: unconfirmedMemberNames.length }) }}</span>
              </el-button>
            </div>

            <el-table
              :data="filteredMembers"
              border
              stripe
              size="small"
              class="summary-data-table"
              :empty-text="t('暂无符合条件的成员记录')"
            >
              <el-table-column type="index" :label="t('序号')" width="54" align="center" />
              <el-table-column :label="t('用户名')" prop="userName" width="140" show-overflow-tooltip />
              <el-table-column :label="t('所属团队')" min-width="150">
                <template #default="{ row }">
                  <span>{{ row.groupNames.length > 0 ? row.groupNames.join('、') : '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('答复要求')" width="110" align="center">
                <template #default="{ row }">
                  <el-tag
                    :type="row.isReplyTarget ? 'primary' : 'info'"
                    size="small"
                    effect="plain"
                  >
                    {{ row.isReplyTarget ? t('需答复确认') : t('仅阅览') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('阅读状态')" width="96" align="center">
                <template #default="{ row }">
                  <el-tag :type="row.isRead ? 'info' : 'warning'" size="small" effect="plain">
                    {{ row.isRead ? t('已读') : t('未读') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column :label="t('公告确认状态')" width="150" align="center">
                <template #default="{ row }">
                  <el-tag v-if="!row.isReplyTarget" type="info" size="small" effect="plain">
                    {{ t('仅阅览') }}
                  </el-tag>
                  <el-tag
                    v-else-if="row.isConfirmed"
                    :type="row.confirmStatus === 'issue' ? 'danger' : row.confirmStatus === 'not_applicable' ? 'info' : 'success'"
                    size="small"
                    effect="light"
                  >
                    {{ getConfirmStatusText(row.confirmStatus) }}
                  </el-tag>
                  <el-tag v-else type="danger" size="small" effect="plain">
                    {{ t('未确认') }}
                  </el-tag>
                </template>
              </el-table-column>
              <el-table-column v-if="summary.tables.length > 0" :label="t('表格核对')" width="120" align="center">
                <template #default="{ row }">
                  <div class="table-count-cell">
                    <span>{{ t('{n} 条', { n: row.tableRespondedCount }) }}</span>
                    <el-tag v-if="row.tableIssueCount > 0" size="small" type="danger" effect="plain">
                      {{ t('{n} 问题', { n: row.tableIssueCount }) }}
                    </el-tag>
                  </div>
                </template>
              </el-table-column>
              <el-table-column :label="t('公告答复')" min-width="220">
                <template #default="{ row }">
                  <span class="reply-cell-text">{{ row.replyText || '-' }}</span>
                </template>
              </el-table-column>
              <el-table-column :label="t('确认时间')" width="152" align="center">
                <template #default="{ row }">
                  <span>{{ row.confirmedAt ? formatDateTime(row.confirmedAt) : '-' }}</span>
                </template>
              </el-table-column>
            </el-table>
          </el-tab-pane>
        </el-tabs>
      </template>
    </div>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  Copy,
  Download,
  Lock,
  RefreshCw,
  Search,
  Table2,
  Unlock,
  Users,
} from 'lucide-vue-next';
import {
  exportAnnouncementSummaryExcel,
  fetchAdminAnnouncementSummaryApi,
  fetchTeamAnnouncementSummaryApi,
  setAdminAnnouncementLockApi,
  setTeamAnnouncementLockApi,
} from '@/api/announcement';
import type {
  AnnouncementConfirmStatus,
  AnnouncementSummaryResponse,
  InteractiveTableColumn,
  TableFieldValue,
  TableRowResponseItem,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  modelValue: boolean;
  announcementId: string;
  scopedGroupId?: string;
  canManage?: boolean;
}>(), {
  modelValue: false,
  announcementId: '',
  scopedGroupId: '',
  canManage: true,
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  updated: [];
}>();

const { t } = useI18n();

const isTeamScoped = computed(() => Boolean(props.scopedGroupId));
const loading = ref(false);
const exporting = ref(false);
const togglingLock = ref(false);
const summary = ref<AnnouncementSummaryResponse | null>(null);

const activeTab = ref<'tables' | 'members'>('members');
const selectedTableId = ref('');
const tableKeyword = ref('');
const tableRowFilter = ref<'all' | 'issue' | 'empty' | 'responded'>('all');

const memberKeyword = ref('');
const memberFilter = ref<'all' | 'unconfirmed' | 'read_unconfirmed' | 'confirmed' | 'issue'>('all');

const confirmRateText = computed(() => {
  const stats = summary.value?.stats;
  const denominator = stats?.replyTargetCount ?? stats?.targetUserCount ?? 0;
  if (!stats || denominator === 0) return '0%';
  return `${Math.round((stats.confirmedCount / denominator) * 100)}%`;
});

const activeTable = computed(() => {
  const list = summary.value?.tables || [];
  if (list.length === 0) return null;
  return list.find(item => item.tableId === selectedTableId.value) || list[0];
});

const activeTableDisplayColumns = computed(() =>
  (activeTable.value?.columns || []).filter(col => col.role === 'display')
);

const activeTableFillableColumns = computed(() =>
  (activeTable.value?.columns || []).filter(col => col.role === 'fillable')
);

const activeTableHasAssignees = computed(() => {
  const tbl = activeTable.value;
  if (!tbl) return false;
  return (
    tbl.responderTargetType === 'users' ||
    tbl.rows.some(r => (r.assigneeUserIds || []).length > 0)
  );
});

const getSummaryRowAssignees = (row: {
  assigneeUserIds?: string[];
  assigneeUserSnapshots?: Array<{ userId: string; userName: string }>;
}) => {
  if (row.assigneeUserSnapshots && row.assigneeUserSnapshots.length > 0) {
    return row.assigneeUserSnapshots;
  }
  return (row.assigneeUserIds || []).map(uid => ({ userId: uid, userName: uid }));
};

const hasAssigneeResponded = (
  row: { responses: TableRowResponseItem[] },
  userId: string
) => {
  return row.responses.some(r => r.userId === userId);
};

const getPendingAssigneeNames = (row: {
  assigneeUserIds?: string[];
  assigneeUserSnapshots?: Array<{ userId: string; userName: string }>;
  responses: TableRowResponseItem[];
}) => {
  const respondedIds = new Set(row.responses.map(r => r.userId));
  return getSummaryRowAssignees(row)
    .filter(u => !respondedIds.has(u.userId))
    .map(u => u.userName);
};

const filteredTableRows = computed(() => {
  const tbl = activeTable.value;
  if (!tbl) return [];
  const kw = tableKeyword.value.trim().toLowerCase();
  return tbl.rows.filter(row => {
    if (tableRowFilter.value === 'issue' && row.issueCount === 0) return false;
    if (tableRowFilter.value === 'empty' && row.responseCount > 0) return false;
    if (tableRowFilter.value === 'responded' && row.responseCount === 0) return false;
    if (!kw) return true;
    const cellHit = Object.values(row.cells || {}).some(v =>
      String(v || '').toLowerCase().includes(kw)
    );
    if (cellHit) return true;
    return row.responses.some(
      r =>
        r.userName.toLowerCase().includes(kw) ||
        (r.replyText || '').toLowerCase().includes(kw)
    );
  });
});

const unconfirmedMemberNames = computed(() =>
  (summary.value?.members || [])
    .filter(m => m.isReplyTarget && !m.isConfirmed)
    .map(m => m.userName)
);

const filteredMembers = computed(() => {
  const list = summary.value?.members || [];
  const kw = memberKeyword.value.trim().toLowerCase();
  return list.filter(m => {
    if (memberFilter.value === 'unconfirmed' && (!m.isReplyTarget || m.isConfirmed)) return false;
    if (memberFilter.value === 'read_unconfirmed' && (!m.isReplyTarget || !m.isRead || m.isConfirmed)) return false;
    if (memberFilter.value === 'confirmed' && !m.isConfirmed) return false;
    if (
      memberFilter.value === 'issue' &&
      m.confirmStatus !== 'issue' &&
      m.tableIssueCount === 0
    ) {
      return false;
    }
    if (!kw) return true;
    return (
      m.userName.toLowerCase().includes(kw) ||
      m.groupNames.some(g => g.toLowerCase().includes(kw)) ||
      (m.replyText || '').toLowerCase().includes(kw)
    );
  });
});

const loadSummary = async () => {
  if (!props.announcementId) return;
  loading.value = true;
  try {
    const res = isTeamScoped.value
      ? await fetchTeamAnnouncementSummaryApi(props.announcementId, props.scopedGroupId)
      : await fetchAdminAnnouncementSummaryApi(props.announcementId);
    summary.value = res.data;
    const tables = res.data?.tables || [];
    if (tables.length > 0) {
      if (!tables.some(item => item.tableId === selectedTableId.value)) {
        selectedTableId.value = tables[0].tableId;
      }
      activeTab.value = 'tables';
    } else {
      selectedTableId.value = '';
      activeTab.value = 'members';
    }
  } catch {
    // 交由全局拦截器提示
  } finally {
    loading.value = false;
  }
};

watch(
  () => [props.modelValue, props.announcementId] as const,
  ([visible, id]) => {
    if (visible && id) {
      tableKeyword.value = '';
      tableRowFilter.value = 'all';
      memberKeyword.value = '';
      memberFilter.value = 'all';
      void loadSummary();
    }
  }
);

const jumpToMemberFilter = (filter: 'all' | 'unconfirmed' | 'confirmed' | 'issue') => {
  activeTab.value = 'members';
  memberFilter.value = filter;
};

const jumpToIssueView = () => {
  if ((summary.value?.tables || []).length > 0) {
    activeTab.value = 'tables';
    tableRowFilter.value = 'issue';
  } else {
    activeTab.value = 'members';
    memberFilter.value = 'issue';
  }
};

const handleToggleLock = async () => {
  if (!summary.value || togglingLock.value) return;
  const nextLocked = !summary.value.announcement.isCollectionLocked;
  togglingLock.value = true;
  try {
    if (isTeamScoped.value) {
      await setTeamAnnouncementLockApi(summary.value.announcement._id, nextLocked);
    } else {
      await setAdminAnnouncementLockApi(summary.value.announcement._id, nextLocked);
    }
    summary.value.announcement.isCollectionLocked = nextLocked;
    ElMessage.success(nextLocked ? t('已结束收集并锁定') : t('已恢复收集'));
    emit('updated');
  } catch {
    // 拦截器提示
  } finally {
    togglingLock.value = false;
  }
};

const handleExportExcel = async () => {
  if (!summary.value || exporting.value) return;
  exporting.value = true;
  try {
    await exportAnnouncementSummaryExcel({
      scope: isTeamScoped.value ? 'team' : 'admin',
      announcementId: summary.value.announcement._id,
      groupId: isTeamScoped.value ? props.scopedGroupId : undefined,
      fallbackFileName: `${summary.value.announcement.title}_汇总统计.xlsx`,
    });
    ElMessage.success(t('汇总 Excel 导出已开始'));
  } catch {
    // 拦截器提示
  } finally {
    exporting.value = false;
  }
};

const handleCopyUnconfirmedNames = async () => {
  if (unconfirmedMemberNames.value.length === 0) return;
  const text = unconfirmedMemberNames.value.map(name => `@${name}`).join(' ');
  try {
    await navigator.clipboard.writeText(text);
    ElMessage.success(
      t('已复制 {n} 位未确认成员名单，可直接粘贴催办', {
        n: unconfirmedMemberNames.value.length,
      })
    );
  } catch {
    ElMessage.warning(t('复制失败，请检查剪贴板权限'));
  }
};

const formatDateTime = (value?: string | null) => {
  if (!value) return '-';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatShortTime = (value?: string | null) => {
  if (!value) return '';
  return dayjs(value).format('MM-DD HH:mm');
};

const getConfirmStatusText = (status?: AnnouncementConfirmStatus) => {
  if (status === 'issue') return t('有问题 / 需沟通');
  if (status === 'not_applicable') return t('已知晓（无涉及）');
  return t('已确认');
};

const isValueFilled = (val: TableFieldValue | undefined) => {
  return val !== undefined && val !== null && val !== '' && !(Array.isArray(val) && val.length === 0);
};

const hasFilledValues = (resp: TableRowResponseItem, cols: InteractiveTableColumn[]) => {
  return cols.some(col => isValueFilled(resp.fieldValues?.[col.colId]));
};

const formatFieldVal = (val: TableFieldValue | undefined, col: InteractiveTableColumn) => {
  if (val === undefined || val === null || val === '') return '-';
  if (col.fieldType === 'boolean') return val ? t('是') : t('否');
  if (Array.isArray(val)) return val.join('、');
  return String(val);
};
</script>

<style lang="scss" scoped>
.summary-container {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-height: 360px;
}

.summary-top-bar {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  .top-left {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-width: 0;
    flex: 1;

    .ann-title {
      margin: 0;
      font-size: 17px;
      font-weight: 600;
      color: var(--text-primary);
      word-break: break-word;
    }

    .ann-tags {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;

      .deadline-text {
        font-size: 12px;
        color: var(--el-color-warning-dark-2, var(--el-color-warning));
      }
    }
  }

  .top-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(135px, 1fr));
  gap: 10px;

  .kpi-card {
    padding: 10px 14px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-lighter);
    display: flex;
    flex-direction: column;
    gap: 4px;
    cursor: pointer;
    transition: border-color 0.15s;

    &:hover {
      border-color: var(--el-color-primary-light-5);
    }

    .kpi-label {
      font-size: 12px;
      color: var(--text-secondary);
    }

    .kpi-val-line {
      display: flex;
      align-items: baseline;
      gap: 6px;
    }

    .kpi-value {
      font-size: 22px;
      font-weight: 700;
      color: var(--text-primary);
      font-variant-numeric: tabular-nums;

      &.primary {
        color: var(--el-color-primary);
      }
      &.success {
        color: var(--el-color-success);
      }
      &.danger {
        color: var(--el-color-danger);
      }
      &.warning {
        color: var(--el-color-warning);
      }
    }

    .kpi-rate {
      font-size: 12px;
      color: var(--text-secondary);
    }
  }
}

.summary-tabs {
  .tab-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;

    .tab-count {
      font-size: 11px;
      padding: 0 6px;
      border-radius: 8px;
      background: var(--el-fill-color);
      color: var(--text-secondary);
    }
  }
}

.tab-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;

  .table-selector {
    width: 220px;
  }

  .search-input {
    width: 220px;
  }

  .table-stat-summary {
    margin-left: auto;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .copy-unconfirmed-btn {
    margin-left: auto;
  }
}

.summary-data-table {
  width: 100%;

  .cell-text {
    font-size: 12.5px;
    line-height: 1.5;
    word-break: break-word;

    &.is-archived {
      color: var(--text-tertiary);
      text-decoration: line-through;
    }
  }

  .row-progress-tags {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
  }

  .empty-muted {
    font-size: 12px;
    color: var(--text-tertiary);
  }

  .summary-assignee-cell {
    display: flex;
    flex-direction: column;
    gap: 4px;

    .assignee-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .pending-assignee-hint {
      font-size: 11px;
      color: var(--el-color-danger);
      line-height: 1.4;
    }
  }

  .summary-resp-list {
    display: flex;
    flex-direction: column;
    gap: 6px;

    .summary-resp-card {
      padding: 6px 8px;
      border-radius: 5px;
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-fill-color-lighter);
      display: flex;
      flex-direction: column;
      gap: 4px;

      &.is-issue {
        border-color: var(--el-color-danger-light-5);
        background: var(--el-color-danger-light-9);
      }

      .resp-head {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 12px;

        .mini-tag {
          height: 18px;
          padding: 0 5px;
          font-size: 11px;
        }

        .resp-name {
          font-weight: 600;
          color: var(--text-primary);
        }

        .resp-group {
          font-size: 11.5px;
          color: var(--text-secondary);
        }

        .resp-time {
          margin-left: auto;
          font-size: 11px;
          color: var(--text-tertiary);
        }
      }

      .resp-fields {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;

        .kv-tag {
          font-size: 11.5px;
          padding: 1px 6px;
          border-radius: 4px;
          background: var(--bg-primary);
          border: 1px solid var(--el-border-color-extra-light);

          .k {
            color: var(--text-secondary);
          }

          .v {
            color: var(--text-primary);
            font-weight: 500;
          }
        }
      }

      .resp-reply {
        font-size: 12px;
        line-height: 1.5;
        color: var(--text-primary);
        word-break: break-word;
      }
    }
  }

  .table-count-cell {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    font-size: 12px;
  }

  .reply-cell-text {
    font-size: 12.5px;
    word-break: break-word;
  }
}
</style>

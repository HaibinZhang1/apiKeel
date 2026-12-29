<template>
  <div class="interactive-table-card">
    <div class="table-header">
      <div class="header-title-group">
        <Table2 :size="15" class="title-icon" />
        <span class="table-title">{{ table.title }}</span>
        <el-tag size="small" effect="plain" type="info">
          {{ table.rowResponseMode === 'single_claim' ? t('单人认领') : t('多人协作') }}
        </el-tag>
        <el-tag size="small" effect="light" type="success">
          {{ t('已覆盖 {done}/{total} 行', { done: respondedRowCount, total: activeRowCount }) }}
        </el-tag>
        <el-tag v-if="issueRowCount > 0" size="small" effect="light" type="danger">
          {{ t('{count} 行有问题', { count: issueRowCount }) }}
        </el-tag>
        <el-tooltip
          v-if="table.responderTargetType === 'users' && tableResponderNames.length > 0"
          :content="tableResponderNames.join('、')"
          placement="top"
        >
          <el-tag size="small" effect="light" type="warning">
            {{ t('本表指定 {count} 人答复', { count: tableResponderNames.length }) }}
          </el-tag>
        </el-tooltip>
      </div>
      <div class="header-tools">
        <el-input
          v-model="keyword"
          size="small"
          clearable
          :placeholder="t('搜索条目或反馈人')"
          class="search-input"
        >
          <template #prefix>
            <Search :size="12" />
          </template>
        </el-input>
        <el-select v-model="rowFilter" size="small" class="filter-select">
          <el-option :label="t('全部条目')" value="all" />
          <el-option v-if="hasAnyAssignedRow && !previewMode" :label="t('指派给我')" value="assigned_to_me" />
          <el-option :label="t('我已操作')" value="mine" />
          <el-option :label="t('暂无确认')" value="empty" />
          <el-option :label="t('有问题/需沟通')" value="issue" />
        </el-select>
        <el-tooltip v-if="!previewMode" :content="t('刷新最新协作结果')" placement="top">
          <el-button size="small" :loading="refreshing" @click="emit('refresh')">
            <RefreshCw :size="13" />
          </el-button>
        </el-tooltip>
      </div>
    </div>

    <p v-if="table.description" class="table-desc">{{ table.description }}</p>

    <div v-if="!previewMode && !isInTableResponders" class="readonly-table-hint">
      {{
        tableResponderNames.length > 0
          ? t('本表已指定 {names} 进行确认与回填，你当前为仅阅览人员', { names: tableResponderNames.slice(0, 5).join('、') + (tableResponderNames.length > 5 ? ` 等 ${tableResponderNames.length} 人` : '') })
          : t('本表仅指定特定成员进行确认与回填，你当前为仅阅览人员')
      }}
    </div>

    <el-table
      :data="filteredRows"
      border
      size="small"
      class="collab-table"
      :empty-text="t('暂无匹配的表格条目')"
    >
      <el-table-column type="index" :label="t('序号')" width="52" align="center" />

      <!-- 管理员只读数据列 -->
      <el-table-column
        v-for="col in displayColumns"
        :key="col.colId"
        :label="col.label"
        :min-width="col.width || 130"
      >
        <template #default="{ row }">
          <div class="display-cell" :class="{ 'is-archived': row.isArchived }">
            <span>{{ row.cells?.[col.colId] || '-' }}</span>
          </div>
        </template>
      </el-table-column>

      <!-- 行级指定答复人列（任一行指定了答复人时自动显示） -->
      <el-table-column
        v-if="hasAnyAssignedRow"
        :label="t('指定答复人')"
        min-width="138"
      >
        <template #default="{ row }">
          <div v-if="(row.assigneeUserIds || []).length === 0" class="no-response-text">
            {{ t('不限') }}
          </div>
          <div v-else class="assignee-tag-list">
            <el-tag
              v-for="u in getRowAssigneesDisplay(row)"
              :key="u.userId"
              size="small"
              :type="u.userId === currentUserId ? 'primary' : 'info'"
              :effect="u.userId === currentUserId ? 'light' : 'plain'"
            >
              {{ u.userName }}{{ u.userId === currentUserId ? ` (${t('我')})` : '' }}
            </el-tag>
          </div>
        </template>
      </el-table-column>

      <!-- 单人认领模式下把自定义回填列直接展示在表格列中 -->
      <template v-if="table.rowResponseMode === 'single_claim'">
        <el-table-column
          v-for="col in fillableColumns"
          :key="col.colId"
          :label="col.label"
          :min-width="col.width || 120"
        >
          <template #header>
            <span>{{ col.label }}</span>
            <span v-if="col.required" class="required-star">*</span>
          </template>
          <template #default="{ row }">
            <span class="claim-field-val">
              {{ formatSingleClaimFieldValue(row.rowId, col) }}
            </span>
          </template>
        </el-table-column>
      </template>

      <!-- 协同确认与回复结果汇总列（透明互见核心） -->
      <el-table-column
        :label="table.rowResponseMode === 'single_claim' ? t('认领确认与回复') : t('确认与回填结果（互见）')"
        :min-width="table.rowResponseMode === 'single_claim' ? 220 : 280"
      >
        <template #default="{ row }">
          <div class="responses-cell">
            <div v-if="row.isArchived" class="archived-badge-row">
              <el-tag size="small" type="info" effect="plain">{{ t('该行已归档') }}</el-tag>
            </div>
            <div v-if="getRowResponses(row.rowId).length === 0" class="no-response-text">
              {{ t('暂无人员确认') }}
            </div>
            <template v-else>
              <div class="response-item-list">
                <div
                  v-for="resp in getVisibleRowResponses(row.rowId)"
                  :key="resp._id || `${resp.userId}-${resp.rowId}`"
                  class="response-chip-card"
                  :class="{
                    'is-issue': resp.status === 'issue',
                    'is-mine': resp.isMe,
                  }"
                >
                  <div class="resp-top-line">
                    <el-tag
                      size="small"
                      :type="resp.status === 'issue' ? 'danger' : 'success'"
                      effect="light"
                      class="status-mini-tag"
                    >
                      {{ resp.status === 'issue' ? t('有问题') : t('已确认') }}
                    </el-tag>
                    <span class="resp-user-name">
                      {{ resp.userName }}
                      <em v-if="resp.isMe" class="me-pill">{{ t('我') }}</em>
                    </span>
                    <span v-if="isResponseStale(row, resp)" class="stale-pill" :title="t('管理员在该反馈后修改了条目内容，建议复核')">
                      {{ t('内容已更新') }}
                    </span>
                    <span class="resp-time">{{ formatShortTime(resp.updatedAt) }}</span>
                  </div>

                  <!-- 多人模式下把该用户的自定义回填列值以结构化标签紧凑呈现 -->
                  <div
                    v-if="table.rowResponseMode !== 'single_claim' && fillableColumns.length > 0 && hasAnyFieldValue(resp)"
                    class="resp-fields-row"
                  >
                    <span
                      v-for="col in getFilledColumnsForResp(resp)"
                      :key="col.colId"
                      class="field-kv-chip"
                    >
                      <span class="kv-k">{{ col.label }}：</span>
                      <span class="kv-v">{{ formatFieldValue(resp.fieldValues?.[col.colId], col) }}</span>
                    </span>
                  </div>

                  <div v-if="resp.replyText" class="resp-reply-text">
                    {{ resp.replyText }}
                  </div>
                </div>
              </div>

              <button
                v-if="getRowResponses(row.rowId).length > 3"
                type="button"
                class="toggle-expand-btn"
                @click="toggleRowExpand(row.rowId)"
              >
                {{
                  expandedRowIds.has(row.rowId)
                    ? t('收起')
                    : t('展开全部 {count} 条反馈', { count: getRowResponses(row.rowId).length })
                }}
              </button>
            </template>
          </div>
        </template>
      </el-table-column>

      <!-- 我的操作列 -->
      <el-table-column
        v-if="!previewMode"
        :label="t('我的操作')"
        width="152"
        align="center"
        fixed="right"
      >
        <template #default="{ row }">
          <div v-if="row.isArchived" class="locked-action-text">{{ t('已归档') }}</div>
          <div v-else-if="!isInTableResponders" class="locked-action-text">{{ t('仅阅览') }}</div>
          <div v-else-if="!isRowAssignedToMeOrOpen(row)" class="locked-action-text">{{ t('仅指定人可答') }}</div>
          <div v-else-if="!canSubmit" class="locked-action-text">
            {{ getMyResponse(row.rowId) ? t('已提交') : t('已结束') }}
          </div>
          <div v-else-if="isClaimedByOther(row.rowId)" class="locked-action-text">
            {{ t('已由 {name} 认领', { name: getRowResponses(row.rowId)[0]?.userName || '' }) }}
          </div>
          <div v-else class="row-op-btns">
            <template v-if="!getMyResponse(row.rowId)">
              <el-button
                link
                type="success"
                size="small"
                @click="openRespondDialog(row, 'confirmed')"
              >
                {{ t('确认') }}
              </el-button>
              <el-button
                link
                type="danger"
                size="small"
                @click="openRespondDialog(row, 'issue')"
              >
                {{ t('有问题') }}
              </el-button>
            </template>
            <template v-else>
              <el-button
                v-if="allowEditAfterSubmit"
                link
                type="primary"
                size="small"
                @click="openRespondDialog(row, getMyResponse(row.rowId)!.status)"
              >
                {{ t('修改') }}
              </el-button>
              <el-button
                v-if="allowEditAfterSubmit"
                link
                type="danger"
                size="small"
                :loading="revokingRowId === row.rowId"
                @click="handleRevokeRow(row)"
              >
                {{ t('撤销') }}
              </el-button>
              <span v-else class="locked-action-text">{{ t('已提交') }}</span>
            </template>
          </div>
        </template>
      </el-table-column>
    </el-table>

    <!-- 行级确认 / 自定义回填列 / 回复弹窗 -->
    <el-dialog
      v-model="dialogVisible"
      :title="dialogTitle"
      width="580px"
      append-to-body
      destroy-on-close
      :close-on-click-modal="false"
    >
      <div v-if="activeRow" class="respond-dialog-body">
        <div class="row-context-box">
          <div
            v-for="col in displayColumns"
            :key="col.colId"
            class="context-kv"
          >
            <span class="ctx-k">{{ col.label }}：</span>
            <span class="ctx-v">{{ activeRow.cells?.[col.colId] || '-' }}</span>
          </div>
        </div>

        <el-form label-position="top" class="respond-form">
          <el-form-item :label="t('确认状态')" required>
            <el-radio-group v-model="respondForm.status">
              <el-radio-button value="confirmed">
                <span class="radio-opt-inner">
                  <CheckCircle2 :size="14" class="ok-icon" />
                  <span>{{ t('已确认') }}</span>
                </span>
              </el-radio-button>
              <el-radio-button value="issue">
                <span class="radio-opt-inner">
                  <AlertCircle :size="14" class="issue-icon" />
                  <span>{{ t('有问题 / 需沟通') }}</span>
                </span>
              </el-radio-button>
            </el-radio-group>
          </el-form-item>

          <!-- 动态渲染管理员自定义的回填列 -->
          <template v-for="col in fillableColumns" :key="col.colId">
            <el-form-item
              :label="col.label"
              :required="Boolean(col.required) && respondForm.status === 'confirmed'"
            >
              <el-input
                v-if="!col.fieldType || col.fieldType === 'text'"
                v-model="respondForm.fieldValues[col.colId] as string"
                maxlength="300"
                :placeholder="col.placeholder || t('请输入{label}', { label: col.label })"
              />
              <el-input
                v-else-if="col.fieldType === 'textarea'"
                v-model="respondForm.fieldValues[col.colId] as string"
                type="textarea"
                :rows="2"
                maxlength="1000"
                show-word-limit
                :placeholder="col.placeholder || t('请输入{label}', { label: col.label })"
              />
              <el-select
                v-else-if="col.fieldType === 'select'"
                v-model="respondForm.fieldValues[col.colId] as string"
                clearable
                filterable
                :placeholder="col.placeholder || t('请选择{label}', { label: col.label })"
                class="full-width"
              >
                <el-option
                  v-for="opt in col.options || []"
                  :key="opt"
                  :label="opt"
                  :value="opt"
                />
              </el-select>
              <el-select
                v-else-if="col.fieldType === 'multiSelect'"
                v-model="respondForm.fieldValues[col.colId] as string[]"
                multiple
                clearable
                filterable
                :placeholder="col.placeholder || t('请选择{label}', { label: col.label })"
                class="full-width"
              >
                <el-option
                  v-for="opt in col.options || []"
                  :key="opt"
                  :label="opt"
                  :value="opt"
                />
              </el-select>
              <el-date-picker
                v-else-if="col.fieldType === 'date'"
                v-model="respondForm.fieldValues[col.colId] as string"
                type="date"
                value-format="YYYY-MM-DD"
                clearable
                :placeholder="col.placeholder || t('请选择日期')"
                class="full-width"
              />
              <el-input-number
                v-else-if="col.fieldType === 'number'"
                v-model="respondForm.fieldValues[col.colId] as number"
                controls-position="right"
                class="full-width"
              />
              <div v-else-if="col.fieldType === 'boolean'" class="bool-field-wrap">
                <el-switch
                  v-model="respondForm.fieldValues[col.colId] as boolean"
                  :active-text="t('是')"
                  :inactive-text="t('否')"
                />
              </div>
            </el-form-item>
          </template>

          <el-form-item
            :label="t('回复一句话 / 补充说明')"
            :required="respondForm.status === 'issue' && table.requireReplyOnIssue"
          >
            <el-input
              v-model="respondForm.replyText"
              type="textarea"
              :rows="3"
              maxlength="1000"
              show-word-limit
              :placeholder="
                respondForm.status === 'issue'
                  ? t('请说明发现的问题、阻塞项或需要沟通的细节...')
                  : t('可选，补充你的确认说明、排期或备注...')
              "
            />
          </el-form-item>
        </el-form>
      </div>

      <template #footer>
        <div class="dialog-footer">
          <el-button @click="dialogVisible = false">{{ t('取消') }}</el-button>
          <el-button type="primary" :loading="submitting" @click="handleSubmitRowResponse">
            {{ t('提交反馈') }}
          </el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Search,
  Table2,
} from 'lucide-vue-next';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import { useNotificationStore } from '@/store/notification/notificationStore';
import { useRuntime } from '@/store/runtime/runtimeStore';
import type {
  AnnouncementInteractiveTable,
  InteractiveTableColumn,
  InteractiveTableRow,
  TableFieldValue,
  TableRowResponseItem,
  TableRowResponseStatus,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  announcementId?: string;
  table: AnnouncementInteractiveTable;
  responses?: TableRowResponseItem[];
  canSubmit?: boolean;
  allowEditAfterSubmit?: boolean;
  previewMode?: boolean;
  refreshing?: boolean;
}>(), {
  announcementId: '',
  responses: () => [],
  canSubmit: false,
  allowEditAfterSubmit: true,
  previewMode: false,
  refreshing: false,
});

const emit = defineEmits<{
  responded: [];
  refresh: [];
}>();

const { t } = useI18n();
const notificationStore = useNotificationStore();
const runtimeStore = useRuntime();
const currentUserId = computed(() => runtimeStore.userInfo.id || '');

const keyword = ref('');
const rowFilter = ref<'all' | 'assigned_to_me' | 'mine' | 'empty' | 'issue'>('all');
const expandedRowIds = ref<Set<string>>(new Set());

const tableResponderNames = computed(() =>
  (props.table.responderUserSnapshots || []).map(u => u.userName).filter(Boolean)
);

const isInTableResponders = computed(() => {
  if (props.previewMode) return true;
  if (props.table.responderTargetType !== 'users') return true;
  return (props.table.responderUserIds || []).includes(currentUserId.value);
});

const hasAnyAssignedRow = computed(() =>
  (props.table.rows || []).some(r => (r.assigneeUserIds || []).length > 0)
);

const isRowAssignedToMeOrOpen = (row: InteractiveTableRow) => {
  const assignees = row.assigneeUserIds || [];
  if (assignees.length === 0) return true;
  return assignees.includes(currentUserId.value);
};

const getRowAssigneesDisplay = (row: InteractiveTableRow) => {
  const snapshots = row.assigneeUserSnapshots || [];
  if (snapshots.length > 0) return snapshots;
  return (row.assigneeUserIds || []).map(uid => ({ userId: uid, userName: uid }));
};

const dialogVisible = ref(false);
const activeRow = ref<InteractiveTableRow | null>(null);
const submitting = ref(false);
const revokingRowId = ref('');

const respondForm = reactive<{
  status: TableRowResponseStatus;
  replyText: string;
  fieldValues: Record<string, TableFieldValue | undefined>;
  expectedVersion?: number;
}>({
  status: 'confirmed',
  replyText: '',
  fieldValues: {},
  expectedVersion: undefined,
});

const displayColumns = computed(() =>
  (props.table.columns || []).filter(col => col.role === 'display')
);

const fillableColumns = computed(() =>
  (props.table.columns || []).filter(col => col.role === 'fillable')
);

const responsesByRowMap = computed(() => {
  const map = new Map<string, TableRowResponseItem[]>();
  for (const item of props.responses || []) {
    if (item.tableId !== props.table.tableId) continue;
    const list = map.get(item.rowId) || [];
    list.push(item);
    map.set(item.rowId, list);
  }
  // 排序：有问题优先 -> 本人优先 -> 最新时间优先
  for (const list of map.values()) {
    list.sort((a, b) => {
      if (a.status !== b.status) return a.status === 'issue' ? -1 : 1;
      if (Boolean(a.isMe) !== Boolean(b.isMe)) return a.isMe ? -1 : 1;
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tb - ta;
    });
  }
  return map;
});

const getRowResponses = (rowId: string): TableRowResponseItem[] => {
  return responsesByRowMap.value.get(rowId) || [];
};

const getVisibleRowResponses = (rowId: string): TableRowResponseItem[] => {
  const list = getRowResponses(rowId);
  if (expandedRowIds.value.has(rowId) || list.length <= 3) {
    return list;
  }
  return list.slice(0, 3);
};

const toggleRowExpand = (rowId: string) => {
  const next = new Set(expandedRowIds.value);
  if (next.has(rowId)) {
    next.delete(rowId);
  } else {
    next.add(rowId);
  }
  expandedRowIds.value = next;
};

const getMyResponse = (rowId: string): TableRowResponseItem | undefined => {
  return getRowResponses(rowId).find(item => item.isMe);
};

const isClaimedByOther = (rowId: string): boolean => {
  if (props.table.rowResponseMode !== 'single_claim') return false;
  const list = getRowResponses(rowId);
  return list.length > 0 && !list[0].isMe;
};

const activeRowCount = computed(() =>
  (props.table.rows || []).filter(r => !r.isArchived).length
);

const respondedRowCount = computed(() =>
  (props.table.rows || []).filter(r => !r.isArchived && getRowResponses(r.rowId).length > 0).length
);

const issueRowCount = computed(() =>
  (props.table.rows || []).filter(r =>
    getRowResponses(r.rowId).some(resp => resp.status === 'issue')
  ).length
);

const filteredRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return (props.table.rows || []).filter(row => {
    const resps = getRowResponses(row.rowId);
    if (
      rowFilter.value === 'assigned_to_me' &&
      !(row.assigneeUserIds || []).includes(currentUserId.value)
    ) {
      return false;
    }
    if (rowFilter.value === 'mine' && !resps.some(r => r.isMe)) return false;
    if (rowFilter.value === 'empty' && resps.length > 0) return false;
    if (rowFilter.value === 'issue' && !resps.some(r => r.status === 'issue')) return false;

    if (!kw) return true;
    const cellHit = Object.values(row.cells || {}).some(val =>
      String(val || '').toLowerCase().includes(kw)
    );
    if (cellHit) return true;
    const assigneeHit = (row.assigneeUserSnapshots || []).some(u =>
      u.userName.toLowerCase().includes(kw)
    );
    if (assigneeHit) return true;
    return resps.some(r =>
      r.userName.toLowerCase().includes(kw) ||
      (r.replyText || '').toLowerCase().includes(kw)
    );
  });
});

const dialogTitle = computed(() => {
  if (!activeRow.value) return t('数据行核对反馈');
  return getMyResponse(activeRow.value.rowId)
    ? t('修改我的行核对反馈')
    : t('提交行核对反馈');
});

const formatShortTime = (value?: string | null) => {
  if (!value) return '';
  return dayjs(value).format('MM-DD HH:mm');
};

const isResponseStale = (row: InteractiveTableRow, resp: TableRowResponseItem) => {
  if (!row.updatedAt || !resp.updatedAt) return false;
  return new Date(row.updatedAt).getTime() > new Date(resp.updatedAt).getTime();
};

const formatFieldValue = (
  val: TableFieldValue | undefined,
  col: InteractiveTableColumn
): string => {
  if (val === undefined || val === null || val === '') return '-';
  if (col.fieldType === 'boolean') return val ? t('是') : t('否');
  if (Array.isArray(val)) return val.length > 0 ? val.join('、') : '-';
  return String(val);
};

const formatSingleClaimFieldValue = (rowId: string, col: InteractiveTableColumn): string => {
  const first = getRowResponses(rowId)[0];
  if (!first) return '-';
  return formatFieldValue(first.fieldValues?.[col.colId], col);
};

const getFilledColumnsForResp = (resp: TableRowResponseItem) => {
  return fillableColumns.value.filter(col => {
    const v = resp.fieldValues?.[col.colId];
    return v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && v.length === 0);
  });
};

const hasAnyFieldValue = (resp: TableRowResponseItem) => {
  return getFilledColumnsForResp(resp).length > 0;
};

const openRespondDialog = (row: InteractiveTableRow, defaultStatus: TableRowResponseStatus) => {
  activeRow.value = row;
  const mine = getMyResponse(row.rowId);
  respondForm.status = mine ? mine.status : defaultStatus;
  respondForm.replyText = mine?.replyText || '';
  respondForm.expectedVersion = mine?.version;

  const nextValues: Record<string, TableFieldValue | undefined> = {};
  for (const col of fillableColumns.value) {
    const existingVal = mine?.fieldValues?.[col.colId];
    if (existingVal !== undefined) {
      nextValues[col.colId] = Array.isArray(existingVal) ? [...existingVal] : existingVal;
    } else if (col.fieldType === 'multiSelect') {
      nextValues[col.colId] = [];
    } else if (col.fieldType === 'boolean') {
      nextValues[col.colId] = false;
    } else if (col.fieldType === 'number') {
      nextValues[col.colId] = undefined;
    } else {
      nextValues[col.colId] = '';
    }
  }
  respondForm.fieldValues = nextValues;
  dialogVisible.value = true;
};

const handleSubmitRowResponse = async () => {
  if (!props.announcementId || !activeRow.value || submitting.value) return;

  if (
    respondForm.status === 'issue' &&
    props.table.requireReplyOnIssue &&
    !respondForm.replyText.trim()
  ) {
    ElMessage.warning(t('标记为「有问题 / 需沟通」时，请填写原因说明'));
    return;
  }

  const cleanedFields: Record<string, TableFieldValue> = {};
  for (const col of fillableColumns.value) {
    const val = respondForm.fieldValues[col.colId];
    const mustFill = Boolean(col.required) && respondForm.status === 'confirmed';
    if (col.fieldType === 'boolean') {
      cleanedFields[col.colId] = Boolean(val);
    } else if (col.fieldType === 'multiSelect') {
      const arr = Array.isArray(val) ? val.filter(Boolean) : [];
      if (mustFill && arr.length === 0) {
        ElMessage.warning(t('请填写必填项「{label}」', { label: col.label }));
        return;
      }
      if (arr.length > 0) cleanedFields[col.colId] = arr;
    } else if (col.fieldType === 'number') {
      if (val === undefined || val === null || val === '') {
        if (mustFill) {
          ElMessage.warning(t('请填写必填项「{label}」', { label: col.label }));
          return;
        }
      } else {
        cleanedFields[col.colId] = Number(val);
      }
    } else {
      const str = String(val ?? '').trim();
      if (mustFill && !str) {
        ElMessage.warning(t('请填写必填项「{label}」', { label: col.label }));
        return;
      }
      if (str) cleanedFields[col.colId] = str;
    }
  }

  submitting.value = true;
  try {
    await notificationStore.respondTableRow({
      announcementId: props.announcementId,
      tableId: props.table.tableId,
      rowId: activeRow.value.rowId,
      status: respondForm.status,
      replyText: respondForm.replyText.trim(),
      fieldValues: cleanedFields,
      expectedVersion: respondForm.expectedVersion,
    });
    ElMessage.success(t('已提交行核对反馈'));
    dialogVisible.value = false;
    emit('responded');
  } catch {
    // 交由全局拦截器提示
  } finally {
    submitting.value = false;
  }
};

const handleRevokeRow = async (row: InteractiveTableRow) => {
  if (!props.announcementId || revokingRowId.value) return;
  try {
    await ClConfirm({
      title: t('确认撤销反馈'),
      content: t('确定要撤销你对该条数据的确认与回填记录吗？'),
      confirmButtonText: t('确定'),
      cancelButtonText: t('取消'),
      type: 'warning',
    });
  } catch {
    return;
  }
  revokingRowId.value = row.rowId;
  try {
    await notificationStore.revokeTableRow({
      announcementId: props.announcementId,
      tableId: props.table.tableId,
      rowId: row.rowId,
    });
    ElMessage.success(t('已撤销该行反馈'));
    emit('responded');
  } catch {
    // 拦截器提示
  } finally {
    revokingRowId.value = '';
  }
};
</script>

<style lang="scss" scoped>
.interactive-table-card {
  margin: 14px 0;
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  display: flex;
  flex-direction: column;
  gap: 10px;

  .table-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .header-title-group {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;

      .title-icon {
        color: var(--el-color-primary);
      }

      .table-title {
        font-size: 14px;
        font-weight: 600;
        color: var(--text-primary);
      }
    }

    .header-tools {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;

      .search-input {
        width: 170px;
      }

      .filter-select {
        width: 126px;
      }
    }
  }

  .table-desc {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  .readonly-table-hint {
    padding: 6px 10px;
    border-radius: 5px;
    background: var(--el-fill-color-light);
    color: var(--text-secondary);
    font-size: 12px;
  }

  .assignee-tag-list {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .required-star {
    color: var(--el-color-danger);
    margin-left: 2px;
  }

  .display-cell {
    font-size: 12.5px;
    line-height: 1.5;
    word-break: break-word;

    &.is-archived {
      color: var(--text-tertiary);
      text-decoration: line-through;
    }
  }

  .claim-field-val {
    font-size: 12.5px;
    color: var(--text-primary);
    word-break: break-word;
  }

  .responses-cell {
    display: flex;
    flex-direction: column;
    gap: 6px;

    .no-response-text {
      font-size: 12px;
      color: var(--text-tertiary);
    }

    .response-item-list {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .response-chip-card {
      padding: 6px 8px;
      border-radius: 5px;
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-fill-color-lighter);
      display: flex;
      flex-direction: column;
      gap: 4px;

      &.is-mine {
        border-color: var(--el-color-primary-light-5);
        background: var(--el-color-primary-light-9);
      }

      &.is-issue {
        border-color: var(--el-color-danger-light-5);
        background: var(--el-color-danger-light-9);
      }

      .resp-top-line {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
        font-size: 12px;

        .status-mini-tag {
          height: 18px;
          padding: 0 5px;
          font-size: 11px;
        }

        .resp-user-name {
          font-weight: 600;
          color: var(--text-primary);

          .me-pill {
            font-style: normal;
            font-size: 10.5px;
            font-weight: 500;
            margin-left: 3px;
            padding: 0 4px;
            border-radius: 3px;
            background: var(--el-color-primary);
            color: #fff;
          }
        }

        .stale-pill {
          font-size: 10.5px;
          padding: 0 5px;
          border-radius: 3px;
          background: var(--el-color-warning-light-8);
          color: var(--el-color-warning-dark-2, var(--el-color-warning));
        }

        .resp-time {
          margin-left: auto;
          font-size: 11px;
          color: var(--text-tertiary);
        }
      }

      .resp-fields-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px 8px;

        .field-kv-chip {
          font-size: 11.5px;
          padding: 1px 6px;
          border-radius: 4px;
          background: var(--bg-primary);
          border: 1px solid var(--el-border-color-extra-light);

          .kv-k {
            color: var(--text-secondary);
          }

          .kv-v {
            color: var(--text-primary);
            font-weight: 500;
          }
        }
      }

      .resp-reply-text {
        font-size: 12px;
        line-height: 1.5;
        color: var(--text-primary);
        word-break: break-word;
      }
    }

    .toggle-expand-btn {
      align-self: flex-start;
      border: none;
      background: transparent;
      color: var(--el-color-primary);
      font-size: 12px;
      cursor: pointer;
      padding: 0;

      &:hover {
        text-decoration: underline;
      }
    }
  }

  .locked-action-text {
    font-size: 12px;
    color: var(--text-tertiary);
  }

  .row-op-btns {
    display: flex;
    align-items: center;
    justify-content: center;
    flex-wrap: wrap;
    gap: 4px;
  }
}

.respond-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 14px;

  .row-context-box {
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--el-fill-color-light);
    border: 1px solid var(--el-border-color-lighter);
    display: flex;
    flex-direction: column;
    gap: 5px;
    font-size: 12.5px;

    .context-kv {
      display: flex;
      gap: 4px;
      line-height: 1.5;

      .ctx-k {
        color: var(--text-secondary);
        flex-shrink: 0;
      }

      .ctx-v {
        color: var(--text-primary);
        font-weight: 500;
        word-break: break-word;
      }
    }
  }

  .respond-form {
    .full-width {
      width: 100%;
    }

    .radio-opt-inner {
      display: inline-flex;
      align-items: center;
      gap: 4px;

      .ok-icon {
        color: var(--el-color-success);
      }

      .issue-icon {
        color: var(--el-color-danger);
      }
    }

    .bool-field-wrap {
      padding: 2px 0;
    }
  }
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>

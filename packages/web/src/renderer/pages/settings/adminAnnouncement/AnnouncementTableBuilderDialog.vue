<template>
  <el-dialog
    :model-value="modelValue"
    :title="isEditing ? t('编辑可回填协作表格') : t('新建可回填协作表格')"
    width="1040px"
    top="4vh"
    :close-on-click-modal="false"
    append-to-body
    destroy-on-close
    class="table-builder-dialog"
    @update:model-value="emit('update:modelValue', $event)"
  >
    <div class="builder-container">
      <!-- 基础配置 -->
      <div class="section-card">
        <div class="section-header">
          <div class="header-left">
            <span class="section-title">{{ t('基础设置') }}</span>
            <el-tooltip
              :content="t('管理员预填只读数据列，接收人可针对各行标记「已确认 / 有问题」、填写自定义回填列并回复一句话')"
              placement="top"
            >
              <CircleAlert :size="13" class="tip-icon" />
            </el-tooltip>
          </div>
        </div>
        <div class="base-grid">
          <div class="field-item">
            <label class="field-label required">{{ t('表格名称') }}</label>
            <el-input
              v-model="draft.title"
              maxlength="100"
              show-word-limit
              :placeholder="t('例如：本周发版接口变更核对表')"
            />
          </div>
          <div class="field-item">
            <label class="field-label">{{ t('协作模式') }}</label>
            <el-radio-group v-model="draft.rowResponseMode">
              <el-radio value="multi_user">{{ t('多人可对同一行分别确认（互不覆盖）') }}</el-radio>
              <el-radio value="single_claim">{{ t('每行仅限单人认领回填') }}</el-radio>
            </el-radio-group>
          </div>
          <div class="field-item full-span">
            <label class="field-label">{{ t('填写说明') }}</label>
            <el-input
              v-model="draft.description"
              maxlength="300"
              :placeholder="t('可选，向接收人说明如何筛选与回填本表格')"
            />
          </div>
          <div class="field-item full-span inline-switch-row">
            <el-switch v-model="draft.requireReplyOnIssue" />
            <span class="switch-text">{{ t('用户标记「有问题 / 需沟通」时强制要求填写原因说明') }}</span>
          </div>

          <!-- 本表指定答复人配置 -->
          <div class="field-item full-span responder-config-box">
            <div class="responder-top-row">
              <label class="field-label label-with-tip">
                <span>{{ t('本表答复人') }}</span>
                <el-tooltip
                  :content="t('指定后仅所选成员可操作本表，其余推送对象仅阅览；答复人须在公告推送范围内，亦可在下方逐行单独指定')"
                  placement="top"
                >
                  <CircleAlert :size="13" class="tip-icon" />
                </el-tooltip>
              </label>
              <el-radio-group
                v-model="draft.responderTargetType"
                size="small"
                @change="handleTableResponderTypeChange"
              >
                <el-radio-button value="all">{{ t('跟随公告范围') }}</el-radio-button>
                <el-radio-button value="users">{{ t('指定本表答复人') }}</el-radio-button>
              </el-radio-group>
            </div>

            <div v-if="draft.responderTargetType === 'users'" class="responder-select-row">
              <el-select
                v-model="draft.responderUserIds"
                multiple
                filterable
                :remote="!isAnnouncementPoolFixed"
                :filter-method="isAnnouncementPoolFixed ? handleFilterFixedTableResponders : undefined"
                reserve-keyword
                collapse-tags
                collapse-tags-tooltip
                :max-collapse-tags="6"
                :remote-method="!isAnnouncementPoolFixed ? handleRemoteSearchUsers : undefined"
                :loading="loadingCandidates"
                :disabled="isAnnouncementPoolFixed && announcementFixedUserIds.length === 0"
                :placeholder="tableResponderPlaceholder"
                class="full-width"
                @visible-change="handleTableResponderDropdownVisible"
                @change="pruneRowAssigneesOutsideTableScope"
              >
                <el-option
                  v-for="user in tableResponderSelectOptions"
                  :key="user.userId"
                  :label="user.userName"
                  :value="user.userId"
                >
                  <div class="user-opt-row">
                    <span class="user-opt-name">{{ user.userName }}</span>
                    <span class="user-opt-meta">
                      <template v-if="user.groupNames && user.groupNames.length > 0">
                        {{ user.groupNames.slice(0, 2).join('、') }}
                      </template>
                      <template v-if="user.email">
                        {{ user.groupNames && user.groupNames.length > 0 ? ' · ' : '' }}{{ user.email }}
                      </template>
                    </span>
                  </div>
                </el-option>
              </el-select>
              <el-button
                v-if="isAnnouncementPoolFixed && announcementFixedUserIds.length > 0"
                size="small"
                @click="selectAllTableRespondersFromScope"
              >
                {{ t('全选范围人') }}
              </el-button>
              <el-button
                v-if="(draft.responderUserIds || []).length > 0"
                size="small"
                @click="clearTableResponders"
              >
                {{ t('清空') }}
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- 列结构配置 -->
      <div class="section-card">
        <div class="section-header">
          <div class="header-left">
            <span class="section-title">{{ t('列结构设计') }}</span>
            <el-tooltip
              :content="t('只读数据列由管理员在下方预填展示，用户回填列由接收人在确认时填写')"
              placement="top"
            >
              <CircleAlert :size="13" class="tip-icon" />
            </el-tooltip>
            <el-tag size="small" type="info" effect="plain">
              {{ t('只读列 {d} · 回填列 {f}', { d: displayColumns.length, f: fillableColumns.length }) }}
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button size="small" @click="addColumn('display')">
              <Plus :size="13" class="mr-1" />
              <span>{{ t('添加只读数据列') }}</span>
            </el-button>
            <el-button size="small" type="primary" plain @click="addColumn('fillable')">
              <Plus :size="13" class="mr-1" />
              <span>{{ t('添加用户回填列') }}</span>
            </el-button>
          </div>
        </div>

        <div class="column-list">
          <div
            v-for="(col, idx) in draft.columns"
            :key="col.colId"
            class="column-row"
            :class="{ 'is-fillable': col.role === 'fillable' }"
          >
            <div class="col-index">{{ idx + 1 }}</div>
            <el-tag
              size="small"
              :type="col.role === 'fillable' ? 'primary' : 'info'"
              effect="light"
              class="col-role-tag"
            >
              {{ col.role === 'fillable' ? t('用户回填') : t('只读数据') }}
            </el-tag>

            <el-input
              v-model="col.label"
              size="small"
              maxlength="60"
              :placeholder="t('列标题')"
              class="col-label-input"
            />

            <template v-if="col.role === 'fillable'">
              <el-select
                v-model="col.fieldType"
                size="small"
                :disabled="isColumnLocked(col.colId)"
                class="col-type-select"
                @change="handleFieldTypeChange(col)"
              >
                <el-option :label="t('单行文本')" value="text" />
                <el-option :label="t('多行文本')" value="textarea" />
                <el-option :label="t('单选下拉')" value="select" />
                <el-option :label="t('多选标签')" value="multiSelect" />
                <el-option :label="t('日期')" value="date" />
                <el-option :label="t('数字')" value="number" />
                <el-option :label="t('是/否开关')" value="boolean" />
              </el-select>

              <el-checkbox v-model="col.required" size="small" class="col-required-check">
                {{ t('必填') }}
              </el-checkbox>

              <el-input
                v-if="col.fieldType === 'select' || col.fieldType === 'multiSelect'"
                :model-value="formatOptionsText(col.options)"
                size="small"
                :placeholder="t('选项，用英文逗号或顿号分隔，如：低,中,高')"
                class="col-options-input"
                @update:model-value="updateColumnOptions(col, $event)"
              />
              <el-input
                v-else
                v-model="col.placeholder"
                size="small"
                maxlength="120"
                :placeholder="t('填写提示（可选）')"
                class="col-options-input"
              />
            </template>
            <div v-else class="col-spacer"></div>

            <div class="col-actions">
              <el-tooltip v-if="isColumnLocked(col.colId)" :content="t('该列已有用户回填数据，禁止改类型或删除')" placement="top">
                <Lock :size="13" class="lock-icon" />
              </el-tooltip>
              <el-button
                link
                size="small"
                :disabled="idx === 0"
                @click="moveColumn(idx, -1)"
              >
                <ArrowUp :size="13" />
              </el-button>
              <el-button
                link
                size="small"
                :disabled="idx === draft.columns.length - 1"
                @click="moveColumn(idx, 1)"
              >
                <ArrowDown :size="13" />
              </el-button>
              <el-button
                link
                type="danger"
                size="small"
                :disabled="isColumnLocked(col.colId)"
                @click="removeColumn(idx)"
              >
                <Trash2 :size="13" />
              </el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- 基底数据行编辑 -->
      <div class="section-card">
        <div class="section-header">
          <div class="header-left">
            <span class="section-title">{{ t('预填数据行') }}</span>
            <el-tag size="small" type="success" effect="plain">
              {{ t('共 {count} 行', { count: draft.rows.length }) }}
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button size="small" @click="pastePanelVisible = !pastePanelVisible">
              <ClipboardPaste :size="13" class="mr-1" />
              <span>{{ t('从 Excel / 飞书粘贴导入') }}</span>
            </el-button>
            <el-button
              v-if="hasMarkdownTableInSource"
              size="small"
              @click="importFromMarkdownSource"
            >
              <FileSpreadsheet :size="13" class="mr-1" />
              <span>{{ t('从正文 Markdown 表格导入') }}</span>
            </el-button>
            <el-button size="small" type="primary" plain @click="addRow">
              <Plus :size="13" class="mr-1" />
              <span>{{ t('添加一行') }}</span>
            </el-button>
          </div>
        </div>

        <!-- 粘贴导入面板 -->
        <div v-if="pastePanelVisible" class="paste-panel">
          <div class="paste-panel-top">
            <div class="paste-options">
              <el-checkbox v-model="pasteFirstRowAsHeader" size="small">
                {{ t('首行作为只读列标题') }}
              </el-checkbox>
              <el-checkbox v-model="pasteReplaceExisting" size="small">
                {{ t('替换现有只读行') }}
              </el-checkbox>
              <el-tooltip
                :content="t('从 Excel、WPS 或飞书复制多行多列粘贴到下方（Tab 分隔），自动识别并填充只读数据列与行')"
                placement="top"
              >
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </div>
          </div>
          <el-input
            v-model="pasteRawText"
            type="textarea"
            :rows="4"
            :placeholder="t('在此粘贴 Excel 表格内容...')"
          />
          <div class="paste-panel-footer">
            <el-button size="small" @click="pastePanelVisible = false">{{ t('收起') }}</el-button>
            <el-button size="small" type="primary" :disabled="!pasteRawText.trim()" @click="applyPastedTable">
              {{ t('解析并导入') }}
            </el-button>
          </div>
        </div>

        <div v-if="displayColumns.length === 0" class="empty-rows-tip">
          {{ t('请先至少添加 1 列只读数据列') }}
        </div>
        <div v-else class="rows-table-wrap">
          <el-table :data="draft.rows" border size="small" max-height="320" class="builder-rows-table">
            <el-table-column type="index" :label="t('行')" width="48" align="center" />
            <el-table-column
              v-for="col in displayColumns"
              :key="col.colId"
              :label="col.label"
              min-width="150"
            >
              <template #default="{ row }">
                <el-input
                  v-model="row.cells[col.colId]"
                  size="small"
                  :disabled="Boolean(row.isArchived)"
                  :placeholder="t('请输入{label}', { label: col.label })"
                />
              </template>
            </el-table-column>
            <el-table-column :label="t('指定答复人（可选）')" min-width="200">
              <template #default="{ row }">
                <el-select
                  v-model="row.assigneeUserIds"
                  multiple
                  filterable
                  :remote="!isRowPoolFixed"
                  :filter-method="isRowPoolFixed ? handleFilterFixedRowAssignees : undefined"
                  reserve-keyword
                  collapse-tags
                  collapse-tags-tooltip
                  :max-collapse-tags="2"
                  :remote-method="!isRowPoolFixed ? handleRemoteSearchUsers : undefined"
                  :loading="loadingCandidates"
                  size="small"
                  :disabled="Boolean(row.isArchived) || (isRowPoolFixed && rowFixedPoolIds.length === 0)"
                  :placeholder="t('不限（模糊搜索可指定）')"
                  class="full-width"
                  @visible-change="handleRowAssigneeDropdownVisible"
                >
                  <el-option
                    v-for="user in getRowAssigneeOptions(row)"
                    :key="user.userId"
                    :label="user.userName"
                    :value="user.userId"
                  >
                    <div class="user-opt-row">
                      <span class="user-opt-name">{{ user.userName }}</span>
                      <span class="user-opt-meta">
                        <template v-if="user.groupNames && user.groupNames.length > 0">
                          {{ user.groupNames.slice(0, 2).join('、') }}
                        </template>
                        <template v-if="user.email">
                          {{ user.groupNames && user.groupNames.length > 0 ? ' · ' : '' }}{{ user.email }}
                        </template>
                      </span>
                    </div>
                  </el-option>
                </el-select>
              </template>
            </el-table-column>
            <el-table-column :label="t('操作')" width="128" align="center" fixed="right">
              <template #default="{ row, $index }">
                <div class="row-actions">
                  <el-button link size="small" :disabled="$index === 0" @click="moveRow($index, -1)">
                    <ArrowUp :size="13" />
                  </el-button>
                  <el-button link size="small" :disabled="$index === draft.rows.length - 1" @click="moveRow($index, 1)">
                    <ArrowDown :size="13" />
                  </el-button>
                  <el-tooltip
                    v-if="isRowLocked(row.rowId)"
                    :content="row.isArchived ? t('恢复该行') : t('该行已有用户提交记录，可归档隐藏而不丢历史数据')"
                    placement="top"
                  >
                    <el-button link type="warning" size="small" @click="toggleArchiveRow(row)">
                      {{ row.isArchived ? t('恢复') : t('归档') }}
                    </el-button>
                  </el-tooltip>
                  <el-button
                    v-else
                    link
                    type="danger"
                    size="small"
                    @click="removeRow($index)"
                  >
                    <Trash2 :size="13" />
                  </el-button>
                </div>
              </template>
            </el-table-column>
          </el-table>
        </div>
      </div>
    </div>

    <template #footer>
      <div class="builder-footer">
        <div class="footer-btns">
          <el-button @click="emit('update:modelValue', false)">{{ t('取消') }}</el-button>
          <el-button type="primary" @click="handleSave">{{ t('保存表格') }}</el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import {
  ArrowDown,
  ArrowUp,
  CircleAlert,
  ClipboardPaste,
  FileSpreadsheet,
  Lock,
  Plus,
  Trash2,
} from 'lucide-vue-next';
import {
  fetchAdminAnnouncementUsers,
  fetchTeamAnnouncementUsers,
} from '@/api/announcement';
import type {
  AnnouncementCandidateUser,
  AnnouncementInteractiveTable,
  AnnouncementReplyTargetType,
  AnnouncementResponseUsage,
  AnnouncementTargetType,
  InteractiveTableColumn,
  InteractiveTableRow,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  modelValue: boolean;
  initialTable?: AnnouncementInteractiveTable | null;
  responseUsage?: AnnouncementResponseUsage | null;
  sourceMarkdown?: string;
  isTeamScoped?: boolean;
  scopedGroupId?: string;
  targetType?: AnnouncementTargetType;
  targetGroupIds?: string[];
  targetUserIds?: string[];
  replyTargetType?: AnnouncementReplyTargetType;
  replyTargetUserIds?: string[];
  userDirectory?: Record<string, AnnouncementCandidateUser>;
}>(), {
  modelValue: false,
  initialTable: null,
  responseUsage: null,
  sourceMarkdown: '',
  isTeamScoped: false,
  scopedGroupId: '',
  targetType: 'all',
  targetGroupIds: () => [],
  targetUserIds: () => [],
  replyTargetType: 'all',
  replyTargetUserIds: () => [],
  userDirectory: () => ({}),
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  save: [table: AnnouncementInteractiveTable];
}>();

const { t } = useI18n();

const genId = (prefix: string) => {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
};

const createEmptyTable = (): AnnouncementInteractiveTable => {
  const col1 = genId('col');
  const col2 = genId('col');
  const fillCol = genId('col');
  return {
    tableId: genId('tbl'),
    title: '',
    description: '',
    rowResponseMode: 'multi_user',
    requireReplyOnIssue: true,
    responderTargetType: 'all',
    responderUserIds: [],
    responderUserSnapshots: [],
    columns: [
      { colId: col1, label: t('条目名称'), role: 'display', placeholder: '' },
      { colId: col2, label: t('说明内容'), role: 'display', placeholder: '' },
      {
        colId: fillCol,
        label: t('预计完成时间'),
        role: 'fillable',
        fieldType: 'date',
        required: false,
        options: [],
        placeholder: t('请选择日期'),
      },
    ],
    rows: [
      {
        rowId: genId('row'),
        cells: { [col1]: '', [col2]: '' },
        assigneeUserIds: [],
        assigneeUserSnapshots: [],
        isArchived: false,
      },
    ],
  };
};

const draft = reactive<AnnouncementInteractiveTable>(createEmptyTable());
const pastePanelVisible = ref(false);
const pasteRawText = ref('');
const pasteFirstRowAsHeader = ref(true);
const pasteReplaceExisting = ref(true);

const loadingCandidates = ref(false);
const remoteCandidateUsers = ref<AnnouncementCandidateUser[]>([]);
const localUserDirectory = reactive<Record<string, AnnouncementCandidateUser>>({});
const tableResponderKeyword = ref('');
const rowAssigneeKeyword = ref('');
let candidateSearchTimer: ReturnType<typeof setTimeout> | null = null;

const mergeUsersToLocalDirectory = (users: AnnouncementCandidateUser[]) => {
  for (const u of users) {
    if (!u?.userId) continue;
    const prev = localUserDirectory[u.userId];
    localUserDirectory[u.userId] = {
      userId: u.userId,
      userName: u.userName || prev?.userName || u.userId,
      email: u.email || prev?.email || '',
      groupNames: u.groupNames && u.groupNames.length > 0
        ? u.groupNames
        : (prev?.groupNames || []),
    };
  }
};

// 公告级固定候选池（若公告已指定推送人或指定公告答复人，则候选人自动限定在此范围内）
const isAnnouncementPoolFixed = computed(() => {
  return props.replyTargetType === 'users' || props.targetType === 'users';
});

const announcementFixedUserIds = computed<string[]>(() => {
  if (props.replyTargetType === 'users') {
    return props.replyTargetUserIds || [];
  }
  if (props.targetType === 'users') {
    return props.targetUserIds || [];
  }
  return [];
});

// 行级候选池是否固定（表级已指定答复人 或 公告级已固定指定人）
const isRowPoolFixed = computed(() => {
  return draft.responderTargetType === 'users' || isAnnouncementPoolFixed.value;
});

const rowFixedPoolIds = computed<string[]>(() => {
  if (draft.responderTargetType === 'users') {
    return draft.responderUserIds || [];
  }
  return announcementFixedUserIds.value;
});

const resolveUserObj = (uid: string): AnnouncementCandidateUser => {
  return (
    localUserDirectory[uid] ||
    props.userDirectory?.[uid] || {
      userId: uid,
      userName: uid,
      email: '',
      groupNames: [],
    }
  );
};

const matchUserKeyword = (user: AnnouncementCandidateUser, kw: string) => {
  if (!kw) return true;
  const lower = kw.toLowerCase();
  return (
    user.userName.toLowerCase().includes(lower) ||
    (user.email || '').toLowerCase().includes(lower) ||
    (user.groupNames || []).some(g => g.toLowerCase().includes(lower))
  );
};

const tableResponderSelectOptions = computed<AnnouncementCandidateUser[]>(() => {
  const selectedIds = draft.responderUserIds || [];
  if (isAnnouncementPoolFixed.value) {
    const selectedSet = new Set(selectedIds);
    const kw = tableResponderKeyword.value.trim();
    return announcementFixedUserIds.value
      .map(resolveUserObj)
      .filter(u => selectedSet.has(u.userId) || matchUserKeyword(u, kw));
  }
  const map = new Map<string, AnnouncementCandidateUser>();
  for (const uid of selectedIds) {
    map.set(uid, resolveUserObj(uid));
  }
  for (const u of remoteCandidateUsers.value) {
    map.set(u.userId, u);
  }
  return Array.from(map.values());
});

const getRowAssigneeOptions = (row: InteractiveTableRow): AnnouncementCandidateUser[] => {
  const selectedIds = row.assigneeUserIds || [];
  if (isRowPoolFixed.value) {
    const selectedSet = new Set(selectedIds);
    const kw = rowAssigneeKeyword.value.trim();
    return rowFixedPoolIds.value
      .map(resolveUserObj)
      .filter(u => selectedSet.has(u.userId) || matchUserKeyword(u, kw));
  }
  const map = new Map<string, AnnouncementCandidateUser>();
  for (const uid of selectedIds) {
    map.set(uid, resolveUserObj(uid));
  }
  for (const u of remoteCandidateUsers.value) {
    map.set(u.userId, u);
  }
  return Array.from(map.values());
};

const tableResponderPlaceholder = computed(() => {
  if (isAnnouncementPoolFixed.value) {
    return announcementFixedUserIds.value.length === 0
      ? t('请先在公告编辑页选择推送指定人')
      : t('从公告推送/答复范围中模糊搜索并多选本表答复人');
  }
  if (props.isTeamScoped || props.targetType === 'groups') {
    return t('模糊搜索所选团队成员并多选本表答复人');
  }
  return t('输入用户名或邮箱模糊搜索并多选本表答复人');
});

const fetchRemoteCandidates = async (keyword = '') => {
  if (isAnnouncementPoolFixed.value) return;
  loadingCandidates.value = true;
  try {
    if (props.isTeamScoped && props.scopedGroupId) {
      const res = await fetchTeamAnnouncementUsers({
        groupId: props.scopedGroupId,
        keyword: keyword.trim() || undefined,
        limit: 200,
      });
      const list = res.data || [];
      mergeUsersToLocalDirectory(list);
      remoteCandidateUsers.value = list;
      return;
    }
    const groupIds = props.targetType === 'groups' ? props.targetGroupIds : undefined;
    if (props.targetType === 'groups' && (!groupIds || groupIds.length === 0)) {
      remoteCandidateUsers.value = [];
      return;
    }
    const res = await fetchAdminAnnouncementUsers({
      keyword: keyword.trim() || undefined,
      groupIds,
      limit: 200,
    });
    const list = res.data || [];
    mergeUsersToLocalDirectory(list);
    remoteCandidateUsers.value = list;
  } catch {
    // 忽略瞬时异常
  } finally {
    loadingCandidates.value = false;
  }
};

const handleRemoteSearchUsers = (query: string) => {
  if (candidateSearchTimer) clearTimeout(candidateSearchTimer);
  candidateSearchTimer = setTimeout(() => {
    void fetchRemoteCandidates(query);
  }, 220);
};

const handleFilterFixedTableResponders = (query: string) => {
  tableResponderKeyword.value = query || '';
};

const handleFilterFixedRowAssignees = (query: string) => {
  rowAssigneeKeyword.value = query || '';
};

const handleTableResponderDropdownVisible = (visible: boolean) => {
  if (!visible) {
    tableResponderKeyword.value = '';
    return;
  }
  if (!isAnnouncementPoolFixed.value && remoteCandidateUsers.value.length === 0) {
    void fetchRemoteCandidates('');
  }
};

const handleRowAssigneeDropdownVisible = (visible: boolean) => {
  if (!visible) {
    rowAssigneeKeyword.value = '';
    return;
  }
  if (!isRowPoolFixed.value && remoteCandidateUsers.value.length === 0) {
    void fetchRemoteCandidates('');
  }
};

const pruneRowAssigneesOutsideTableScope = () => {
  if (draft.responderTargetType !== 'users') return;
  const allowedSet = new Set(draft.responderUserIds || []);
  let removedCount = 0;
  for (const row of draft.rows) {
    const before = row.assigneeUserIds || [];
    const filtered = before.filter(uid => allowedSet.has(uid));
    if (filtered.length !== before.length) {
      removedCount += before.length - filtered.length;
      row.assigneeUserIds = filtered;
    }
  }
  if (removedCount > 0) {
    ElMessage.info(t('已自动移除行内不在本表指定答复人范围内的成员'));
  }
};

const handleTableResponderTypeChange = () => {
  if (draft.responderTargetType === 'users') {
    if (!isAnnouncementPoolFixed.value && remoteCandidateUsers.value.length === 0) {
      void fetchRemoteCandidates('');
    }
    pruneRowAssigneesOutsideTableScope();
  }
};

const selectAllTableRespondersFromScope = () => {
  draft.responderUserIds = [...announcementFixedUserIds.value];
};

const clearTableResponders = () => {
  draft.responderUserIds = [];
  pruneRowAssigneesOutsideTableScope();
};

const isEditing = computed(() => Boolean(props.initialTable?.tableId));

const displayColumns = computed(() =>
  draft.columns.filter(col => col.role === 'display')
);

const fillableColumns = computed(() =>
  draft.columns.filter(col => col.role === 'fillable')
);

const lockedColSet = computed(() => new Set(props.responseUsage?.colKeys || []));
const lockedRowSet = computed(() => new Set(props.responseUsage?.rowKeys || []));

const isColumnLocked = (colId: string) => {
  return lockedColSet.value.has(`${draft.tableId}:${colId}`);
};

const isRowLocked = (rowId: string) => {
  return lockedRowSet.value.has(`${draft.tableId}:${rowId}`);
};

const hasMarkdownTableInSource = computed(() => {
  const md = props.sourceMarkdown || '';
  return /\|.+\|\s*\n\|\s*:?-{2,}:?\s*\|/.test(md);
});

const hydrateDraft = () => {
  pastePanelVisible.value = false;
  pasteRawText.value = '';
  tableResponderKeyword.value = '';
  rowAssigneeKeyword.value = '';
  mergeUsersToLocalDirectory(Object.values(props.userDirectory || {}));
  const source = props.initialTable
    ? JSON.parse(JSON.stringify(props.initialTable)) as AnnouncementInteractiveTable
    : createEmptyTable();
  mergeUsersToLocalDirectory(
    (source.responderUserSnapshots || []).map(u => ({
      userId: u.userId,
      userName: u.userName,
      email: '',
      groupNames: [],
    }))
  );
  for (const r of source.rows || []) {
    mergeUsersToLocalDirectory(
      (r.assigneeUserSnapshots || []).map(u => ({
        userId: u.userId,
        userName: u.userName,
        email: '',
        groupNames: [],
      }))
    );
  }
  draft.tableId = source.tableId || genId('tbl');
  draft.title = source.title || '';
  draft.description = source.description || '';
  draft.rowResponseMode = source.rowResponseMode || 'multi_user';
  draft.requireReplyOnIssue = source.requireReplyOnIssue !== false;
  draft.responderTargetType = source.responderTargetType === 'users' ? 'users' : 'all';
  draft.responderUserIds = Array.isArray(source.responderUserIds) ? [...source.responderUserIds] : [];
  draft.responderUserSnapshots = Array.isArray(source.responderUserSnapshots)
    ? [...source.responderUserSnapshots]
    : [];
  draft.columns = (source.columns || []).map(col => ({
    ...col,
    options: Array.isArray(col.options) ? [...col.options] : [],
  }));
  draft.rows = (source.rows || []).map(row => ({
    ...row,
    cells: { ...(row.cells || {}) },
    assigneeUserIds: Array.isArray(row.assigneeUserIds) ? [...row.assigneeUserIds] : [],
    assigneeUserSnapshots: Array.isArray(row.assigneeUserSnapshots)
      ? [...row.assigneeUserSnapshots]
      : [],
    isArchived: Boolean(row.isArchived),
  }));
  if (!isAnnouncementPoolFixed.value) {
    void fetchRemoteCandidates('');
  }
};

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      hydrateDraft();
    }
  },
  { immediate: true }
);

const addColumn = (role: 'display' | 'fillable') => {
  if (draft.columns.length >= 25) {
    ElMessage.warning(t('单张表格最多支持 25 列'));
    return;
  }
  const colId = genId('col');
  const nextCol: InteractiveTableColumn = role === 'fillable'
    ? {
      colId,
      label: t('回填列{n}', { n: fillableColumns.value.length + 1 }),
      role: 'fillable',
      fieldType: 'text',
      required: false,
      options: [],
      placeholder: '',
    }
    : {
      colId,
      label: t('数据列{n}', { n: displayColumns.value.length + 1 }),
      role: 'display',
      placeholder: '',
    };
  draft.columns.push(nextCol);
  if (role === 'display') {
    draft.rows.forEach(row => {
      if (!(colId in row.cells)) {
        row.cells[colId] = '';
      }
    });
  }
};

const handleFieldTypeChange = (col: InteractiveTableColumn) => {
  if (
    (col.fieldType === 'select' || col.fieldType === 'multiSelect') &&
    (!col.options || col.options.length === 0)
  ) {
    col.options = [t('选项1'), t('选项2')];
  }
};

const formatOptionsText = (options?: string[]) => {
  return (options || []).join(', ');
};

const updateColumnOptions = (col: InteractiveTableColumn, raw: string) => {
  col.options = raw
    .split(/[,，、\n]/)
    .map(item => item.trim())
    .filter(Boolean);
};

const moveColumn = (index: number, delta: number) => {
  const target = index + delta;
  if (target < 0 || target >= draft.columns.length) return;
  const [item] = draft.columns.splice(index, 1);
  draft.columns.splice(target, 0, item);
};

const removeColumn = (index: number) => {
  const col = draft.columns[index];
  if (!col || isColumnLocked(col.colId)) return;
  if (col.role === 'display' && displayColumns.value.length <= 1) {
    ElMessage.warning(t('至少保留 1 列只读数据列'));
    return;
  }
  draft.columns.splice(index, 1);
  if (col.role === 'display') {
    draft.rows.forEach(row => {
      delete row.cells[col.colId];
    });
  }
};

const addRow = () => {
  if (draft.rows.length >= 500) {
    ElMessage.warning(t('单张表格最多支持 500 行'));
    return;
  }
  const cells: Record<string, string> = {};
  displayColumns.value.forEach(col => {
    cells[col.colId] = '';
  });
  draft.rows.push({
    rowId: genId('row'),
    cells,
    assigneeUserIds: [],
    assigneeUserSnapshots: [],
    isArchived: false,
  });
};

const moveRow = (index: number, delta: number) => {
  const target = index + delta;
  if (target < 0 || target >= draft.rows.length) return;
  const [item] = draft.rows.splice(index, 1);
  draft.rows.splice(target, 0, item);
};

const removeRow = (index: number) => {
  const row = draft.rows[index];
  if (!row || isRowLocked(row.rowId)) return;
  draft.rows.splice(index, 1);
};

const toggleArchiveRow = (row: InteractiveTableRow) => {
  row.isArchived = !row.isArchived;
};

const importMatrix = (headers: string[], dataRows: string[][], replaceExisting: boolean) => {
  const existingFillableCols = draft.columns.filter(c => c.role === 'fillable');
  const existingDisplayCols = draft.columns.filter(c => c.role === 'display');
  const lockedRows = draft.rows.filter(r => isRowLocked(r.rowId));

  let targetDisplayCols: InteractiveTableColumn[] = existingDisplayCols;
  if (headers.length > 0 && (replaceExisting || existingDisplayCols.length === 0)) {
    const hasLockedDisplayCol = existingDisplayCols.some(c => isColumnLocked(c.colId));
    if (!hasLockedDisplayCol) {
      targetDisplayCols = headers.slice(0, Math.max(1, 25 - existingFillableCols.length)).map(label => ({
        colId: genId('col'),
        label: label.slice(0, 60) || t('列'),
        role: 'display',
        placeholder: '',
      }));
      draft.columns = [...targetDisplayCols, ...existingFillableCols];
    }
  } else if (dataRows[0] && dataRows[0].length > targetDisplayCols.length) {
    const needExtra = Math.min(
      dataRows[0].length - targetDisplayCols.length,
      25 - draft.columns.length
    );
    for (let i = 0; i < needExtra; i += 1) {
      const col: InteractiveTableColumn = {
        colId: genId('col'),
        label: t('数据列{n}', { n: targetDisplayCols.length + 1 }),
        role: 'display',
        placeholder: '',
      };
      draft.columns.splice(targetDisplayCols.length, 0, col);
      targetDisplayCols = draft.columns.filter(c => c.role === 'display');
    }
  }

  const importedRows: InteractiveTableRow[] = dataRows
    .slice(0, 500)
    .map(values => {
      const cells: Record<string, string> = {};
      targetDisplayCols.forEach((col, cIdx) => {
        cells[col.colId] = (values[cIdx] ?? '').trim();
      });
      return {
        rowId: genId('row'),
        cells,
        assigneeUserIds: [],
        assigneeUserSnapshots: [],
        isArchived: false,
      };
    });

  if (replaceExisting) {
    draft.rows = [...lockedRows, ...importedRows].slice(0, 500);
  } else {
    draft.rows = [...draft.rows, ...importedRows].slice(0, 500);
  }
};

const applyPastedTable = () => {
  const lines = pasteRawText.value
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter(line => line.trim().length > 0);
  if (lines.length === 0) {
    ElMessage.warning(t('未识别到可导入的表格内容'));
    return;
  }
  const parsed = lines.map(line => line.split('\t').map(cell => cell.trim()));
  const headers = pasteFirstRowAsHeader.value ? parsed[0] : [];
  const dataRows = pasteFirstRowAsHeader.value ? parsed.slice(1) : parsed;
  if (dataRows.length === 0) {
    ElMessage.warning(t('至少需要 1 行数据'));
    return;
  }
  importMatrix(headers, dataRows, pasteReplaceExisting.value);
  pasteRawText.value = '';
  pastePanelVisible.value = false;
  ElMessage.success(t('已成功导入 {count} 行数据', { count: dataRows.length }));
};

const importFromMarkdownSource = () => {
  const lines = (props.sourceMarkdown || '').replace(/\r\n/g, '\n').split('\n');
  let headerIdx = -1;
  for (let i = 0; i < lines.length - 1; i += 1) {
    if (
      lines[i].includes('|') &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) {
    ElMessage.warning(t('正文中未找到有效的 Markdown 表格'));
    return;
  }
  const splitMdRow = (line: string) =>
    line
      .trim()
      .replace(/^\|/, '')
      .replace(/\|$/, '')
      .split('|')
      .map(cell => cell.trim());

  const headers = splitMdRow(lines[headerIdx]);
  const dataRows: string[][] = [];
  for (let i = headerIdx + 2; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || !line.includes('|')) break;
    dataRows.push(splitMdRow(line));
  }
  if (dataRows.length === 0) {
    ElMessage.warning(t('正文中 Markdown 表格暂无数据行'));
    return;
  }
  importMatrix(headers, dataRows, true);
  ElMessage.success(t('已从正文 Markdown 表格导入 {count} 行数据', { count: dataRows.length }));
};

const handleSave = () => {
  const title = draft.title.trim();
  if (!title) {
    ElMessage.warning(t('请输入表格名称'));
    return;
  }
  if (displayColumns.value.length === 0) {
    ElMessage.warning(t('至少需要保留 1 列只读数据列'));
    return;
  }
  for (let i = 0; i < draft.columns.length; i += 1) {
    const col = draft.columns[i];
    if (!col.label.trim()) {
      ElMessage.warning(t('第 {n} 列标题不能为空', { n: i + 1 }));
      return;
    }
    if (
      col.role === 'fillable' &&
      (col.fieldType === 'select' || col.fieldType === 'multiSelect') &&
      (!col.options || col.options.length === 0)
    ) {
      ElMessage.warning(t('下拉列「{label}」至少需要配置 1 个选项', { label: col.label }));
      return;
    }
  }
  const activeRows = draft.rows.filter(r => !r.isArchived);
  if (activeRows.length === 0) {
    ElMessage.warning(t('请至少保留 1 行有效数据'));
    return;
  }

  const responderTargetType = draft.responderTargetType === 'users' ? 'users' : 'all';
  const responderUserIds = responderTargetType === 'users'
    ? Array.from(new Set((draft.responderUserIds || []).filter(Boolean)))
    : [];
  if (responderTargetType === 'users' && responderUserIds.length === 0) {
    ElMessage.warning(t('请至少选择一位本表答复人'));
    return;
  }
  if (responderTargetType === 'users' && isAnnouncementPoolFixed.value) {
    const fixedSet = new Set(announcementFixedUserIds.value);
    const invalid = responderUserIds.filter(uid => !fixedSet.has(uid));
    if (invalid.length > 0) {
      ElMessage.warning(t('本表答复人必须包含在公告推送/答复对象范围内'));
      return;
    }
  }

  const normalized: AnnouncementInteractiveTable = {
    tableId: draft.tableId || genId('tbl'),
    title,
    description: (draft.description || '').trim(),
    rowResponseMode: draft.rowResponseMode,
    requireReplyOnIssue: draft.requireReplyOnIssue,
    responderTargetType,
    responderUserIds,
    responderUserSnapshots: responderUserIds.map(uid => ({
      userId: uid,
      userName: resolveUserObj(uid).userName,
    })),
    columns: draft.columns.map(col => ({
      ...col,
      label: col.label.trim(),
      placeholder: (col.placeholder || '').trim(),
      options: col.role === 'fillable' ? (col.options || []).filter(Boolean) : [],
    })),
    rows: draft.rows.map(row => {
      const cells: Record<string, string> = {};
      displayColumns.value.forEach(col => {
        cells[col.colId] = String(row.cells?.[col.colId] ?? '').trim();
      });
      const assigneeUserIds = Array.from(new Set((row.assigneeUserIds || []).filter(Boolean)));
      return {
        ...row,
        cells,
        assigneeUserIds,
        assigneeUserSnapshots: assigneeUserIds.map(uid => ({
          userId: uid,
          userName: resolveUserObj(uid).userName,
        })),
      };
    }),
  };
  emit('save', normalized);
  emit('update:modelValue', false);
};
</script>

<style lang="scss" scoped>
.builder-container {
  max-height: 70vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding-right: 4px;
}

.section-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 12px 14px;
  background: var(--bg-primary);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;

  .header-left {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .section-title {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary);
  }

  .header-actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;
  }
}

.base-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px 16px;

  .field-item {
    display: flex;
    flex-direction: column;
    gap: 5px;

    &.full-span {
      grid-column: 1 / -1;
    }

    &.inline-switch-row {
      flex-direction: row;
      align-items: center;
      gap: 8px;
    }

    .field-label {
      font-size: 12.5px;
      font-weight: 500;
      color: var(--text-primary);

      &.required::before {
        content: '*';
        color: var(--el-color-danger);
        margin-right: 3px;
      }

      &.label-with-tip {
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
    }

    .switch-text {
      font-size: 12.5px;
      color: var(--text-secondary);
    }

    &.responder-config-box {
      padding: 8px 10px;
      border-radius: 6px;
      background: var(--el-fill-color-lighter);
      border: 1px solid var(--el-border-color-extra-light);
      gap: 8px;

      .responder-top-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px 12px;
      }

      .responder-select-row {
        display: flex;
        align-items: center;
        gap: 8px;
      }
    }
  }
}

.tip-icon {
  color: var(--text-tertiary);
  cursor: help;
  flex-shrink: 0;
  transition: color 0.15s;

  &:hover {
    color: var(--el-color-primary);
  }
}

.full-width {
  width: 100%;
}

.user-opt-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;

  .user-opt-meta {
    font-size: 11.5px;
    color: var(--text-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 55%;
  }
}

.column-list {
  display: flex;
  flex-direction: column;
  gap: 8px;

  .column-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 10px;
    border-radius: 6px;
    border: 1px solid var(--el-border-color-extra-light);
    background: var(--el-fill-color-lighter);
    flex-wrap: wrap;

    &.is-fillable {
      background: var(--el-color-primary-light-9);
      border-color: var(--el-color-primary-light-7);
    }

    .col-index {
      width: 20px;
      font-size: 12px;
      color: var(--text-tertiary);
      text-align: center;
      flex-shrink: 0;
    }

    .col-role-tag {
      flex-shrink: 0;
    }

    .col-label-input {
      width: 150px;
    }

    .col-type-select {
      width: 112px;
    }

    .col-required-check {
      margin-right: 2px;
    }

    .col-options-input {
      flex: 1;
      min-width: 180px;
    }

    .col-spacer {
      flex: 1;
    }

    .col-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      margin-left: auto;

      .lock-icon {
        color: var(--el-color-warning);
        margin-right: 4px;
      }
    }
  }
}

.paste-panel {
  margin-bottom: 10px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  border: 1px dashed var(--el-color-primary-light-5);
  display: flex;
  flex-direction: column;
  gap: 8px;

  .paste-panel-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .paste-options {
      display: flex;
      align-items: center;
      gap: 12px;
    }
  }

  .paste-panel-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }
}

.empty-rows-tip {
  padding: 20px;
  text-align: center;
  font-size: 13px;
  color: var(--text-tertiary);
}

.rows-table-wrap {
  width: 100%;

  .row-actions {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 2px;
  }
}

.builder-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;

  .footer-btns {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}
</style>

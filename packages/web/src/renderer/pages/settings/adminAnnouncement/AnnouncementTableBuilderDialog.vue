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
          <span class="section-title">{{ t('基础设置') }}</span>
          <span class="section-sub">{{ t('管理员预填只读数据列，用户可针对各条数据选择「已确认 / 有问题」、填写自定义回填列并回复一句话') }}</span>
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
        </div>
      </div>

      <!-- 列结构配置 -->
      <div class="section-card">
        <div class="section-header">
          <div class="header-left">
            <span class="section-title">{{ t('列结构设计') }}</span>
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
            <div v-else class="col-readonly-hint">
              {{ t('由管理员在下方数据行中预填，普通用户仅查看') }}
            </div>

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
            <span class="paste-tip">{{ t('直接从 Excel、WPS 或飞书复制多行多列粘贴到下方（Tab 分隔），将自动识别并填充只读数据列与行') }}</span>
            <div class="paste-options">
              <el-checkbox v-model="pasteFirstRowAsHeader" size="small">
                {{ t('首行作为只读列标题') }}
              </el-checkbox>
              <el-checkbox v-model="pasteReplaceExisting" size="small">
                {{ t('替换现有只读行') }}
              </el-checkbox>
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
        <span class="footer-note">
          {{ t('提示：保存后将生成稳定表格标识，可随时嵌入正文任意位置') }}
        </span>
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
  ClipboardPaste,
  FileSpreadsheet,
  Lock,
  Plus,
  Trash2,
} from 'lucide-vue-next';
import type {
  AnnouncementInteractiveTable,
  AnnouncementResponseUsage,
  InteractiveTableColumn,
  InteractiveTableRow,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  modelValue: boolean;
  initialTable?: AnnouncementInteractiveTable | null;
  responseUsage?: AnnouncementResponseUsage | null;
  sourceMarkdown?: string;
}>(), {
  modelValue: false,
  initialTable: null,
  responseUsage: null,
  sourceMarkdown: '',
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
  const source = props.initialTable
    ? JSON.parse(JSON.stringify(props.initialTable)) as AnnouncementInteractiveTable
    : createEmptyTable();
  draft.tableId = source.tableId || genId('tbl');
  draft.title = source.title || '';
  draft.description = source.description || '';
  draft.rowResponseMode = source.rowResponseMode || 'multi_user';
  draft.requireReplyOnIssue = source.requireReplyOnIssue !== false;
  draft.columns = (source.columns || []).map(col => ({
    ...col,
    options: Array.isArray(col.options) ? [...col.options] : [],
  }));
  draft.rows = (source.rows || []).map(row => ({
    ...row,
    cells: { ...(row.cells || {}) },
    isArchived: Boolean(row.isArchived),
  }));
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

  const normalized: AnnouncementInteractiveTable = {
    tableId: draft.tableId || genId('tbl'),
    title,
    description: (draft.description || '').trim(),
    rowResponseMode: draft.rowResponseMode,
    requireReplyOnIssue: draft.requireReplyOnIssue,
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
      return {
        ...row,
        cells,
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

  .section-sub {
    font-size: 12px;
    color: var(--text-secondary);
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
    }

    .switch-text {
      font-size: 12.5px;
      color: var(--text-secondary);
    }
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

    .col-readonly-hint {
      flex: 1;
      min-width: 160px;
      font-size: 12px;
      color: var(--text-secondary);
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

    .paste-tip {
      font-size: 12px;
      color: var(--text-secondary);
    }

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
  justify-content: space-between;
  gap: 12px;

  .footer-note {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .footer-btns {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}
</style>

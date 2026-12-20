<template>
  <el-table
    :data="treeFields"
    row-key="_rowKey"
    :tree-props="{ children: 'children' }"
    :indent="20"
    default-expand-all
    border
    size="small"
    class="schema-field-table"
    :class="{ 'has-tree': hasTreeHierarchy }"
  >
    <el-table-column
      prop="_displayName"
      :label="nameLabel || t('字段名')"
      min-width="180"
      class-name="field-name-col"
    >
      <template #default="{ row }">
        <span class="field-name-cell" :title="row.path">
          <span
            v-if="row._depth > 0 && !row._hasChildren"
            class="tree-leaf-branch"
            aria-hidden="true"
          ></span>
          <span
            class="mono field-path"
            :class="{
              'font-semibold': row._hasChildren,
              'font-medium': !row._hasChildren,
              'is-deprecated': row.deprecated,
            }"
          >
            {{ row._displayName || '-' }}
          </span>
          <span v-if="row.deprecated" class="deprecated-tag">{{ t('已废弃') }}</span>
        </span>
      </template>
    </el-table-column>

    <el-table-column prop="type" :label="t('类型')" min-width="120">
      <template #default="{ row }">
        <span class="mono text-muted">{{ formatTypeDisplay(row) }}</span>
      </template>
    </el-table-column>

    <el-table-column prop="required" :label="t('必填')" width="58" align="center">
      <template #default="{ row }">
        <span :class="row.required ? 'req-yes' : 'req-no'">
          {{ row.required ? t('是') : t('否') }}
        </span>
      </template>
    </el-table-column>

    <el-table-column prop="nullable" :label="t('可空')" width="58" align="center">
      <template #default="{ row }">
        <span v-if="row.nullable === true" class="text-muted">{{ t('是') }}</span>
        <span v-else-if="row.nullable === false" class="text-muted">{{ t('否') }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column prop="minLength" :label="t('最小长度')" width="80" align="center">
      <template #default="{ row }">
        <span v-if="isFiniteNum(row.minLength)" class="mono">{{ row.minLength }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column prop="maxLength" :label="t('最大长度')" width="80" align="center">
      <template #default="{ row }">
        <span v-if="isFiniteNum(row.maxLength)" class="mono">{{ row.maxLength }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column :label="t('其他约束')" min-width="165">
      <template #default="{ row }">
        <div v-if="getConstraints(row).length > 0" class="constraint-list">
          <div
            v-for="(item, idx) in getConstraints(row)"
            :key="idx"
            class="constraint-item"
          >
            <span v-if="item.label" class="constraint-label">{{ item.label }}：</span>
            <span class="constraint-value" :class="{ mono: item.mono }">{{ item.value }}</span>
          </div>
        </div>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column prop="defaultValue" :label="t('默认值')" min-width="90">
      <template #default="{ row }">
        <span v-if="hasText(row.defaultValue)" class="mono text-muted break-val">{{ row.defaultValue }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column prop="example" :label="t('示例值')" min-width="150">
      <template #default="{ row }">
        <span v-if="hasText(row.example)" class="mono text-muted break-val">{{ row.example }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column prop="description" :label="t('说明')" min-width="150">
      <template #default="{ row }">
        <span v-if="hasText(row.description)" class="desc-val">{{ row.description }}</span>
        <span v-else class="dash-placeholder">-</span>
      </template>
    </el-table-column>

    <el-table-column :label="t('补充备注')" min-width="160">
      <template #default="{ row }">
        <div
          class="manual-note-cell"
          :class="{ 'is-editable': canEditNotes }"
          @click="canEditNotes && handleOpenEditNote(row)"
        >
          <span v-if="getFieldManualNote(row.path)" class="manual-note-text">
            {{ getFieldManualNote(row.path) }}
          </span>
          <span v-else class="dash-placeholder">-</span>
          <button
            v-if="canEditNotes"
            type="button"
            class="edit-note-btn"
            :title="t('编辑字段补充备注')"
            @click.stop="handleOpenEditNote(row)"
          >
            <Pencil :size="12" />
          </button>
        </div>
      </template>
    </el-table-column>
  </el-table>
</template>

<script lang="ts" setup>
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { Pencil } from 'lucide-vue-next';
import type {
  DocManualFieldNoteItem,
  DocManualFieldNoteScope,
  DocSchemaField,
} from '@src/types';

export type EditFieldNotePayload = {
  scope: DocManualFieldNoteScope;
  statusCode: number;
  fieldPath: string;
  currentNote: string;
  scannedDescription: string;
};

const props = defineProps<{
  fields: DocSchemaField[];
  nameLabel?: string;
  scope: DocManualFieldNoteScope;
  statusCode?: number;
  fieldNotes?: DocManualFieldNoteItem[];
  canEditNotes?: boolean;
}>();

const emit = defineEmits<{
  (e: 'editNote', payload: EditFieldNotePayload): void;
}>();

const { t } = useI18n();

type SchemaTreeRow = DocSchemaField & {
  _rowKey: string;
  _displayName: string;
  _depth: number;
  _hasChildren: boolean;
  children?: SchemaTreeRow[];
};

type ConstraintDisplayItem = {
  label?: string;
  value: string;
  mono?: boolean;
};

// 根据点号、数组 [] 与 Map .* 路径还原上下级树形结构（兼容平铺字段）
const resolveParentCandidateKeys = (rawPath: string): { candidates: string[]; leaf: string } | null => {
  const lastDot = rawPath.lastIndexOf('.');
  if (lastDot <= 0) return null;

  const left = rawPath.slice(0, lastDot);
  const leaf = rawPath.slice(lastDot + 1);
  if (!leaf) return null;

  const candidates: string[] = [left];
  let cursor = left;

  // 剥离末尾的 [] 或 .*（支持多层 list/map 嵌套，如 items[].sub[] / extMap.*[] / extMap.*）
  for (let i = 0; i < 4; i++) {
    let next = cursor;
    if (next.endsWith('[]')) {
      next = next.slice(0, -2);
    } else if (next.endsWith('.*')) {
      next = next.slice(0, -2);
    } else {
      break;
    }
    if (!next || next === cursor) break;
    if (!candidates.includes(next)) {
      candidates.push(next);
    }
    cursor = next;
  }

  return { candidates, leaf };
};

const treeFields = computed<SchemaTreeRow[]>(() => {
  const list = props.fields || [];
  const roots: SchemaTreeRow[] = [];
  const nodeByPath = new Map<string, SchemaTreeRow>();

  list.forEach((field, idx) => {
    const rawPath = (field.path || '').trim();
    const row: SchemaTreeRow = {
      ...field,
      _rowKey: `${rawPath || 'field'}__${idx}`,
      _displayName: rawPath,
      _depth: 0,
      _hasChildren: false,
    };

    let parent: SchemaTreeRow | undefined;
    const parsed = resolveParentCandidateKeys(rawPath);
    if (parsed) {
      for (const candidateKey of parsed.candidates) {
        const hit = nodeByPath.get(candidateKey);
        if (hit) {
          parent = hit;
          row._displayName = parsed.leaf;
          break;
        }
      }
    }

    if (parent) {
      row._depth = parent._depth + 1;
      if (!parent.children) {
        parent.children = [];
      }
      parent.children.push(row);
      parent._hasChildren = true;
    } else {
      roots.push(row);
    }

    if (rawPath && !nodeByPath.has(rawPath)) {
      nodeByPath.set(rawPath, row);
    }
  });

  return roots;
});

const hasTreeHierarchy = computed(() => {
  return treeFields.value.some(row => row._hasChildren);
});

const normalizedStatusCode = computed(() => {
  return props.scope === 'response' ? Number(props.statusCode || 200) : 0;
});

const manualNoteMap = computed(() => {
  const map = new Map<string, string>();
  for (const item of props.fieldNotes || []) {
    if (!item || item.scope !== props.scope) continue;
    const itemCode = item.scope === 'response' ? Number(item.statusCode || 200) : 0;
    if (itemCode !== normalizedStatusCode.value) continue;
    if (item.fieldPath && item.note) {
      map.set(item.fieldPath, item.note);
    }
  }
  return map;
});

const getFieldManualNote = (fieldPath?: string): string => {
  if (!fieldPath) return '';
  return manualNoteMap.value.get(fieldPath) || '';
};

const handleOpenEditNote = (row: SchemaTreeRow) => {
  if (!props.canEditNotes || !row.path) return;
  emit('editNote', {
    scope: props.scope,
    statusCode: normalizedStatusCode.value,
    fieldPath: row.path,
    currentNote: getFieldManualNote(row.path),
    scannedDescription: row.description || '',
  });
};

const isFiniteNum = (val: unknown): val is number => {
  return typeof val === 'number' && Number.isFinite(val);
};

const hasText = (val: unknown): val is string => {
  return typeof val === 'string' && val.length > 0;
};

const formatTypeDisplay = (field: DocSchemaField): string => {
  const base = (field.type || '').trim();
  const fmt = (field.format || '').trim();
  if (!base && !fmt) return '-';
  if (!fmt || base.includes(`(${fmt})`)) return base || fmt;
  return `${base} (${fmt})`;
};

const formatNumericRange = (field: DocSchemaField): string => {
  const hasMin = isFiniteNum(field.minimum);
  const hasExMin = isFiniteNum(field.exclusiveMinimum);
  const hasMax = isFiniteNum(field.maximum);
  const hasExMax = isFiniteNum(field.exclusiveMaximum);

  const hasLower = hasMin || hasExMin;
  const hasUpper = hasMax || hasExMax;
  if (!hasLower && !hasUpper) return '';

  const lowerVal = hasExMin ? field.exclusiveMinimum! : field.minimum!;
  const upperVal = hasExMax ? field.exclusiveMaximum! : field.maximum!;

  if (hasLower && hasUpper) {
    if (!hasExMin && !hasExMax) {
      return `${lowerVal} ~ ${upperVal}`;
    }
    const leftBracket = hasExMin ? '(' : '[';
    const rightBracket = hasExMax ? ')' : ']';
    return `${leftBracket}${lowerVal}, ${upperVal}${rightBracket}`;
  }
  if (hasLower) {
    return `${hasExMin ? '>' : '>='} ${lowerVal}`;
  }
  return `${hasExMax ? '<' : '<='} ${upperVal}`;
};

const formatItemsRange = (field: DocSchemaField): string => {
  const hasMin = isFiniteNum(field.minItems);
  const hasMax = isFiniteNum(field.maxItems);
  if (!hasMin && !hasMax) return '';
  const unit = t('项');
  if (hasMin && hasMax) {
    return `${field.minItems} ~ ${field.maxItems} ${unit}`;
  }
  if (hasMin) {
    return `>= ${field.minItems} ${unit}`;
  }
  return `<= ${field.maxItems} ${unit}`;
};

const getConstraints = (field: DocSchemaField): ConstraintDisplayItem[] => {
  const items: ConstraintDisplayItem[] = [];

  const numRange = formatNumericRange(field);
  if (numRange) {
    items.push({ label: t('范围'), value: numRange, mono: true });
  }

  if (isFiniteNum(field.multipleOf)) {
    items.push({ label: t('步长'), value: String(field.multipleOf), mono: true });
  }

  const itemsRange = formatItemsRange(field);
  if (itemsRange) {
    items.push({ value: itemsRange, mono: true });
  }

  if (field.uniqueItems) {
    items.push({ value: t('元素唯一') });
  }

  if (Array.isArray(field.enumValues) && field.enumValues.length > 0) {
    items.push({
      label: t('枚举'),
      value: field.enumValues.join(', '),
      mono: true,
    });
  }

  if (hasText(field.pattern)) {
    items.push({
      label: t('正则'),
      value: field.pattern,
      mono: true,
    });
  }

  if (field.readOnly) {
    items.push({ value: t('只读') });
  }

  if (field.writeOnly) {
    items.push({ value: t('只写') });
  }

  return items;
};
</script>

<style lang="scss" scoped>
.schema-field-table {
  width: 100%;

  :deep(.field-name-col .cell) {
    display: flex;
    align-items: center;
    flex-wrap: nowrap;
  }

  :deep(.el-table__indent) {
    flex-shrink: 0;
  }

  :deep(.el-table__expand-icon) {
    width: 16px;
    flex-shrink: 0;
    margin-right: 4px;
    color: var(--gray-600);
  }

  :deep(.el-table__placeholder) {
    display: none;
  }

  &.has-tree {
    :deep(.el-table__row--level-0 .el-table__placeholder) {
      display: inline-block;
      width: 16px;
      margin-right: 4px;
      flex-shrink: 0;
    }
  }
}

.field-name-cell {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  min-width: 0;
}

.tree-leaf-branch {
  display: inline-block;
  width: 12px;
  height: 10px;
  margin-left: 4px;
  margin-right: 4px;
  border-left: 1px solid var(--gray-300);
  border-bottom: 1px solid var(--gray-300);
  border-bottom-left-radius: 2px;
  transform: translateY(-3px);
  flex-shrink: 0;
}

.field-path {
  word-break: break-all;

  &.is-deprecated {
    text-decoration: line-through;
    color: var(--gray-500);
  }
}

.deprecated-tag {
  display: inline-block;
  padding: 0 5px;
  line-height: 16px;
  border-radius: 3px;
  font-size: 11px;
  color: var(--el-color-warning-dark-2, #b88230);
  background: var(--el-color-warning-light-9, #fdf6ec);
  border: 1px solid var(--el-color-warning-light-5, #f3d19e);
  flex-shrink: 0;
}

.constraint-list {
  display: flex;
  flex-direction: column;
  gap: 3px;
  line-height: 1.45;
}

.constraint-item {
  font-size: 12px;
  color: var(--gray-700);
  word-break: break-all;
}

.constraint-label {
  color: var(--gray-500);
}

.constraint-value {
  color: var(--gray-800);
}

.break-val {
  word-break: break-all;
}

.desc-val {
  white-space: pre-wrap;
  word-break: break-word;
}

.manual-note-cell {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  min-height: 20px;

  &.is-editable {
    cursor: pointer;
    border-radius: 4px;
    padding: 1px 4px;
    margin: -1px -4px;
    transition: background-color 0.15s;

    &:hover {
      background: var(--el-color-primary-light-9, #ecf5ff);

      .edit-note-btn {
        opacity: 1;
        color: var(--el-color-primary);
      }
    }
  }
}

.manual-note-text {
  color: var(--el-color-primary-dark-2, #1d4ed8);
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.5;
  flex: 1;
  min-width: 0;
}

.edit-note-btn {
  border: none;
  background: transparent;
  padding: 2px;
  color: var(--gray-400);
  cursor: pointer;
  opacity: 0.65;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: opacity 0.15s, color 0.15s;

  &:hover {
    opacity: 1;
    color: var(--el-color-primary);
  }
}

.dash-placeholder {
  color: var(--gray-400);
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.font-medium {
  font-weight: 500;
}

.font-semibold {
  font-weight: 600;
  color: var(--gray-900);
}

.text-muted {
  color: var(--gray-600);
}

.req-yes {
  color: var(--el-color-danger);
  font-weight: 500;
}

.req-no {
  color: var(--gray-500);
}
</style>

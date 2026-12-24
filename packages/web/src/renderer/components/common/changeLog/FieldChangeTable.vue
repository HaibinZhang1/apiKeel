<template>
  <div class="field-change-table">
    <div v-if="changes.length > 0" class="table-toolbar">
      <div class="impact-filters">
        <button
          type="button"
          class="filter-chip"
          :class="{ active: impactFilter === 'all' }"
          @click="impactFilter = 'all'"
        >
          {{ t('全部') }} ({{ changes.length }})
        </button>
        <button
          v-if="counts.breaking > 0"
          type="button"
          class="filter-chip is-breaking"
          :class="{ active: impactFilter === 'breaking' }"
          @click="impactFilter = 'breaking'"
        >
          {{ t('破坏性变更') }} ({{ counts.breaking }})
        </button>
        <button
          v-if="counts.structural > 0"
          type="button"
          class="filter-chip is-structural"
          :class="{ active: impactFilter === 'structural' }"
          @click="impactFilter = 'structural'"
        >
          {{ t('结构变更') }} ({{ counts.structural }})
        </button>
        <button
          v-if="counts.doc > 0"
          type="button"
          class="filter-chip is-doc"
          :class="{ active: impactFilter === 'doc' }"
          @click="impactFilter = 'doc'"
        >
          {{ t('说明/示例变更') }} ({{ counts.doc }})
        </button>
      </div>
      <span v-if="truncated" class="truncated-hint">
        {{ t('变动字段过多，仅展示前 {n} 项', { n: changes.length }) }}
      </span>
    </div>

    <div v-if="groupedChanges.length === 0" class="empty-diff">
      {{ emptyText || t('无字段级变动明细') }}
    </div>

    <div v-else class="diff-groups">
      <div v-for="group in groupedChanges" :key="group.key" class="diff-group">
        <div class="group-title">{{ group.label }}</div>
        <div class="diff-list">
          <div
            v-for="(item, idx) in group.items"
            :key="`${group.key}-${item.fieldPath}-${item.changeType}-${idx}`"
            class="diff-row"
            :class="`impact-${item.impactLevel}`"
          >
            <div class="row-left">
              <span class="change-type-tag" :class="`type-${item.changeType}`">
                {{ changeTypeLabel(item.changeType) }}
              </span>
              <span v-if="item.impactLevel === 'breaking'" class="breaking-badge">
                {{ t('破坏性') }}
              </span>
              <span class="field-path mono" :title="item.fieldPath">{{ item.fieldPath }}</span>
            </div>

            <div class="row-right">
              <div v-if="item.before || item.after" class="before-after">
                <span v-if="item.before" class="val-before mono" :title="item.before">{{ item.before }}</span>
                <span v-if="item.before && item.after" class="val-arrow">→</span>
                <span v-if="item.after" class="val-after mono" :title="item.after">{{ item.after }}</span>
              </div>
              <div v-else class="detail-text">{{ item.detail }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type {
  DocChangeImpactLevel,
  DocFieldChangeItem,
  DocFieldChangeType,
  DocFieldLocation,
} from '@src/types/changeLog/changeLog';

const props = defineProps<{
  changes: DocFieldChangeItem[];
  truncated?: boolean;
  emptyText?: string;
}>();

const { t } = useI18n();
const impactFilter = ref<'all' | DocChangeImpactLevel>('all');

const LOCATION_ORDER: DocFieldLocation[] = [
  'basic',
  'path',
  'query',
  'header',
  'form',
  'requestBody',
  'responseBody',
];

const counts = computed(() => {
  let breaking = 0;
  let structural = 0;
  let doc = 0;
  for (const item of props.changes || []) {
    if (item.impactLevel === 'breaking') breaking += 1;
    else if (item.impactLevel === 'structural') structural += 1;
    else doc += 1;
  }
  return { breaking, structural, doc };
});

const filteredChanges = computed(() => {
  const list = props.changes || [];
  if (impactFilter.value === 'all') return list;
  return list.filter(item => item.impactLevel === impactFilter.value);
});

const locationLabel = (loc: DocFieldLocation, statusCode?: number) => {
  switch (loc) {
    case 'basic':
      return t('基础信息');
    case 'path':
      return t('路径参数 (Path)');
    case 'query':
      return t('查询参数 (Query)');
    case 'header':
      return t('请求头 (Header)');
    case 'form':
      return t('表单参数 (Form)');
    case 'requestBody':
      return t('请求体 (Body)');
    case 'responseBody':
      return statusCode ? `${t('返回体 (Response)')} · HTTP ${statusCode}` : t('返回体 (Response)');
    default:
      return loc;
  }
};

const groupedChanges = computed(() => {
  const map = new Map<string, { key: string; order: number; statusCode: number; label: string; items: DocFieldChangeItem[] }>();
  for (const item of filteredChanges.value) {
    const code = item.location === 'responseBody' ? (item.statusCode || 0) : 0;
    const key = `${item.location}:${code}`;
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        order: LOCATION_ORDER.indexOf(item.location),
        statusCode: code,
        label: locationLabel(item.location, code),
        items: [],
      };
      map.set(key, group);
    }
    group.items.push(item);
  }
  return Array.from(map.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.statusCode - b.statusCode;
  });
});

const changeTypeLabel = (type: DocFieldChangeType) => {
  switch (type) {
    case 'added':
      return t('新增');
    case 'removed':
      return t('删除');
    case 'type_changed':
      return t('类型变更');
    case 'required_changed':
      return t('必填变更');
    case 'constraint_changed':
      return t('约束变更');
    case 'description_changed':
      return t('说明变更');
    case 'example_changed':
      return t('示例变更');
    case 'deprecated_changed':
      return t('废弃变更');
    default:
      return t('变更');
  }
};
</script>

<style lang="scss" scoped>
.field-change-table {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.table-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.impact-filters {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.filter-chip {
  border: 1px solid var(--el-border-color);
  background: var(--bg-primary);
  color: var(--text-secondary);
  font-size: 12px;
  padding: 2px 9px;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    border-color: var(--el-color-primary-light-5);
    color: var(--text-primary);
  }

  &.active {
    background: var(--el-color-primary-light-9);
    border-color: var(--el-color-primary);
    color: var(--el-color-primary);
    font-weight: 500;
  }

  &.is-breaking.active {
    background: var(--el-color-danger-light-9);
    border-color: var(--el-color-danger);
    color: var(--el-color-danger);
  }

  &.is-structural.active {
    background: var(--el-color-warning-light-9);
    border-color: var(--el-color-warning);
    color: var(--el-color-warning-dark-2);
  }
}

.truncated-hint {
  font-size: 12px;
  color: var(--el-color-warning-dark-2);
}

.empty-diff {
  padding: 14px 12px;
  font-size: 12.5px;
  color: var(--text-tertiary);
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
  text-align: center;
}

.diff-groups {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.diff-group {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-primary);
}

.group-title {
  padding: 6px 12px;
  font-size: 12px;
  font-weight: 600;
  color: var(--text-secondary);
  background: var(--el-fill-color-light);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.diff-list {
  display: flex;
  flex-direction: column;
}

.diff-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 7px 12px;
  border-bottom: 1px solid var(--el-border-color-extra-light);
  font-size: 12.5px;

  &:last-child {
    border-bottom: none;
  }

  &.impact-breaking {
    background: rgba(245, 108, 108, 0.04);
  }
}

.row-left {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 180px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.change-type-tag {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  background: var(--el-fill-color);
  color: var(--text-secondary);

  &.type-added {
    background: var(--el-color-success-light-9);
    color: var(--el-color-success-dark-2);
  }
  &.type-removed {
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
  }
  &.type-type_changed,
  &.type-required_changed,
  &.type-deprecated_changed {
    background: var(--el-color-warning-light-9);
    color: var(--el-color-warning-dark-2);
  }
  &.type-constraint_changed,
  &.type-modified {
    background: var(--el-color-primary-light-9);
    color: var(--el-color-primary);
  }
}

.breaking-badge {
  padding: 1px 5px;
  border-radius: 4px;
  font-size: 10.5px;
  font-weight: 600;
  background: var(--el-color-danger);
  color: #fff;
}

.field-path {
  font-weight: 500;
  color: var(--text-primary);
  word-break: break-all;
}

.row-right {
  flex: 1;
  min-width: 0;
  display: flex;
  justify-content: flex-end;
}

.before-after {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  max-width: 100%;
}

.val-before {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger-dark-2);
  text-decoration: line-through;
  word-break: break-all;
}

.val-arrow {
  color: var(--text-tertiary);
  font-weight: 600;
}

.val-after {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-color-success-light-9);
  color: var(--el-color-success-dark-2);
  word-break: break-all;
}

.detail-text {
  color: var(--text-secondary);
  text-align: right;
  word-break: break-word;
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}
</style>

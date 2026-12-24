<template>
  <div class="doc-change-history-panel">
    <div class="panel-toolbar">
      <div class="toolbar-left">
        <el-select
          v-model="filters.impactLevel"
          size="small"
          clearable
          :placeholder="t('全部影响级别')"
          class="filter-select"
          @change="handleFilterChange"
        >
          <el-option :label="t('破坏性变更')" value="breaking" />
          <el-option :label="t('结构变更')" value="structural" />
          <el-option :label="t('说明/示例变更')" value="doc" />
        </el-select>

        <el-select
          v-model="filters.action"
          size="small"
          clearable
          :placeholder="t('全部变更类型')"
          class="filter-select"
          @change="handleFilterChange"
        >
          <el-option :label="t('新增')" value="added" />
          <el-option :label="t('更新')" value="updated" />
          <el-option :label="t('重命名')" value="renamed" />
          <el-option :label="t('删除')" value="deleted" />
          <el-option :label="t('归档')" value="archived" />
          <el-option :label="t('恢复')" value="restored" />
        </el-select>
      </div>

      <el-button size="small" :loading="loading" @click="loadData">
        <RefreshCw :size="13" class="mr-1" />
        {{ t('刷新') }}
      </el-button>
    </div>

    <div v-loading="loading" class="timeline-body">
      <div v-if="!loading && rows.length === 0" class="empty-wrap">
        <el-empty :description="t('暂无接口变更记录')" :image-size="72" />
      </div>

      <div v-else class="change-cards">
        <div
          v-for="item in rows"
          :key="item._id"
          class="change-card"
          :class="{
            'is-breaking': item.hasBreakingChange,
            'is-highlighted': highlightChangeId && item._id === highlightChangeId,
          }"
        >
          <div class="card-head" @click="toggleExpand(item._id)">
            <div class="head-main">
              <ChevronDown
                :size="14"
                class="expand-arrow"
                :class="{ expanded: expandedIds.has(item._id) }"
              />
              <el-tag :type="actionTagType(item.action)" size="small" effect="light">
                {{ actionLabel(item.action) }}
              </el-tag>
              <el-tag v-if="item.hasBreakingChange" type="danger" size="small" effect="dark">
                {{ t('破坏性变更') }}
              </el-tag>
              <el-tag size="small" effect="plain" type="info">
                {{ sourceLabel(item.source) }}
              </el-tag>
              <span class="summary-text">{{ item.summary }}</span>
            </div>
            <div class="head-meta">
              <span class="meta-operator">{{ item.operator || 'system' }}</span>
              <span class="meta-time">{{ formatTime(item.createdAt) }}</span>
            </div>
          </div>

          <div v-if="expandedIds.has(item._id)" class="card-detail">
            <FieldChangeTable
              :changes="item.fieldChanges || []"
              :truncated="item.fieldChangesTruncated"
              :empty-text="item.action === 'added' ? t('该记录为新增接口事件') : item.action === 'deleted' || item.action === 'archived' ? t('该记录为接口下线/删除事件') : t('本次变更无字段级明细')"
            />
          </div>
        </div>
      </div>

      <div v-if="total > pageSize" class="pagination-bar">
        <el-pagination
          v-model:current-page="pageNum"
          :page-size="pageSize"
          :total="total"
          layout="total, prev, pager, next"
          small
          @current-change="loadData"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ChevronDown, RefreshCw } from 'lucide-vue-next';
import { fetchDocChangeLogList } from '@/api/changeLog';
import FieldChangeTable from './FieldChangeTable.vue';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeLogItem,
  DocChangeSource,
} from '@src/types/changeLog/changeLog';

const props = defineProps<{
  projectId: string;
  docId: string;
  highlightChangeId?: string;
}>();

const { t } = useI18n();
const loading = ref(false);
const rows = ref<DocChangeLogItem[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(20);
const expandedIds = ref<Set<string>>(new Set());

const filters = reactive<{
  impactLevel: '' | DocChangeImpactLevel;
  action: '' | DocChangeAction;
}>({
  impactLevel: '',
  action: '',
});

const formatTime = (val?: string) => {
  if (!val) return '-';
  return dayjs(val).format('YYYY-MM-DD HH:mm:ss');
};

const actionTagType = (action: DocChangeAction) => {
  if (action === 'added') return 'success';
  if (action === 'deleted' || action === 'archived') return 'danger';
  if (action === 'restored') return 'primary';
  if (action === 'renamed') return 'info';
  return 'warning';
};

const actionLabel = (action: DocChangeAction) => {
  switch (action) {
    case 'added':
      return t('新增');
    case 'updated':
      return t('更新');
    case 'deleted':
      return t('删除');
    case 'archived':
      return t('归档');
    case 'restored':
      return t('恢复');
    case 'renamed':
      return t('重命名');
    default:
      return action;
  }
};

const sourceLabel = (source: DocChangeSource) => {
  if (source === 'openapi_sync') return t('OpenAPI 同步');
  if (source === 'import') return t('文档导入');
  return t('手工维护');
};

const toggleExpand = (id: string) => {
  const next = new Set(expandedIds.value);
  if (next.has(id)) {
    next.delete(id);
  } else {
    next.add(id);
  }
  expandedIds.value = next;
};

const loadData = async () => {
  if (!props.projectId || !props.docId || props.docId.startsWith('local_')) {
    rows.value = [];
    total.value = 0;
    return;
  }
  loading.value = true;
  try {
    const res = await fetchDocChangeLogList({
      projectId: props.projectId,
      docId: props.docId,
      impactLevel: filters.impactLevel || undefined,
      action: filters.action || undefined,
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    });
    rows.value = res.data?.rows || [];
    total.value = res.data?.total || 0;

    // 默认展开第一条有字段变动的记录，或自动展开高亮目标记录
    const nextExpanded = new Set<string>();
    if (props.highlightChangeId && rows.value.some(r => r._id === props.highlightChangeId)) {
      nextExpanded.add(props.highlightChangeId);
    } else if (rows.value.length > 0) {
      nextExpanded.add(rows.value[0]._id);
    }
    expandedIds.value = nextExpanded;
  } catch {
    // 拦截器处理
  } finally {
    loading.value = false;
  }
};

const handleFilterChange = () => {
  pageNum.value = 1;
  void loadData();
};

watch(
  () => [props.projectId, props.docId, props.highlightChangeId],
  () => {
    pageNum.value = 1;
    void loadData();
  },
  { immediate: true }
);

defineExpose({
  refresh: loadData,
});
</script>

<style lang="scss" scoped>
.doc-change-history-panel {
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 14px 20px;
  gap: 12px;
  background: var(--bg-primary);
}

.panel-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.toolbar-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.filter-select {
  width: 140px;
}

.timeline-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.empty-wrap {
  padding: 40px 0;
}

.change-cards {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.change-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--bg-primary);
  overflow: hidden;
  transition: border-color 0.15s, box-shadow 0.15s;

  &.is-breaking {
    border-color: var(--el-color-danger-light-5);
  }

  &.is-highlighted {
    border-color: var(--el-color-primary);
    box-shadow: 0 0 0 2px var(--el-color-primary-light-8);
  }
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  cursor: pointer;
  background: var(--el-fill-color-blank);

  &:hover {
    background: var(--el-fill-color-lighter);
  }
}

.head-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
}

.expand-arrow {
  color: var(--text-tertiary);
  transition: transform 0.15s ease;
  transform: rotate(-90deg);
  flex-shrink: 0;

  &.expanded {
    transform: rotate(0deg);
  }
}

.summary-text {
  font-size: 13px;
  color: var(--text-primary);
  font-weight: 500;
  word-break: break-word;
}

.head-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.meta-operator {
  color: var(--text-secondary);
}

.card-detail {
  padding: 12px 14px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--bg-primary);
}

.pagination-bar {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}
</style>

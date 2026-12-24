<template>
  <div class="module-change-history">
    <div class="page-header">
      <div class="header-left">
        <div class="title-row">
          <History :size="18" class="title-icon" />
          <h3 class="page-title">{{ t('接口变更历史') }}</h3>
          <el-tag v-if="filters.syncLogId" type="primary" closable size="small" @close="clearSyncLogFilter">
            {{ t('已按同步批次筛选') }}
          </el-tag>
        </div>
        <span class="page-subtitle">
          {{ t('记录本模块下 OpenAPI 自动同步与手工维护接口的增删改及字段级变动明细') }}
        </span>
      </div>
      <div class="header-actions">
        <SubscribeButton
          v-if="projectId"
          :project-id="projectId"
          target-type="project"
          :target-id="projectId"
          :label="t('订阅本模块变更')"
          size="default"
        />
        <el-button :loading="loading" @click="loadData">
          <RefreshCw :size="14" class="mr-1" />
          {{ t('刷新') }}
        </el-button>
      </div>
    </div>

    <div v-if="!isOnlineAvailable" class="offline-hint">
      <el-empty :description="t('接口变更历史与订阅功能仅在联网协作模式下可用')" />
    </div>

    <template v-else>
      <div class="filter-bar">
        <el-input
          v-model="filters.keyword"
          clearable
          :placeholder="t('搜索接口名称、路径、字段路径或操作人')"
          class="filter-keyword"
          @keyup.enter="handleSearch"
          @clear="handleSearch"
        >
          <template #prefix>
            <Search :size="14" />
          </template>
        </el-input>

        <el-select
          v-model="filters.source"
          clearable
          :placeholder="t('全部来源')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('OpenAPI 同步')" value="openapi_sync" />
          <el-option :label="t('手工维护')" value="manual" />
          <el-option :label="t('文档导入')" value="import" />
        </el-select>

        <el-select
          v-model="filters.action"
          clearable
          :placeholder="t('全部动作')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('新增')" value="added" />
          <el-option :label="t('更新')" value="updated" />
          <el-option :label="t('重命名')" value="renamed" />
          <el-option :label="t('删除')" value="deleted" />
          <el-option :label="t('归档')" value="archived" />
          <el-option :label="t('恢复')" value="restored" />
        </el-select>

        <el-select
          v-model="filters.impactLevel"
          clearable
          :placeholder="t('全部影响级别')"
          class="filter-select"
          @change="handleSearch"
        >
          <el-option :label="t('破坏性变更')" value="breaking" />
          <el-option :label="t('结构变更')" value="structural" />
          <el-option :label="t('说明/示例变更')" value="doc" />
        </el-select>

        <el-checkbox v-model="filters.breakingOnly" @change="handleSearch">
          {{ t('仅看破坏性变更') }}
        </el-checkbox>

        <div class="filter-actions">
          <el-button type="primary" @click="handleSearch">
            <Search :size="14" class="mr-1" />
            {{ t('查询') }}
          </el-button>
          <el-button @click="handleReset">{{ t('重置') }}</el-button>
        </div>
      </div>

      <div v-loading="loading" class="list-container">
        <el-empty v-if="!loading && rows.length === 0" :description="t('暂无接口变更记录')" />

        <div v-else class="change-timeline">
          <div
            v-for="item in rows"
            :key="item._id"
            class="timeline-card"
            :class="{ 'is-breaking': item.hasBreakingChange }"
          >
            <div class="card-head" @click="toggleExpand(item._id)">
              <div class="head-left">
                <ChevronDown
                  :size="15"
                  class="expand-icon"
                  :class="{ expanded: expandedIds.has(item._id) }"
                />
                <el-tag :type="actionTagType(item.action)" size="small" effect="light">
                  {{ actionLabel(item.action) }}
                </el-tag>
                <el-tag v-if="item.hasBreakingChange" type="danger" size="small" effect="dark">
                  {{ t('破坏性变更') }}
                </el-tag>
                <span v-if="item.method" class="method-pill mono" :class="item.method.toLowerCase()">
                  {{ item.method }}
                </span>
                <span class="api-name" :title="item.name">{{ item.name || t('未命名接口') }}</span>
                <span v-if="item.path" class="api-path mono" :title="item.path">{{ item.path }}</span>
              </div>

              <div class="head-right">
                <el-tag size="small" effect="plain" type="info">{{ sourceLabel(item.source) }}</el-tag>
                <span v-if="item.folderName" class="meta-folder">{{ item.folderName }}</span>
                <span class="meta-operator">{{ item.operator || 'system' }}</span>
                <span class="meta-time">{{ formatTime(item.createdAt) }}</span>
                <el-button
                  v-if="item.action !== 'deleted' && item.docId"
                  link
                  type="primary"
                  size="small"
                  @click.stop="handleOpenDoc(item)"
                >
                  {{ t('打开接口') }}
                </el-button>
              </div>
            </div>

            <div class="card-summary-bar" @click="toggleExpand(item._id)">
              <span class="summary-text">{{ item.summary }}</span>
              <span v-if="item.fieldChangeCount > 0" class="field-count-pill">
                {{ t('{n} 处字段变动', { n: item.fieldChangeCount }) }}
              </span>
            </div>

            <div v-if="expandedIds.has(item._id)" class="card-detail">
              <FieldChangeTable
                :changes="item.fieldChanges || []"
                :truncated="item.fieldChangesTruncated"
              />
            </div>
          </div>
        </div>

        <div v-if="total > pageSize" class="pagination-wrap">
          <el-pagination
            v-model:current-page="pageNum"
            v-model:page-size="pageSize"
            :total="total"
            :page-sizes="[10, 20, 50]"
            layout="total, sizes, prev, pager, next"
            @size-change="loadData"
            @current-change="loadData"
          />
        </div>
      </div>
    </template>
  </div>
</template>

<script lang="ts" setup>
import { computed, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ChevronDown, History, RefreshCw, Search } from 'lucide-vue-next';
import { fetchDocChangeLogList } from '@/api/changeLog';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore';
import FieldChangeTable from '@/components/common/changeLog/FieldChangeTable.vue';
import SubscribeButton from '@/components/common/changeLog/SubscribeButton.vue';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeLogItem,
  DocChangeSource,
} from '@src/types/changeLog/changeLog';

const { t } = useI18n();
const route = useRoute();
const projectWorkbenchStore = useProjectWorkbench();
const projectNavStore = useProjectNav();
const subscriptionStore = useSubscriptionStore();

const projectId = computed(() => (route.query.id as string) || projectWorkbenchStore.projectId || '');
const isOnlineAvailable = computed(() => subscriptionStore.isOnlineFeatureAvailable());

const loading = ref(false);
const rows = ref<DocChangeLogItem[]>([]);
const total = ref(0);
const pageNum = ref(1);
const pageSize = ref(20);
const expandedIds = ref<Set<string>>(new Set());

const filters = reactive<{
  keyword: string;
  source: '' | DocChangeSource;
  action: '' | DocChangeAction;
  impactLevel: '' | DocChangeImpactLevel;
  breakingOnly: boolean;
  syncLogId: string;
}>({
  keyword: '',
  source: '',
  action: '',
  impactLevel: '',
  breakingOnly: false,
  syncLogId: String(route.query.syncLogId || ''),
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
  if (next.has(id)) next.delete(id);
  else next.add(id);
  expandedIds.value = next;
};

const loadData = async () => {
  if (!projectId.value || !isOnlineAvailable.value) {
    rows.value = [];
    total.value = 0;
    return;
  }
  loading.value = true;
  try {
    const res = await fetchDocChangeLogList({
      projectId: projectId.value,
      syncLogId: filters.syncLogId || undefined,
      source: filters.source || undefined,
      action: filters.action || undefined,
      impactLevel: filters.impactLevel || undefined,
      breakingOnly: filters.breakingOnly || undefined,
      keyword: filters.keyword.trim() || undefined,
      pageNum: pageNum.value,
      pageSize: pageSize.value,
    });
    rows.value = res.data?.rows || [];
    total.value = res.data?.total || 0;

    // 默认展开首条含字段变动的记录
    const firstWithDiff = rows.value.find(r => (r.fieldChanges || []).length > 0);
    expandedIds.value = firstWithDiff ? new Set([firstWithDiff._id]) : new Set();
  } catch {
    // 拦截器提示
  } finally {
    loading.value = false;
  }
};

const handleSearch = () => {
  pageNum.value = 1;
  void loadData();
};

const handleReset = () => {
  filters.keyword = '';
  filters.source = '';
  filters.action = '';
  filters.impactLevel = '';
  filters.breakingOnly = false;
  filters.syncLogId = '';
  pageNum.value = 1;
  void loadData();
};

const clearSyncLogFilter = () => {
  filters.syncLogId = '';
  pageNum.value = 1;
  void loadData();
};

const handleOpenDoc = (item: DocChangeLogItem) => {
  if (!item.docId || !projectId.value) return;
  projectNavStore.addNav({
    _id: item.docId,
    projectId: projectId.value,
    tabType: item.docType === 'websocket' ? 'websocket' : 'http',
    label: item.name || item.path || t('未命名接口'),
    head: {
      icon: item.method || 'GET',
      color: '',
    },
    saved: true,
    fixed: true,
    selected: true,
  });
};

watch(
  () => [projectId.value, route.query.syncLogId],
  ([pid, syncId]) => {
    filters.syncLogId = String(syncId || '');
    if (pid) {
      pageNum.value = 1;
      void loadData();
    }
  },
  { immediate: true }
);
</script>

<style lang="scss" scoped>
.module-change-history {
  height: calc(100vh - var(--apikeel-doc-nav-height));
  display: flex;
  flex-direction: column;
  padding: 16px 22px;
  gap: 14px;
  overflow: hidden;
  background: var(--bg-primary);
}

.page-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.title-icon {
  color: var(--el-color-primary);
}

.page-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-primary);
}

.page-subtitle {
  font-size: 12.5px;
  color: var(--text-secondary);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.offline-hint {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
  flex-shrink: 0;

  .filter-keyword {
    width: 260px;
  }

  .filter-select {
    width: 140px;
  }

  .filter-actions {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.list-container {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.change-timeline {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.timeline-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--bg-primary);
  overflow: hidden;

  &.is-breaking {
    border-color: var(--el-color-danger-light-5);
  }
}

.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 14px;
  background: var(--el-fill-color-blank);
  cursor: pointer;
  flex-wrap: wrap;

  &:hover {
    background: var(--el-fill-color-lighter);
  }
}

.head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  flex: 1;
  flex-wrap: wrap;
}

.expand-icon {
  color: var(--text-tertiary);
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
  flex-shrink: 0;

  &.expanded {
    transform: rotate(0deg);
  }
}

.method-pill {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 600;
  background: var(--el-fill-color);
  color: var(--text-secondary);

  &.get { color: var(--el-color-success); }
  &.post { color: var(--el-color-warning-dark-2); }
  &.put { color: var(--el-color-primary); }
  &.delete { color: var(--el-color-danger); }
}

.api-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.api-path {
  font-size: 12px;
  color: var(--text-secondary);
}

.head-right {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 12px;
  color: var(--text-tertiary);
  flex-shrink: 0;
}

.meta-folder {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  color: var(--text-secondary);
}

.meta-operator {
  color: var(--text-secondary);
}

.card-summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 14px 8px 36px;
  font-size: 12.5px;
  color: var(--text-secondary);
  border-top: 1px solid var(--el-border-color-extra-light);
  cursor: pointer;
}

.field-count-pill {
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 11.5px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  flex-shrink: 0;
}

.card-detail {
  padding: 12px 14px;
  border-top: 1px solid var(--el-border-color-lighter);
}

.pagination-wrap {
  display: flex;
  justify-content: flex-end;
  padding-top: 4px;
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>

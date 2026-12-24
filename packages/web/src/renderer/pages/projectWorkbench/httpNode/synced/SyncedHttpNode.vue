<template>
  <div class="synced-http-node">
    <!-- 顶部接口头与双标签页导航 -->
    <div class="synced-header">
      <div class="header-top">
        <div class="header-title-group">
          <span class="method-pill mono" :class="doc.item.method.toLowerCase()">
            {{ doc.item.method.toUpperCase() }}
          </span>
          <span class="path-text mono" :title="doc.item.url.path">{{ doc.item.url.path }}</span>
          <span class="name-text" :title="doc.info.name">{{ doc.info.name }}</span>
          <span class="readonly-pill" :title="t('由 OpenAPI 自动同步生成，文档内容不可手动修改')">
            <Lock :size="11" />
            <span>{{ t('只读') }}</span>
          </span>
          <span v-if="doc.syncMeta?.archived" class="archived-pill">
            {{ t('已归档') }}
          </span>
          <span v-if="doc.syncMeta?.deprecated" class="deprecated-pill">
            {{ t('已废弃') }}
          </span>
        </div>

        <div class="header-meta">
          <SubscribeButton
            :project-id="projectId"
            target-type="doc"
            :target-id="doc._id"
            :ancestor-folder-ids="ancestorFolderIds"
            size="small"
          />
          <span v-if="doc.syncMeta?.lastSyncedAt" class="sync-time">
            {{ t('最近同步') }} {{ formatSyncTime(doc.syncMeta.lastSyncedAt) }}
          </span>
          <el-button link size="small" :loading="refreshing" @click="handleRefresh">
            <RefreshCw :size="13" class="mr-1" />
            {{ t('刷新') }}
          </el-button>
        </div>
      </div>

      <div class="main-tabs">
        <button
          type="button"
          class="main-tab"
          :class="{ active: activeTab === 'doc' }"
          @click="activeTab = 'doc'"
        >
          {{ t('文档') }}
        </button>
        <button
          type="button"
          class="main-tab"
          :class="{ active: activeTab === 'debug' }"
          @click="activeTab = 'debug'"
        >
          <span>{{ t('调试') }}</span>
          <span v-if="cases.length > 0" class="tab-badge">{{ cases.length }}</span>
          <span
            v-if="hasOutdatedCase"
            class="tab-outdated-dot"
            :title="t('接口定义已更新')"
          ></span>
        </button>
        <button
          v-if="showChangeHistoryTab"
          type="button"
          class="main-tab"
          :class="{ active: activeTab === 'changes' }"
          @click="activeTab = 'changes'"
        >
          <History :size="13" />
          <span>{{ t('变更历史') }}</span>
        </button>
      </div>
    </div>

    <!-- Tab 1: 文档（只读） -->
    <SyncedApiDocView
      v-if="activeTab === 'doc'"
      :doc="doc"
      :case-count="cases.length"
      :can-edit="canEdit"
      :can-edit-notes="isAdmin"
      :creating-mock="creatingMock"
      @go-debug="activeTab = 'debug'"
      @create-case="handleQuickCreateCase"
      @create-mock="handleCreateMockFromDoc"
      @update-manual-note="handleUpdateManualNote"
    />

    <!-- Tab 2: 调试（多用例 + 在线试调 + 响应示例） -->
    <SyncedApiDebugView
      v-else-if="activeTab === 'debug'"
      ref="debugViewRef"
      :project-id="projectId"
      :doc="doc"
      :can-edit="canEdit"
      @go-doc="activeTab = 'doc'"
    />

    <!-- Tab 3: 变更历史 -->
    <DocChangeHistoryPanel
      v-else
      :project-id="projectId"
      :doc-id="doc._id"
      :highlight-change-id="highlightChangeId"
    />
  </div>
</template>

<script lang="ts" setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { History, Lock, RefreshCw } from 'lucide-vue-next';
import { ElMessage } from 'element-plus';
import { request } from '@/api/api';
import { eventEmitter, getAllAncestorIds } from '@/helper';
import { useHttpNode } from '@/store/httpNode/httpNodeStore';
import { useDocDebugCase } from '@/store/httpNode/docDebugCaseStore';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useBanner } from '@/store/projectWorkbench/bannerStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore';
import SyncedApiDocView from './SyncedApiDocView.vue';
import SyncedApiDebugView from './SyncedApiDebugView.vue';
import DocChangeHistoryPanel from '@/components/common/changeLog/DocChangeHistoryPanel.vue';
import SubscribeButton from '@/components/common/changeLog/SubscribeButton.vue';
import type { CommonResponse, DocManualNote, HttpNode } from '@src/types';

const props = defineProps<{
  projectId: string;
  doc: HttpNode;
}>();

const { t } = useI18n();
const route = useRoute();
const httpNodeStore = useHttpNode();
const caseStore = useDocDebugCase();
const projectWorkbenchStore = useProjectWorkbench();
const bannerStore = useBanner();
const projectNavStore = useProjectNav();
const subscriptionStore = useSubscriptionStore();

const activeTab = ref<'doc' | 'debug' | 'changes'>('doc');
const highlightChangeId = ref('');
const refreshing = ref(false);
const creatingMock = ref(false);
const debugViewRef = ref<InstanceType<typeof SyncedApiDebugView> | null>(null);

const canEdit = computed(() => projectWorkbenchStore.canEdit);
const isAdmin = computed(() => projectWorkbenchStore.isAdmin);
const showChangeHistoryTab = computed(() => subscriptionStore.isOnlineFeatureAvailable());
const ancestorFolderIds = computed(() => {
  if (!props.doc._id) return [];
  return getAllAncestorIds(bannerStore.banner, props.doc._id, {
    childrenKey: 'children',
    idKey: '_id',
  });
});
const cases = computed(() => caseStore.getCases(props.doc._id));
const latestContractHash = computed(() => props.doc.syncMeta?.lastOperationHash || caseStore.latestHashByDocId[props.doc._id] || '');
const hasOutdatedCase = computed(() => {
  if (!latestContractHash.value) return false;
  return cases.value.some(c => c.baseContractHash !== latestContractHash.value && c.ignoredContractHash !== latestContractHash.value);
});

const formatSyncTime = (val?: string) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString();
};

const loadDocCases = async () => {
  if (!props.projectId || !props.doc._id || props.doc._id.startsWith('local_')) return;
  try {
    await caseStore.loadCases(props.projectId, props.doc._id);
  } catch {
    // 拦截器已提示
  }
};

const syncTabFromRouteQuery = () => {
  const queryDocId = String(route.query.docId || '');
  const subTab = String(route.query.subTab || '');
  const changeId = String(route.query.changeLogId || '');
  if (queryDocId && queryDocId === props.doc._id && subTab === 'changes' && showChangeHistoryTab.value) {
    activeTab.value = 'changes';
    highlightChangeId.value = changeId;
  }
};

watch(() => props.doc._id, () => {
  activeTab.value = 'doc';
  highlightChangeId.value = '';
  syncTabFromRouteQuery();
  void loadDocCases();
}, { immediate: true });

watch(
  () => [route.query.docId, route.query.subTab, route.query.changeLogId],
  () => {
    syncTabFromRouteQuery();
  }
);

const handleUpdateManualNote = (note: DocManualNote) => {
  httpNodeStore.httpNodeInfo.manualNote = note;
};

const handleQuickCreateCase = async () => {
  activeTab.value = 'debug';
  await nextTick();
  debugViewRef.value?.openCreateModal();
};

const handleCreateMockFromDoc = async () => {
  if (!canEdit.value || creatingMock.value || !props.projectId || !props.doc._id) return;
  creatingMock.value = true;
  try {
    const res = await request.post<
      CommonResponse<{ _id: string; name: string; method: string; url: string }>,
      CommonResponse<{ _id: string; name: string; method: string; url: string }>
    >('/api/project/mock/create_from_doc', {
      projectId: props.projectId,
      docId: props.doc._id,
    });
    const created = res.data;
    if (created?._id) {
      await bannerStore.getDocBanner({ projectId: props.projectId }).catch(() => {});
      const ancestors = getAllAncestorIds(bannerStore.banner, created._id, { idKey: '_id' });
      if (ancestors.length > 0) {
        bannerStore.changeExpandItems(Array.from(new Set([...bannerStore.defaultExpandedKeys, ...ancestors])));
      }
      projectNavStore.addNav({
        _id: created._id,
        projectId: props.projectId,
        tabType: 'httpMock',
        label: created.name,
        saved: true,
        fixed: true,
        selected: true,
        head: {
          icon: 'httpMock',
          color: '',
        },
      });
      ElMessage.success(t('已基于当前接口创建 HTTP Mock 规则'));
    }
  } catch {
    // 拦截器已提示
  } finally {
    creatingMock.value = false;
  }
};

const handleRefresh = async () => {
  refreshing.value = true;
  try {
    await httpNodeStore.getHttpNodeDetail({
      id: props.doc._id,
      projectId: props.projectId,
    });
    await loadDocCases();
  } finally {
    refreshing.value = false;
  }
};

const handleShortcutSave = () => {
  if (activeTab.value === 'debug' && canEdit.value) {
    void debugViewRef.value?.saveActiveCase();
  }
};

onMounted(() => {
  eventEmitter.on('syncedHttpNode/saveActiveCase', handleShortcutSave);
});

onUnmounted(() => {
  eventEmitter.off('syncedHttpNode/saveActiveCase', handleShortcutSave);
});
</script>

<style lang="scss" scoped>
.synced-http-node {
  height: calc(100vh - var(--apikeel-doc-nav-height));
  width: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--white);
}

.synced-header {
  padding: 12px 20px 0;
  border-bottom: 1px solid var(--gray-200);
  background: var(--white);
  flex-shrink: 0;
}

.header-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
  padding-bottom: 10px;
}

.header-title-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.method-pill {
  padding: 2px 8px;
  border-radius: 4px;
  font-size: 12px;
  font-weight: 600;
  border: 1px solid var(--gray-300);
  background: var(--gray-100);

  &.get { color: var(--el-color-success); }
  &.post { color: var(--el-color-warning); }
  &.put { color: var(--el-color-primary); }
  &.delete { color: var(--el-color-danger); }
}

.path-text {
  font-size: 14px;
  font-weight: 500;
  color: var(--gray-900);
}

.name-text {
  font-size: 12px;
  color: var(--gray-500);
}

.readonly-pill {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--gray-600);
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
}

.archived-pill,
.deprecated-pill {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--el-color-warning);
  border: 1px solid var(--el-color-warning-light-5);
  background: var(--el-color-warning-light-9);
}

.deprecated-pill {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger-light-5);
  background: var(--el-color-danger-light-9);
}

.header-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.sync-time {
  font-size: 12px;
  color: var(--gray-500);
}

.main-tabs {
  display: flex;
  align-items: center;
  gap: 20px;
}

.main-tab {
  position: relative;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 0 2px 8px;
  font-size: 13px;
  font-weight: 500;
  color: var(--gray-500);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  transition: color 0.15s;

  &:hover {
    color: var(--gray-900);
  }

  &.active {
    color: var(--gray-900);
    border-bottom-color: var(--el-color-primary);
  }
}

.tab-badge {
  padding: 0 6px;
  height: 17px;
  line-height: 17px;
  border-radius: 99px;
  font-size: 11px;
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
  color: var(--gray-600);
}

.tab-outdated-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-warning);
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>

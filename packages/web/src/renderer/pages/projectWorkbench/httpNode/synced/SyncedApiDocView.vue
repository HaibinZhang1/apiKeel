<template>
  <div class="synced-doc-view">
    <!-- 顶部概览与快捷入口 -->
    <div class="doc-overview">
      <div class="overview-left">
        <div class="doc-title">{{ doc.info.name }}</div>
        <div v-if="doc.info.description" class="doc-desc">{{ doc.info.description }}</div>
        <div class="doc-meta-row">
          <span v-if="doc.syncMeta?.tagName" class="meta-item">
            <span class="meta-label">{{ t('分组') }}：</span>
            <span class="meta-value">{{ doc.syncMeta.tagName }}</span>
          </span>
          <span v-if="effectiveBaseUrl" class="meta-item">
            <span class="meta-label">{{ t('服务地址') }}：</span>
            <span class="meta-value mono">{{ effectiveBaseUrl }}</span>
          </span>
          <span v-if="doc.item.contentType" class="meta-item">
            <span class="meta-label">Content-Type：</span>
            <span class="meta-value mono">{{ doc.item.contentType }}</span>
          </span>
          <span v-if="serverMockUrl" class="meta-item mock-meta-item">
            <span class="meta-label">{{ t('Mock 地址') }}：</span>
            <span class="meta-value mono mock-url-val">{{ serverMockUrl }}</span>
            <el-button link type="primary" size="small" class="copy-mock-btn" @click="handleCopyText(serverMockUrl)">
              <Copy :size="12" class="mr-1" />
              {{ t('复制') }}
            </el-button>
            <el-button link type="primary" size="small" class="copy-mock-btn" @click="handleOpenMockGuide">
              <BookOpen :size="12" class="mr-1" />
              {{ t('Mock 说明') }}
            </el-button>
          </span>
        </div>
      </div>
      <div class="overview-actions">
        <el-button v-if="caseCount > 0" size="small" @click="emit('goDebug')">
          {{ t('查看用例') }} ({{ caseCount }})
        </el-button>
        <el-button v-if="canEdit" size="small" :loading="creatingMock" @click="emit('createMock')">
          <Server :size="14" class="mr-1" />
          {{ t('创建 Mock 规则') }}
        </el-button>
        <el-button v-if="canEdit" type="primary" size="small" @click="emit('createCase')">
          <Plus :size="14" class="mr-1" />
          {{ t('新建调试用例') }}
        </el-button>
      </div>
    </div>

    <!-- Path 参数 -->
    <section v-if="validPaths.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('路径参数') }} (Path)</span>
      </div>
      <el-table :data="validPaths" border size="small" class="readonly-table">
        <el-table-column prop="key" :label="t('参数名')" min-width="140">
          <template #default="{ row }">
            <span class="mono font-medium">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="type" :label="t('类型')" width="100">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.type || 'string' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="required" :label="t('必填')" width="70" align="center">
          <template #default="{ row }">
            <span :class="row.required ? 'req-yes' : 'req-no'">{{ row.required ? t('是') : t('否') }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="value" :label="t('示例值')" min-width="140">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.value || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="description" :label="t('说明')" min-width="200">
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <!-- Query 参数 -->
    <section v-if="validQueryParams.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('查询参数') }} (Query)</span>
      </div>
      <el-table :data="validQueryParams" border size="small" class="readonly-table">
        <el-table-column prop="key" :label="t('参数名')" min-width="140">
          <template #default="{ row }">
            <span class="mono font-medium">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="type" :label="t('类型')" width="100">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.type || 'string' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="required" :label="t('必填')" width="70" align="center">
          <template #default="{ row }">
            <span :class="row.required ? 'req-yes' : 'req-no'">{{ row.required ? t('是') : t('否') }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="value" :label="t('示例值')" min-width="140">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.value || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="description" :label="t('说明')" min-width="200">
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <!-- 请求头 -->
    <section v-if="validHeaders.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('请求头') }} (Headers)</span>
      </div>
      <el-table :data="validHeaders" border size="small" class="readonly-table">
        <el-table-column prop="key" :label="t('参数名')" min-width="140">
          <template #default="{ row }">
            <span class="mono font-medium">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="required" :label="t('必填')" width="70" align="center">
          <template #default="{ row }">
            <span :class="row.required ? 'req-yes' : 'req-no'">{{ row.required ? t('是') : t('否') }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="value" :label="t('示例值')" min-width="160">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.value || '-' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="description" :label="t('说明')" min-width="200">
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>
    </section>

    <!-- 请求体参数 -->
    <section v-if="doc.item.requestBody.mode !== 'none'" class="doc-section">
      <div class="section-header">
        <div class="section-title-group">
          <span class="section-title">{{ t('请求体参数') }}</span>
          <span class="section-badge mono">{{ doc.item.contentType || doc.item.requestBody.mode }}</span>
        </div>
        <el-button
          v-if="doc.item.requestBody.mode === 'json' && doc.item.requestBody.rawJson"
          link
          size="small"
          @click="handleCopyText(doc.item.requestBody.rawJson)"
        >
          <Copy :size="13" class="mr-1" />
          {{ t('复制示例') }}
        </el-button>
      </div>

      <!-- JSON 请求体：字段说明表 + 示例 JSON -->
      <div
        v-if="doc.item.requestBody.mode === 'json'"
        class="body-split"
        :class="{ 'single-col': requestFields.length === 0 }"
      >
        <div v-if="requestFields.length > 0" class="fields-panel">
          <el-table :data="requestFields" border size="small" class="readonly-table">
            <el-table-column prop="path" :label="t('字段名')" min-width="140">
              <template #default="{ row }">
                <span class="mono font-medium">{{ row.path }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="type" :label="t('类型')" width="110">
              <template #default="{ row }">
                <span class="mono text-muted">{{ row.type }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="required" :label="t('必填')" width="62" align="center">
              <template #default="{ row }">
                <span :class="row.required ? 'req-yes' : 'req-no'">{{ row.required ? t('是') : t('否') }}</span>
              </template>
            </el-table-column>
            <el-table-column prop="description" :label="t('说明')" min-width="160">
              <template #default="{ row }">
                <span>{{ row.description || '-' }}</span>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <div class="code-panel">
          <SJsonEditor
            :model-value="doc.item.requestBody.rawJson || '{}'"
            read-only
            auto-height
            :min-height="180"
            :max-height="460"
            :config="{ fontSize: 13, language: 'json' }"
          />
        </div>
      </div>

      <!-- FormData / Urlencoded -->
      <el-table
        v-else-if="doc.item.requestBody.mode === 'formdata' || doc.item.requestBody.mode === 'urlencoded'"
        :data="bodyFormParams"
        border
        size="small"
        class="readonly-table"
      >
        <el-table-column prop="key" :label="t('参数名')" min-width="150">
          <template #default="{ row }">
            <span class="mono font-medium">{{ row.key }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="type" :label="t('类型')" width="100">
          <template #default="{ row }">
            <span class="mono text-muted">{{ row.type || 'string' }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="required" :label="t('必填')" width="70" align="center">
          <template #default="{ row }">
            <span :class="row.required ? 'req-yes' : 'req-no'">{{ row.required ? t('是') : t('否') }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="description" :label="t('说明')" min-width="200">
          <template #default="{ row }">
            <span>{{ row.description || '-' }}</span>
          </template>
        </el-table-column>
      </el-table>

      <!-- Raw -->
      <div v-else-if="doc.item.requestBody.mode === 'raw'" class="code-panel">
        <SJsonEditor
          :model-value="doc.item.requestBody.raw?.data || ''"
          read-only
          auto-height
          :min-height="140"
          :max-height="360"
          :config="{ fontSize: 13, language: 'plaintext' }"
        />
      </div>
    </section>

    <!-- 返回数据结构 -->
    <section class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('返回数据结构') }}</span>
      </div>
      <div v-if="doc.item.responseParams.length === 0" class="empty-hint">
        {{ t('暂无返回结构定义') }}
      </div>
      <div v-else class="response-list">
        <div
          v-for="(resp, idx) in doc.item.responseParams"
          :key="resp._id || idx"
          class="response-block"
        >
          <div class="response-block-head">
            <div class="response-meta">
              <span class="status-pill mono" :class="resp.statusCode >= 400 ? 'is-err' : 'is-ok'">
                {{ resp.statusCode }}
              </span>
              <span class="resp-title">{{ resp.title }}</span>
              <span class="resp-mime mono">{{ resp.value?.dataType || 'application/json' }}</span>
            </div>
            <el-button
              v-if="resp.value?.strJson || resp.value?.text"
              link
              size="small"
              @click="handleCopyText(resp.value?.strJson || resp.value?.text || '')"
            >
              <Copy :size="13" class="mr-1" />
              {{ t('复制') }}
            </el-button>
          </div>
          <div class="code-panel">
            <SJsonEditor
              :model-value="resp.value?.strJson || resp.value?.text || '{}'"
              read-only
              auto-height
              :min-height="120"
              :max-height="400"
              :config="{ fontSize: 13, language: resp.value?.strJson ? 'json' : 'plaintext' }"
            />
          </div>
        </div>
      </div>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent } from 'vue';
import { useI18n } from 'vue-i18n';
import { BookOpen, Copy, Plus, Server } from 'lucide-vue-next';
import { ElMessage } from 'element-plus';
import { copyTextToClipboard } from '@/helper';
import { appSettingsCache } from '@/cache/settings/appSettingsCache';
import { useEnvironment } from '@/store/projectWorkbench/environmentStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import type { HttpNode } from '@src/types';

const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'));

const props = defineProps<{
  doc: HttpNode;
  caseCount: number;
  canEdit: boolean;
  creatingMock?: boolean;
}>();

const emit = defineEmits<{
  (e: 'goDebug'): void;
  (e: 'createCase'): void;
  (e: 'createMock'): void;
}>();

const { t } = useI18n();
const environmentStore = useEnvironment();
const projectNavStore = useProjectNav();
const projectWorkbenchStore = useProjectWorkbench();

const effectiveBaseUrl = computed(() => {
  return environmentStore.activeEnvironment?.baseUrl?.trim() || props.doc.item.url.prefix || '';
});

const serverMockUrl = computed(() => {
  if (!projectWorkbenchStore.mockSummary.enabled) return '';
  const serverUrl = appSettingsCache.getServerUrl().replace(/\/+$/, '');
  const origin = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const projectId = props.doc.projectId || projectWorkbenchStore.projectId || '';
  const rawPath = (props.doc.item.url.path || '').trim();
  const normalizedPath = rawPath ? (rawPath.startsWith('/') ? rawPath : `/${rawPath}`) : '/';
  return `${origin}/api/mock/${projectId}${normalizedPath}`;
});

const validPaths = computed(() => (props.doc.item.paths || []).filter(p => Boolean(p?.key?.trim())));
const validQueryParams = computed(() => (props.doc.item.queryParams || []).filter(p => Boolean(p?.key?.trim())));
const validHeaders = computed(() => (props.doc.item.headers || []).filter(p => Boolean(p?.key?.trim())));
const requestFields = computed(() => props.doc.syncMeta?.requestFields || []);
const bodyFormParams = computed(() => {
  const list = props.doc.item.requestBody.mode === 'formdata'
    ? props.doc.item.requestBody.formdata
    : props.doc.item.requestBody.urlencoded;
  return (list || []).filter(p => Boolean(p?.key?.trim()));
});

const handleCopyText = async (text: string) => {
  const ok = await copyTextToClipboard(text);
  if (ok) {
    ElMessage.success(t('复制成功'));
  } else {
    ElMessage.error(t('复制失败'));
  }
};

const handleOpenMockGuide = () => {
  const projectId = props.doc.projectId || projectWorkbenchStore.projectId || '';
  if (!projectId) return;
  projectWorkbenchStore.setPendingServerMockTab('guide');
  projectNavStore.addNav({
    _id: 'serverMock',
    projectId,
    tabType: 'serverMock',
    label: t('Mock 服务'),
    head: {
      icon: '',
      color: '',
    },
    saved: true,
    fixed: true,
    selected: true,
  });
};
</script>

<style lang="scss" scoped>
.synced-doc-view {
  flex: 1;
  overflow-y: auto;
  padding: 18px 24px 36px;
  background: var(--white);
}

.doc-overview {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--gray-200);
}

.overview-left {
  min-width: 0;
  flex: 1;
}

.doc-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--gray-900);
  line-height: 1.4;
}

.doc-desc {
  margin-top: 6px;
  font-size: 13px;
  color: var(--gray-600);
  line-height: 1.6;
  white-space: pre-wrap;
}

.doc-meta-row {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  font-size: 12px;
}

.meta-label {
  color: var(--gray-500);
  white-space: nowrap;
  flex-shrink: 0;
}

.meta-value {
  color: var(--gray-800);
}

.mock-meta-item {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.mock-url-val {
  color: var(--theme-color, #409eff);
  word-break: break-all;
}

.copy-mock-btn {
  padding: 0 4px;
  height: auto;
}

.overview-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.doc-section {
  margin-top: 20px;
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 10px;
}

.section-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--gray-800);
}

.section-badge {
  font-size: 12px;
  color: var(--gray-500);
}

.body-split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 14px;
  align-items: start;

  &.single-col {
    grid-template-columns: minmax(0, 1fr);
  }

  @media (max-width: 1120px) {
    grid-template-columns: minmax(0, 1fr);
  }
}

.code-panel {
  border: 1px solid var(--gray-200);
  border-radius: 6px;
  overflow: hidden;
  background: var(--white);
}

.readonly-table {
  width: 100%;
}

.response-list {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.response-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 8px;
}

.response-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
}

.status-pill {
  padding: 1px 7px;
  border-radius: 4px;
  font-weight: 600;
  font-size: 12px;
  border: 1px solid var(--gray-300);

  &.is-ok {
    color: var(--el-color-success);
    border-color: var(--el-color-success-light-5);
    background: var(--el-color-success-light-9);
  }

  &.is-err {
    color: var(--el-color-danger);
    border-color: var(--el-color-danger-light-5);
    background: var(--el-color-danger-light-9);
  }
}

.resp-title {
  color: var(--gray-800);
  font-weight: 500;
}

.resp-mime {
  color: var(--gray-500);
}

.empty-hint {
  font-size: 12px;
  color: var(--gray-500);
  padding: 16px 0;
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}

.font-medium {
  font-weight: 500;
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

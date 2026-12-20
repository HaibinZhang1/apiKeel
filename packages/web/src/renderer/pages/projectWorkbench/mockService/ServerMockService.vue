<template>
  <div v-loading="loading" class="server-mock-page">
    <!-- 顶部概览与 Mock 根地址 -->
    <div class="mock-header-card">
      <div class="header-main">
        <div class="title-row">
          <h2 class="page-title">{{ t('Mock 服务') }}</h2>
          <el-tag :type="form.enabled ? 'success' : 'info'" size="small" effect="plain">
            {{ form.enabled ? t('已开启') : t('未开启') }}
          </el-tag>
          <el-tag v-if="form.enabled && hasTokenConfigured" type="warning" size="small" effect="plain">
            {{ t('已启用 Token 校验') }}
          </el-tag>
          <el-button
            size="small"
            plain
            class="guide-shortcut-btn"
            @click="activeTab = 'guide'"
          >
            <BookOpen :size="13" class="mr-1" />
            {{ t('使用说明') }}
          </el-button>
        </div>
        <p class="page-desc">
          {{ t('将联调地址的 BaseURL 指向下方 Mock 根地址即可直接获取模拟返回数据，支持自定义 Mock 节点、调试用例响应示例与接口文档自动生成三级命中。') }}
        </p>
      </div>
      <div class="base-url-bar">
        <span class="base-url-label">{{ t('Mock 根地址') }}</span>
        <code class="base-url-value">{{ mockBaseUrl }}</code>
        <el-button size="small" @click="handleCopyText(mockBaseUrl)">
          <Copy :size="13" class="mr-1" />
          {{ t('复制地址') }}
        </el-button>
      </div>
    </div>

    <el-tabs v-model="activeTab" class="mock-tabs">
      <!-- Tab 1: 服务配置 -->
      <el-tab-pane :label="t('服务配置')" name="config">
        <div class="config-body">
          <el-alert
            v-if="!permissions.canEditConfig"
            type="info"
            :closable="false"
            show-icon
            class="mb-4"
            :title="t('仅项目管理员可修改 Mock 服务配置，你当前为只读查看模式')"
          />

          <el-form label-width="180px" label-position="left" class="mock-form" :disabled="!permissions.canEditConfig">
            <div class="section-heading">{{ t('基础设置') }}</div>

            <el-form-item :label="t('启用服务端 Mock')">
              <el-switch v-model="form.enabled" />
              <span class="field-hint">{{ t('开启后，/api/mock/{projectId}/... 允许前端与下游系统免登录调用') }}</span>
            </el-form-item>

            <el-form-item :label="t('访问校验 Token')">
              <div class="token-row">
                <el-input
                  v-model="form.token"
                  :placeholder="permissions.canEditConfig ? t('留空表示免 Token 直接访问；填写后需在请求头传 x-mock-token') : t('已隐藏')"
                  clearable
                  class="token-input"
                />
                <el-button v-if="permissions.canEditConfig" @click="handleGenerateToken">
                  {{ t('随机生成') }}
                </el-button>
                <el-button v-if="permissions.canEditConfig && form.token" @click="handleCopyText(form.token)">
                  {{ t('复制') }}
                </el-button>
              </div>
              <div class="field-hint">{{ t('配置后，调用方需携带请求头 x-mock-token 或查询参数 _mockToken') }}</div>
            </el-form-item>

            <el-form-item :label="t('智能回退策略')">
              <div class="fallback-group">
                <el-checkbox v-model="form.fallbackToDebugCase">
                  {{ t('未命中自定义 Mock 节点时，自动返回接口「调试用例」已保存的响应示例') }}
                </el-checkbox>
                <el-checkbox v-model="form.fallbackToDocSchema">
                  {{ t('无调试用例示例时，自动按接口文档（OpenAPI 响应结构）生成 JSON') }}
                </el-checkbox>
              </div>
              <div class="field-hint">
                {{ t('命中优先级：自定义 HTTP Mock 节点 > 调试用例响应示例 > 接口文档响应结构；调用方可通过请求头 x-mock-case 指定具体场景名') }}
              </div>
            </el-form-item>

            <el-divider />
            <div class="section-heading">{{ t('响应报文封装（三层结构）') }}</div>

            <el-form-item :label="t('自动封装业务响应体')">
              <el-switch v-model="form.responseEnvelope.enabled" />
              <span class="field-hint">{{ t('开启后，Mock 返回 JSON 时自动将业务体包入 commonHeader / bizHeader / bizBody') }}</span>
            </el-form-item>

            <template v-if="form.responseEnvelope.enabled">
              <el-form-item :label="t('业务体字段名')">
                <el-input v-model="form.responseEnvelope.bodyField" style="max-width: 240px" placeholder="bizBody" />
              </el-form-item>

              <el-form-item :label="t('防重复封装')">
                <el-checkbox v-model="form.responseEnvelope.autoDetectWrapped">
                  {{ t('若响应体已包含 commonHeader 与业务体字段（如真实联调保存的响应示例），自动跳过二次封装') }}
                </el-checkbox>
              </el-form-item>

              <el-form-item :label="t('公共头模板 (commonHeader)')">
                <div class="template-editor-wrap">
                  <el-input
                    v-model="form.responseEnvelope.commonHeaderTemplate"
                    type="textarea"
                    :rows="6"
                    spellcheck="false"
                    class="mono-textarea"
                  />
                </div>
              </el-form-item>

              <el-form-item :label="t('业务头模板 (bizHeader)')">
                <div class="template-editor-wrap">
                  <el-input
                    v-model="form.responseEnvelope.bizHeaderTemplate"
                    type="textarea"
                    :rows="4"
                    spellcheck="false"
                    class="mono-textarea"
                  />
                </div>
                <div class="field-hint">
                  {{ t('支持内置变量：') }}
                  <code>&#123;&#123;$isoTime&#125;&#125;</code>、
                  <code>&#123;&#123;$timestamp&#125;&#125;</code>、
                  <code>&#123;&#123;$date&#125;&#125;</code>、
                  <code>&#123;&#123;$datetime&#125;&#125;</code>、
                  <code>&#123;&#123;$uuid&#125;&#125;</code>、
                  <code>&#123;&#123;$randomInt&#125;&#125;</code>、
                  <code>&#123;&#123;$reqSeqNo&#125;&#125;</code>（回显入参流水号）、
                  <code>&#123;&#123;$sceneCode&#125;&#125;</code>（回显场景码）；
                  {{ t('支持动态回填任意入参：') }}
                  <code>&#123;&#123;$body.bizBody.xxx&#125;&#125;</code>、
                  <code>&#123;&#123;$query.xxx&#125;&#125;</code>、
                  <code>&#123;&#123;$header.xxx&#125;&#125;</code>、
                  <code>&#123;&#123;$path.xxx&#125;&#125;</code>（{{ t('支持写默认值，如') }} <code>&#123;&#123;$body.bizBody.name | 匿名&#125;&#125;</code>）
                </div>
              </el-form-item>
            </template>

            <el-form-item v-if="permissions.canEditConfig" class="mt-4">
              <el-button type="primary" :loading="saving" @click="handleSaveConfig">
                {{ t('保存配置') }}
              </el-button>
              <el-button @click="fetchConfig">{{ t('重置') }}</el-button>
            </el-form-item>
          </el-form>
        </div>
      </el-tab-pane>

      <!-- Tab 2: 调用日志 -->
      <el-tab-pane :label="t('调用日志')" name="logs">
        <div class="logs-toolbar">
          <div class="logs-filters">
            <el-input
              v-model="logFilters.keyword"
              :placeholder="t('搜索请求路径 / 命中名称 / 客户端 IP')"
              clearable
              size="small"
              style="width: 260px"
              @keyup.enter="handleSearchLogs"
            />
            <el-select v-model="logFilters.method" :placeholder="t('全部方法')" clearable size="small" style="width: 110px" @change="handleSearchLogs">
              <el-option v-for="m in ['GET', 'POST', 'PUT', 'DELETE', 'PATCH']" :key="m" :label="m" :value="m" />
            </el-select>
            <el-select v-model="logFilters.matchedSource" :placeholder="t('全部来源')" clearable size="small" style="width: 140px" @change="handleSearchLogs">
              <el-option :label="t('Mock 节点')" value="mockNode" />
              <el-option :label="t('调试用例')" value="debugCase" />
              <el-option :label="t('接口文档')" value="docSchema" />
              <el-option :label="t('未命中')" value="miss" />
              <el-option :label="t('鉴权失败')" value="authFailed" />
              <el-option :label="t('服务关闭')" value="disabled" />
            </el-select>
            <el-button size="small" type="primary" :loading="logsLoading" @click="handleSearchLogs">
              {{ t('查询') }}
            </el-button>
          </div>
          <div class="logs-actions">
            <el-button size="small" :loading="logsLoading" @click="fetchLogs">
              {{ t('刷新') }}
            </el-button>
            <el-button v-if="permissions.canClearLogs" size="small" type="danger" plain @click="handleClearLogs">
              {{ t('清空日志') }}
            </el-button>
          </div>
        </div>

        <el-table v-loading="logsLoading" :data="logs" border stripe size="small" class="logs-table">
          <el-table-column :label="t('时间')" width="158">
            <template #default="{ row }">
              <span class="mono">{{ formatTime(row.createdAt) }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('方法')" width="78" align="center">
            <template #default="{ row }">
              <el-tag size="small" effect="plain">{{ row.method }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="requestPath" :label="t('请求路径')" min-width="200" show-overflow-tooltip>
            <template #default="{ row }">
              <span class="mono">{{ row.requestPath }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('命中来源')" width="110" align="center">
            <template #default="{ row }">
              <el-tag :type="getSourceTagType(row.matchedSource)" size="small" effect="light">
                {{ getSourceLabel(row.matchedSource) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('命中规则 / 用例')" min-width="170" show-overflow-tooltip>
            <template #default="{ row }">
              <span>{{ row.matchedTargetName || '-' }}</span>
              <span v-if="row.matchedBranchName" class="branch-sub"> / {{ row.matchedBranchName }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('状态码')" width="78" align="center">
            <template #default="{ row }">
              <el-tag :type="row.statusCode >= 400 ? 'danger' : 'success'" size="small">
                {{ row.statusCode }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('封装')" width="70" align="center">
            <template #default="{ row }">
              <span>{{ row.envelopeApplied ? t('是') : '-' }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('耗时')" width="84" align="right">
            <template #default="{ row }">
              <span class="mono">{{ row.durationMs }}ms</span>
            </template>
          </el-table-column>
          <el-table-column :label="t('操作')" width="78" align="center" fixed="right">
            <template #default="{ row }">
              <el-button link type="primary" size="small" @click="openLogDetail(row)">
                {{ t('详情') }}
              </el-button>
            </template>
          </el-table-column>
        </el-table>

        <div class="logs-pagination">
          <span class="ttl-hint">{{ t('日志保留最近 7 天，过期自动清理') }}</span>
          <el-pagination
            v-model:current-page="logPage.pageNum"
            v-model:page-size="logPage.pageSize"
            :total="logPage.total"
            :page-sizes="[20, 50, 100]"
            layout="total, sizes, prev, pager, next"
            size="small"
            @current-change="fetchLogs"
            @size-change="handleSearchLogs"
          />
        </div>
      </el-tab-pane>

      <!-- Tab 3: 使用说明 -->
      <el-tab-pane :label="t('使用说明')" name="guide">
        <MockGuidePanel :mock-base-url="mockBaseUrl" hide-base-url-bar />
      </el-tab-pane>
    </el-tabs>

    <!-- 日志详情弹窗 -->
    <el-dialog v-model="detailVisible" :title="t('Mock 调用详情')" width="760px" destroy-on-close>
      <div v-if="activeLog" class="log-detail">
        <div class="detail-meta">
          <div><strong>{{ t('请求') }}：</strong><span class="mono">{{ activeLog.method }} {{ activeLog.requestPath }}</span></div>
          <div><strong>{{ t('客户端 IP') }}：</strong><span class="mono">{{ activeLog.clientIp || '-' }}</span></div>
          <div><strong>{{ t('命中说明') }}：</strong>{{ activeLog.note || '-' }}</div>
          <div><strong>{{ t('状态码 / 耗时') }}：</strong>{{ activeLog.statusCode }} / {{ activeLog.durationMs }}ms</div>
        </div>
        <div class="detail-block">
          <div class="detail-block-title">{{ t('请求体') }}</div>
          <pre class="detail-pre">{{ activeLog.requestBodySummary || t('(空)') }}</pre>
        </div>
        <div class="detail-block">
          <div class="detail-block-title">{{ t('返回响应体') }}</div>
          <pre class="detail-pre">{{ activeLog.responseBodySummary || t('(空)') }}</pre>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { BookOpen, Copy } from 'lucide-vue-next';
import { ElMessage } from 'element-plus';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import { request } from '@/api/api';
import { copyTextToClipboard } from '@/helper';
import { appSettingsCache } from '@/cache/settings/appSettingsCache';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import MockGuidePanel from './MockGuidePanel.vue';
import type { CommonResponse, ProjectMockConfigData, ServerMockLogItem } from '@src/types';

const { t } = useI18n();
const route = useRoute();
const projectWorkbenchStore = useProjectWorkbench();

const projectId = computed(() => (route.query.id as string) || projectWorkbenchStore.projectId || '');
const activeTab = ref<'config' | 'logs' | 'guide'>('config');
const loading = ref(false);
const saving = ref(false);
const logsLoading = ref(false);
const hasTokenConfigured = ref(false);

const permissions = reactive({
  canEditConfig: false,
  canClearLogs: false,
});

const form = reactive({
  enabled: false,
  token: '',
  fallbackToDebugCase: true,
  fallbackToDocSchema: true,
  responseEnvelope: {
    enabled: false,
    bodyField: 'bizBody',
    commonHeaderTemplate: JSON.stringify(
      {
        retCode: '000000',
        retMsg: '交易成功',
        respTime: '{{$isoTime}}',
        reqSeqNo: '{{$reqSeqNo}}',
      },
      null,
      2
    ),
    bizHeaderTemplate: JSON.stringify(
      {
        sceneCode: '{{$sceneCode}}',
        mock: true,
      },
      null,
      2
    ),
    autoDetectWrapped: true,
  },
});

const mockBaseUrl = computed(() => {
  const serverUrl = appSettingsCache.getServerUrl().replace(/\/+$/, '');
  const origin = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  return `${origin}/api/mock/${projectId.value}`;
});

const logs = ref<ServerMockLogItem[]>([]);
const logFilters = reactive({
  keyword: '',
  method: '',
  matchedSource: '',
});
const logPage = reactive({
  pageNum: 1,
  pageSize: 20,
  total: 0,
});

const detailVisible = ref(false);
const activeLog = ref<ServerMockLogItem | null>(null);

const formatTime = (val?: string) => (val ? dayjs(val).format('YYYY-MM-DD HH:mm:ss') : '-');

const getSourceLabel = (source: ServerMockLogItem['matchedSource']) => {
  const map: Record<ServerMockLogItem['matchedSource'], string> = {
    mockNode: t('Mock 节点'),
    debugCase: t('调试用例'),
    docSchema: t('接口文档'),
    miss: t('未命中'),
    authFailed: t('鉴权失败'),
    disabled: t('服务关闭'),
  };
  return map[source] || source;
};

const getSourceTagType = (source: ServerMockLogItem['matchedSource']): 'success' | 'primary' | 'warning' | 'danger' | 'info' => {
  if (source === 'mockNode') return 'success';
  if (source === 'debugCase') return 'primary';
  if (source === 'docSchema') return 'info';
  if (source === 'miss' || source === 'disabled') return 'warning';
  return 'danger';
};

const handleCopyText = async (text: string) => {
  const ok = await copyTextToClipboard(text);
  if (ok) {
    ElMessage.success(t('复制成功'));
  } else {
    ElMessage.error(t('复制失败'));
  }
};

const handleGenerateToken = () => {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let token = 'mk_';
  for (let i = 0; i < 24; i += 1) {
    token += chars[Math.floor(Math.random() * chars.length)];
  }
  form.token = token;
};

const applyConfigData = (data: ProjectMockConfigData) => {
  form.enabled = Boolean(data.enabled);
  form.token = data.token || '';
  hasTokenConfigured.value = Boolean(data.hasToken);
  form.fallbackToDebugCase = data.fallbackToDebugCase !== false;
  form.fallbackToDocSchema = data.fallbackToDocSchema !== false;
  if (data.responseEnvelope) {
    form.responseEnvelope.enabled = Boolean(data.responseEnvelope.enabled);
    form.responseEnvelope.bodyField = data.responseEnvelope.bodyField || 'bizBody';
    form.responseEnvelope.commonHeaderTemplate = data.responseEnvelope.commonHeaderTemplate || '{}';
    form.responseEnvelope.bizHeaderTemplate = data.responseEnvelope.bizHeaderTemplate || '{}';
    form.responseEnvelope.autoDetectWrapped = data.responseEnvelope.autoDetectWrapped !== false;
  }
  permissions.canEditConfig = Boolean(data.permissions?.canEditConfig);
  permissions.canClearLogs = Boolean(data.permissions?.canClearLogs);
  projectWorkbenchStore.setMockSummary({
    enabled: form.enabled,
    hasToken: hasTokenConfigured.value,
    responseEnvelopeEnabled: form.responseEnvelope.enabled,
  });
};

const fetchConfig = async () => {
  if (!projectId.value) return;
  loading.value = true;
  try {
    const res = await request.get<CommonResponse<ProjectMockConfigData>, CommonResponse<ProjectMockConfigData>>(
      '/api/project/mock/config',
      { params: { projectId: projectId.value } }
    );
    if (res.data) {
      applyConfigData(res.data);
    }
  } finally {
    loading.value = false;
  }
};

const handleSaveConfig = async () => {
  if (!projectId.value || !permissions.canEditConfig) return;
  saving.value = true;
  try {
    const res = await request.put<CommonResponse<ProjectMockConfigData>, CommonResponse<ProjectMockConfigData>>(
      '/api/project/mock/config',
      {
        projectId: projectId.value,
        enabled: form.enabled,
        token: form.token,
        fallbackToDebugCase: form.fallbackToDebugCase,
        fallbackToDocSchema: form.fallbackToDocSchema,
        responseEnvelope: {
          enabled: form.responseEnvelope.enabled,
          bodyField: form.responseEnvelope.bodyField.trim() || 'bizBody',
          commonHeaderTemplate: form.responseEnvelope.commonHeaderTemplate,
          bizHeaderTemplate: form.responseEnvelope.bizHeaderTemplate,
          autoDetectWrapped: form.responseEnvelope.autoDetectWrapped,
        },
      }
    );
    if (res.data) {
      applyConfigData(res.data);
    }
    ElMessage.success(t('Mock 服务配置已保存'));
  } finally {
    saving.value = false;
  }
};

const fetchLogs = async () => {
  if (!projectId.value) return;
  logsLoading.value = true;
  try {
    const res = await request.get<
      CommonResponse<{ total: number; rows: ServerMockLogItem[] }>,
      CommonResponse<{ total: number; rows: ServerMockLogItem[] }>
    >('/api/project/mock/logs', {
      params: {
        projectId: projectId.value,
        keyword: logFilters.keyword.trim() || undefined,
        method: logFilters.method || undefined,
        matchedSource: logFilters.matchedSource || undefined,
        pageNum: logPage.pageNum,
        pageSize: logPage.pageSize,
      },
    });
    logs.value = res.data?.rows || [];
    logPage.total = res.data?.total || 0;
  } finally {
    logsLoading.value = false;
  }
};

const handleSearchLogs = () => {
  logPage.pageNum = 1;
  fetchLogs();
};

const handleClearLogs = async () => {
  if (!projectId.value || !permissions.canClearLogs) return;
  try {
    await ClConfirm({
      title: t('清空日志'),
      content: t('确定清空当前项目的全部服务端 Mock 调用日志吗？'),
      type: 'warning',
    });
    await request.delete('/api/project/mock/logs', {
      data: { projectId: projectId.value },
    });
    ElMessage.success(t('已清空调用日志'));
    fetchLogs();
  } catch {
    // 用户取消
  }
};

const openLogDetail = (row: ServerMockLogItem) => {
  activeLog.value = row;
  detailVisible.value = true;
};

watch(activeTab, (tab) => {
  if (tab === 'logs') {
    fetchLogs();
  }
});

watch(projectId, () => {
  fetchConfig();
  if (activeTab.value === 'logs') {
    fetchLogs();
  }
});

watch(
  () => projectWorkbenchStore.pendingServerMockTab,
  (targetTab) => {
    if (targetTab) {
      activeTab.value = targetTab;
      projectWorkbenchStore.setPendingServerMockTab(null);
    }
  },
  { immediate: true }
);

onMounted(() => {
  fetchConfig();
});
</script>

<style lang="scss" scoped>
.server-mock-page {
  height: calc(100vh - var(--apikeel-header-height) - var(--apikeel-doc-nav-height));
  overflow-y: auto;
  padding: 20px 24px 36px;
  background: var(--white);
}

.mock-header-card {
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  padding: 16px 20px;
  margin-bottom: 16px;
  background: var(--gray-50, #fafafa);
}

.title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}

.guide-shortcut-btn {
  margin-left: auto;
}

.page-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--gray-900);
}

.page-desc {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--gray-600);
  line-height: 1.5;
}

.base-url-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--white);
  border: 1px solid var(--gray-200);
}

.base-url-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--gray-600);
}

.base-url-value {
  flex: 1;
  min-width: 240px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 13px;
  color: var(--theme-color, #409eff);
  word-break: break-all;
}

.config-body {
  max-width: 880px;
  padding-top: 8px;
}

.section-heading {
  font-size: 14px;
  font-weight: 600;
  color: var(--gray-800);
  margin: 4px 0 14px;
}

.token-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  max-width: 560px;
}

.token-input {
  flex: 1;
}

.fallback-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.mock-form :deep(.el-checkbox) {
  height: auto;
  align-items: flex-start;
  white-space: normal;
  margin-right: 0;
}

.mock-form :deep(.el-checkbox__input) {
  margin-top: 3px;
}

.mock-form :deep(.el-checkbox__label) {
  white-space: normal;
  line-height: 1.5;
}

.field-hint {
  margin-top: 4px;
  font-size: 12px;
  color: var(--gray-500);
  line-height: 1.5;
  margin-left: 8px;

  code {
    padding: 1px 4px;
    border-radius: 3px;
    background: var(--gray-100);
    color: var(--gray-700);
    font-size: 12px;
  }
}

.template-editor-wrap {
  width: 100%;
  max-width: 600px;
}

.mono-textarea :deep(textarea) {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  line-height: 1.5;
}

.logs-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.logs-filters,
.logs-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.logs-table {
  width: 100%;
}

.branch-sub {
  color: var(--gray-500);
  font-size: 12px;
}

.logs-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 12px;
  flex-wrap: wrap;
  gap: 8px;
}

.ttl-hint {
  font-size: 12px;
  color: var(--gray-500);
}

.mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
}

.log-detail {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-meta {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px 16px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--gray-50, #fafafa);
  border: 1px solid var(--gray-200);
  font-size: 13px;
}

.detail-block-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--gray-700);
  margin-bottom: 6px;
}

.detail-pre {
  margin: 0;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--gray-50, #f7f8fa);
  border: 1px solid var(--gray-200);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.5;
  max-height: 240px;
  overflow: auto;
  white-space: pre-wrap;
  word-break: break-all;
}
</style>

<template>
  <div v-loading="loading" class="openapi-sync-page">
    <!-- 顶部状态与快捷操作 -->
    <div class="sync-header">
      <div class="sync-title-wrap">
        <div class="sync-title-row">
          <h3 class="sync-title">{{ t('OpenAPI 同步与报文封装') }}</h3>
          <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
          <el-tag v-if="form.enabled" type="success" effect="plain" size="small">
            {{ t('定时已开启') }} · {{ form.cronExpression }}
          </el-tag>
          <el-tag v-else type="info" effect="plain" size="small">
            {{ t('定时未开启') }}
          </el-tag>
        </div>
        <div class="sync-meta-row">
          <span>{{ t('上次同步') }}：{{ formatTime(syncMeta.lastSyncAt) }}</span>
          <span v-if="syncMeta.nextRunAt">{{ t('下次定时') }}：{{ formatTime(syncMeta.nextRunAt) }}</span>
          <span v-if="syncMeta.consecutiveFailures > 0" class="failure-count">
            {{ t('连续失败 {n} 次', { n: syncMeta.consecutiveFailures }) }}
          </span>
        </div>
      </div>
      <div class="sync-actions">
        <el-button
          v-if="permissions.canTriggerSync"
          :loading="testing"
          @click="handleTestConnection"
        >
          {{ t('测试连接') }}
        </el-button>
        <el-button
          v-if="permissions.canTriggerSync"
          type="success"
          :loading="syncing"
          @click="handleRunSync(false)"
        >
          {{ t('立即同步') }}
        </el-button>
        <el-button
          v-if="permissions.canTriggerSync"
          plain
          :loading="syncing"
          @click="handleRunSync(true)"
        >
          {{ t('强制全量同步') }}
        </el-button>
        <el-button
          v-if="permissions.canEditConfig"
          type="primary"
          :loading="saving"
          @click="handleSaveConfig"
        >
          {{ t('保存配置') }}
        </el-button>
      </div>
    </div>

    <el-alert
      v-if="syncMeta.lastSyncStatus === 'failed' && syncMeta.lastErrorMessage"
      type="error"
      show-icon
      :closable="false"
      class="mb-3"
      :title="t('最近一次同步失败')"
      :description="syncMeta.lastErrorMessage"
    />

    <el-alert
      v-if="!permissions.canEditConfig"
      type="info"
      show-icon
      :closable="false"
      class="mb-3"
      :title="permissions.canTriggerSync
        ? t('当前为读写权限：可测试连接与触发同步，修改同步或封装配置需项目管理员权限（自定义 Header 已脱敏）')
        : t('当前为只读权限：仅可查看配置与同步历史（自定义 Header 已脱敏）')"
    />

    <el-tabs v-model="activeTab" class="sync-tabs" @tab-change="handleTabChange">
      <!-- Tab 1: 自动同步配置 -->
      <el-tab-pane :label="t('自动同步配置')" name="sync">
        <el-alert
          v-if="testResult"
          :type="testResult.ok ? 'success' : 'error'"
          show-icon
          class="mb-3"
          :title="testResult.ok
            ? t('连接成功（OpenAPI {ver}，耗时 {ms}ms）', { ver: testResult.openApiVersion, ms: testResult.durationMs })
            : t('连接失败（耗时 {ms}ms）', { ms: testResult.durationMs })"
          :description="testResult.ok
            ? t('共发现 {total} 个接口，过滤 {filtered} 个，将同步 {active} 个，分组：{tags}，项目 BaseURL：{baseUrl}', {
              total: testResult.totalOperations,
              filtered: testResult.filteredOperations,
              active: testResult.activeOperations,
              tags: (testResult.tags || []).join('、') || '-',
              baseUrl: testResult.effectiveBaseUrl,
            })
            : testResult.errorMessage"
          @close="testResult = null"
        />

        <el-form
          label-width="150px"
          class="sync-form"
          :disabled="!permissions.canEditConfig"
        >
          <el-form-item :label="t('启用定时同步')">
            <el-switch v-model="form.enabled" />
            <span class="form-hint ml-3">
              {{ t('自动同步生成的接口文档为只读；调试参数与响应示例独立保存，不会被同步覆盖') }}
            </span>
          </el-form-item>

          <el-form-item :label="t('OpenAPI 文档地址')" required>
            <el-input
              v-model="form.sourceUrl"
              :placeholder="t('例如 http://10.10.20.15:8081/v3/api-docs')"
              clearable
            />
          </el-form-item>

          <el-form-item :label="t('BaseURL 覆盖')">
            <el-input
              v-model="form.baseUrlOverride"
              :placeholder="t('留空则自动取文档地址的协议+主机+端口，并同步改写默认测试环境')"
              clearable
            />
          </el-form-item>

          <el-form-item :label="t('Cron 定时规则')">
            <div class="cron-row">
              <el-input
                v-model="form.cronExpression"
                class="cron-input"
                placeholder="*/30 * * * *"
              />
              <div class="cron-presets">
                <el-button size="small" @click="form.cronExpression = '*/10 * * * *'">{{ t('每 10 分钟') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '*/30 * * * *'">{{ t('每 30 分钟') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '0 * * * *'">{{ t('每小时') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '0 2 * * *'">{{ t('每天 02:00') }}</el-button>
              </div>
            </div>
            <div class="form-hint">
              {{ t('仅支持标准 5 位 Cron（分 时 日 月 周），最小触发间隔 ≥ 5 分钟，时区默认 Asia/Shanghai') }}
            </div>
          </el-form-item>

          <el-form-item :label="t('排除路径前缀')">
            <div class="prefix-wrap">
              <div class="prefix-tags">
                <el-tag
                  v-for="(prefix, idx) in form.excludePathPrefixes"
                  :key="prefix"
                  :closable="permissions.canEditConfig"
                  class="mr-2 mb-1"
                  @close="removePrefix(idx)"
                >
                  {{ prefix }}
                </el-tag>
                <el-input
                  v-if="permissions.canEditConfig"
                  v-model="newPrefixInput"
                  size="small"
                  class="prefix-input"
                  :placeholder="t('输入前缀后回车，如 /acmp')"
                  @keyup.enter="addPrefix"
                />
                <el-button
                  v-if="permissions.canEditConfig"
                  size="small"
                  @click="addPrefix"
                >
                  {{ t('添加') }}
                </el-button>
                <el-button
                  v-if="permissions.canEditConfig && !form.excludePathPrefixes.includes('/acmp')"
                  size="small"
                  link
                  type="primary"
                  @click="quickAddPrefix('/acmp')"
                >
                  + /acmp
                </el-button>
              </div>
              <div class="form-hint">
                {{ t('用于过滤双路径重复暴露的接口（如同时暴露 /api/... 与 /acmp/...）') }}
              </div>
            </div>
          </el-form-item>

          <el-form-item :label="t('默认分组目录')">
            <el-input v-model="form.defaultFolderName" class="short-input" />
            <span class="form-hint ml-3">{{ t('接口缺少 operation.tags 时归入该目录') }}</span>
          </el-form-item>

          <el-form-item :label="t('下线归档目录')">
            <el-input v-model="form.archiveFolderName" class="short-input" />
            <span class="form-hint ml-3">{{ t('代码已删除的托管接口不硬删，统一移入该目录') }}</span>
          </el-form-item>

          <el-form-item :label="t('请求超时 (ms)')">
            <el-input-number v-model="form.timeoutMs" :min="1000" :max="60000" :step="1000" />
          </el-form-item>

          <el-form-item :label="t('自定义请求头')">
            <div class="headers-table-wrap">
              <el-table :data="form.headers" border size="small" :empty-text="t('暂无自定义 Header（免鉴权服务可留空）')">
                <el-table-column :label="t('启用')" width="65" align="center">
                  <template #default="{ row }">
                    <el-checkbox v-model="row.enabled" />
                  </template>
                </el-table-column>
                <el-table-column label="Key" min-width="180">
                  <template #default="{ row }">
                    <el-input v-model="row.key" size="small" placeholder="Authorization" />
                  </template>
                </el-table-column>
                <el-table-column label="Value" min-width="260">
                  <template #default="{ row }">
                    <el-input
                      v-model="row.value"
                      size="small"
                      :type="headersMasked ? 'password' : 'text'"
                      :placeholder="headersMasked ? '******' : 'Bearer ...'"
                    />
                  </template>
                </el-table-column>
                <el-table-column v-if="permissions.canEditConfig" :label="t('操作')" width="75" align="center">
                  <template #default="{ $index }">
                    <el-button link type="danger" size="small" @click="removeHeader($index)">
                      {{ t('删除') }}
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>
              <el-button
                v-if="permissions.canEditConfig"
                size="small"
                class="mt-2"
                @click="addHeader"
              >
                + {{ t('新增 Header') }}
              </el-button>
            </div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- Tab 2: 公共报文封装 -->
      <el-tab-pane :label="t('公共报文封装')" name="envelope">
        <el-form
          label-width="150px"
          class="sync-form"
          :disabled="!permissions.canEditConfig"
        >
          <el-form-item :label="t('启用报文封装')">
            <el-switch v-model="form.envelopeConfig.enabled" />
            <span class="form-hint ml-3">
              {{ t('调试发送时自动按模板将编辑区 JSON 封装至业务体字段，不影响接口文档内容') }}
            </span>
          </el-form-item>

          <el-form-item :label="t('业务体字段名')">
            <el-input v-model="form.envelopeConfig.bodyField" class="short-input" placeholder="bizBody" />
          </el-form-item>

          <el-form-item :label="t('生效请求方法')">
            <el-checkbox-group v-model="form.envelopeConfig.onlyMethods">
              <el-checkbox value="POST">POST</el-checkbox>
              <el-checkbox value="PUT">PUT</el-checkbox>
              <el-checkbox value="PATCH">PATCH</el-checkbox>
            </el-checkbox-group>
          </el-form-item>

          <el-form-item :label="t('跳过已封装报文')">
            <el-switch v-model="form.envelopeConfig.autoDetectWrapped" />
            <span class="form-hint ml-3">
              {{ t('若编辑区顶层已包含 commonHeader 与业务体字段，自动跳过封装') }}
            </span>
          </el-form-item>

          <el-form-item :label="t('可用变量占位符')">
            <div class="placeholder-hint-box">
              <code v-pre>{{token}}</code> {{ t('项目/环境变量') }} ·
              <code v-pre>{{__sceneCode}}</code> {{ t('OpenAPI 原始英文场景码') }} ·
              <code v-pre>{{__apiPath}}</code> {{ t('请求路径') }} ·
              <code v-pre>{{__uuid}}</code> {{ t('随机 UUID') }} ·
              <code v-pre>{{__timestamp}}</code> {{ t('毫秒时间戳') }} ·
              <code v-pre>{{__isoTime}}</code> {{ t('ISO 时间') }} ·
              <code v-pre>{{@guid}}</code> MockJS
            </div>
          </el-form-item>

          <el-form-item label="commonHeader">
            <div class="template-editor-wrap">
              <SJsonEditor
                v-model="form.envelopeConfig.commonHeaderTemplate"
                :read-only="!permissions.canEditConfig"
                :config="{ fontSize: 13, language: 'json' }"
              />
            </div>
          </el-form-item>

          <el-form-item label="bizHeader">
            <div class="template-editor-wrap">
              <SJsonEditor
                v-model="form.envelopeConfig.bizHeaderTemplate"
                :read-only="!permissions.canEditConfig"
                :config="{ fontSize: 13, language: 'json' }"
              />
            </div>
          </el-form-item>
        </el-form>

        <div class="preview-section">
          <div class="preview-bar">
            <el-button size="small" type="primary" plain @click="handlePreviewEnvelope">
              {{ t('预览最终发送报文') }}
            </el-button>
            <span class="form-hint ml-2">{{ t('使用当前项目/环境变量实时渲染三层结构') }}</span>
          </div>
          <el-alert
            v-if="envelopePreviewError"
            type="error"
            show-icon
            :closable="false"
            class="mt-2"
            :title="envelopePreviewError"
          />
          <pre v-if="envelopePreviewText" class="envelope-preview-code">{{ envelopePreviewText }}</pre>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 同步历史与变更明细 -->
      <el-tab-pane :label="t('同步历史')" name="logs">
        <div class="logs-toolbar">
          <el-button size="small" :loading="logsLoading" @click="fetchLogs">
            {{ t('刷新记录') }}
          </el-button>
          <span class="form-hint ml-3">{{ t('日志保留最近 90 天，单次变更明细最多展示 500 条') }}</span>
        </div>

        <el-table
          v-loading="logsLoading"
          :data="logs"
          border
          size="small"
          row-key="_id"
          :empty-text="t('暂无同步记录')"
        >
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="log-expand">
                <el-alert
                  v-if="row.status === 'failed' && row.errorMessage"
                  type="error"
                  show-icon
                  :closable="false"
                  :title="row.errorMessage"
                  class="mb-2"
                />
                <el-alert
                  v-if="row.changesTruncated"
                  type="warning"
                  show-icon
                  :closable="false"
                  :title="t('本次变更数量超过 500 条，仅展示前 500 条明细')"
                  class="mb-2"
                />
                <el-table
                  v-if="row.changes && row.changes.length > 0"
                  :data="row.changes"
                  size="small"
                  border
                >
                  <el-table-column :label="t('动作')" width="90" align="center">
                    <template #default="{ row: ch }">
                      <el-tag :type="changeTagType(ch.action)" size="small">
                        {{ changeActionLabel(ch.action) }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="Method" width="85" prop="method" />
                  <el-table-column label="Path" min-width="200" prop="path" show-overflow-tooltip />
                  <el-table-column :label="t('接口名称')" min-width="160">
                    <template #default="{ row: ch }">
                      <el-button link type="primary" size="small" @click="handleOpenDoc(ch)">
                        {{ ch.name || ch.summary }}
                      </el-button>
                    </template>
                  </el-table-column>
                  <el-table-column :label="t('说明')" min-width="200">
                    <template #default="{ row: ch }">
                      <div class="sync-detail-cell">
                        <el-tag v-if="ch.hasBreakingChange" type="danger" size="small" effect="dark" class="mr-1">
                          {{ t('破坏性') }}
                        </el-tag>
                        <span>{{ ch.detail || '-' }}</span>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column :label="t('字段变动')" width="105" align="center">
                    <template #default="{ row: ch }">
                      <el-button
                        v-if="ch.changeLogId"
                        link
                        type="primary"
                        size="small"
                        @click="handleOpenChangeDetail(ch)"
                      >
                        {{ t('查看明细') }}
                      </el-button>
                      <span v-else class="text-muted">-</span>
                    </template>
                  </el-table-column>
                </el-table>
                <div v-else-if="row.status !== 'failed'" class="empty-changes">
                  {{ t('本次同步无接口增删改明细') }}
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('时间')" width="170">
            <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column :label="t('触发方式')" width="95" align="center">
            <template #default="{ row }">
              <el-tag size="small" effect="plain" :type="row.triggerType === 'cron' ? 'info' : 'primary'">
                {{ row.triggerType === 'cron' ? t('定时') : t('手动') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('操作人')" width="110" prop="operator" show-overflow-tooltip />
          <el-table-column :label="t('状态')" width="105" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="logStatusTagType(row.status)">
                {{ logStatusLabel(row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('变更统计')" min-width="260">
            <template #default="{ row }">
              <span v-if="row.status === 'failed'" class="error-summary">{{ row.errorMessage }}</span>
              <span v-else class="stat-summary">
                <span class="stat-add">+{{ row.addedCount }}</span>
                <span class="stat-upd">~{{ row.updatedCount }}</span>
                <span class="stat-res">↺{{ row.restoredCount }}</span>
                <span class="stat-arc">↘{{ row.archivedCount }}</span>
                <span class="stat-same">={{ row.unchangedCount }}</span>
                <span v-if="row.filteredOperations > 0" class="stat-flt">
                  ({{ t('过滤 {n}', { n: row.filteredOperations }) }})
                </span>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('耗时')" width="90" align="right">
            <template #default="{ row }">{{ row.durationMs }} ms</template>
          </el-table-column>
        </el-table>

        <div v-if="logsTotal > logsPageSize" class="logs-pagination">
          <el-pagination
            v-model:current-page="logsPageNum"
            :page-size="logsPageSize"
            :total="logsTotal"
            layout="total, prev, pager, next"
            small
            @current-change="fetchLogs"
          />
        </div>
      </el-tab-pane>
      <!-- Tab 3: 同步历史与变更明细 -->
    </el-tabs>

    <el-dialog
      v-model="changeDetailDialogVisible"
      :title="changeDetailTitle"
      width="780px"
      append-to-body
      destroy-on-close
    >
      <div v-loading="changeDetailLoading" class="change-detail-dialog-body">
        <template v-if="currentChangeDetail">
          <div class="detail-meta-bar">
            <el-tag v-if="currentChangeDetail.hasBreakingChange" type="danger" size="small" effect="dark">
              {{ t('破坏性变更') }}
            </el-tag>
            <span class="detail-summary">{{ currentChangeDetail.summary }}</span>
          </div>
          <FieldChangeTable
            :changes="currentChangeDetail.fieldChanges || []"
            :truncated="currentChangeDetail.fieldChangesTruncated"
          />
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { request } from '@/api/api';
import { fetchDocChangeLogDetail } from '@/api/changeLog';
import FieldChangeTable from '@/components/common/changeLog/FieldChangeTable.vue';
import type { DocChangeLogItem } from '@src/types/changeLog/changeLog';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useBanner } from '@/store/projectWorkbench/bannerStore';
import { useEnvironment } from '@/store/projectWorkbench/environmentStore';
import { useVariable } from '@/store/projectWorkbench/variablesStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { previewProjectEnvelopeJson } from '@/server/request/envelope';
import type {
  CommonResponse,
  ProjectSyncChangeItem,
  ProjectSyncConfigData,
  ProjectSyncHeaderItem,
  ProjectSyncLogItem,
} from '@src/types';

const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'));

const { t } = useI18n();
const route = useRoute();
const projectWorkbenchStore = useProjectWorkbench();
const bannerStore = useBanner();
const environmentStore = useEnvironment();
const variableStore = useVariable();
const projectNavStore = useProjectNav();

const projectId = computed(() => (route.query.id as string) || projectWorkbenchStore.projectId);
const activeTab = ref<'sync' | 'envelope' | 'logs'>('sync');
const loading = ref(false);
const saving = ref(false);
const testing = ref(false);
const syncing = ref(false);
const logsLoading = ref(false);
const newPrefixInput = ref('');
const headersMasked = ref(false);

const permissions = reactive({
  canEditConfig: false,
  canTriggerSync: false,
});

const syncMeta = reactive({
  lastSyncStatus: 'idle' as 'idle' | 'success' | 'skipped' | 'failed',
  lastSyncAt: null as string | null,
  lastSuccessAt: null as string | null,
  lastErrorMessage: '',
  consecutiveFailures: 0,
  nextRunAt: null as string | null,
});

const form = reactive({
  enabled: false,
  sourceUrl: '',
  baseUrlOverride: '',
  cronExpression: '*/30 * * * *',
  timezone: 'Asia/Shanghai',
  timeoutMs: 15000,
  headers: [] as ProjectSyncHeaderItem[],
  excludePathPrefixes: [] as string[],
  defaultFolderName: '未分组',
  archiveFolderName: '已下线/待清理',
  envelopeConfig: {
    enabled: false,
    bodyField: 'bizBody',
    commonHeaderTemplate: '{\n  "traceId": "{{__uuid}}",\n  "timestamp": "{{__timestamp}}"\n}',
    bizHeaderTemplate: '{\n  "sceneCode": "{{__sceneCode}}"\n}',
    onlyMethods: ['POST'],
    autoDetectWrapped: true,
  },
});

type TestConnectionResult = {
  ok: boolean;
  durationMs: number;
  openApiVersion?: string;
  title?: string;
  effectiveBaseUrl?: string;
  totalOperations?: number;
  filteredOperations?: number;
  activeOperations?: number;
  tags?: string[];
  errorMessage?: string;
};

const testResult = ref<TestConnectionResult | null>(null);

const envelopePreviewText = ref('');
const envelopePreviewError = ref('');

const logs = ref<ProjectSyncLogItem[]>([]);
const logsTotal = ref(0);
const logsPageNum = ref(1);
const logsPageSize = 20;

const changeDetailDialogVisible = ref(false);
const changeDetailLoading = ref(false);
const currentChangeDetail = ref<DocChangeLogItem | null>(null);
const changeDetailTitle = computed(() => {
  if (!currentChangeDetail.value) return t('字段变动明细');
  return `${currentChangeDetail.value.method || ''} ${currentChangeDetail.value.path || ''} · ${currentChangeDetail.value.name || ''}`.trim();
});

const handleOpenChangeDetail = async (change: ProjectSyncChangeItem) => {
  if (!change.changeLogId || !projectId.value) return;
  changeDetailDialogVisible.value = true;
  changeDetailLoading.value = true;
  currentChangeDetail.value = null;
  try {
    const res = await fetchDocChangeLogDetail(projectId.value, change.changeLogId);
    currentChangeDetail.value = res.data || null;
  } catch {
    changeDetailDialogVisible.value = false;
  } finally {
    changeDetailLoading.value = false;
  }
};

const statusTagType = computed<'info' | 'success' | 'warning' | 'danger'>(() => {
  if (syncMeta.lastSyncStatus === 'success') return 'success';
  if (syncMeta.lastSyncStatus === 'skipped') return 'info';
  if (syncMeta.lastSyncStatus === 'failed') return 'danger';
  return 'info';
});

const statusLabel = computed(() => {
  if (syncMeta.lastSyncStatus === 'success') return t('最近同步成功');
  if (syncMeta.lastSyncStatus === 'skipped') return t('文档无变化（已跳过）');
  if (syncMeta.lastSyncStatus === 'failed') return t('最近同步失败');
  return t('尚未同步');
});

const formatTime = (value: string | null | undefined): string => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString();
};

const applyServerConfig = (data: ProjectSyncConfigData) => {
  form.enabled = Boolean(data.enabled);
  form.sourceUrl = data.sourceUrl || '';
  form.baseUrlOverride = data.baseUrlOverride || '';
  form.cronExpression = data.cronExpression || '*/30 * * * *';
  form.timezone = data.timezone || 'Asia/Shanghai';
  form.timeoutMs = data.timeoutMs || 15000;
  form.headers = (data.headers || []).map(item => ({
    key: item.key || '',
    value: item.value || '',
    enabled: item.enabled !== false,
  }));
  form.excludePathPrefixes = [...(data.excludePathPrefixes || [])];
  form.defaultFolderName = data.defaultFolderName || '未分组';
  form.archiveFolderName = data.archiveFolderName || '已下线/待清理';
  if (data.envelopeConfig) {
    form.envelopeConfig.enabled = Boolean(data.envelopeConfig.enabled);
    form.envelopeConfig.bodyField = data.envelopeConfig.bodyField || 'bizBody';
    form.envelopeConfig.commonHeaderTemplate = data.envelopeConfig.commonHeaderTemplate ?? '{}';
    form.envelopeConfig.bizHeaderTemplate = data.envelopeConfig.bizHeaderTemplate ?? '{}';
    form.envelopeConfig.onlyMethods = data.envelopeConfig.onlyMethods?.length
      ? [...data.envelopeConfig.onlyMethods]
      : ['POST'];
    form.envelopeConfig.autoDetectWrapped = data.envelopeConfig.autoDetectWrapped !== false;
  }

  headersMasked.value = Boolean(data.headersMasked);
  permissions.canEditConfig = Boolean(data.canEditConfig);
  permissions.canTriggerSync = Boolean(data.canTriggerSync);

  syncMeta.lastSyncStatus = data.lastSyncStatus || 'idle';
  syncMeta.lastSyncAt = data.lastSyncAt || null;
  syncMeta.lastSuccessAt = data.lastSuccessAt || null;
  syncMeta.lastErrorMessage = data.lastErrorMessage || '';
  syncMeta.consecutiveFailures = data.consecutiveFailures || 0;
  syncMeta.nextRunAt = data.nextRunAt || null;

  projectWorkbenchStore.setEnvelopeConfig(data.envelopeConfig);
  projectWorkbenchStore.setSyncStatus({
    enabled: data.enabled,
    lastSyncStatus: data.lastSyncStatus,
    lastSyncAt: data.lastSyncAt,
    lastErrorMessage: data.lastErrorMessage,
    consecutiveFailures: data.consecutiveFailures,
  });
};

const fetchConfig = async () => {
  if (!projectId.value) return;
  loading.value = true;
  try {
    const res = await request.get<CommonResponse<ProjectSyncConfigData>, CommonResponse<ProjectSyncConfigData>>(
      '/api/project/sync/config',
      { params: { projectId: projectId.value } }
    );
    if (res.data) {
      applyServerConfig(res.data);
    }
  } finally {
    loading.value = false;
  }
};

const fetchLogs = async () => {
  if (!projectId.value) return;
  logsLoading.value = true;
  try {
    const res = await request.get<
      CommonResponse<{ rows: ProjectSyncLogItem[]; total: number }>,
      CommonResponse<{ rows: ProjectSyncLogItem[]; total: number }>
    >('/api/project/sync/logs', {
      params: {
        projectId: projectId.value,
        pageNum: logsPageNum.value,
        pageSize: logsPageSize,
      },
    });
    logs.value = res.data?.rows || [];
    logsTotal.value = res.data?.total || 0;
  } finally {
    logsLoading.value = false;
  }
};

const handleSaveConfig = async () => {
  if (!projectId.value || !permissions.canEditConfig) return;
  saving.value = true;
  try {
    const res = await request.put<CommonResponse<ProjectSyncConfigData>, CommonResponse<ProjectSyncConfigData>>(
      '/api/project/sync/config',
      {
        projectId: projectId.value,
        enabled: form.enabled,
        sourceUrl: form.sourceUrl,
        baseUrlOverride: form.baseUrlOverride,
        cronExpression: form.cronExpression,
        timezone: form.timezone,
        timeoutMs: form.timeoutMs,
        headers: form.headers,
        excludePathPrefixes: form.excludePathPrefixes,
        defaultFolderName: form.defaultFolderName,
        archiveFolderName: form.archiveFolderName,
        envelopeConfig: { ...form.envelopeConfig },
      }
    );
    if (res.data) {
      applyServerConfig(res.data);
      await environmentStore.ensureProjectLoaded(projectId.value, { force: true });
      ElMessage.success(t('同步与封装配置已保存'));
    }
  } finally {
    saving.value = false;
  }
};

const handleTestConnection = async () => {
  if (!projectId.value || !permissions.canTriggerSync) return;
  testing.value = true;
  testResult.value = null;
  try {
    const payload = permissions.canEditConfig
      ? {
        projectId: projectId.value,
        sourceUrl: form.sourceUrl,
        baseUrlOverride: form.baseUrlOverride,
        timeoutMs: form.timeoutMs,
        headers: form.headers,
        excludePathPrefixes: form.excludePathPrefixes,
        defaultFolderName: form.defaultFolderName,
        useSavedConfig: false,
      }
      : {
        projectId: projectId.value,
        useSavedConfig: true,
      };
    const res = await request.post<CommonResponse<TestConnectionResult>, CommonResponse<TestConnectionResult>>(
      '/api/project/sync/test_connection',
      payload,
      { timeout: 120000 }
    );
    testResult.value = res.data || null;
    if (res.data?.ok) {
      ElMessage.success(t('连接测试通过'));
    } else if (res.data?.errorMessage) {
      ElMessage.error(res.data.errorMessage);
    }
  } finally {
    testing.value = false;
  }
};

const handleRunSync = async (force: boolean) => {
  if (!projectId.value || !permissions.canTriggerSync) return;
  syncing.value = true;
  try {
    const res = await request.post<CommonResponse<ProjectSyncLogItem>, CommonResponse<ProjectSyncLogItem>>(
      '/api/project/sync/run',
      {
        projectId: projectId.value,
        force,
      },
      { timeout: 120000 }
    );
    const log = res.data;
    await Promise.all([
      fetchConfig(),
      fetchLogs(),
      bannerStore.getDocBanner({ projectId: projectId.value }).catch(() => {}),
      environmentStore.ensureProjectLoaded(projectId.value, { force: true }).catch(() => {}),
    ]);
    if (log?.status === 'success') {
      ElMessage.success(
        t('同步完成：新增 {add}、更新 {upd}、恢复 {res}、归档 {arc}', {
          add: log.addedCount,
          upd: log.updatedCount,
          res: log.restoredCount,
          arc: log.archivedCount,
        })
      );
    } else if (log?.status === 'skipped') {
      ElMessage.info(t('OpenAPI 文档无变化，已跳过写库'));
    } else if (log?.status === 'failed') {
      ElMessage.error(log.errorMessage || t('同步失败'));
    }
  } finally {
    syncing.value = false;
  }
};

const addPrefix = () => {
  const raw = newPrefixInput.value.trim();
  if (!raw) return;
  const normalized = raw.startsWith('/') ? raw : `/${raw}`;
  if (!form.excludePathPrefixes.includes(normalized)) {
    form.excludePathPrefixes.push(normalized);
  }
  newPrefixInput.value = '';
};

const quickAddPrefix = (prefix: string) => {
  if (!form.excludePathPrefixes.includes(prefix)) {
    form.excludePathPrefixes.push(prefix);
  }
};

const removePrefix = (idx: number) => {
  form.excludePathPrefixes.splice(idx, 1);
};

const addHeader = () => {
  form.headers.push({ key: '', value: '', enabled: true });
};

const removeHeader = (idx: number) => {
  form.headers.splice(idx, 1);
};

const handlePreviewEnvelope = async () => {
  envelopePreviewError.value = '';
  envelopePreviewText.value = '';
  try {
    const envVars = environmentStore.buildCurrentEnvironmentApidocVariables();
    const mergedVars = variableStore.variables.concat(envVars);
    envelopePreviewText.value = await previewProjectEnvelopeJson({
      envelopeConfig: { ...form.envelopeConfig },
      variables: mergedVars,
    });
  } catch (error) {
    envelopePreviewError.value = (error as Error).message || t('模板预览失败');
  }
};

const handleTabChange = (tabName: string | number) => {
  if (tabName === 'logs') {
    void fetchLogs();
  }
};

const logStatusTagType = (status: string): 'success' | 'info' | 'danger' => {
  if (status === 'success') return 'success';
  if (status === 'failed') return 'danger';
  return 'info';
};

const logStatusLabel = (status: string): string => {
  if (status === 'success') return t('成功');
  if (status === 'skipped') return t('无变化');
  return t('失败');
};

const changeTagType = (action: ProjectSyncChangeItem['action']): 'success' | 'warning' | 'info' | 'primary' => {
  if (action === 'added') return 'success';
  if (action === 'updated') return 'primary';
  if (action === 'restored') return 'warning';
  return 'info';
};

const changeActionLabel = (action: ProjectSyncChangeItem['action']): string => {
  if (action === 'added') return t('新增');
  if (action === 'updated') return t('更新');
  if (action === 'restored') return t('恢复');
  return t('归档');
};

const handleOpenDoc = (change: ProjectSyncChangeItem) => {
  if (!change.docId || !projectId.value) return;
  projectNavStore.addNav({
    _id: change.docId,
    projectId: projectId.value,
    tabType: 'http',
    label: change.name || change.summary || change.path,
    head: {
      icon: change.method || 'POST',
      color: '',
    },
    saved: true,
    fixed: true,
    selected: true,
  });
};

onMounted(() => {
  void fetchConfig();
  void fetchLogs();
});

watch(projectId, (nextId, prevId) => {
  if (nextId && nextId !== prevId) {
    testResult.value = null;
    envelopePreviewText.value = '';
    envelopePreviewError.value = '';
    void fetchConfig();
    void fetchLogs();
  }
});
</script>

<style lang="scss" scoped>
.openapi-sync-page {
  height: calc(100vh - var(--apikeel-doc-nav-height));
  overflow-y: auto;
  padding: 20px 28px 40px;
  max-width: 1120px;
  margin: 0 auto;
}

.sync-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--gray-200);
}

.sync-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.sync-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--gray-800);
}

.sync-meta-row {
  margin-top: 8px;
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--gray-500);
}

.failure-count {
  color: var(--el-color-danger);
  font-weight: 500;
}

.sync-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.sync-form {
  max-width: 880px;
  padding-top: 8px;
}

.form-hint {
  font-size: 12px;
  color: var(--gray-500);
  line-height: 1.5;
}

.cron-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  width: 100%;
}

.cron-input {
  width: 220px;
}

.cron-presets {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.short-input {
  width: 260px;
}

.prefix-wrap {
  width: 100%;
}

.prefix-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.prefix-input {
  width: 220px;
}

.headers-table-wrap {
  width: 100%;
}

.placeholder-hint-box {
  font-size: 12px;
  color: var(--gray-600);
  line-height: 1.8;
  background: var(--gray-100);
  padding: 8px 12px;
  border-radius: 4px;
  width: 100%;

  code {
    background: var(--white);
    border: 1px solid var(--gray-200);
    border-radius: 3px;
    padding: 1px 5px;
    font-family: monospace;
    color: var(--el-color-primary);
  }
}

.template-editor-wrap {
  width: 100%;
  height: 170px;
  border: 1px solid var(--gray-300);
  border-radius: 4px;
  overflow: hidden;
}

.preview-section {
  max-width: 880px;
  margin-top: 12px;
  padding-left: 150px;
}

.preview-bar {
  display: flex;
  align-items: center;
}

.envelope-preview-code {
  margin-top: 10px;
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
  font-size: 12px;
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  overflow-x: auto;
  line-height: 1.5;
  color: var(--gray-800);
}

.logs-toolbar {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}

.log-expand {
  padding: 10px 16px;
}

.empty-changes {
  font-size: 12px;
  color: var(--gray-500);
}

.stat-summary {
  display: inline-flex;
  gap: 10px;
  font-family: monospace;
  font-size: 12px;
}

.stat-add {
  color: var(--el-color-success);
  font-weight: 600;
}

.stat-upd {
  color: var(--el-color-primary);
  font-weight: 600;
}

.stat-res {
  color: var(--el-color-warning);
  font-weight: 600;
}

.stat-arc {
  color: var(--gray-600);
  font-weight: 600;
}

.stat-same {
  color: var(--gray-500);
}

.stat-flt {
  color: var(--gray-500);
}

.error-summary {
  color: var(--el-color-danger);
  font-size: 12px;
}

.logs-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

.sync-detail-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.text-muted {
  color: var(--gray-400);
}

.change-detail-dialog-body {
  min-height: 120px;
  max-height: 65vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.detail-summary {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}
</style>

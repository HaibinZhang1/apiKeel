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
            <div class="section-heading">{{ t('响应报文封装（多系统适配）') }}</div>

            <el-form-item :label="t('自动封装业务响应体')">
              <el-switch v-model="form.responseEnvelope.enabled" />
              <span class="field-hint">{{ t('开启后，Mock 返回 JSON 时自动按外框模板封装并附加联动响应头') }}</span>
            </el-form-item>

            <template v-if="form.responseEnvelope.enabled">
              <el-form-item v-if="permissions.canEditConfig" :label="t('常用规范预设')">
                <div class="preset-row">
                  <el-button
                    v-for="preset in MOCK_ENVELOPE_PRESETS"
                    :key="preset.id"
                    size="small"
                    plain
                    @click="handleApplyMockPreset(preset.id)"
                  >
                    {{ t(preset.labelKey) }}
                  </el-button>
                </div>
              </el-form-item>

              <el-form-item :label="t('外框结构模式')">
                <el-radio-group v-model="form.responseEnvelope.mode">
                  <el-radio-button value="threeLayer">{{ t('经典多层（可改字段名 / 留空省略）') }}</el-radio-button>
                  <el-radio-button value="customTemplate">{{ t('自由外壳模板（任意嵌套结构）') }}</el-radio-button>
                </el-radio-group>
              </el-form-item>

              <el-form-item :label="t('默认时区')">
                <el-select
                  v-model="form.responseEnvelope.timezone"
                  filterable
                  allow-create
                  default-first-option
                  style="width: 240px"
                  placeholder="Asia/Shanghai"
                >
                  <el-option v-for="tz in MOCK_TIMEZONE_OPTIONS" :key="tz" :label="tz" :value="tz" />
                </el-select>
              </el-form-item>

              <el-form-item :label="t('防重复封装')">
                <el-checkbox v-model="form.responseEnvelope.autoDetectWrapped">
                  {{ t('若响应体已包含外框与业务体字段（如真实联调保存的响应示例），自动跳过二次封装') }}
                </el-checkbox>
              </el-form-item>

              <el-form-item :label="t('内置占位符与函数')">
                <div class="placeholder-hint-box">
                  <div class="placeholder-group">
                    <span class="group-label">{{ t('入参回显') }}：</span>
                    <button
                      v-for="item in MOCK_ECHO_TOKENS"
                      :key="item.token"
                      type="button"
                      class="token-chip"
                      @click="handleCopyPlaceholder(item.token)"
                    >
                      <code>{{ item.token }}</code>
                      <span>{{ t(item.desc) }}</span>
                    </button>
                  </div>
                  <div class="placeholder-group">
                    <span class="group-label">{{ t('时间与随机') }}：</span>
                    <button
                      v-for="item in MOCK_DYNAMIC_TOKENS"
                      :key="item.token"
                      type="button"
                      class="token-chip"
                      @click="handleCopyPlaceholder(item.token)"
                    >
                      <code>{{ item.token }}</code>
                      <span>{{ t(item.desc) }}</span>
                    </button>
                  </div>
                </div>
              </el-form-item>

              <el-form-item :label="t('自定义响应变量')">
                <div class="sub-table-wrap">
                  <div class="sub-table-hint">
                    {{ t('按顺序单次求值，服务端仅支持安全的「固定值」与「模板组合」模式（不执行任意脚本），可在响应头与外框模板间共享。') }}
                  </div>
                  <el-table
                    :data="form.responseEnvelope.customVariables"
                    border
                    size="small"
                    :empty-text="t('暂未配置自定义响应变量')"
                  >
                    <el-table-column :label="t('启用')" width="56" align="center">
                      <template #default="{ row }">
                        <el-switch v-model="row.enabled" size="small" />
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('排序')" width="70" align="center">
                      <template #default="{ $index }">
                        <el-button link size="small" :disabled="$index === 0" @click="moveMockVariable($index, -1)">↑</el-button>
                        <el-button
                          link
                          size="small"
                          :disabled="$index === form.responseEnvelope.customVariables.length - 1"
                          @click="moveMockVariable($index, 1)"
                        >↓</el-button>
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('变量名')" width="135">
                      <template #default="{ row }">
                        <el-input v-model="row.key" size="small" placeholder="traceId" />
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('模式')" width="105">
                      <template #default="{ row }">
                        <el-select v-model="row.mode" size="small">
                          <el-option value="template" :label="t('模板组合')" />
                          <el-option value="static" :label="t('固定值')" />
                        </el-select>
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('模板 / 值')" min-width="210">
                      <template #default="{ row }">
                        <el-input v-model="row.value" size="small" placeholder="{{$body.commonHeader.traceId | __hex(32)}}" />
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('类型')" width="96">
                      <template #default="{ row }">
                        <el-select v-model="row.valueType" size="small">
                          <el-option value="string" label="string" />
                          <el-option value="number" label="number" />
                          <el-option value="boolean" label="boolean" />
                          <el-option value="json" label="json" />
                          <el-option value="auto" label="auto" />
                        </el-select>
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('操作')" width="62" align="center">
                      <template #default="{ $index }">
                        <el-button link type="danger" size="small" @click="removeMockVariable($index)">
                          {{ t('删除') }}
                        </el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                  <el-button v-if="permissions.canEditConfig" size="small" class="mt-2" @click="addMockVariable">
                    + {{ t('添加自定义变量') }}
                  </el-button>
                </div>
              </el-form-item>

              <el-form-item :label="t('联动响应 HTTP 头')">
                <div class="sub-table-wrap">
                  <div class="sub-table-hint">
                    {{ t('响应封装生效时自动写入这些响应头（若 Mock 节点已显式配置同名头，则以节点配置优先）。') }}
                  </div>
                  <el-table
                    :data="form.responseEnvelope.httpHeaders"
                    border
                    size="small"
                    :empty-text="t('暂未配置联动响应头')"
                  >
                    <el-table-column :label="t('启用')" width="56" align="center">
                      <template #default="{ row }">
                        <el-switch v-model="row.enabled" size="small" />
                      </template>
                    </el-table-column>
                    <el-table-column label="Header Key" width="190">
                      <template #default="{ row }">
                        <el-input v-model="row.key" size="small" placeholder="X-trace-id" />
                      </template>
                    </el-table-column>
                    <el-table-column label="Header Value" min-width="220">
                      <template #default="{ row }">
                        <el-input v-model="row.value" size="small" placeholder="{{traceId}}" />
                      </template>
                    </el-table-column>
                    <el-table-column :label="t('操作')" width="68" align="center">
                      <template #default="{ $index }">
                        <el-button link type="danger" size="small" @click="removeMockHeader($index)">
                          {{ t('删除') }}
                        </el-button>
                      </template>
                    </el-table-column>
                  </el-table>
                  <el-button v-if="permissions.canEditConfig" size="small" class="mt-2" @click="addMockHeader">
                    + {{ t('添加联动响应头') }}
                  </el-button>
                </div>
              </el-form-item>

              <template v-if="form.responseEnvelope.mode !== 'customTemplate'">
                <el-form-item :label="t('外层字段名')">
                  <div class="field-names-grid">
                    <div class="field-name-item">
                      <span class="field-name-label">{{ t('公共头字段名') }}</span>
                      <el-input
                        v-model="form.responseEnvelope.commonHeaderField"
                        size="small"
                        :placeholder="t('留空则不输出该节点')"
                        clearable
                      />
                    </div>
                    <div class="field-name-item">
                      <span class="field-name-label">{{ t('业务头字段名') }}</span>
                      <el-input
                        v-model="form.responseEnvelope.bizHeaderField"
                        size="small"
                        :placeholder="t('留空则不输出该节点')"
                        clearable
                      />
                    </div>
                    <div class="field-name-item">
                      <span class="field-name-label">{{ t('业务体字段名') }} *</span>
                      <el-input
                        v-model="form.responseEnvelope.bodyField"
                        size="small"
                        placeholder="bizBody"
                      />
                    </div>
                  </div>
                </el-form-item>

                <el-form-item
                  v-if="form.responseEnvelope.commonHeaderField.trim()"
                  :label="`${t('公共头模板')} (${form.responseEnvelope.commonHeaderField.trim()})`"
                >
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

                <el-form-item
                  v-if="form.responseEnvelope.bizHeaderField.trim()"
                  :label="`${t('业务头模板')} (${form.responseEnvelope.bizHeaderField.trim()})`"
                >
                  <div class="template-editor-wrap">
                    <el-input
                      v-model="form.responseEnvelope.bizHeaderTemplate"
                      type="textarea"
                      :rows="5"
                      spellcheck="false"
                      class="mono-textarea"
                    />
                  </div>
                </el-form-item>
              </template>

              <template v-else>
                <el-form-item :label="t('自由响应外壳模板')">
                  <div class="sub-table-wrap">
                    <div class="sub-table-hint">
                      {{ t('编写完整 JSON5 响应外框，并在业务体位置写') }}
                      <code v-pre>"{{$bizBody}}"</code>{{ t('（或') }}<code v-pre>"{{__bizBody}}"</code>{{ t('）。') }}
                    </div>
                    <div class="template-editor-wrap">
                      <el-input
                        v-model="form.responseEnvelope.customEnvelopeTemplate"
                        type="textarea"
                        :rows="10"
                        spellcheck="false"
                        class="mono-textarea"
                      />
                    </div>
                  </div>
                </el-form-item>
              </template>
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
import type {
  CommonResponse,
  MockResponseCustomVariable,
  MockResponseHeaderItem,
  ProjectMockConfigData,
  ServerMockLogItem,
} from '@src/types';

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

const MOCK_TIMEZONE_OPTIONS = [
  'Asia/Shanghai',
  'UTC',
  'Asia/Tokyo',
  'Asia/Singapore',
];

const MOCK_ECHO_TOKENS = [
  { token: '{{$body.commonHeader.traceId | __hex(32)}}', desc: '回显入参(带默认值)' },
  { token: '{{$header.x-trace-id}}', desc: '回显请求头' },
  { token: '{{$query.xxx}}', desc: '回显Query' },
  { token: '{{$path.id}}', desc: '回显Path' },
  { token: '{{$sceneCode}}', desc: '回显场景码' },
  { token: '{{$reqSeqNo}}', desc: '回显流水号' },
  { token: '{{__pathLastSegment}}', desc: '路径末段' },
];

const MOCK_DYNAMIC_TOKENS = [
  { token: '{{__timestampSec}}', desc: '10位秒级时间戳' },
  { token: '{{__date}}', desc: 'YYYY-MM-DD' },
  { token: '{{__datetime}}', desc: 'YYYY-MM-DD HH:mm:ss' },
  { token: '{{__dateShort}}', desc: 'yyMMdd' },
  { token: '{{__formatDate("YYYYMMDDHHmmss")}}', desc: '自定义日期格式' },
  { token: '{{__hex(32)}}', desc: '32位Hex' },
  { token: '{{__hex(16)}}', desc: '16位Hex' },
  { token: '{{__randNum(10)}}', desc: '10位随机数字' },
  { token: '{{__uuid32}}', desc: '32位无横杠UUID' },
];

const MOCK_ENVELOPE_PRESETS = [
  {
    id: 'acmp_response',
    labelKey: 'ACMP 三层响应 + 响应头规范',
    apply: () => {
      form.responseEnvelope.mode = 'threeLayer';
      form.responseEnvelope.timezone = 'Asia/Shanghai';
      form.responseEnvelope.commonHeaderField = 'commonHeader';
      form.responseEnvelope.bizHeaderField = 'bizHeader';
      form.responseEnvelope.bodyField = 'bizBody';
      form.responseEnvelope.customVariables = [
        { key: 'traceId', mode: 'template', value: '{{$body.commonHeader.traceId | __hex(32)}}', valueType: 'string', enabled: true, description: '回显或生成链路号' },
        { key: 'spanId', mode: 'template', value: '{{__hex(16)}}', valueType: 'string', enabled: true, description: '响应 Span 编号' },
        { key: 'respTimestamp', mode: 'template', value: '{{__timestampSec}}', valueType: 'string', enabled: true, description: '秒级响应时间戳' },
        { key: 'requestSn', mode: 'template', value: '{{__dateShort}}{{__randNum(10)}}', valueType: 'string', enabled: true, description: '响应请求流水' },
        { key: 'platSeqNo', mode: 'template', value: 'BASE{{__dateShort}}{{__randNum(10)}}', valueType: 'string', enabled: true, description: '平台流水号' },
      ];
      form.responseEnvelope.httpHeaders = [
        { key: 'X-trace-id', value: '{{traceId}}', enabled: true },
        { key: 'x-code', value: '0000000', enabled: true },
        { key: 'x-timestamp', value: '{{respTimestamp}}', enabled: true },
      ];
      form.responseEnvelope.commonHeaderTemplate = JSON.stringify(
        {
          acmpId: 'BASE',
          callerApp: '{{$body.commonHeader.callerApp | ADIB}}',
          deviceId: '{{$body.commonHeader.deviceId | __hex(32)}}',
          globalSeq: '{{$body.commonHeader.globalSeq | }}',
          locale: 'zh-CN',
          parentSpanId: '{{$body.commonHeader.spanId | }}',
          procStatus: '',
          procStatusMessage: '',
          requestSn: '{{requestSn}}',
          requestUrl: '{{__apiPath}}',
          respTimestamp: '{{respTimestamp}}',
          sceneCode: '{{$sceneCode}}',
          senderId: '{{$body.commonHeader.senderId | XXXXXXXX}}',
          spanId: '{{spanId}}',
          traceId: '{{traceId}}',
        },
        null,
        2
      );
      form.responseEnvelope.bizHeaderTemplate = JSON.stringify(
        {
          platSeqNo: '{{platSeqNo}}',
          respInfoArray: [
            {
              respCode: '0000000',
              respMsg: '交易成功',
            },
          ],
          txStatus: 'S',
          respParamsMap: {},
        },
        null,
        2
      );
    },
  },
  {
    id: 'simple_response',
    labelKey: '经典标准三层响应',
    apply: () => {
      form.responseEnvelope.mode = 'threeLayer';
      form.responseEnvelope.timezone = 'Asia/Shanghai';
      form.responseEnvelope.commonHeaderField = 'commonHeader';
      form.responseEnvelope.bizHeaderField = 'bizHeader';
      form.responseEnvelope.bodyField = 'bizBody';
      form.responseEnvelope.customVariables = [];
      form.responseEnvelope.httpHeaders = [];
      form.responseEnvelope.commonHeaderTemplate = JSON.stringify(
        {
          retCode: '000000',
          retMsg: '交易成功',
          respTime: '{{__datetime}}',
          reqSeqNo: '{{$reqSeqNo}}',
        },
        null,
        2
      );
      form.responseEnvelope.bizHeaderTemplate = JSON.stringify(
        {
          sceneCode: '{{$sceneCode}}',
          mock: true,
        },
        null,
        2
      );
    },
  },
  {
    id: 'custom_response',
    labelKey: '自由响应外壳模板示例',
    apply: () => {
      form.responseEnvelope.mode = 'customTemplate';
      form.responseEnvelope.timezone = 'Asia/Shanghai';
      form.responseEnvelope.customVariables = [
        { key: 'traceId', mode: 'template', value: '{{$header.x-trace-id | __hex(32)}}', valueType: 'string', enabled: true, description: '链路号' },
      ];
      form.responseEnvelope.httpHeaders = [
        { key: 'X-trace-id', value: '{{traceId}}', enabled: true },
      ];
      form.responseEnvelope.customEnvelopeTemplate = JSON.stringify(
        {
          code: '000000',
          message: 'SUCCESS',
          traceId: '{{traceId}}',
          timestamp: '{{__timestampSec}}',
          data: '{{$bizBody}}',
        },
        null,
        2
      );
    },
  },
];

const form = reactive({
  enabled: false,
  token: '',
  fallbackToDebugCase: true,
  fallbackToDocSchema: true,
  responseEnvelope: {
    enabled: false,
    mode: 'threeLayer' as 'threeLayer' | 'customTemplate',
    timezone: 'Asia/Shanghai',
    commonHeaderField: 'commonHeader',
    bizHeaderField: 'bizHeader',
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
    customEnvelopeTemplate: '',
    httpHeaders: [] as MockResponseHeaderItem[],
    customVariables: [] as MockResponseCustomVariable[],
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

const handleCopyPlaceholder = async (token: string) => {
  const ok = await copyTextToClipboard(token);
  if (ok) {
    ElMessage.success(t('已复制 {token}', { token }));
  }
};

const addMockVariable = () => {
  form.responseEnvelope.customVariables.push({
    key: '',
    mode: 'template',
    value: '',
    valueType: 'string',
    enabled: true,
    description: '',
  });
};

const removeMockVariable = (idx: number) => {
  form.responseEnvelope.customVariables.splice(idx, 1);
};

const moveMockVariable = (idx: number, delta: number) => {
  const target = idx + delta;
  const list = form.responseEnvelope.customVariables;
  if (target < 0 || target >= list.length) return;
  const [item] = list.splice(idx, 1);
  list.splice(target, 0, item);
};

const addMockHeader = () => {
  form.responseEnvelope.httpHeaders.push({
    key: '',
    value: '',
    enabled: true,
  });
};

const removeMockHeader = (idx: number) => {
  form.responseEnvelope.httpHeaders.splice(idx, 1);
};

const handleApplyMockPreset = (presetId: string) => {
  const preset = MOCK_ENVELOPE_PRESETS.find(item => item.id === presetId);
  if (!preset) return;
  preset.apply();
  ElMessage.success(t('已套用预设，点击「保存配置」生效'));
};

const applyConfigData = (data: ProjectMockConfigData) => {
  form.enabled = Boolean(data.enabled);
  form.token = data.token || '';
  hasTokenConfigured.value = Boolean(data.hasToken);
  form.fallbackToDebugCase = data.fallbackToDebugCase !== false;
  form.fallbackToDocSchema = data.fallbackToDocSchema !== false;
  if (data.responseEnvelope) {
    form.responseEnvelope.enabled = Boolean(data.responseEnvelope.enabled);
    form.responseEnvelope.mode = data.responseEnvelope.mode === 'customTemplate' ? 'customTemplate' : 'threeLayer';
    form.responseEnvelope.timezone = data.responseEnvelope.timezone || 'Asia/Shanghai';
    form.responseEnvelope.commonHeaderField = typeof data.responseEnvelope.commonHeaderField === 'string'
      ? data.responseEnvelope.commonHeaderField
      : 'commonHeader';
    form.responseEnvelope.bizHeaderField = typeof data.responseEnvelope.bizHeaderField === 'string'
      ? data.responseEnvelope.bizHeaderField
      : 'bizHeader';
    form.responseEnvelope.bodyField = data.responseEnvelope.bodyField || 'bizBody';
    form.responseEnvelope.commonHeaderTemplate = data.responseEnvelope.commonHeaderTemplate || '{}';
    form.responseEnvelope.bizHeaderTemplate = data.responseEnvelope.bizHeaderTemplate || '{}';
    form.responseEnvelope.customEnvelopeTemplate = data.responseEnvelope.customEnvelopeTemplate || '';
    form.responseEnvelope.httpHeaders = Array.isArray(data.responseEnvelope.httpHeaders)
      ? data.responseEnvelope.httpHeaders.map(h => ({ ...h }))
      : [];
    form.responseEnvelope.customVariables = Array.isArray(data.responseEnvelope.customVariables)
      ? data.responseEnvelope.customVariables.map(v => ({ ...v }))
      : [];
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
          mode: form.responseEnvelope.mode,
          timezone: form.responseEnvelope.timezone || 'Asia/Shanghai',
          commonHeaderField: form.responseEnvelope.commonHeaderField.trim(),
          bizHeaderField: form.responseEnvelope.bizHeaderField.trim(),
          bodyField: form.responseEnvelope.bodyField.trim() || 'bizBody',
          commonHeaderTemplate: form.responseEnvelope.commonHeaderTemplate,
          bizHeaderTemplate: form.responseEnvelope.bizHeaderTemplate,
          customEnvelopeTemplate: form.responseEnvelope.customEnvelopeTemplate,
          httpHeaders: form.responseEnvelope.httpHeaders.map(h => ({ ...h })),
          customVariables: form.responseEnvelope.customVariables.map(v => ({ ...v })),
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
  max-width: 1020px;
  padding-top: 8px;
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sub-table-wrap {
  width: 100%;
}

.sub-table-hint {
  font-size: 12px;
  color: var(--gray-500);
  margin-bottom: 8px;
  line-height: 1.5;

  code {
    background: var(--gray-100);
    border: 1px solid var(--gray-200);
    border-radius: 3px;
    padding: 0 4px;
    font-family: monospace;
    color: var(--el-color-primary);
  }
}

.placeholder-hint-box {
  width: 100%;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--gray-100);
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 12px;
}

.placeholder-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.group-label {
  font-weight: 600;
  color: var(--gray-700);
  flex-shrink: 0;
}

.token-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--gray-200);
  background: var(--white);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 11px;
  color: var(--gray-600);
  cursor: pointer;

  &:hover {
    border-color: var(--el-color-primary);
  }

  code {
    color: var(--el-color-primary);
    font-family: monospace;
  }
}

.field-names-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  width: 100%;
}

.field-name-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-name-label {
  font-size: 12px;
  color: var(--gray-600);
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

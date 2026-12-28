<template>
  <div v-loading="caseStore.loading" class="synced-debug-view">
    <!-- 顶部用例切换栏 -->
    <div class="case-bar">
      <div class="case-pills">
        <button
          v-for="item in cases"
          :key="item._id"
          type="button"
          class="case-pill"
          :class="{ active: activeCase?._id === item._id }"
          @click="handleSelectCase(item._id)"
        >
          <span class="pill-name">{{ item.name }}</span>
          <span
            v-if="item.isDefaultMock"
            class="pill-mock-tag"
            :title="t('当前作为该接口的默认 Mock 返回')"
          >Mock</span>
          <span
            v-if="isCaseOutdated(item)"
            class="pill-dot outdated"
            :title="t('接口定义已更新')"
          ></span>
          <span
            v-else-if="caseStore.isDirty(item._id)"
            class="pill-dot dirty"
            :title="t('有未保存更改')"
          ></span>
        </button>

        <el-button
          v-if="canEdit"
          link
          size="small"
          class="new-case-btn"
          @click="openCaseModal('create')"
        >
          <Plus :size="14" class="mr-1" />
          {{ t('新建用例') }}
        </el-button>
      </div>

      <div v-if="activeCase && canEdit" class="case-actions">
        <el-dropdown trigger="click" @command="handleCaseCommand">
          <el-button link size="small" class="more-btn" :title="t('用例操作')">
            <MoreHorizontal :size="16" />
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="duplicate">{{ t('复制用例') }}</el-dropdown-item>
              <el-dropdown-item command="rename">{{ t('重命名') }}</el-dropdown-item>
              <el-dropdown-item command="delete" divided>
                <span class="danger-text">{{ t('删除用例') }}</span>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </div>
    </div>

    <!-- 空状态引导 -->
    <div v-if="!activeCase" class="empty-cases">
      <div class="empty-title">{{ t('暂无调试用例') }}</div>
      <div class="empty-desc">
        {{
          canEdit
            ? t('从接口文档快速生成一套调试用例，用于维护多场景请求参数和响应示例。')
            : t('当前接口尚未保存调试用例，可前往「文档」标签查看参数定义。')
        }}
      </div>
      <el-button v-if="canEdit" type="primary" size="small" @click="openCaseModal('create')">
        <Plus :size="14" class="mr-1" />
        {{ t('从接口文档新建用例') }}
      </el-button>
    </div>

    <template v-else-if="activeDraft">
      <!-- 接口定义更新非阻塞提醒条 -->
      <div v-if="isCaseOutdated(activeCase)" class="update-notice-bar">
        <div class="notice-left">
          <Info :size="14" class="notice-icon" />
          <span>{{ t('接口定义已更新，当前用例数据未自动覆盖。') }}</span>
        </div>
        <div class="notice-actions">
          <el-button link type="primary" size="small" @click="emit('goDoc')">
            {{ t('查看文档') }}
          </el-button>
          <el-button
            v-if="canEdit"
            link
            type="primary"
            size="small"
            :loading="caseStore.syncingFields"
            :title="t('按最新接口定义更新字段与说明，保留已有参数值')"
            @click="handleSyncFields"
          >
            <RefreshCw :size="13" class="mr-1" />
            {{ t('同步字段') }}
          </el-button>
          <el-button
            v-if="canEdit"
            link
            size="small"
            class="ignore-btn"
            @click="handleIgnoreUpdate"
          >
            {{ t('忽略') }}
          </el-button>
        </div>
      </div>

      <!-- 请求地址与发送 / 保存行 -->
      <div class="request-bar">
        <div class="url-box">
          <span class="method-badge mono" :class="doc.item.method.toLowerCase()">
            {{ doc.item.method.toUpperCase() }}
          </span>
          <span class="url-text mono" :title="resolvedPreviewUrl">{{ resolvedPreviewUrl }}</span>
        </div>

        <el-button
          v-if="requestState === 'waiting' || requestState === 'finish'"
          type="primary"
          size="default"
          @click="handleSendRequest"
        >
          <Play :size="14" class="mr-1" />
          {{ t('发送') }}
        </el-button>
        <el-button
          v-else
          type="danger"
          size="default"
          @click="handleStopRequest"
        >
          {{ t('取消') }}
        </el-button>

        <el-button
          v-if="canEdit"
          :loading="caseStore.saving"
          size="default"
          @click="handleSaveActiveCase"
        >
          <Save :size="14" class="mr-1" />
          <span>{{ t('保存') }}</span>
          <span v-if="caseStore.isDirty(activeCase._id)" class="save-dirty-dot"></span>
        </el-button>
      </div>

      <!-- 左右分栏：请求编辑 | 实时响应与响应示例 -->
      <div class="split-workspace" :class="{ vertical: layout === 'vertical' }">
        <!-- 请求区 -->
        <div class="request-pane">
          <div class="pane-tabs-bar">
            <div class="pane-tabs">
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'body' }"
                @click="activeReqTab = 'body'"
              >
                Body
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'headers' }"
                @click="activeReqTab = 'headers'"
              >
                Headers
                <span v-if="activeHeaderCount > 0" class="tab-count">({{ activeHeaderCount }})</span>
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'query' }"
                @click="activeReqTab = 'query'"
              >
                Query
                <span v-if="activeQueryCount > 0" class="tab-count">({{ activeQueryCount }})</span>
              </button>
              <button
                v-if="activeDraft.item.paths.length > 0"
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'path' }"
                @click="activeReqTab = 'path'"
              >
                Path
                <span class="tab-count">({{ activeDraft.item.paths.length }})</span>
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'preScript' }"
                @click="activeReqTab = 'preScript'"
              >
                {{ t('前置脚本') }}
                <span v-if="activeDraft.preRequest.raw.trim()" class="tab-dot"></span>
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeReqTab === 'afterScript' }"
                @click="activeReqTab = 'afterScript'"
              >
                {{ t('后置脚本') }}
                <span v-if="activeDraft.afterRequest.raw.trim()" class="tab-dot"></span>
              </button>
            </div>

            <!-- 简洁报文封装开关（开启项目封装且当前为 Body 时显示） -->
            <div v-if="activeReqTab === 'body' && showEnvelopeControl" class="pane-right-tools">
              <el-tooltip
                :content="envelopeTooltipText"
                placement="top"
              >
                <el-checkbox
                  :model-value="activeDraft.envelopeMode !== 'disabled'"
                  size="small"
                  @update:model-value="handleToggleEnvelope"
                >
                  {{ envelopeToggleLabel }}
                </el-checkbox>
              </el-tooltip>
              <el-button
                v-if="activeDraft.item.requestBody.mode === 'json'"
                link
                size="small"
                @click="handleFormatJson"
              >
                {{ t('格式化') }}
              </el-button>
            </div>
            <div v-else-if="activeReqTab === 'body' && activeDraft.item.requestBody.mode === 'json'" class="pane-right-tools">
              <el-button link size="small" @click="handleFormatJson">
                {{ t('格式化') }}
              </el-button>
            </div>
          </div>

          <div class="pane-body">
            <!-- Body 编辑 -->
            <template v-if="activeReqTab === 'body'">
              <div v-if="activeDraft.item.requestBody.mode === 'json'" class="editor-fill">
                <SJsonEditor
                  ref="bodyJsonEditorRef"
                  :model-value="activeDraft.item.requestBody.rawJson"
                  :config="{ fontSize: 13, language: 'json' }"
                  @update:model-value="handleBodyJsonChange"
                />
              </div>
              <SParamsTree
                v-else-if="activeDraft.item.requestBody.mode === 'formdata'"
                enable-file
                show-checkbox
                :data="activeDraft.item.requestBody.formdata"
                @change="handleFormdataChange"
              />
              <SParamsTree
                v-else-if="activeDraft.item.requestBody.mode === 'urlencoded'"
                show-checkbox
                :data="activeDraft.item.requestBody.urlencoded"
                @change="handleUrlencodedChange"
              />
              <div v-else-if="activeDraft.item.requestBody.mode === 'raw'" class="editor-fill">
                <SJsonEditor
                  :model-value="activeDraft.item.requestBody.raw.data"
                  :config="{ fontSize: 13, language: 'plaintext' }"
                  @update:model-value="handleRawBodyChange"
                />
              </div>
              <div v-else class="pane-empty">{{ t('该接口无请求体参数') }}</div>
            </template>

            <!-- Headers 编辑 -->
            <SParamsTree
              v-else-if="activeReqTab === 'headers'"
              show-checkbox
              :data="activeDraft.item.headers"
              @change="handleHeadersChange"
            />

            <!-- Query 编辑 -->
            <SParamsTree
              v-else-if="activeReqTab === 'query'"
              show-checkbox
              :data="activeDraft.item.queryParams"
              @change="handleQueryChange"
            />

            <!-- Path 编辑 -->
            <SParamsTree
              v-else-if="activeReqTab === 'path'"
              disable-key-edit
              :data="activeDraft.item.paths"
              @change="handlePathsChange"
            />

            <!-- 前置脚本 -->
            <div v-else-if="activeReqTab === 'preScript'" class="editor-fill">
              <SJsonEditor
                :model-value="activeDraft.preRequest.raw"
                :config="{ fontSize: 13, language: 'javascript' }"
                @update:model-value="handlePreScriptChange"
              />
            </div>

            <!-- 后置脚本 -->
            <div v-else-if="activeReqTab === 'afterScript'" class="editor-fill">
              <SJsonEditor
                :model-value="activeDraft.afterRequest.raw"
                :config="{ fontSize: 13, language: 'javascript' }"
                @update:model-value="handleAfterScriptChange"
              />
            </div>
          </div>

          <!-- 底部状态提示 -->
          <div class="pane-footer">
            <span class="footer-desc">{{ activeCase.description || activeCase.name }}</span>
            <span class="footer-meta">
              {{
                canEdit
                  ? t('更新于 {time} · {user}', {
                    time: formatTime(activeCase.updatedAt),
                    user: activeCase.maintainer || activeCase.creator || '-',
                  })
                  : t('只读权限：修改仅用于本次调试，不会保存')
              }}
            </span>
          </div>
        </div>

        <!-- 响应与示例区 -->
        <div class="response-pane">
          <div class="pane-tabs-bar">
            <div class="pane-tabs">
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeRespTab === 'live' }"
                @click="activeRespTab = 'live'"
              >
                {{ t('实时响应') }}
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeRespTab === 'request' }"
                @click="activeRespTab = 'request'"
              >
                {{ t('实际请求') }}
              </button>
              <button
                type="button"
                class="pane-tab"
                :class="{ active: activeRespTab === 'example' }"
                @click="activeRespTab = 'example'"
              >
                <span>{{ t('响应示例') }}</span>
                <span v-if="activeCase.responseExample" class="tab-dot ok"></span>
              </button>
            </div>

            <div class="pane-right-tools">
              <template v-if="activeRespTab === 'live' && hasLiveResponse">
                <span class="status-text mono" :class="responseInfo.statusCode >= 400 ? 'is-err' : 'is-ok'">
                  {{ responseInfo.statusCode }}
                </span>
                <span v-if="responseInfo.rt" class="latency-text mono">{{ responseInfo.rt }}ms</span>
                <el-button
                  v-if="canEdit && canSaveLiveResponse"
                  size="small"
                  :loading="caseStore.savingResponse"
                  @click="handleSaveLiveResponse"
                >
                  <BookmarkPlus :size="13" class="mr-1" />
                  {{ t('保存为示例') }}
                </el-button>
              </template>
              <template v-else-if="activeRespTab === 'example' && activeCase.responseExample">
                <span
                  class="status-text mono"
                  :class="activeCase.responseExample.statusCode >= 400 ? 'is-err' : 'is-ok'"
                >
                  {{ activeCase.responseExample.statusCode }}
                </span>
                <span class="latency-text">
                  {{ t('保存于 {time}', { time: formatTime(activeCase.responseExample.savedAt) }) }}
                </span>
                <el-button
                  v-if="canEdit"
                  size="small"
                  :type="activeCase.isDefaultMock ? 'success' : 'default'"
                  :plain="!activeCase.isDefaultMock"
                  :loading="togglingDefaultMock"
                  @click="handleToggleDefaultMock"
                >
                  {{ activeCase.isDefaultMock ? t('默认 Mock') : t('设为默认 Mock') }}
                </el-button>
                <el-button
                  link
                  size="small"
                  @click="handleCopyText(activeCase.responseExample.body || '')"
                >
                  <Copy :size="13" class="mr-1" />
                  {{ t('复制') }}
                </el-button>
              </template>
            </div>
          </div>

          <div v-loading="requestState === 'sending'" class="pane-body">
            <!-- Tab: 实时响应 -->
            <template v-if="activeRespTab === 'live'">
              <div v-if="responseInfo.responseData.canApiKeelParseType === 'error'" class="error-box">
                {{ responseInfo.responseData.errorData }}
              </div>
              <div v-else-if="hasLiveResponse" class="editor-fill">
                <SJsonEditor
                  :model-value="liveResponseText"
                  read-only
                  :config="{ fontSize: 13, language: liveResponseLang }"
                />
              </div>
              <div v-else class="pane-empty">{{ t('点击「发送」获取实时响应') }}</div>
            </template>

            <!-- Tab: 实际请求（含公共报文封装后完整请求头、变量快照与请求体） -->
            <template v-else-if="activeRespTab === 'request'">
              <div v-if="responseInfo.requestData?.url" class="actual-request-wrap">
                <div class="actual-meta">
                  <div class="actual-line">
                    <span class="actual-label">URL</span>
                    <span class="mono">{{ responseInfo.requestData.method }} {{ responseInfo.requestData.url }}</span>
                    <el-tag
                      v-if="responseInfo.requestData.envelopeApplied"
                      type="success"
                      size="small"
                      class="ml-auto"
                    >
                      {{
                        responseInfo.requestData.envelopeMode === 'customTemplate'
                          ? t('已封装（自由模板）')
                          : t('已应用公共报文封装')
                      }}
                    </el-tag>
                  </div>
                </div>
                <div v-if="actualRequestHeaderList.length > 0" class="actual-collapsible">
                  <button
                    type="button"
                    class="actual-collapsible-head"
                    @click="actualShowHeaders = !actualShowHeaders"
                  >
                    <span>{{ actualShowHeaders ? '▾' : '▸' }} {{ t('实际请求头') }} ({{ actualRequestHeaderList.length }})</span>
                  </button>
                  <div v-show="actualShowHeaders" class="actual-kv-list mono">
                    <div v-for="item in actualRequestHeaderList" :key="item.key" class="actual-kv-row">
                      <span class="actual-kv-key">{{ item.key }}:</span>
                      <span class="actual-kv-val">{{ item.value }}</span>
                    </div>
                  </div>
                </div>
                <div v-if="actualEnvelopeVariables.length > 0" class="actual-collapsible">
                  <button
                    type="button"
                    class="actual-collapsible-head"
                    @click="actualShowEnvelopeVars = !actualShowEnvelopeVars"
                  >
                    <span>{{ actualShowEnvelopeVars ? '▾' : '▸' }} {{ t('封装变量快照') }} ({{ actualEnvelopeVariables.length }})</span>
                  </button>
                  <div v-show="actualShowEnvelopeVars" class="actual-kv-list mono">
                    <div v-for="item in actualEnvelopeVariables" :key="item.key" class="actual-kv-row">
                      <span class="actual-kv-key">{{ item.key }}:</span>
                      <span class="actual-kv-val">{{ item.value }}</span>
                      <el-tag size="small" type="info">{{ item.source }}</el-tag>
                    </div>
                  </div>
                </div>
                <div class="editor-fill">
                  <SJsonEditor
                    :model-value="formattedActualRequestBody"
                    read-only
                    :config="{ fontSize: 13, language: actualRequestLang }"
                  />
                </div>
              </div>
              <div v-else class="pane-empty">{{ t('发送后可查看最终提交的完整请求报文') }}</div>
            </template>

            <!-- Tab: 已保存的响应示例（1 对 1） -->
            <template v-else>
              <div v-if="activeCase.responseExample" class="editor-fill">
                <SJsonEditor
                  :model-value="activeCase.responseExample.body || ''"
                  read-only
                  :config="{ fontSize: 13, language: savedExampleLang }"
                />
              </div>
              <div v-else class="pane-empty">
                {{ t('暂无响应示例，可在发送请求后点击「保存为示例」') }}
              </div>
            </template>
          </div>
        </div>
      </div>
    </template>

    <!-- 新建 / 重命名用例弹窗 -->
    <el-dialog
      v-model="caseModalVisible"
      :title="caseModalMode === 'create' ? t('新建调试用例') : t('重命名用例')"
      width="420px"
      destroy-on-close
    >
      <el-form label-position="top" @submit.prevent="handleSubmitCaseModal">
        <el-form-item :label="t('用例名称')" required>
          <el-input
            v-model="caseModalForm.name"
            maxlength="100"
            :placeholder="t('如：正常下单 / 库存不足')"
            @keydown.enter.prevent="handleSubmitCaseModal"
          />
        </el-form-item>
        <el-form-item :label="t('备注说明（可选）')">
          <el-input
            v-model="caseModalForm.description"
            maxlength="500"
            :placeholder="t('简述适用场景')"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="caseModalVisible = false">{{ t('取消') }}</el-button>
        <el-button type="primary" :loading="caseStore.saving" @click="handleSubmitCaseModal">
          {{ t('确定') }}
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { BookmarkPlus, Copy, Info, MoreHorizontal, Play, Plus, RefreshCw, Save } from 'lucide-vue-next';
import { cloneDeep } from 'lodash-es';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import SParamsTree from '@/components/apidoc/paramsTree/ClParamsTree.vue';
import { useDocDebugCase } from '@/store/httpNode/docDebugCaseStore';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useEnvironment } from '@/store/projectWorkbench/environmentStore';
import { useHttpNodeResponse } from '@/store/httpNode/httpNodeResponseStore';
import { sendRequest, stopRequest } from '@/server/request/request';
import { copyTextToClipboard } from '@/helper';
import type { ApidocProperty, DocDebugCase, HttpNode } from '@src/types';

const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'));

const props = defineProps<{
  projectId: string;
  doc: HttpNode;
  canEdit: boolean;
}>();

const emit = defineEmits<{
  (e: 'goDoc'): void;
}>();

const { t } = useI18n();
const caseStore = useDocDebugCase();
const projectWorkbenchStore = useProjectWorkbench();
const environmentStore = useEnvironment();
const httpNodeResponseStore = useHttpNodeResponse();

const activeReqTab = ref<'body' | 'headers' | 'query' | 'path' | 'preScript' | 'afterScript'>('body');
const activeRespTab = ref<'live' | 'request' | 'example'>('live');
const bodyJsonEditorRef = ref<{ format?: () => void } | null>(null);
const sentInSession = ref(false);
const togglingDefaultMock = ref(false);

const layout = computed(() => projectWorkbenchStore.layout);
const cases = computed(() => caseStore.getCases(props.doc._id));
const activeCase = computed(() => caseStore.getActiveCase(props.doc._id));
const activeDraft = computed(() => (activeCase.value ? caseStore.getOrInitDraft(activeCase.value) : null));
const latestContractHash = computed(() => props.doc.syncMeta?.lastOperationHash || caseStore.latestHashByDocId[props.doc._id] || '');
const responseInfo = computed(() => httpNodeResponseStore.responseInfo);
const requestState = computed(() => httpNodeResponseStore.requestState);

const envelopeBodyField = computed(() => projectWorkbenchStore.envelopeConfig.bodyField || 'bizBody');
const envelopeToggleLabel = computed(() => {
  if (projectWorkbenchStore.envelopeConfig.mode === 'customTemplate') {
    return `${t('报文封装')} (${t('自由模板')})`;
  }
  return `${t('报文封装')} (${envelopeBodyField.value})`;
});
const envelopeTooltipText = computed(() => {
  if (projectWorkbenchStore.envelopeConfig.mode === 'customTemplate') {
    return t('开启后发送时自动按项目自由外壳模板封装当前业务体并附加联动请求头；取消则本用例直接发送原始内容');
  }
  return t('开启后发送时自动按项目模板将当前内容封装至 {field} 字段；取消则本用例直接发送原始内容', { field: envelopeBodyField.value });
});
const actualShowHeaders = ref(true);
const actualShowEnvelopeVars = ref(false);
const actualRequestHeaderList = computed(() => {
  const rawHeaders = responseInfo.value.requestData?.headers || {};
  return Object.entries(rawHeaders).map(([key, val]) => ({
    key,
    value: Array.isArray(val) ? val.join('; ') : String(val ?? ''),
  }));
});
const actualEnvelopeVariables = computed(() => responseInfo.value.requestData?.envelopeVariables || []);
const showEnvelopeControl = computed(() => {
  const cfg = projectWorkbenchStore.envelopeConfig;
  if (!cfg.enabled || !activeDraft.value) return false;
  const method = (props.doc.item.method || 'GET').toUpperCase();
  const onlyMethods = (cfg.onlyMethods?.length ? cfg.onlyMethods : ['POST']).map(m => m.toUpperCase());
  const mode = activeDraft.value.item.requestBody.mode;
  return onlyMethods.includes(method) && (mode === 'json' || mode === 'none');
});

const activeHeaderCount = computed(() => {
  return (activeDraft.value?.item.headers || []).filter(h => h.select && Boolean(h.key?.trim())).length;
});
const activeQueryCount = computed(() => {
  return (activeDraft.value?.item.queryParams || []).filter(q => q.select && Boolean(q.key?.trim())).length;
});

const resolvedPreviewUrl = computed(() => {
  const baseUrl = environmentStore.activeEnvironment?.baseUrl?.trim() || props.doc.item.url.prefix || '';
  const path = props.doc.item.url.path || '';
  if (!baseUrl) return path;
  if (/^https?:\/\//i.test(path)) return path;
  if (baseUrl.endsWith('/') && path.startsWith('/')) return baseUrl + path.slice(1);
  if (!baseUrl.endsWith('/') && !path.startsWith('/')) return `${baseUrl}/${path}`;
  return baseUrl + path;
});

const isCaseOutdated = (c: DocDebugCase | null): boolean => {
  if (!c || !latestContractHash.value) return false;
  return Boolean(c.baseContractHash !== latestContractHash.value && c.ignoredContractHash !== latestContractHash.value);
};

const hasLiveResponse = computed(() => {
  return responseInfo.value.statusCode > 0 && requestState.value === 'finish';
});

const liveResponseText = computed(() => {
  const rd = responseInfo.value.responseData;
  if (rd.canApiKeelParseType === 'json') {
    try {
      return JSON.stringify(JSON.parse(rd.jsonData), null, 2);
    } catch {
      return rd.jsonData || '';
    }
  }
  return rd.textData || '';
});

const liveResponseLang = computed(() => {
  return responseInfo.value.responseData.canApiKeelParseType === 'json' ? 'json' : 'plaintext';
});

const canSaveLiveResponse = computed(() => {
  const { statusCode, responseData } = responseInfo.value;
  return requestState.value === 'finish'
    && statusCode > 0
    && (httpNodeResponseStore.isResponseBodyEmpty
      || ['json', 'text', 'xml', 'html', 'js', 'css', 'csv'].includes(responseData.canApiKeelParseType));
});

const formattedActualRequestBody = computed(() => {
  const raw = responseInfo.value.requestData?.body;
  const text = typeof raw === 'string' ? raw : '';
  if (!text.trim()) return '';
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
});

const actualRequestLang = computed(() => {
  const text = formattedActualRequestBody.value.trim();
  return text.startsWith('{') || text.startsWith('[') ? 'json' : 'plaintext';
});

const savedExampleLang = computed(() => {
  const ex = activeCase.value?.responseExample;
  if (!ex) return 'plaintext';
  if ((ex.contentType || '').toLowerCase().includes('json')) return 'json';
  const trimmed = (ex.body || '').trim();
  return trimmed.startsWith('{') || trimmed.startsWith('[') ? 'json' : 'plaintext';
});

const formatTime = (val?: string) => {
  if (!val) return '-';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return val;
  return d.toLocaleString();
};

const syncDefaultRespTab = () => {
  if (!sentInSession.value && activeCase.value?.responseExample) {
    activeRespTab.value = 'example';
  } else {
    activeRespTab.value = 'live';
  }
};

watch(() => props.doc._id, () => {
  sentInSession.value = false;
  activeReqTab.value = 'body';
  syncDefaultRespTab();
}, { immediate: true });

watch(() => activeCase.value?._id, () => {
  syncDefaultRespTab();
});

// 弹窗状态
const caseModalVisible = ref(false);
const caseModalMode = ref<'create' | 'rename'>('create');
const caseModalForm = reactive({
  name: '',
  description: '',
});

const openCaseModal = (mode: 'create' | 'rename') => {
  if (!props.canEdit) return;
  caseModalMode.value = mode;
  if (mode === 'rename' && activeCase.value) {
    caseModalForm.name = activeCase.value.name;
    caseModalForm.description = activeCase.value.description || '';
  } else {
    caseModalForm.name = t('场景用例 {n}', { n: cases.value.length + 1 });
    caseModalForm.description = '';
  }
  caseModalVisible.value = true;
};

const handleSubmitCaseModal = async () => {
  const trimmedName = caseModalForm.name.trim();
  if (!trimmedName) {
    ElMessage.warning(t('请输入用例名称'));
    return;
  }
  try {
    if (caseModalMode.value === 'create') {
      await caseStore.createCase({
        projectId: props.projectId,
        docId: props.doc._id,
        name: trimmedName,
        description: caseModalForm.description.trim(),
      });
      activeReqTab.value = 'body';
      activeRespTab.value = 'live';
      ElMessage.success(t('新建成功'));
    } else if (activeCase.value) {
      await caseStore.saveCase(props.projectId, props.doc._id, activeCase.value._id, {
        name: trimmedName,
        description: caseModalForm.description.trim(),
      });
      ElMessage.success(t('更新成功'));
    }
    caseModalVisible.value = false;
  } catch {
    // 拦截器已提示
  }
};

const handleSelectCase = (caseId: string) => {
  caseStore.setActiveCaseId(props.doc._id, caseId);
};

const handleCaseCommand = async (command: string) => {
  if (!activeCase.value || !props.canEdit) return;
  if (command === 'rename') {
    openCaseModal('rename');
    return;
  }
  if (command === 'duplicate') {
    const draft = activeDraft.value;
    try {
      await caseStore.createCase({
        projectId: props.projectId,
        docId: props.doc._id,
        name: `${activeCase.value.name} ${t('副本')}`.slice(0, 100),
        description: draft?.description || activeCase.value.description || '',
        fromCaseId: activeCase.value._id,
        envelopeMode: draft?.envelopeMode || activeCase.value.envelopeMode,
        item: draft?.item,
      });
      ElMessage.success(t('复制成功'));
    } catch {
      // 拦截器已提示
    }
    return;
  }
  if (command === 'delete') {
    try {
      await ClConfirm({
        content: t('确定删除用例「{name}」吗？', { name: activeCase.value.name }),
        title: t('确认删除'),
        confirmButtonText: t('删除'),
        cancelButtonText: t('取消'),
        type: 'warning',
      });
      await caseStore.deleteCase(props.projectId, props.doc._id, activeCase.value._id);
      ElMessage.success(t('删除成功'));
    } catch {
      // 取消或已提示
    }
  }
};

// 草稿编辑回调
const markActiveDirty = () => {
  if (activeCase.value) {
    caseStore.markDirty(activeCase.value._id, true);
  }
};

const handleBodyJsonChange = (val: string) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.requestBody.rawJson = val;
  markActiveDirty();
};
const handleRawBodyChange = (val: string) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.requestBody.raw.data = val;
  markActiveDirty();
};
const handleFormdataChange = (data: ApidocProperty<'string' | 'file'>[]) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.requestBody.formdata = cloneDeep(data);
  markActiveDirty();
};
const handleUrlencodedChange = (data: ApidocProperty<'string' | 'file'>[]) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.requestBody.urlencoded = cloneDeep(data) as ApidocProperty<'string'>[];
  markActiveDirty();
};
const handleHeadersChange = (data: ApidocProperty<'string' | 'file'>[]) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.headers = cloneDeep(data) as ApidocProperty<'string'>[];
  markActiveDirty();
};
const handleQueryChange = (data: ApidocProperty<'string' | 'file'>[]) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.queryParams = cloneDeep(data) as ApidocProperty<'string'>[];
  markActiveDirty();
};
const handlePathsChange = (data: ApidocProperty<'string' | 'file'>[]) => {
  if (!activeDraft.value) return;
  activeDraft.value.item.paths = cloneDeep(data) as ApidocProperty<'string'>[];
  markActiveDirty();
};
const handlePreScriptChange = (val: string) => {
  if (!activeDraft.value) return;
  activeDraft.value.preRequest.raw = val;
  markActiveDirty();
};
const handleAfterScriptChange = (val: string) => {
  if (!activeDraft.value) return;
  activeDraft.value.afterRequest.raw = val;
  markActiveDirty();
};
const handleToggleEnvelope = (checked: string | number | boolean) => {
  if (!activeDraft.value) return;
  activeDraft.value.envelopeMode = checked ? 'inherit' : 'disabled';
  markActiveDirty();
};
const handleFormatJson = () => {
  bodyJsonEditorRef.value?.format?.();
};

// 组装运行时 HttpNode 快照并发送请求（不污染只读文档）
const buildRuntimeApidoc = (): HttpNode => {
  const base = cloneDeep(props.doc);
  if (!activeDraft.value) return base;
  base.envelopeMode = activeDraft.value.envelopeMode;
  base.preRequest = cloneDeep(activeDraft.value.preRequest);
  base.afterRequest = cloneDeep(activeDraft.value.afterRequest);
  base.item.paths = cloneDeep(activeDraft.value.item.paths);
  base.item.queryParams = cloneDeep(activeDraft.value.item.queryParams);
  base.item.headers = cloneDeep(activeDraft.value.item.headers);
  base.item.contentType = activeDraft.value.item.contentType;
  base.item.requestBody = cloneDeep(activeDraft.value.item.requestBody);
  return base;
};

const handleSendRequest = () => {
  sentInSession.value = true;
  activeRespTab.value = 'live';
  void sendRequest({ overrideApidoc: buildRuntimeApidoc() });
};

const handleStopRequest = () => {
  stopRequest();
};

const handleSaveActiveCase = async () => {
  if (!props.canEdit || !activeCase.value) return;
  try {
    await caseStore.saveCase(props.projectId, props.doc._id, activeCase.value._id);
    ElMessage.success(t('用例已保存'));
  } catch {
    // 拦截器已提示
  }
};

const handleSyncFields = async () => {
  if (!props.canEdit || !activeCase.value) return;
  try {
    await caseStore.syncCaseFields(props.projectId, props.doc._id, activeCase.value._id);
    ElMessage.success(t('已同步最新字段并保留已有参数值'));
  } catch {
    // 拦截器已提示
  }
};

const handleIgnoreUpdate = async () => {
  if (!props.canEdit || !activeCase.value) return;
  try {
    await caseStore.ignoreUpdate(props.projectId, props.doc._id, activeCase.value._id);
    ElMessage.success(t('已忽略本次更新提醒'));
  } catch {
    // 拦截器已提示
  }
};

const handleSaveLiveResponse = async () => {
  if (!props.canEdit || !activeCase.value || !canSaveLiveResponse.value) return;
  const { statusCode, contentType, responseData } = responseInfo.value;
  const normalizedContentType = httpNodeResponseStore.isResponseBodyEmpty
    ? ''
    : (contentType.split(';')[0].trim().toLowerCase()
      || (responseData.canApiKeelParseType === 'json' ? 'application/json' : 'text/plain'));
  try {
    await caseStore.saveResponseExample(props.projectId, props.doc._id, activeCase.value._id, {
      statusCode,
      contentType: normalizedContentType,
      body: liveResponseText.value,
    });
    ElMessage.success(t('响应示例已保存'));
  } catch {
    // 拦截器已提示
  }
};

const handleToggleDefaultMock = async () => {
  if (!props.canEdit || !activeCase.value) return;
  togglingDefaultMock.value = true;
  const nextVal = !activeCase.value.isDefaultMock;
  try {
    await caseStore.setDefaultMockCase(props.projectId, props.doc._id, activeCase.value._id, nextVal);
    ElMessage.success(nextVal ? t('已设为该接口的默认 Mock 响应') : t('已取消默认 Mock 标记'));
  } catch {
    // 拦截器已提示
  } finally {
    togglingDefaultMock.value = false;
  }
};

const handleCopyText = async (text: string) => {
  const ok = await copyTextToClipboard(text);
  if (ok) {
    ElMessage.success(t('复制成功'));
  } else {
    ElMessage.error(t('复制失败'));
  }
};

defineExpose({
  openCreateModal: () => openCaseModal('create'),
  saveActiveCase: handleSaveActiveCase,
});
</script>

<style lang="scss" scoped>
.synced-debug-view {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: hidden;
  background: var(--white);
}

.case-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 20px;
  border-bottom: 1px solid var(--gray-200);
  background: var(--gray-100);
  flex-shrink: 0;
}

.case-pills {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.case-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  font-size: 12px;
  border-radius: 4px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--gray-600);
  cursor: pointer;
  transition: all 0.15s;

  &:hover {
    background: var(--white);
    color: var(--gray-900);
  }

  &.active {
    background: var(--white);
    border-color: var(--el-color-primary);
    color: var(--gray-900);
    font-weight: 500;
  }
}

.pill-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;

  &.outdated {
    background: var(--el-color-warning);
  }

  &.dirty {
    background: var(--el-color-primary);
  }
}

.pill-mock-tag {
  padding: 0 5px;
  font-size: 11px;
  line-height: 16px;
  border-radius: 3px;
  background: rgba(103, 194, 58, 0.14);
  color: #529b2e;
  font-weight: 500;
}

.new-case-btn {
  font-size: 12px;
}

.case-actions {
  flex-shrink: 0;
}

.more-btn {
  color: var(--gray-600);
}

.danger-text {
  color: var(--el-color-danger);
}

.empty-cases {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 24px;
  text-align: center;
  gap: 10px;
}

.empty-title {
  font-size: 14px;
  font-weight: 500;
  color: var(--gray-800);
}

.empty-desc {
  font-size: 12px;
  color: var(--gray-500);
  max-width: 380px;
  line-height: 1.6;
}

.update-notice-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 7px 20px;
  font-size: 12px;
  background: var(--el-color-warning-light-9);
  border-bottom: 1px solid var(--el-color-warning-light-7);
  flex-shrink: 0;
}

.notice-left {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--gray-800);
}

.notice-icon {
  color: var(--el-color-warning);
  flex-shrink: 0;
}

.notice-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.ignore-btn {
  color: var(--gray-500);
}

.request-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 20px;
  border-bottom: 1px solid var(--gray-200);
  flex-shrink: 0;
}

.url-box {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  height: 32px;
  border: 1px solid var(--gray-300);
  border-radius: 4px;
  background: var(--gray-100);
  overflow: hidden;
}

.method-badge {
  padding: 0 10px;
  height: 100%;
  display: inline-flex;
  align-items: center;
  font-size: 12px;
  font-weight: 600;
  border-right: 1px solid var(--gray-300);
  background: var(--white);
  flex-shrink: 0;

  &.get { color: var(--el-color-success); }
  &.post { color: var(--el-color-warning); }
  &.put { color: var(--el-color-primary); }
  &.delete { color: var(--el-color-danger); }
}

.url-text {
  flex: 1;
  min-width: 0;
  padding: 0 10px;
  font-size: 12px;
  color: var(--gray-700);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.save-dirty-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-warning);
  margin-left: 5px;
}

.split-workspace {
  flex: 1;
  display: flex;
  min-height: 0;
  overflow: hidden;

  &.vertical {
    flex-direction: column;

    .request-pane {
      border-right: none;
      border-bottom: 1px solid var(--gray-200);
    }

    .response-pane {
      width: 100%;
      flex: 1;
    }
  }
}

.request-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--gray-200);
  overflow: hidden;
}

.response-pane {
  width: 46%;
  min-width: 320px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.pane-tabs-bar {
  height: 36px;
  padding: 0 16px;
  border-bottom: 1px solid var(--gray-200);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.pane-tabs {
  display: flex;
  align-items: center;
  gap: 16px;
  height: 100%;
}

.pane-tab {
  height: 100%;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  padding: 0;
  font-size: 12px;
  color: var(--gray-600);
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;

  &:hover {
    color: var(--gray-900);
  }

  &.active {
    color: var(--gray-900);
    font-weight: 500;
    border-bottom-color: var(--el-color-primary);
  }
}

.tab-count {
  color: var(--gray-500);
  font-size: 11px;
}

.tab-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-primary);

  &.ok {
    background: var(--el-color-success);
  }
}

.pane-right-tools {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.pane-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 10px 16px;
  display: flex;
  flex-direction: column;
}

.editor-fill {
  flex: 1;
  min-height: 220px;
  border: 1px solid var(--gray-200);
  border-radius: 4px;
  overflow: hidden;
}

.pane-footer {
  padding: 6px 16px;
  border-top: 1px solid var(--gray-200);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: 11px;
  color: var(--gray-500);
  flex-shrink: 0;
}

.footer-desc {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.footer-meta {
  flex-shrink: 0;
}

.status-text {
  font-size: 12px;
  font-weight: 600;

  &.is-ok {
    color: var(--el-color-success);
  }

  &.is-err {
    color: var(--el-color-danger);
  }
}

.latency-text {
  font-size: 11px;
  color: var(--gray-500);
}

.pane-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--gray-500);
  min-height: 160px;
}

.error-box {
  padding: 12px;
  border-radius: 4px;
  border: 1px solid var(--el-color-danger-light-5);
  background: var(--el-color-danger-light-9);
  color: var(--el-color-danger);
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}

.actual-request-wrap {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-height: 0;
}

.actual-meta {
  font-size: 12px;
  color: var(--gray-700);
  padding: 6px 10px;
  border-radius: 4px;
  background: var(--gray-100);
}

.actual-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  word-break: break-all;
}

.actual-label {
  color: var(--gray-500);
  font-weight: 500;
  flex-shrink: 0;
}

.actual-collapsible {
  border: 1px solid var(--gray-200);
  border-radius: 4px;
  background: var(--white);
  flex-shrink: 0;
}

.actual-collapsible-head {
  width: 100%;
  border: none;
  background: var(--gray-100);
  padding: 5px 10px;
  font-size: 12px;
  font-weight: 500;
  color: var(--gray-700);
  text-align: left;
  cursor: pointer;

  &:hover {
    background: var(--gray-200);
  }
}

.actual-kv-list {
  max-height: 140px;
  overflow-y: auto;
  padding: 6px 10px;
  font-size: 11px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.actual-kv-row {
  display: flex;
  align-items: baseline;
  gap: 6px;
  word-break: break-all;
}

.actual-kv-key {
  color: var(--gray-600);
  font-weight: 600;
  flex-shrink: 0;
}

.actual-kv-val {
  color: var(--gray-800);
  flex: 1;
}

.mono {
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
}
</style>

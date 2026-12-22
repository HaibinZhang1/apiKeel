<template>
  <div class="synced-doc-view">
    <!-- 顶部概览与快捷入口 -->
    <div class="doc-overview">
      <div class="overview-left">
        <div class="doc-title-row">
          <span class="doc-title" :class="{ 'is-deprecated': doc.syncMeta?.deprecated }">{{ doc.info.name }}</span>
          <span v-if="doc.syncMeta?.deprecated" class="deprecated-pill">{{ t('已废弃') }}</span>
        </div>
        <div v-if="doc.info.description" class="doc-desc">
          <span class="scanned-desc-tag">{{ isEnglishCodeDescription ? t('英文名称') : t('扫描描述') }}</span>
          <span class="scanned-desc-text" :class="{ mono: isEnglishCodeDescription }">{{ doc.info.description }}</span>
          <el-button
            v-if="isEnglishCodeDescription"
            link
            type="primary"
            size="small"
            class="copy-mock-btn"
            @click="handleCopyText(doc.info.description)"
          >
            <Copy :size="12" class="mr-1" />
            {{ t('复制') }}
          </el-button>
        </div>
        <div class="doc-meta-row">
          <span v-if="doc.syncMeta?.tagName" class="meta-item">
            <span class="meta-label">{{ t('分组') }}：</span>
            <span class="meta-value">{{ doc.syncMeta.tagName }}</span>
          </span>
          <span v-if="doc.syncMeta?.operationId" class="meta-item">
            <span class="meta-label">{{ t('方法名') }}：</span>
            <span class="meta-value mono">{{ doc.syncMeta.operationId }}</span>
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

    <!-- 管理员手动补充的接口描述（独立于自动扫描描述，所有成员可见，仅项目管理员可编辑） -->
    <div v-if="manualDescription || canEditNotes" class="manual-desc-section">
      <div v-if="editingDescription" class="manual-desc-card is-editing">
        <div class="manual-desc-head">
          <span class="manual-desc-title">{{ t('接口补充说明') }}</span>
          <span class="manual-desc-hint">{{ t('仅团队/模块管理员可编辑') }}</span>
        </div>
        <el-input
          v-model="descriptionDraft"
          type="textarea"
          :rows="3"
          maxlength="20000"
          show-word-limit
          :placeholder="t('请输入接口补充说明，用于给开发或测试人员查看（自动同步不会覆盖）')"
        />
        <div class="manual-desc-actions">
          <el-button size="small" :disabled="savingDescription" @click="cancelEditDescription">
            {{ t('取消') }}
          </el-button>
          <el-button type="primary" size="small" :loading="savingDescription" @click="saveManualDescription">
            {{ t('保存') }}
          </el-button>
        </div>
      </div>

      <div v-else-if="manualDescription" class="manual-desc-card">
        <div class="manual-desc-head">
          <div class="manual-desc-head-left">
            <span class="manual-desc-title">{{ t('接口补充说明') }}</span>
            <span v-if="manualNoteUpdatedMeta" class="manual-desc-meta">{{ manualNoteUpdatedMeta }}</span>
          </div>
          <el-button v-if="canEditNotes" link type="primary" size="small" @click="startEditDescription">
            <Pencil :size="12" class="mr-1" />
            {{ t('编辑') }}
          </el-button>
        </div>
        <div class="manual-desc-body">{{ manualDescription }}</div>
      </div>

      <div v-else-if="canEditNotes" class="manual-desc-empty">
        <el-button link type="primary" size="small" @click="startEditDescription">
          <Pencil :size="12" class="mr-1" />
          {{ t('添加接口补充说明') }}
        </el-button>
        <span class="manual-desc-hint">{{ t('仅团队/模块管理员可编辑') }}</span>
      </div>
    </div>

    <!-- Path 参数 -->
    <section v-if="pathFields.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('路径参数') }} (Path)</span>
      </div>
      <SchemaFieldTable
        :fields="pathFields"
        :name-label="t('参数名')"
        scope="path"
        :field-notes="manualFieldNotes"
        :can-edit-notes="canEditNotes"
        @edit-note="openFieldNoteDialog"
      />
    </section>

    <!-- Query 参数 -->
    <section v-if="queryFields.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('查询参数') }} (Query)</span>
      </div>
      <SchemaFieldTable
        :fields="queryFields"
        :name-label="t('参数名')"
        scope="query"
        :field-notes="manualFieldNotes"
        :can-edit-notes="canEditNotes"
        @edit-note="openFieldNoteDialog"
      />
    </section>

    <!-- 请求头 -->
    <section v-if="headerFields.length > 0" class="doc-section">
      <div class="section-header">
        <span class="section-title">{{ t('请求头') }} (Headers)</span>
      </div>
      <SchemaFieldTable
        :fields="headerFields"
        :name-label="t('参数名')"
        scope="header"
        :field-notes="manualFieldNotes"
        :can-edit-notes="canEditNotes"
        @edit-note="openFieldNoteDialog"
      />
    </section>

    <!-- 请求体参数 -->
    <section v-if="doc.item.requestBody.mode !== 'none'" class="doc-section">
      <div class="section-header">
        <div class="section-title-group">
          <span class="section-title">{{ t('请求体参数') }}</span>
          <span class="section-badge mono">{{ doc.item.contentType || doc.item.requestBody.mode }}</span>
          <span v-if="doc.syncMeta?.requestBodyRequired" class="required-pill">{{ t('必填') }}</span>
        </div>
        <el-button
          v-if="doc.item.requestBody.mode === 'json' && doc.item.requestBody.rawJson && requestFields.length === 0"
          link
          size="small"
          @click="handleCopyText(doc.item.requestBody.rawJson)"
        >
          <Copy :size="13" class="mr-1" />
          {{ t('复制示例') }}
        </el-button>
      </div>

      <!-- JSON 请求体：上方全宽字段说明表 + 下方示例 JSON -->
      <div v-if="doc.item.requestBody.mode === 'json'" class="body-stack">
        <SchemaFieldTable
          v-if="requestFields.length > 0"
          :fields="requestFields"
          scope="request"
          :field-notes="manualFieldNotes"
          :can-edit-notes="canEditNotes"
          @edit-note="openFieldNoteDialog"
        />

        <div class="example-block">
          <div v-if="requestFields.length > 0" class="sub-block-head">
            <span class="sub-block-title">{{ t('示例 JSON') }}</span>
            <el-button
              v-if="doc.item.requestBody.rawJson"
              link
              size="small"
              @click="handleCopyText(doc.item.requestBody.rawJson)"
            >
              <Copy :size="13" class="mr-1" />
              {{ t('复制示例') }}
            </el-button>
          </div>
          <div class="code-panel">
            <SJsonEditor
              :model-value="doc.item.requestBody.rawJson || '{}'"
              read-only
              auto-height
              :min-height="160"
              :max-height="460"
              :config="{ fontSize: 13, language: 'json' }"
            />
          </div>
        </div>
      </div>

      <!-- FormData / Urlencoded -->
      <SchemaFieldTable
        v-else-if="doc.item.requestBody.mode === 'formdata' || doc.item.requestBody.mode === 'urlencoded'"
        :fields="formFields"
        :name-label="t('参数名')"
        scope="form"
        :field-notes="manualFieldNotes"
        :can-edit-notes="canEditNotes"
        @edit-note="openFieldNoteDialog"
      />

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
          <div class="response-block-body">
            <SchemaFieldTable
              v-if="getResponseFields(resp, idx).length > 0"
              :fields="getResponseFields(resp, idx)"
              scope="response"
              :status-code="resp.statusCode"
              :field-notes="manualFieldNotes"
              :can-edit-notes="canEditNotes"
              @edit-note="openFieldNoteDialog"
            />
            <div class="example-block">
              <div v-if="getResponseFields(resp, idx).length > 0" class="sub-block-head">
                <span class="sub-block-title">{{ t('返回示例') }}</span>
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
        </div>
      </div>
    </section>

    <!-- 管理员编辑字段补充备注弹窗 -->
    <el-dialog
      v-model="fieldNoteDialogVisible"
      :title="t('编辑字段补充备注')"
      width="480px"
      :close-on-click-modal="false"
      destroy-on-close
    >
      <div class="field-note-dialog-body">
        <div class="dialog-meta-item">
          <span class="dialog-meta-label">{{ t('字段路径') }}：</span>
          <span class="mono font-medium">{{ fieldNoteForm.fieldPath }}</span>
        </div>
        <div class="dialog-meta-item">
          <span class="dialog-meta-label">{{ t('扫描说明') }}：</span>
          <span class="text-muted">{{ fieldNoteForm.scannedDescription || '-' }}</span>
        </div>
        <el-input
          v-model="fieldNoteForm.note"
          type="textarea"
          :rows="4"
          maxlength="2000"
          show-word-limit
          :placeholder="t('请输入字段补充备注（留空保存即清空，自动同步不会覆盖）')"
          @keydown.ctrl.enter.prevent="saveFieldNote(fieldNoteForm.note)"
          @keydown.meta.enter.prevent="saveFieldNote(fieldNoteForm.note)"
        />
      </div>
      <template #footer>
        <div class="dialog-footer-row">
          <el-button
            v-if="fieldNoteForm.originalNote"
            link
            type="danger"
            :disabled="savingFieldNote"
            @click="saveFieldNote('')"
          >
            {{ t('清空') }}
          </el-button>
          <span v-else></span>
          <div class="dialog-footer-actions">
            <el-button :disabled="savingFieldNote" @click="fieldNoteDialogVisible = false">
              {{ t('取消') }}
            </el-button>
            <el-button type="primary" :loading="savingFieldNote" @click="saveFieldNote(fieldNoteForm.note)">
              {{ t('保存') }}
            </el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { BookOpen, Copy, Pencil, Plus, Server } from 'lucide-vue-next';
import { ElMessage } from 'element-plus';
import { request } from '@/api/api';
import { copyTextToClipboard } from '@/helper';
import { appSettingsCache } from '@/cache/settings/appSettingsCache';
import { useEnvironment } from '@/store/projectWorkbench/environmentStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import SchemaFieldTable, { type EditFieldNotePayload } from './SchemaFieldTable.vue';
import type {
  ApidocProperty,
  CommonResponse,
  DocManualFieldNoteScope,
  DocManualNote,
  DocSchemaField,
  HttpNode,
  HttpNodeResponseParams,
} from '@src/types';

const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'));

const props = defineProps<{
  doc: HttpNode;
  caseCount: number;
  canEdit: boolean;
  canEditNotes: boolean;
  creatingMock?: boolean;
}>();

const emit = defineEmits<{
  (e: 'goDebug'): void;
  (e: 'createCase'): void;
  (e: 'createMock'): void;
  (e: 'updateManualNote', note: DocManualNote): void;
}>();

const { t } = useI18n();
const environmentStore = useEnvironment();
const projectNavStore = useProjectNav();
const projectWorkbenchStore = useProjectWorkbench();

const effectiveBaseUrl = computed(() => {
  return environmentStore.activeEnvironment?.baseUrl?.trim() || props.doc.item.url.prefix || '';
});

// 判断扫描副标题是否为纯英文接口名/场景码（如 EBANK_ACCOUNT_BALANCE）
const isEnglishCodeDescription = computed(() => {
  const desc = (props.doc.info.description || '').trim();
  if (!desc || desc.includes('\n')) return false;
  return /^[A-Za-z0-9_./:-]+$/.test(desc);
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

const convertLegacyParamsToFields = (list?: ApidocProperty[]): DocSchemaField[] => {
  return (list || [])
    .filter(p => Boolean(p?.key?.trim()))
    .map(p => ({
      path: p.key.trim(),
      type: p.type || 'string',
      required: Boolean(p.required),
      description: p.description || '',
      example: p.value || '',
    }));
};

const pathFields = computed<DocSchemaField[]>(() => {
  const synced = props.doc.syncMeta?.pathFields;
  if (Array.isArray(synced) && synced.length > 0) return synced;
  return convertLegacyParamsToFields(props.doc.item.paths);
});

const queryFields = computed<DocSchemaField[]>(() => {
  const synced = props.doc.syncMeta?.queryFields;
  if (Array.isArray(synced) && synced.length > 0) return synced;
  return convertLegacyParamsToFields(props.doc.item.queryParams);
});

const headerFields = computed<DocSchemaField[]>(() => {
  const synced = props.doc.syncMeta?.headerFields;
  if (Array.isArray(synced) && synced.length > 0) return synced;
  return convertLegacyParamsToFields(props.doc.item.headers);
});

const requestFields = computed<DocSchemaField[]>(() => props.doc.syncMeta?.requestFields || []);

const formFields = computed<DocSchemaField[]>(() => {
  const synced = props.doc.syncMeta?.formFields;
  if (Array.isArray(synced) && synced.length > 0) return synced;
  const list = props.doc.item.requestBody.mode === 'formdata'
    ? props.doc.item.requestBody.formdata
    : props.doc.item.requestBody.urlencoded;
  return convertLegacyParamsToFields(list);
});

const getResponseFields = (resp: HttpNodeResponseParams, idx: number): DocSchemaField[] => {
  const groups = props.doc.syncMeta?.responseFields;
  if (!Array.isArray(groups) || groups.length === 0) return [];
  const byIdx = groups[idx];
  if (byIdx && byIdx.statusCode === resp.statusCode && Array.isArray(byIdx.fields)) {
    return byIdx.fields;
  }
  const matched = groups.find(g => g.statusCode === resp.statusCode && g.title === resp.title)
    || groups.find(g => g.statusCode === resp.statusCode);
  return Array.isArray(matched?.fields) ? matched.fields : [];
};

const manualDescription = computed(() => (props.doc.manualNote?.description || '').trim());
const manualFieldNotes = computed(() => props.doc.manualNote?.fieldNotes || []);

const manualNoteUpdatedMeta = computed(() => {
  const updatedBy = props.doc.manualNote?.updatedBy?.trim() || '';
  const rawTime = props.doc.manualNote?.updatedAt || '';
  let formattedTime = '';
  if (rawTime) {
    const d = new Date(rawTime);
    formattedTime = Number.isNaN(d.getTime()) ? String(rawTime) : d.toLocaleString();
  }
  const parts: string[] = [];
  if (updatedBy) parts.push(t('由 {user} 更新', { user: updatedBy }));
  if (formattedTime) parts.push(formattedTime);
  return parts.join(' · ');
});

const editingDescription = ref(false);
const descriptionDraft = ref('');
const savingDescription = ref(false);

const fieldNoteDialogVisible = ref(false);
const savingFieldNote = ref(false);
const fieldNoteForm = reactive<{
  scope: DocManualFieldNoteScope;
  statusCode: number;
  fieldPath: string;
  scannedDescription: string;
  originalNote: string;
  note: string;
}>({
  scope: 'request',
  statusCode: 0,
  fieldPath: '',
  scannedDescription: '',
  originalNote: '',
  note: '',
});

watch(() => props.doc._id, () => {
  editingDescription.value = false;
  descriptionDraft.value = '';
  fieldNoteDialogVisible.value = false;
});

const startEditDescription = () => {
  if (!props.canEditNotes) return;
  descriptionDraft.value = props.doc.manualNote?.description || '';
  editingDescription.value = true;
};

const cancelEditDescription = () => {
  editingDescription.value = false;
  descriptionDraft.value = '';
};

const saveManualDescription = async () => {
  const projectId = props.doc.projectId || projectWorkbenchStore.projectId || '';
  if (!props.canEditNotes || !projectId || !props.doc._id || savingDescription.value) return;
  savingDescription.value = true;
  try {
    const res = await request.put<CommonResponse<DocManualNote>, CommonResponse<DocManualNote>>(
      '/api/project/doc_manual_note/description',
      {
        projectId,
        docId: props.doc._id,
        description: descriptionDraft.value,
      }
    );
    if (res.data) {
      emit('updateManualNote', res.data);
    }
    editingDescription.value = false;
    ElMessage.success(t('保存成功'));
  } catch {
    // 拦截器已提示
  } finally {
    savingDescription.value = false;
  }
};

const openFieldNoteDialog = (payload: EditFieldNotePayload) => {
  if (!props.canEditNotes) return;
  fieldNoteForm.scope = payload.scope;
  fieldNoteForm.statusCode = payload.statusCode;
  fieldNoteForm.fieldPath = payload.fieldPath;
  fieldNoteForm.scannedDescription = payload.scannedDescription;
  fieldNoteForm.originalNote = payload.currentNote;
  fieldNoteForm.note = payload.currentNote;
  fieldNoteDialogVisible.value = true;
};

const saveFieldNote = async (nextNote: string) => {
  const projectId = props.doc.projectId || projectWorkbenchStore.projectId || '';
  if (!props.canEditNotes || !projectId || !props.doc._id || !fieldNoteForm.fieldPath || savingFieldNote.value) {
    return;
  }
  savingFieldNote.value = true;
  try {
    const res = await request.put<CommonResponse<DocManualNote>, CommonResponse<DocManualNote>>(
      '/api/project/doc_manual_note/field',
      {
        projectId,
        docId: props.doc._id,
        scope: fieldNoteForm.scope,
        statusCode: fieldNoteForm.statusCode,
        fieldPath: fieldNoteForm.fieldPath,
        note: nextNote,
      }
    );
    if (res.data) {
      emit('updateManualNote', res.data);
    }
    fieldNoteDialogVisible.value = false;
    ElMessage.success(t('保存成功'));
  } catch {
    // 拦截器已提示
  } finally {
    savingFieldNote.value = false;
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

.doc-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.doc-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--gray-900);
  line-height: 1.4;

  &.is-deprecated {
    text-decoration: line-through;
    color: var(--gray-500);
  }
}

.deprecated-pill {
  padding: 1px 6px;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 500;
  color: var(--el-color-warning-dark-2, #b88230);
  background: var(--el-color-warning-light-9, #fdf6ec);
  border: 1px solid var(--el-color-warning-light-5, #f3d19e);
}

.required-pill {
  padding: 0 6px;
  line-height: 18px;
  border-radius: 4px;
  font-size: 11px;
  color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
  border: 1px solid var(--el-color-danger-light-5);
}

.doc-desc {
  margin-top: 6px;
  font-size: 13px;
  color: var(--gray-600);
  line-height: 1.6;
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

.scanned-desc-tag {
  display: inline-block;
  padding: 0 6px;
  line-height: 18px;
  border-radius: 3px;
  font-size: 11px;
  color: var(--gray-600);
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
  flex-shrink: 0;
  margin-top: 2px;
}

.scanned-desc-text {
  white-space: pre-wrap;
  word-break: break-word;
}

.manual-desc-section {
  margin-top: 14px;
}

.manual-desc-card {
  padding: 10px 14px;
  border-radius: 6px;
  background: var(--el-color-primary-light-9, #f4f8ff);
  border: 1px solid var(--el-color-primary-light-7, #c6e2ff);
  border-left: 3px solid var(--el-color-primary, #409eff);

  &.is-editing {
    background: var(--white);
  }
}

.manual-desc-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}

.manual-desc-head-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.manual-desc-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-color-primary-dark-2, #1d4ed8);
}

.manual-desc-meta,
.manual-desc-hint {
  font-size: 11px;
  color: var(--gray-500);
}

.manual-desc-body {
  font-size: 13px;
  color: var(--gray-800);
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
}

.manual-desc-actions {
  margin-top: 8px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

.manual-desc-empty {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-note-dialog-body {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.dialog-meta-item {
  font-size: 12px;
  line-height: 1.5;
  display: flex;
  align-items: flex-start;
  gap: 4px;
}

.dialog-meta-label {
  color: var(--gray-500);
  white-space: nowrap;
  flex-shrink: 0;
}

.dialog-footer-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
}

.dialog-footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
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

.body-stack,
.response-block-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.example-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.sub-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.sub-block-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--gray-600);
}

.code-panel {
  border: 1px solid var(--gray-200);
  border-radius: 6px;
  overflow: hidden;
  background: var(--white);
}

.response-list {
  display: flex;
  flex-direction: column;
  gap: 18px;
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

<template>
  <div class="condition-config-section">
    <div class="section-header">
      <div class="section-title">
        <el-icon class="collapse-icon" @click="handleToggleCollapse">
          <ArrowRight v-if="isCollapsed" />
          <ArrowDown v-if="!isCollapsed" />
        </el-icon>
        <span>{{ t('触发条件配置') }}</span>
      </div>
      <el-icon class="delete-icon" @click="handleDelete">
        <Close />
      </el-icon>
    </div>
    
    <div v-if="!isCollapsed" class="section-content">
      <!-- 网页端（服务端 Mock）：安全声明式入参条件匹配表格 -->
      <div v-if="!isDesktopEnv" class="rules-editor">
        <div class="rules-toolbar">
          <span class="rules-label">{{ t('匹配逻辑') }}：</span>
          <el-radio-group v-model="matchTypeProxy" size="small">
            <el-radio-button value="all">{{ t('满足全部条件') }}</el-radio-button>
            <el-radio-button value="any">{{ t('满足任一条件') }}</el-radio-button>
          </el-radio-group>
          <el-button size="small" type="primary" plain @click="handleAddRule">
            {{ t('添加条件') }}
          </el-button>
        </div>

        <div v-if="conditionRules.length === 0" class="rules-empty">
          {{ t('尚未添加入参条件，可点击「添加条件」按请求体字段（如 bizBody.payeeAcctNo）、Query 或 Header 自动匹配该返回分支') }}
        </div>

        <div v-else class="rules-list">
          <div v-for="(rule, idx) in conditionRules" :key="idx" class="rule-row">
            <el-select v-model="rule.source" size="small" style="width: 105px">
              <el-option :label="t('请求体 Body')" value="body" />
              <el-option label="Query" value="query" />
              <el-option label="Header" value="header" />
              <el-option label="Path" value="path" />
            </el-select>
            <el-input
              v-model="rule.field"
              size="small"
              :placeholder="t('字段路径，如 bizBody.payeeAcctNo')"
              style="flex: 1.2"
            />
            <el-select v-model="rule.operator" size="small" style="width: 100px">
              <el-option :label="t('等于')" value="eq" />
              <el-option :label="t('不等于')" value="neq" />
              <el-option :label="t('包含')" value="contains" />
              <el-option :label="t('存在')" value="exists" />
              <el-option :label="t('大于')" value="gt" />
              <el-option :label="t('小于')" value="lt" />
              <el-option :label="t('正则')" value="regex" />
            </el-select>
            <el-input
              v-if="rule.operator !== 'exists'"
              v-model="rule.value"
              size="small"
              :placeholder="t('期望值，如 ERR_FROZEN')"
              style="flex: 1"
            />
            <el-button link type="danger" size="small" @click="handleRemoveRule(idx)">
              {{ t('删除') }}
            </el-button>
          </div>
        </div>
        <div class="rules-tip">
          {{ t('提示：除了按入参自动命中外，调用方也可通过请求头 x-mock-case 传入本响应标签名直接指定返回。') }}
        </div>
      </div>

      <!-- 桌面端：保留原有脚本条件编辑器 -->
      <div v-else class="form-row">
        <div class="form-item full-width">
          <div class="script-editor-wrapper">
            <CodeEditor
              v-model="response.conditions.scriptCode"
              :config="editorConfig"
              :min-height="200"
              :max-height="400"
              :auto-height="true"
              :show-format-button="true"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref, onMounted, defineAsyncComponent } from 'vue'
import { useI18n } from 'vue-i18n'
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import { Close, ArrowRight, ArrowDown } from '@element-plus/icons-vue'
import { reqCompletionSuggestions } from './completionSuggestions'
import { appStateCache } from '@/cache/appState/appStateCache'
import type { HttpMockConditionRule, HttpMockNode } from '@src/types/mockNode'
import type { EditorConfig } from '@/components/ui/cleanDesign/codeEditor/types'
import { isDesktop, message } from '@/helper'

const CodeEditor = defineAsyncComponent(() => import('@/components/ui/cleanDesign/codeEditor/CodeEditor.vue'))
type Props = {
  response: HttpMockNode['response'][0]
  responseIndex: number
  mockNodeId: string
}

type Emits = {
  (e: 'delete', index: number): void
}

const props = defineProps<Props>()
const emit = defineEmits<Emits>()
const { t } = useI18n()
const isDesktopEnv = isDesktop()
const isCollapsed = ref(false)

const ensureRulesArray = (): HttpMockConditionRule[] => {
  if (!Array.isArray(props.response.conditions.rules)) {
    props.response.conditions.rules = []
  }
  return props.response.conditions.rules
}

const conditionRules = computed(() => ensureRulesArray())

const matchTypeProxy = computed<'all' | 'any'>({
  get: () => (props.response.conditions.matchType === 'any' ? 'any' : 'all'),
  set: (val) => {
    props.response.conditions.matchType = val
  },
})

const handleAddRule = () => {
  const list = ensureRulesArray()
  list.push({
    source: 'body',
    field: '',
    operator: 'eq',
    value: '',
  })
}

const handleRemoveRule = (idx: number) => {
  const list = ensureRulesArray()
  list.splice(idx, 1)
}
// 编辑器配置
const editorConfig = computed<EditorConfig>(() => ({
  enableCompletion: true,
  triggerCharacters: ['.', '('],
  completionSuggestions: reqCompletionSuggestions,
  editorOptions: {
    fontSize: 14,
    lineNumbers: 'on',
    tabSize: 2
  }
}))
// 初始化折叠状态
onMounted(() => {
  isCollapsed.value = appStateCache.getHttpMockResponseCondtionCollapseState(props.mockNodeId, props.responseIndex)
})
// 切换折叠状态
const handleToggleCollapse = () => {
  isCollapsed.value = !isCollapsed.value
  appStateCache.setHttpMockResponseCondtionCollapseState(props.mockNodeId, props.responseIndex, isCollapsed.value)
}
// 删除触发条件配置
const handleDelete = () => {
  ClConfirm({
    content: t('确定删除此触发条件配置吗？'),
    title: t('提示'),
    confirmButtonText: t('确定/MockResponseConditionDelete'),
    cancelButtonText: t('取消'),
    type: 'warning',
  }).then(() => {
    emit('delete', props.responseIndex)
    message.success(t('删除成功'))
  }).catch(() => {
    // 取消删除
  })
}
</script>

<style scoped>
.condition-config-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex-shrink: 0;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.section-title {
  font-size: var(--font-size-sm);
  color: var(--gray-700);
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 6px;
}

.rules-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.rules-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.rules-label {
  font-size: 12px;
  color: var(--gray-600);
}

.rules-empty {
  padding: 12px;
  border: 1px dashed var(--gray-300);
  border-radius: 6px;
  font-size: 12px;
  color: var(--gray-500);
  background: var(--gray-50, #fafafa);
}

.rules-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rule-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rules-tip {
  font-size: 12px;
  color: var(--gray-500);
}

.collapse-icon {
  cursor: pointer;
  color: var(--gray-500);
  transition: all 0.3s;
  font-size: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.collapse-icon:hover {
  color: var(--gray-700);
}

.delete-icon {
  cursor: pointer;
  color: var(--gray-400);
  transition: color 0.3s;
  font-size: 16px;
}

.delete-icon:hover {
  color: var(--danger);
}

.section-content {
  margin-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex-shrink: 0;
}

/* 表单行 */
.form-row {
  display: flex;
  gap: 24px;
  align-items: flex-start;
  flex-shrink: 0;
}

/* 表单项 */
.form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.flex-item {
  flex: 0 0 auto;
}

.full-width {
  flex: 1;
}

.form-label {
  font-size: var(--font-size-sm);
  color: var(--gray-700);
  font-weight: 500;
}

.script-hint {
  font-size: var(--font-size-xs);
  color: var(--gray-600);
  line-height: 1.6;
  padding: 12px;
  background: var(--gray-50);
  border-radius: var(--border-radius-sm);
  border: 1px solid var(--gray-200);
}
.hint-title {
  font-weight: 600;
  margin-bottom: 6px;
  color: var(--gray-700);
}
.hint-content {
  margin-bottom: 8px;
  line-height: 1.8;
}
.hint-content code {
  background: var(--gray-100);
  padding: 2px 6px;
  border-radius: 3px;
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: var(--font-size-xs);
  color: var(--primary);
}
.hint-note {
  font-style: italic;
  color: var(--warning);
  margin-top: 6px;
}
.script-editor-wrapper {
  width: 100%;
  max-width: 100%;
  overflow: hidden;
}
</style>

<template>
  <div class="md-split-editor">
    <div class="md-split-editor__toolbar">
      <div class="toolbar-actions">
        <button type="button" class="tool-btn" :title="t('一级标题')" @click="insertLinePrefix('# ')">H1</button>
        <button type="button" class="tool-btn" :title="t('二级标题')" @click="insertLinePrefix('## ')">H2</button>
        <button type="button" class="tool-btn" :title="t('三级标题')" @click="insertLinePrefix('### ')">H3</button>
        <span class="toolbar-divider"></span>
        <button type="button" class="tool-btn" :title="t('加粗')" @click="wrapSelection('**', '**', t('加粗文字'))">
          <Bold :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('斜体')" @click="wrapSelection('*', '*', t('斜体文字'))">
          <Italic :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('行内代码')" @click="wrapSelection('`', '`', 'code')">
          <Code :size="14" />
        </button>
        <span class="toolbar-divider"></span>
        <button type="button" class="tool-btn" :title="t('无序列表')" @click="insertLinePrefix('- ')">
          <List :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('有序列表')" @click="insertLinePrefix('1. ')">
          <ListOrdered :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('引用')" @click="insertLinePrefix('> ')">
          <Quote :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('代码块')" @click="insertCodeBlock">
          <FileCode :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('插入链接')" @click="insertLink">
          <Link2 :size="14" />
        </button>
        <button type="button" class="tool-btn" :title="t('插入表格')" @click="insertTable">
          <Table2 :size="14" />
        </button>
        <button
          v-if="enableInteractiveTable"
          type="button"
          class="tool-btn tool-btn--accent"
          :title="t('插入可回填协作表格')"
          @click="emit('insert-interactive-table')"
        >
          <ClipboardCheck :size="14" />
          <span class="btn-label">{{ t('可回填表格') }}</span>
        </button>
      </div>
      <div class="view-mode-switch">
        <button
          type="button"
          class="mode-btn"
          :class="{ active: viewMode === 'split' }"
          @click="viewMode = 'split'"
        >
          {{ t('分栏') }}
        </button>
        <button
          type="button"
          class="mode-btn"
          :class="{ active: viewMode === 'edit' }"
          @click="viewMode = 'edit'"
        >
          {{ t('编辑') }}
        </button>
        <button
          type="button"
          class="mode-btn"
          :class="{ active: viewMode === 'preview' }"
          @click="viewMode = 'preview'"
        >
          {{ t('预览') }}
        </button>
      </div>
    </div>

    <div class="md-split-editor__body" :class="`mode-${viewMode}`" :style="{ height: `${height}px` }">
      <div v-if="viewMode !== 'preview'" class="editor-pane">
        <textarea
          ref="textareaRef"
          :value="modelValue"
          class="md-textarea"
          :placeholder="placeholder || t('支持 Markdown 格式编写完整公告内容...')"
          @input="handleInput"
          @keydown.tab.prevent="handleTab"
        ></textarea>
      </div>
      <div v-if="viewMode !== 'edit'" class="preview-pane">
        <MarkdownPreview :source="modelValue" :empty-text="t('暂无预览内容')" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { Bold, ClipboardCheck, Code, FileCode, Italic, Link2, List, ListOrdered, Quote, Table2 } from 'lucide-vue-next';
import MarkdownPreview from './MarkdownPreview.vue';

const props = withDefaults(defineProps<{
  modelValue: string;
  placeholder?: string;
  height?: number;
  enableInteractiveTable?: boolean;
}>(), {
  modelValue: '',
  placeholder: '',
  height: 380,
  enableInteractiveTable: false,
});

const emit = defineEmits<{
  'update:modelValue': [value: string];
  'insert-interactive-table': [];
}>();

const { t } = useI18n();
const textareaRef = ref<HTMLTextAreaElement | null>(null);
const viewMode = ref<'split' | 'edit' | 'preview'>('split');

const updateValueWithSelection = async (nextValue: string, start: number, end: number) => {
  emit('update:modelValue', nextValue);
  await nextTick();
  const el = textareaRef.value;
  if (el) {
    el.focus();
    el.setSelectionRange(start, end);
  }
};

const handleInput = (event: Event) => {
  const target = event.target as HTMLTextAreaElement;
  emit('update:modelValue', target.value);
};

const handleTab = () => {
  const el = textareaRef.value;
  if (!el) return;
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const val = props.modelValue;
  const next = `${val.slice(0, start)}  ${val.slice(end)}`;
  void updateValueWithSelection(next, start + 2, start + 2);
};

const wrapSelection = (prefix: string, suffix: string, fallback: string) => {
  if (viewMode.value === 'preview') viewMode.value = 'split';
  const el = textareaRef.value;
  const val = props.modelValue;
  if (!el) {
    const addition = `${prefix}${fallback}${suffix}`;
    emit('update:modelValue', `${val}${addition}`);
    return;
  }
  const start = el.selectionStart;
  const end = el.selectionEnd;
  const selected = val.slice(start, end) || fallback;
  const next = `${val.slice(0, start)}${prefix}${selected}${suffix}${val.slice(end)}`;
  void updateValueWithSelection(next, start + prefix.length, start + prefix.length + selected.length);
};

const insertLinePrefix = (prefix: string) => {
  if (viewMode.value === 'preview') viewMode.value = 'split';
  const el = textareaRef.value;
  const val = props.modelValue;
  if (!el) {
    emit('update:modelValue', `${val}${val && !val.endsWith('\n') ? '\n' : ''}${prefix}`);
    return;
  }
  const start = el.selectionStart;
  const lineStart = val.lastIndexOf('\n', start - 1) + 1;
  const next = `${val.slice(0, lineStart)}${prefix}${val.slice(lineStart)}`;
  void updateValueWithSelection(next, start + prefix.length, start + prefix.length);
};

const insertBlock = (snippet: string) => {
  if (viewMode.value === 'preview') viewMode.value = 'split';
  const el = textareaRef.value;
  const val = props.modelValue;
  const start = el ? el.selectionStart : val.length;
  const end = el ? el.selectionEnd : val.length;
  const needLeadingNewline = start > 0 && val[start - 1] !== '\n';
  const prefix = needLeadingNewline ? '\n\n' : '';
  const inserted = `${prefix}${snippet}\n`;
  const next = `${val.slice(0, start)}${inserted}${val.slice(end)}`;
  const cursor = start + inserted.length;
  void updateValueWithSelection(next, cursor, cursor);
};

const insertCodeBlock = () => {
  insertBlock('```text\n\n```');
};

const insertLink = () => {
  wrapSelection('[', '](https://example.com)', t('链接文字'));
};

const insertTable = () => {
  insertBlock(`| ${t('列1')} | ${t('列2')} |\n| --- | --- |\n| ${t('内容1')} | ${t('内容2')} |`);
};

defineExpose({
  insertBlock,
});
</script>

<style lang="scss" scoped>
.md-split-editor {
  width: 100%;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
  background: var(--bg-primary);

  &__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-light);
    flex-wrap: wrap;

    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-wrap: wrap;
    }

    .toolbar-divider {
      width: 1px;
      height: 16px;
      background: var(--el-border-color);
      margin: 0 4px;
    }

    .tool-btn {
      height: 26px;
      min-width: 26px;
      padding: 0 6px;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--text-primary);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background-color 0.15s;

      &:hover {
        background: var(--el-fill-color-darker);
      }

      &--accent {
        gap: 4px;
        padding: 0 8px;
        color: var(--el-color-primary);
        background: var(--el-color-primary-light-9);

        &:hover {
          background: var(--el-color-primary-light-8);
        }

        .btn-label {
          font-size: 12px;
          font-weight: 500;
        }
      }
    }

    .view-mode-switch {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--el-border-color);
      border-radius: 4px;
      overflow: hidden;

      .mode-btn {
        height: 24px;
        padding: 0 10px;
        border: none;
        background: var(--bg-primary);
        color: var(--text-secondary);
        font-size: 12px;
        cursor: pointer;
        transition: all 0.15s;

        &.active {
          background: var(--el-color-primary);
          color: #fff;
        }
      }
    }
  }

  &__body {
    display: flex;
    width: 100%;
    min-height: 240px;

    .editor-pane {
      flex: 1;
      min-width: 0;
      height: 100%;
      display: flex;

      .md-textarea {
        width: 100%;
        height: 100%;
        padding: 12px 14px;
        border: none;
        outline: none;
        resize: none;
        background: var(--bg-primary);
        color: var(--text-primary);
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 13px;
        line-height: 1.65;
        box-sizing: border-box;
      }
    }

    .preview-pane {
      flex: 1;
      min-width: 0;
      height: 100%;
      padding: 12px 16px;
      overflow-y: auto;
      box-sizing: border-box;
      background: var(--bg-primary);
    }

    &.mode-split {
      .editor-pane {
        border-right: 1px solid var(--el-border-color-lighter);
      }
    }
  }
}
</style>

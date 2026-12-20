<template>
  <div ref="containerRef" class="announcement-markdown">
    <VueMarkdownRender
      v-if="source"
      class="markdown-body"
      :source="source"
      :options="markdownOptions"
      :plugins="[secureAIMarkdown]"
    />
    <div v-else class="markdown-empty">{{ emptyText }}</div>
  </div>
</template>

<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import VueMarkdownRender from 'vue-markdown-render';
import { secureAIMarkdown } from '@/helper/aiMarkdown';

const props = withDefaults(defineProps<{
  source: string;
  emptyText?: string;
}>(), {
  source: '',
  emptyText: '',
});

const containerRef = ref<HTMLElement | null>(null);
const markdownOptions = { html: false, breaks: true, linkify: true };

// 再次校验渲染后的链接协议，防止绕过
const sanitizeRenderedLinks = async () => {
  await nextTick();
  const links = containerRef.value?.querySelectorAll<HTMLAnchorElement>('.markdown-body a') ?? [];
  for (const link of links) {
    const href = link.getAttribute('href') ?? '';
    let safe = false;
    try {
      safe = ['http:', 'https:', 'mailto:'].includes(new URL(href, window.location.href).protocol);
    } catch {
      safe = false;
    }
    if (!safe) {
      link.removeAttribute('href');
    } else {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    }
  }
};

watch(() => props.source, () => {
  void sanitizeRenderedLinks();
}, { immediate: true });
</script>

<style lang="scss" scoped>
.announcement-markdown {
  width: 100%;
  color: var(--text-primary);
  font-size: 14px;
  line-height: 1.75;
  overflow-wrap: anywhere;

  .markdown-empty {
    color: var(--text-tertiary);
    font-size: 13px;
    padding: 16px 0;
    text-align: center;
  }

  .markdown-body {
    :deep(> :first-child) {
      margin-top: 0;
    }
    :deep(> :last-child) {
      margin-bottom: 0;
    }
    :deep(h1),
    :deep(h2),
    :deep(h3),
    :deep(h4) {
      margin: 18px 0 10px;
      font-weight: 600;
      line-height: 1.4;
      color: var(--text-primary);
    }
    :deep(h1) {
      font-size: 20px;
      padding-bottom: 6px;
      border-bottom: 1px solid var(--border-base, var(--el-border-color-lighter));
    }
    :deep(h2) {
      font-size: 17px;
      padding-bottom: 4px;
      border-bottom: 1px solid var(--border-base, var(--el-border-color-lighter));
    }
    :deep(h3) {
      font-size: 15px;
    }
    :deep(p) {
      margin: 10px 0;
    }
    :deep(ul),
    :deep(ol) {
      margin: 10px 0;
      padding-left: 22px;
    }
    :deep(li) {
      margin: 4px 0;
    }
    :deep(blockquote) {
      margin: 12px 0;
      padding: 8px 14px;
      border-left: 3px solid var(--el-color-primary);
      background: var(--el-fill-color-light);
      color: var(--text-secondary);
      border-radius: 0 4px 4px 0;
    }
    :deep(code) {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.9em;
      padding: 2px 5px;
      border-radius: 4px;
      background: var(--el-fill-color);
    }
    :deep(pre) {
      margin: 12px 0;
      padding: 12px 14px;
      overflow-x: auto;
      border-radius: 6px;
      border: 1px solid var(--el-border-color-lighter);
      background: var(--el-fill-color-light);
      code {
        padding: 0;
        background: transparent;
      }
    }
    :deep(table) {
      width: 100%;
      margin: 12px 0;
      border-collapse: collapse;
      display: block;
      overflow-x: auto;
    }
    :deep(th),
    :deep(td) {
      padding: 6px 10px;
      border: 1px solid var(--el-border-color);
      text-align: left;
    }
    :deep(th) {
      background: var(--el-fill-color-light);
      font-weight: 600;
    }
    :deep(hr) {
      margin: 16px 0;
      border: 0;
      border-top: 1px solid var(--el-border-color-lighter);
    }
    :deep(a) {
      color: var(--el-color-primary);
      text-decoration: none;
      &:hover {
        text-decoration: underline;
      }
    }
    :deep(a:not([href])) {
      color: var(--text-tertiary);
      text-decoration: line-through;
      cursor: not-allowed;
    }
    :deep(img) {
      max-width: 100%;
      border-radius: 6px;
      margin: 8px 0;
    }
  }
}
</style>

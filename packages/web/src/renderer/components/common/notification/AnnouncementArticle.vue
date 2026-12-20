<template>
  <div class="announcement-article">
    <div class="article-header">
      <div class="article-title-row">
        <el-tag :type="levelTagType" size="small" effect="light" class="level-tag">
          {{ levelLabel }}
        </el-tag>
        <el-tag v-if="announcement.forcePopup" type="danger" size="small" effect="plain">
          {{ t('强制确认') }}
        </el-tag>
        <h2 class="article-title">{{ announcement.title }}</h2>
      </div>
      <div class="article-meta">
        <span v-if="publisherName" class="meta-item">
          <User :size="13" />
          <span>{{ publisherName }}</span>
        </span>
        <span v-if="formattedTime" class="meta-item">
          <Clock :size="13" />
          <span>{{ formattedTime }}</span>
        </span>
        <span class="meta-item">
          <Users :size="13" />
          <span v-if="announcement.targetType === 'all'">{{ t('全员公告') }}</span>
          <span v-else>{{ groupNamesText }}</span>
        </span>
      </div>
    </div>

    <div v-if="announcement.summary" class="article-summary">
      <span class="summary-label">{{ t('摘要') }}</span>
      <p class="summary-text">{{ announcement.summary }}</p>
    </div>

    <div class="article-content">
      <MarkdownPreview :source="announcement.contentMd || ''" :empty-text="t('暂无公告正文')" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { Clock, User, Users } from 'lucide-vue-next';
import MarkdownPreview from '@/components/common/markdown/MarkdownPreview.vue';
import type {
  AnnouncementGroupSnapshot,
  AnnouncementLevel,
  AnnouncementOperator,
  AnnouncementTargetType,
} from '@src/types/announcement/announcement';

export interface AnnouncementArticleData {
  title: string;
  summary?: string;
  contentMd?: string;
  level: AnnouncementLevel;
  targetType: AnnouncementTargetType;
  targetGroupSnapshots?: AnnouncementGroupSnapshot[];
  forcePopup?: boolean;
  publishedAt?: string | null;
  publisher?: AnnouncementOperator;
}

const props = defineProps<{
  announcement: AnnouncementArticleData;
}>();

const { t } = useI18n();

const levelTagType = computed(() => {
  if (props.announcement.level === 'urgent') return 'danger';
  if (props.announcement.level === 'important') return 'warning';
  return 'primary';
});

const levelLabel = computed(() => {
  if (props.announcement.level === 'urgent') return t('紧急公告');
  if (props.announcement.level === 'important') return t('重要提醒');
  return t('系统公告');
});

const publisherName = computed(() => {
  return props.announcement.publisher?.userName || '';
});

const formattedTime = computed(() => {
  if (!props.announcement.publishedAt) return '';
  return dayjs(props.announcement.publishedAt).format('YYYY-MM-DD HH:mm');
});

const groupNamesText = computed(() => {
  const names = (props.announcement.targetGroupSnapshots || [])
    .map(item => item.groupName)
    .filter(Boolean);
  return names.length > 0 ? names.join('、') : t('指定团队');
});
</script>

<style lang="scss" scoped>
.announcement-article {
  display: flex;
  flex-direction: column;
  gap: 16px;

  .article-header {
    padding-bottom: 14px;
    border-bottom: 1px solid var(--el-border-color-lighter);
  }

  .article-title-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 10px;
  }

  .article-title {
    margin: 0;
    font-size: 19px;
    font-weight: 600;
    line-height: 1.4;
    color: var(--text-primary);
    word-break: break-word;
  }

  .article-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 16px;
    font-size: 12px;
    color: var(--text-secondary);

    .meta-item {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  }

  .article-summary {
    padding: 10px 14px;
    border-radius: 6px;
    background: var(--el-fill-color-light);
    border-left: 3px solid var(--el-color-primary-light-3);

    .summary-label {
      display: inline-block;
      font-size: 12px;
      font-weight: 600;
      color: var(--text-secondary);
      margin-bottom: 4px;
    }

    .summary-text {
      margin: 0;
      font-size: 13px;
      line-height: 1.6;
      color: var(--text-primary);
      word-break: break-word;
    }
  }

  .article-content {
    padding: 4px 2px;
  }
}
</style>

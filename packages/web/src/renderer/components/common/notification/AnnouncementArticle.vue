<template>
  <div class="announcement-article">
    <div class="article-header">
      <div class="article-title-row">
        <el-tag :type="levelTagType" size="small" effect="light" class="level-tag">
          {{ levelLabel }}
        </el-tag>
        <el-tag v-if="effectiveConfirmMode === 'required'" type="danger" size="small" effect="plain">
          {{ t('强制确认') }}
        </el-tag>
        <el-tag v-else-if="effectiveConfirmMode === 'optional'" type="warning" size="small" effect="plain">
          {{ t('支持确认') }}
        </el-tag>
        <el-tag v-if="interactiveTables.length > 0" type="primary" size="small" effect="plain">
          {{ t('{count} 张可回填表格', { count: interactiveTables.length }) }}
        </el-tag>
        <el-tag v-if="announcement.isCollectionLocked" type="info" size="small" effect="plain">
          {{ t('已结束收集') }}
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
          <el-tooltip
            v-else-if="announcement.targetType === 'users'"
            :content="targetUserNamesFullText"
            placement="top"
          >
            <span>{{ targetUserNamesShortText }}</span>
          </el-tooltip>
          <span v-else>{{ groupNamesText }}</span>
        </span>
        <span v-if="announcement.replyTargetType === 'users' && replyTargetUserSnapshots.length > 0" class="meta-item">
          <el-tooltip :content="replyTargetNamesFullText" placement="top">
            <el-tag size="small" type="warning" effect="plain">
              {{ t('指定 {count} 人答复：{names}', { count: replyTargetUserSnapshots.length, names: replyTargetNamesShortText }) }}
            </el-tag>
          </el-tooltip>
        </span>
        <span v-if="formattedDeadline" class="meta-item meta-deadline">
          <CalendarClock :size="13" />
          <span>{{ t('截止：{time}', { time: formattedDeadline }) }}</span>
        </span>
      </div>
    </div>

    <div v-if="announcement.summary" class="article-summary">
      <span class="summary-label">{{ t('摘要') }}</span>
      <p class="summary-text">{{ announcement.summary }}</p>
    </div>

    <div class="article-content">
      <template v-for="(segment, sIdx) in contentSegments" :key="segment.key || sIdx">
        <MarkdownPreview
          v-if="segment.type === 'markdown'"
          :source="segment.content"
          :empty-text="sIdx === 0 && interactiveTables.length === 0 ? t('暂无公告正文') : ''"
        />
        <AnnouncementInteractiveTable
          v-else
          :announcement-id="announcement._id"
          :table="segment.table"
          :responses="tableResponses"
          :can-submit="canSubmit"
          :allow-edit-after-submit="allowEditAfterSubmit"
          :preview-mode="previewMode"
          :refreshing="refreshingResponses"
          @responded="emit('table-responded')"
          @refresh="emit('refresh-responses')"
        />
      </template>
    </div>

    <div v-if="attachments.length > 0" class="article-attachments">
      <div class="attachments-header">
        <Paperclip :size="14" class="attachments-icon" />
        <span class="attachments-title">{{ t('公告附件') }}</span>
        <span class="attachments-count">({{ attachments.length }})</span>
      </div>
      <div class="attachments-list">
        <div
          v-for="file in attachments"
          :key="file.fileId"
          class="attachment-row"
        >
          <div class="attachment-info">
            <component :is="getFileIcon(file.fileName)" :size="16" class="file-icon" />
            <span class="file-name" :title="file.fileName">{{ file.fileName }}</span>
            <span class="file-size">{{ formatAttachmentFileSize(file.size) }}</span>
          </div>
          <el-button
            link
            type="primary"
            size="small"
            :loading="downloadingFileIds.includes(file.fileId)"
            @click="handleDownload(file)"
          >
            <Download :size="13" class="mr-1" />
            <span>{{ t('下载') }}</span>
          </el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import {
  CalendarClock,
  Clock,
  Download,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  Paperclip,
  User,
  Users,
} from 'lucide-vue-next';
import MarkdownPreview from '@/components/common/markdown/MarkdownPreview.vue';
import AnnouncementInteractiveTable from './AnnouncementInteractiveTable.vue';
import {
  downloadAnnouncementAttachment,
  formatAttachmentFileSize,
} from '@/api/announcement';
import type {
  AnnouncementAttachmentItem,
  AnnouncementConfirmMode,
  AnnouncementGroupSnapshot,
  AnnouncementInteractiveTable as AnnouncementInteractiveTableType,
  AnnouncementLevel,
  AnnouncementOperator,
  AnnouncementReplyMode,
  AnnouncementReplyTargetType,
  AnnouncementResponseVisibility,
  AnnouncementTargetType,
  TableRowResponseItem,
} from '@src/types/announcement/announcement';

export interface AnnouncementArticleData {
  _id?: string;
  title: string;
  summary?: string;
  contentMd?: string;
  attachments?: AnnouncementAttachmentItem[];
  level: AnnouncementLevel;
  targetType: AnnouncementTargetType;
  targetGroupSnapshots?: AnnouncementGroupSnapshot[];
  targetUserSnapshots?: AnnouncementOperator[];
  forcePopup?: boolean;
  confirmMode?: AnnouncementConfirmMode;
  replyMode?: AnnouncementReplyMode;
  replyTargetType?: AnnouncementReplyTargetType;
  replyTargetUserSnapshots?: AnnouncementOperator[];
  responseVisibility?: AnnouncementResponseVisibility;
  deadlineAt?: string | null;
  allowEditAfterSubmit?: boolean;
  isCollectionLocked?: boolean;
  interactiveTables?: AnnouncementInteractiveTableType[];
  publishedAt?: string | null;
  publisher?: AnnouncementOperator;
}

type ArticleContentSegment =
  | { type: 'markdown'; key: string; content: string }
  | { type: 'table'; key: string; table: AnnouncementInteractiveTableType };

const props = withDefaults(defineProps<{
  announcement: AnnouncementArticleData;
  tableResponses?: TableRowResponseItem[];
  canSubmit?: boolean;
  allowEditAfterSubmit?: boolean;
  previewMode?: boolean;
  refreshingResponses?: boolean;
  downloadScope?: 'user' | 'admin' | 'team';
  scopedGroupId?: string;
}>(), {
  tableResponses: () => [],
  canSubmit: false,
  allowEditAfterSubmit: true,
  previewMode: false,
  refreshingResponses: false,
  downloadScope: 'user',
  scopedGroupId: '',
});

const emit = defineEmits<{
  'table-responded': [];
  'refresh-responses': [];
}>();

const { t } = useI18n();
const downloadingFileIds = ref<string[]>([]);

const attachments = computed(() => props.announcement.attachments || []);
const interactiveTables = computed(() => props.announcement.interactiveTables || []);

const effectiveConfirmMode = computed<AnnouncementConfirmMode>(() => {
  if (props.announcement.confirmMode) return props.announcement.confirmMode;
  return props.announcement.forcePopup ? 'required' : 'none';
});

const contentSegments = computed<ArticleContentSegment[]>(() => {
  const source = props.announcement.contentMd || '';
  const tables = interactiveTables.value;
  if (tables.length === 0) {
    return [{ type: 'markdown', key: 'md-only', content: source }];
  }

  const tableMap = new Map(tables.map(item => [item.tableId, item]));
  const usedTableIds = new Set<string>();
  const segments: ArticleContentSegment[] = [];
  const tokenRegex = /:::table\[([a-zA-Z0-9_-]+)\]:::/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(source);

  while (match !== null) {
    const chunk = source.slice(lastIndex, match.index);
    if (chunk.trim()) {
      segments.push({
        type: 'markdown',
        key: `md-${lastIndex}`,
        content: chunk,
      });
    }
    const tableId = match[1];
    const tableObj = tableMap.get(tableId);
    if (tableObj && !usedTableIds.has(tableId)) {
      usedTableIds.add(tableId);
      segments.push({
        type: 'table',
        key: `tbl-${tableId}`,
        table: tableObj,
      });
    }
    lastIndex = match.index + match[0].length;
    match = tokenRegex.exec(source);
  }

  const tail = source.slice(lastIndex);
  if (tail.trim()) {
    segments.push({
      type: 'markdown',
      key: `md-tail-${lastIndex}`,
      content: tail,
    });
  }

  // 未通过占位符嵌入正文的表格默认展示在正文末尾
  for (const tbl of tables) {
    if (!usedTableIds.has(tbl.tableId)) {
      segments.push({
        type: 'table',
        key: `tbl-tail-${tbl.tableId}`,
        table: tbl,
      });
    }
  }

  return segments;
});

const getFileIcon = (fileName: string) => {
  const lower = fileName.toLowerCase();
  if (/\.(png|jpe?g|gif|webp|bmp|ico)$/.test(lower)) return FileImage;
  if (/\.(xlsx?|csv|ods|et)$/.test(lower)) return FileSpreadsheet;
  if (/\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/.test(lower)) return FileArchive;
  return FileText;
};

const handleDownload = async (file: AnnouncementAttachmentItem) => {
  if (downloadingFileIds.value.includes(file.fileId)) return;
  downloadingFileIds.value = [...downloadingFileIds.value, file.fileId];
  try {
    await downloadAnnouncementAttachment({
      scope: props.downloadScope,
      fileId: file.fileId,
      fileName: file.fileName,
      announcementId: props.announcement._id,
      groupId: props.scopedGroupId || undefined,
    });
  } catch {
    // 交由全局拦截器提示
  } finally {
    downloadingFileIds.value = downloadingFileIds.value.filter(id => id !== file.fileId);
  }
};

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

const formattedDeadline = computed(() => {
  if (!props.announcement.deadlineAt) return '';
  return dayjs(props.announcement.deadlineAt).format('YYYY-MM-DD HH:mm');
});

const groupNamesText = computed(() => {
  const names = (props.announcement.targetGroupSnapshots || [])
    .map(item => item.groupName)
    .filter(Boolean);
  return names.length > 0 ? names.join('、') : t('指定团队');
});

const targetUserSnapshots = computed(() => props.announcement.targetUserSnapshots || []);
const targetUserNamesFullText = computed(() => {
  const names = targetUserSnapshots.value.map(u => u.userName).filter(Boolean);
  return names.length > 0 ? names.join('、') : t('指定成员');
});
const targetUserNamesShortText = computed(() => {
  const names = targetUserSnapshots.value.map(u => u.userName).filter(Boolean);
  if (names.length === 0) return t('指定成员');
  if (names.length <= 3) return t('指定成员：{names}', { names: names.join('、') });
  return t('指定成员：{names} 等 {count} 人', {
    names: names.slice(0, 3).join('、'),
    count: names.length,
  });
});

const replyTargetUserSnapshots = computed(() => props.announcement.replyTargetUserSnapshots || []);
const replyTargetNamesFullText = computed(() => {
  return replyTargetUserSnapshots.value.map(u => u.userName).filter(Boolean).join('、');
});
const replyTargetNamesShortText = computed(() => {
  const names = replyTargetUserSnapshots.value.map(u => u.userName).filter(Boolean);
  if (names.length <= 3) return names.join('、');
  return `${names.slice(0, 3).join('、')} +${names.length - 3}`;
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

    .meta-deadline {
      color: var(--el-color-warning-dark-2, var(--el-color-warning));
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

  .article-attachments {
    margin-top: 4px;
    padding: 12px 14px;
    border-radius: 8px;
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-lighter);
    display: flex;
    flex-direction: column;
    gap: 10px;

    .attachments-header {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 13px;
      font-weight: 600;
      color: var(--text-primary);

      .attachments-icon {
        color: var(--el-color-primary);
      }

      .attachments-count {
        font-weight: 400;
        color: var(--text-secondary);
      }
    }

    .attachments-list {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .attachment-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 8px 10px;
      border-radius: 6px;
      background: var(--bg-primary);
      border: 1px solid var(--el-border-color-extra-light);
      transition: border-color 0.15s;

      &:hover {
        border-color: var(--el-color-primary-light-5);
      }

      .attachment-info {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
        flex: 1;

        .file-icon {
          color: var(--el-color-primary);
          flex-shrink: 0;
        }

        .file-name {
          font-size: 13px;
          color: var(--text-primary);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .file-size {
          font-size: 12px;
          color: var(--text-tertiary);
          flex-shrink: 0;
        }
      }
    }
  }
}
</style>

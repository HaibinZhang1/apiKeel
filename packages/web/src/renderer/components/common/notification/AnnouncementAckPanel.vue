<template>
  <div v-if="shouldRender" class="announcement-ack-panel">
    <!-- 公告级确认与答复操作区 -->
    <div v-if="showActionSection" class="ack-action-card">
      <div class="ack-card-header">
        <div class="header-left">
          <MessageSquare :size="15" class="header-icon" />
          <span class="header-title">
            {{ isRequiredConfirm ? t('公告确认与答复（必选）') : t('公告确认与答复') }}
          </span>
          <el-tag v-if="hasTables" size="small" effect="plain" type="primary">
            {{ t('我已核对表格 {count} 条', { count: myTableRespondedCount }) }}
          </el-tag>
          <el-tag v-if="detail.isCollectionLocked" size="small" type="info" effect="plain">
            {{ t('已结束收集') }}
          </el-tag>
          <el-tag v-else-if="isExpired" size="small" type="warning" effect="plain">
            {{ t('已过截止时间') }}
          </el-tag>
        </div>
        <span v-if="detail.deadlineAt" class="deadline-hint">
          {{ t('截止时间：{time}', { time: formatTime(detail.deadlineAt) }) }}
        </span>
      </div>

      <!-- 非答复指定人（抄送/仅阅览）只读提示 -->
      <div v-if="!isReplyTarget" class="readonly-ended-tip">
        {{
          replyTargetSummaryText
            ? t('本公告已指定 {names} 进行确认与答复，你当前为仅阅览人员', { names: replyTargetSummaryText })
            : t('本公告仅指定特定成员进行确认与答复，你当前为仅阅览人员')
        }}
      </div>

      <!-- 已确认状态展示 -->
      <div v-else-if="isConfirmed && !isEditingAck" class="confirmed-summary-box" :class="`status-${detail.confirmStatus || 'confirmed'}`">
        <div class="confirmed-left">
          <el-tag
            size="small"
            :type="detail.confirmStatus === 'issue' ? 'danger' : detail.confirmStatus === 'not_applicable' ? 'info' : 'success'"
            effect="light"
          >
            {{ getConfirmStatusLabel(detail.confirmStatus) }}
          </el-tag>
          <span class="confirmed-time">
            {{ t('确认时间：{time}', { time: formatTime(detail.confirmedAt || detail.popupConfirmedAt) }) }}
          </span>
          <span v-if="detail.myReplyText" class="confirmed-reply">
            “{{ detail.myReplyText }}”
          </span>
        </div>
        <el-button
          v-if="canSubmit && allowEditAfterSubmit"
          link
          type="primary"
          size="small"
          @click="startEditAck"
        >
          {{ t('修改确认 / 答复') }}
        </el-button>
      </div>

      <!-- 未确认或编辑中表单 -->
      <div v-else-if="canSubmit" class="ack-form-area">
        <div class="attitude-row">
          <el-radio-group v-model="selectedStatus" size="small">
            <el-radio-button value="confirmed">
              <span class="opt-inner">
                <CheckCircle2 :size="13" class="icon-ok" />
                <span>{{ hasTables ? t('已核对并确认') : t('已阅读并确认') }}</span>
              </span>
            </el-radio-button>
            <el-radio-button value="issue">
              <span class="opt-inner">
                <AlertCircle :size="13" class="icon-issue" />
                <span>{{ t('有问题 / 需沟通') }}</span>
              </span>
            </el-radio-button>
            <el-radio-button v-if="hasTables" value="not_applicable">
              <span class="opt-inner">
                <MinusCircle :size="13" class="icon-na" />
                <span>{{ t('无涉及我的条目，确认已知晓') }}</span>
              </span>
            </el-radio-button>
          </el-radio-group>
        </div>

        <div v-if="showReplyInput" class="reply-input-wrap">
          <el-input
            v-model="replyInput"
            type="textarea"
            :rows="2"
            maxlength="500"
            show-word-limit
            :placeholder="replyPlaceholder"
          />
        </div>

        <div class="ack-submit-row">
          <span v-if="requiredSubmitHint" class="submit-hint">
            {{ requiredSubmitHint }}
          </span>
          <div class="submit-btns">
            <el-button v-if="isConfirmed && isEditingAck" size="small" @click="isEditingAck = false">
              {{ t('取消') }}
            </el-button>
            <el-button
              type="primary"
              size="small"
              :loading="submitting"
              @click="handleSubmitConfirm"
            >
              {{ submitButtonLabel }}
            </el-button>
          </div>
        </div>
      </div>

      <div v-else class="readonly-ended-tip">
        {{ detail.isCollectionLocked ? t('管理员已结束收集，当前不可再提交确认或答复') : t('已超过截止时间，当前仅支持查看') }}
      </div>
    </div>

    <!-- 全员公告级确认与答复互见区 -->
    <div v-if="showPublicReplies" class="public-replies-card">
      <div class="replies-header">
        <div class="header-left">
          <Users :size="14" class="header-icon" />
          <span class="header-title">
            {{ t('大家确认与答复（{count} 人）', { count: publicReplies.length }) }}
          </span>
          <el-tag size="small" type="success" effect="plain">
            {{ t('已确认 {n}', { n: confirmedReplyCount }) }}
          </el-tag>
          <el-tag v-if="issueReplyCount > 0" size="small" type="danger" effect="plain">
            {{ t('有问题 {n}', { n: issueReplyCount }) }}
          </el-tag>
        </div>
        <button
          v-if="publicReplies.length > 4"
          type="button"
          class="expand-btn"
          @click="repliesExpanded = !repliesExpanded"
        >
          {{ repliesExpanded ? t('收起') : t('展开全部') }}
        </button>
      </div>

      <div class="replies-list">
        <div
          v-for="item in visiblePublicReplies"
          :key="item.userId"
          class="reply-row-item"
          :class="{ 'is-issue': item.confirmStatus === 'issue', 'is-mine': item.isMe }"
        >
          <div class="reply-row-top">
            <el-tag
              size="small"
              :type="item.confirmStatus === 'issue' ? 'danger' : item.confirmStatus === 'not_applicable' ? 'info' : 'success'"
              effect="light"
              class="mini-tag"
            >
              {{ getConfirmStatusLabel(item.confirmStatus) }}
            </el-tag>
            <span class="user-name">
              {{ item.userName }}
              <em v-if="item.isMe" class="me-tag">{{ t('我') }}</em>
            </span>
            <span v-if="item.groupNames && item.groupNames.length > 0" class="group-text">
              {{ item.groupNames.slice(0, 2).join('、') }}
            </span>
            <span class="time-text">{{ formatShortTime(item.updatedAt || item.confirmedAt) }}</span>
          </div>
          <div v-if="item.replyText" class="reply-body-text">
            {{ item.replyText }}
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ElMessage } from 'element-plus';
import {
  AlertCircle,
  CheckCircle2,
  MessageSquare,
  MinusCircle,
  Users,
} from 'lucide-vue-next';
import { useNotificationStore } from '@/store/notification/notificationStore';
import type {
  AnnouncementConfirmStatus,
  UserAnnouncementDetail,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  detail: UserAnnouncementDetail;
  primaryButtonText?: string;
}>(), {
  primaryButtonText: '',
});

const emit = defineEmits<{
  confirmed: [];
}>();

const { t } = useI18n();
const notificationStore = useNotificationStore();

const selectedStatus = ref<Exclude<AnnouncementConfirmStatus, ''>>('confirmed');
const replyInput = ref('');
const isEditingAck = ref(false);
const submitting = ref(false);
const repliesExpanded = ref(false);

const effectiveConfirmMode = computed(() => {
  if (props.detail.confirmMode) return props.detail.confirmMode;
  return props.detail.forcePopup ? 'required' : 'none';
});

const isRequiredConfirm = computed(() => effectiveConfirmMode.value === 'required');
const replyMode = computed(() => props.detail.replyMode || 'disabled');
const hasTables = computed(() => (props.detail.interactiveTables || []).length > 0);
const isConfirmed = computed(() => Boolean(props.detail.isConfirmed || props.detail.isPopupConfirmed));
const isReplyTarget = computed(() => props.detail.isReplyTarget !== false);
const allowEditAfterSubmit = computed(() => props.detail.allowEditAfterSubmit !== false);

const replyTargetSummaryText = computed(() => {
  const names = (props.detail.replyTargetUserSnapshots || [])
    .map(u => u.userName)
    .filter(Boolean);
  if (names.length === 0) return '';
  if (names.length <= 4) return names.join('、');
  return `${names.slice(0, 4).join('、')} 等 ${names.length} 人`;
});

const isExpired = computed(() => {
  if (!props.detail.deadlineAt) return false;
  return new Date(props.detail.deadlineAt).getTime() <= Date.now();
});

const canSubmit = computed(() => {
  if (!isReplyTarget.value) return false;
  if (props.detail.canSubmit === false) return false;
  if (props.detail.isCollectionLocked || isExpired.value) return false;
  return true;
});

const myTableRespondedCount = computed(() => {
  return (props.detail.tableResponses || []).filter(item => item.isMe).length;
});

const showActionSection = computed(() => {
  return (
    effectiveConfirmMode.value !== 'none' ||
    replyMode.value !== 'disabled' ||
    hasTables.value
  );
});

const publicReplies = computed(() => props.detail.announcementReplies || []);

const showPublicReplies = computed(() => {
  return (
    (props.detail.responseVisibility || 'all_recipients') === 'all_recipients' &&
    publicReplies.value.length > 0
  );
});

const shouldRender = computed(() => showActionSection.value || showPublicReplies.value);

const showReplyInput = computed(() => {
  return (
    replyMode.value !== 'disabled' ||
    selectedStatus.value === 'issue' ||
    selectedStatus.value === 'not_applicable' ||
    hasTables.value
  );
});

const replyPlaceholder = computed(() => {
  if (selectedStatus.value === 'issue') {
    return t('请简述发现的问题或需要管理员跟进的事项...');
  }
  if (selectedStatus.value === 'not_applicable') {
    return t('可选，说明原因（如：本次变更不涉及我负责的模块）');
  }
  if (replyMode.value === 'required') {
    return t('请填写你的回复内容（必填）...');
  }
  return t('可选，回复一句话或补充备注...');
});

const submitButtonLabel = computed(() => {
  if (isConfirmed.value) return t('保存修改');
  if (props.primaryButtonText) return props.primaryButtonText;
  return t('提交确认');
});

const requiredSubmitHint = computed(() => {
  if (selectedStatus.value === 'issue') {
    return t('标记为「有问题 / 需沟通」时需简要说明原因');
  }
  if (replyMode.value === 'required' && selectedStatus.value !== 'not_applicable') {
    return t('管理员要求回复一句话后提交确认');
  }
  return '';
});

const confirmedReplyCount = computed(() =>
  publicReplies.value.filter(item => item.confirmStatus !== 'issue').length
);

const issueReplyCount = computed(() =>
  publicReplies.value.filter(item => item.confirmStatus === 'issue').length
);

const visiblePublicReplies = computed(() => {
  if (repliesExpanded.value || publicReplies.value.length <= 4) {
    return publicReplies.value;
  }
  return publicReplies.value.slice(0, 4);
});

const syncFromDetail = () => {
  isEditingAck.value = false;
  selectedStatus.value = props.detail.confirmStatus || 'confirmed';
  replyInput.value = props.detail.myReplyText || '';
};

watch(() => props.detail._id, () => {
  syncFromDetail();
}, { immediate: true });

const startEditAck = () => {
  selectedStatus.value = props.detail.confirmStatus || 'confirmed';
  replyInput.value = props.detail.myReplyText || '';
  isEditingAck.value = true;
};

const getConfirmStatusLabel = (status?: AnnouncementConfirmStatus) => {
  if (status === 'issue') return t('有问题 / 需沟通');
  if (status === 'not_applicable') return t('已知晓（无涉及条目）');
  return t('已确认');
};

const formatTime = (value?: string | null) => {
  if (!value) return '-';
  return dayjs(value).format('YYYY-MM-DD HH:mm');
};

const formatShortTime = (value?: string | null) => {
  if (!value) return '';
  return dayjs(value).format('MM-DD HH:mm');
};

const handleSubmitConfirm = async () => {
  if (submitting.value) return;
  const trimmedReply = replyInput.value.trim();
  if (selectedStatus.value === 'issue' && !trimmedReply) {
    ElMessage.warning(t('标记为「有问题 / 需沟通」时，请填写说明'));
    return;
  }
  if (
    replyMode.value === 'required' &&
    selectedStatus.value !== 'not_applicable' &&
    !trimmedReply
  ) {
    ElMessage.warning(t('该公告要求填写回复内容后才可确认'));
    return;
  }
  submitting.value = true;
  try {
    await notificationStore.confirmAnnouncement({
      _id: props.detail._id,
      confirmStatus: selectedStatus.value,
      replyText: trimmedReply,
    });
    isEditingAck.value = false;
    ElMessage.success(isConfirmed.value ? t('确认与答复已更新') : t('已提交公告确认'));
    emit('confirmed');
  } catch {
    // 交由全局拦截器提示
  } finally {
    submitting.value = false;
  }
};
</script>

<style lang="scss" scoped>
.announcement-ack-panel {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.ack-action-card,
.public-replies-card {
  padding: 12px 14px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.ack-card-header,
.replies-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;

  .header-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 6px;

    .header-icon {
      color: var(--el-color-primary);
    }

    .header-title {
      font-size: 13.5px;
      font-weight: 600;
      color: var(--text-primary);
    }
  }

  .deadline-hint {
    font-size: 12px;
    color: var(--el-color-warning-dark-2, var(--el-color-warning));
  }

  .expand-btn {
    border: none;
    background: transparent;
    color: var(--el-color-primary);
    font-size: 12px;
    cursor: pointer;
    padding: 0;

    &:hover {
      text-decoration: underline;
    }
  }
}

.confirmed-summary-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 9px 12px;
  border-radius: 6px;
  background: var(--bg-primary);
  border: 1px solid var(--el-color-success-light-5);

  &.status-issue {
    border-color: var(--el-color-danger-light-5);
  }

  .confirmed-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 12.5px;

    .confirmed-time {
      color: var(--text-secondary);
    }

    .confirmed-reply {
      color: var(--text-primary);
      font-weight: 500;
      word-break: break-word;
    }
  }
}

.ack-form-area {
  display: flex;
  flex-direction: column;
  gap: 10px;

  .opt-inner {
    display: inline-flex;
    align-items: center;
    gap: 4px;

    .icon-ok {
      color: var(--el-color-success);
    }

    .icon-issue {
      color: var(--el-color-danger);
    }

    .icon-na {
      color: var(--text-secondary);
    }
  }

  .ack-submit-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    .submit-hint {
      font-size: 12px;
      color: var(--text-secondary);
    }

    .submit-btns {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-left: auto;
    }
  }
}

.readonly-ended-tip {
  font-size: 12.5px;
  color: var(--text-tertiary);
}

.replies-list {
  display: flex;
  flex-direction: column;
  gap: 6px;

  .reply-row-item {
    padding: 8px 10px;
    border-radius: 6px;
    background: var(--bg-primary);
    border: 1px solid var(--el-border-color-extra-light);
    display: flex;
    flex-direction: column;
    gap: 4px;

    &.is-mine {
      border-color: var(--el-color-primary-light-6);
    }

    &.is-issue {
      border-color: var(--el-color-danger-light-6);
      background: var(--el-color-danger-light-9);
    }

    .reply-row-top {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 6px;
      font-size: 12px;

      .mini-tag {
        height: 19px;
        padding: 0 6px;
        font-size: 11px;
      }

      .user-name {
        font-weight: 600;
        color: var(--text-primary);

        .me-tag {
          font-style: normal;
          font-size: 10.5px;
          margin-left: 3px;
          padding: 0 4px;
          border-radius: 3px;
          background: var(--el-color-primary);
          color: #fff;
        }
      }

      .group-text {
        font-size: 11.5px;
        color: var(--text-secondary);
      }

      .time-text {
        margin-left: auto;
        font-size: 11px;
        color: var(--text-tertiary);
      }
    }

    .reply-body-text {
      font-size: 12.5px;
      line-height: 1.55;
      color: var(--text-primary);
      word-break: break-word;
    }
  }
}
</style>

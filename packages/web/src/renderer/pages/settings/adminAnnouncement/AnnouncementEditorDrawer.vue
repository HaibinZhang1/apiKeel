<template>
  <el-drawer
    :model-value="modelValue"
    :title="drawerTitle"
    size="82%"
    direction="rtl"
    :close-on-click-modal="false"
    append-to-body
    destroy-on-close
    class="announcement-editor-drawer"
    @update:model-value="handleVisibleChange"
  >
    <div v-loading="loadingDetail" class="editor-wrapper">
      <el-form
        ref="formRef"
        :model="form"
        :rules="rules"
        label-width="116px"
        label-position="left"
        class="announcement-form"
      >
        <el-form-item :label="t('公告标题')" prop="title">
          <el-input
            v-model="form.title"
            maxlength="120"
            show-word-limit
            :placeholder="t('请输入公告标题')"
          />
        </el-form-item>

        <el-form-item :label="t('公告简介')" prop="summary">
          <el-input
            v-model="form.summary"
            type="textarea"
            :rows="2"
            maxlength="300"
            show-word-limit
            :placeholder="t('用于消息列表与横幅摘要展示，留空将自动从正文提取')"
          />
        </el-form-item>

        <div class="form-grid-row">
          <el-form-item :label="t('推送对象')" prop="targetType" class="grid-item">
            <el-radio-group v-model="form.targetType">
              <el-radio value="all">{{ t('全员推送') }}</el-radio>
              <el-radio value="groups">{{ t('指定团队') }}</el-radio>
            </el-radio-group>
          </el-form-item>

          <el-form-item :label="t('公告级别')" prop="level" class="grid-item">
            <el-radio-group v-model="form.level">
              <el-radio value="info">{{ t('普通通知') }}</el-radio>
              <el-radio value="important">{{ t('重要提醒') }}</el-radio>
              <el-radio value="urgent">{{ t('紧急公告') }}</el-radio>
            </el-radio-group>
          </el-form-item>
        </div>

        <el-form-item
          v-if="form.targetType === 'groups'"
          :label="t('选择团队')"
          prop="targetGroupIds"
        >
          <el-select
            v-model="form.targetGroupIds"
            multiple
            filterable
            collapse-tags
            collapse-tags-tooltip
            :max-collapse-tags="4"
            :placeholder="t('请选择要接收公告的团队')"
            class="full-width"
          >
            <el-option
              v-for="group in groupOptions"
              :key="group._id"
              :label="group.groupName"
              :value="group._id"
            >
              <div class="group-option-row">
                <span class="group-option-name">{{ group.groupName }}</span>
                <span class="group-option-meta">{{ t('{count} 人', { count: group.memberCount }) }}</span>
              </div>
            </el-option>
          </el-select>
        </el-form-item>

        <div class="strategy-box">
          <div class="strategy-item">
            <div class="strategy-header">
              <el-switch v-model="form.showBanner" />
              <span class="strategy-label">{{ t('顶部横幅提醒') }}</span>
              <span class="strategy-desc">{{ t('开启后在工作台顶部显示静态公告条，用户可手动关闭') }}</span>
            </div>
            <div v-if="form.showBanner" class="strategy-extra">
              <span class="extra-label">{{ t('横幅截止时间') }}</span>
              <el-date-picker
                v-model="form.bannerExpireAt"
                type="datetime"
                :placeholder="t('可选，留空表示长期展示直至关闭或撤回')"
                value-format="YYYY-MM-DDTHH:mm:ss.SSSZ"
                :disabled-date="disablePastDate"
                clearable
              />
            </div>
          </div>

          <div class="strategy-item">
            <div class="strategy-header">
              <el-switch v-model="form.forcePopup" />
              <span class="strategy-label">{{ t('强制弹窗确认') }}</span>
              <span class="strategy-desc">{{ t('开启后目标用户登录后将自动弹出完整公告，必须点击“我已阅读并确认”方可关闭') }}</span>
            </div>
          </div>
        </div>

        <el-form-item v-if="!isEditingPublished" :label="t('发布方式')" prop="publishMode">
          <div class="publish-mode-wrap">
            <el-radio-group v-model="form.publishMode">
              <el-radio value="draft">{{ t('保存草稿') }}</el-radio>
              <el-radio value="now">{{ t('立即发布') }}</el-radio>
              <el-radio value="scheduled">{{ t('定时发布') }}</el-radio>
            </el-radio-group>
            <el-date-picker
              v-if="form.publishMode === 'scheduled'"
              v-model="form.scheduledAt"
              type="datetime"
              :placeholder="t('选择定时发布时间')"
              value-format="YYYY-MM-DDTHH:mm:ss.SSSZ"
              :disabled-date="disablePastDate"
              :shortcuts="scheduleShortcuts"
              class="schedule-picker"
            />
          </div>
        </el-form-item>

        <el-alert
          v-else
          type="info"
          :closable="false"
          show-icon
          class="published-edit-tip"
          :title="t('当前正在修订已发布公告，保存后内容与展示配置将立即对目标用户生效')"
        />

        <el-form-item :label="t('公告正文')" prop="contentMd" class="markdown-form-item">
          <MarkdownSplitEditor
            v-model="form.contentMd"
            :height="360"
            :placeholder="t('支持 Markdown 格式编写完整公告内容，如标题、列表、代码块、表格与链接...')"
          />
        </el-form-item>
      </el-form>
    </div>

    <template #footer>
      <div class="drawer-footer">
        <el-button @click="previewVisible = true">
          <Eye :size="14" class="mr-1" />
          <span>{{ t('预览完整公告页') }}</span>
        </el-button>
        <div class="footer-right">
          <el-button @click="handleVisibleChange(false)">{{ t('取消') }}</el-button>
          <el-button type="primary" :loading="submitting" @click="handleSubmit">
            {{ submitButtonText }}
          </el-button>
        </div>
      </div>
    </template>

    <el-dialog
      v-model="previewVisible"
      :title="t('完整公告效果预览')"
      width="780px"
      top="6vh"
      append-to-body
      destroy-on-close
    >
      <div class="preview-dialog-body">
        <AnnouncementArticle :announcement="previewArticleData" />
      </div>
      <template #footer>
        <el-button @click="previewVisible = false">{{ t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import dayjs from 'dayjs';
import { ElMessage, type FormInstance, type FormRules } from 'element-plus';
import { Eye } from 'lucide-vue-next';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import MarkdownSplitEditor from '@/components/common/markdown/MarkdownSplitEditor.vue';
import AnnouncementArticle, {
  type AnnouncementArticleData,
} from '@/components/common/notification/AnnouncementArticle.vue';
import {
  createAdminAnnouncement,
  fetchAdminAnnouncementDetail,
  updateAdminAnnouncement,
} from '@/api/announcement';
import { useRuntime } from '@/store/runtime/runtimeStore';
import type {
  AdminAnnouncementItem,
  AdminGroupOption,
  AnnouncementLevel,
  AnnouncementPublishMode,
  AnnouncementStatus,
  AnnouncementTargetType,
  SaveAnnouncementPayload,
} from '@src/types/announcement/announcement';

const props = withDefaults(defineProps<{
  modelValue: boolean;
  mode: 'create' | 'edit' | 'copy';
  announcementId?: string;
  groupOptions: AdminGroupOption[];
}>(), {
  modelValue: false,
  mode: 'create',
  announcementId: '',
  groupOptions: () => [],
});

const emit = defineEmits<{
  'update:modelValue': [value: boolean];
  saved: [];
}>();

const { t } = useI18n();
const runtimeStore = useRuntime();

const formRef = ref<FormInstance>();
const loadingDetail = ref(false);
const submitting = ref(false);
const previewVisible = ref(false);
const editingStatus = ref<AnnouncementStatus | null>(null);

const form = reactive<{
  title: string;
  summary: string;
  contentMd: string;
  targetType: AnnouncementTargetType;
  targetGroupIds: string[];
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt: string | null;
  forcePopup: boolean;
  publishMode: AnnouncementPublishMode;
  scheduledAt: string | null;
}>({
  title: '',
  summary: '',
  contentMd: '',
  targetType: 'all',
  targetGroupIds: [],
  level: 'info',
  showBanner: false,
  bannerExpireAt: null,
  forcePopup: false,
  publishMode: 'now',
  scheduledAt: null,
});

const isEditingPublished = computed(() => {
  return props.mode === 'edit' && editingStatus.value === 'published';
});

const drawerTitle = computed(() => {
  if (props.mode === 'edit') return t('编辑系统公告');
  if (props.mode === 'copy') return t('复制并新建公告');
  return t('新建系统公告');
});

const submitButtonText = computed(() => {
  if (isEditingPublished.value) return t('保存修订');
  if (form.publishMode === 'draft') return t('保存草稿');
  if (form.publishMode === 'scheduled') return t('提交定时发布');
  return t('立即发布推送');
});

const scheduleShortcuts = computed(() => [
  {
    text: t('10 分钟后'),
    value: () => dayjs().add(10, 'minute').second(0).toDate(),
  },
  {
    text: t('1 小时后'),
    value: () => dayjs().add(1, 'hour').second(0).toDate(),
  },
  {
    text: t('明天 09:00'),
    value: () => dayjs().add(1, 'day').hour(9).minute(0).second(0).toDate(),
  },
]);

const rules = computed<FormRules>(() => ({
  title: [
    { required: true, message: t('请输入公告标题'), trigger: 'blur' },
    { max: 120, message: t('公告标题不超过120字符'), trigger: 'blur' },
  ],
  targetGroupIds: [
    {
      validator: (_rule, value: string[], callback) => {
        if (form.targetType === 'groups' && (!value || value.length === 0)) {
          callback(new Error(t('请至少选择一个目标团队')));
          return;
        }
        callback();
      },
      trigger: 'change',
    },
  ],
  contentMd: [
    {
      validator: (_rule, value: string, callback) => {
        if (!value || !value.trim()) {
          callback(new Error(t('请输入公告正文')));
          return;
        }
        callback();
      },
      trigger: 'blur',
    },
  ],
}));

const previewArticleData = computed<AnnouncementArticleData>(() => {
  const groupMap = new Map(props.groupOptions.map(g => [g._id, g.groupName]));
  return {
    title: form.title.trim() || t('未命名公告'),
    summary: form.summary.trim(),
    contentMd: form.contentMd,
    level: form.level,
    targetType: form.targetType,
    targetGroupSnapshots: form.targetGroupIds.map(id => ({
      groupId: id,
      groupName: groupMap.get(id) || id,
    })),
    forcePopup: form.forcePopup,
    publishedAt: form.publishMode === 'scheduled' && form.scheduledAt
      ? form.scheduledAt
      : new Date().toISOString(),
    publisher: {
      userId: runtimeStore.userInfo.id,
      userName: runtimeStore.userInfo.loginName,
    },
  };
});

const disablePastDate = (date: Date) => {
  return date.getTime() < dayjs().startOf('day').valueOf();
};

const resetForm = () => {
  editingStatus.value = null;
  form.title = '';
  form.summary = '';
  form.contentMd = '';
  form.targetType = 'all';
  form.targetGroupIds = [];
  form.level = 'info';
  form.showBanner = false;
  form.bannerExpireAt = null;
  form.forcePopup = false;
  form.publishMode = 'now';
  form.scheduledAt = null;
};

const applyAnnouncementToForm = (detail: AdminAnnouncementItem, isCopy: boolean) => {
  editingStatus.value = isCopy ? null : detail.status;
  form.title = isCopy ? `${detail.title} (${t('副本')})` : detail.title;
  form.summary = detail.summary || '';
  form.contentMd = detail.contentMd || '';
  form.targetType = detail.targetType || 'all';
  form.targetGroupIds = [...(detail.targetGroupIds || [])];
  form.level = detail.level || 'info';
  form.showBanner = Boolean(detail.showBanner);
  form.bannerExpireAt = detail.bannerExpireAt || null;
  form.forcePopup = Boolean(detail.forcePopup);
  if (isCopy) {
    form.publishMode = 'draft';
    form.scheduledAt = null;
  } else if (detail.status === 'scheduled') {
    form.publishMode = 'scheduled';
    form.scheduledAt = detail.scheduledAt || null;
  } else if (detail.status === 'published') {
    form.publishMode = 'now';
    form.scheduledAt = null;
  } else {
    form.publishMode = 'draft';
    form.scheduledAt = null;
  }
};

const loadDetailIfNeeded = async () => {
  resetForm();
  if ((props.mode === 'edit' || props.mode === 'copy') && props.announcementId) {
    loadingDetail.value = true;
    try {
      const res = await fetchAdminAnnouncementDetail(props.announcementId);
      applyAnnouncementToForm(res.data, props.mode === 'copy');
    } catch {
      handleVisibleChange(false);
    } finally {
      loadingDetail.value = false;
    }
  }
};

watch(
  () => [props.modelValue, props.mode, props.announcementId] as const,
  ([visible]) => {
    if (visible) {
      void loadDetailIfNeeded();
    }
  }
);

const handleVisibleChange = (visible: boolean) => {
  emit('update:modelValue', visible);
};

const buildConfirmMessage = () => {
  const scopeText = form.targetType === 'all'
    ? t('全员推送')
    : t('指定团队（{count} 个）', { count: form.targetGroupIds.length });
  const features: string[] = [];
  if (form.showBanner) features.push(t('顶部横幅提醒'));
  if (form.forcePopup) features.push(t('强制弹窗确认'));
  const featureText = features.length > 0 ? features.join('、') : t('仅消息中心展示');
  if (form.publishMode === 'scheduled' && form.scheduledAt) {
    return t('确认设置定时发布公告吗？范围：{scope}；策略：{feature}；发布时间：{time}', {
      scope: scopeText,
      feature: featureText,
      time: dayjs(form.scheduledAt).format('YYYY-MM-DD HH:mm'),
    });
  }
  return t('确认立即发布该公告吗？范围：{scope}；策略：{feature}', {
    scope: scopeText,
    feature: featureText,
  });
};

const handleSubmit = async () => {
  if (!formRef.value) return;
  try {
    await formRef.value.validate();
  } catch {
    return;
  }

  if (!isEditingPublished.value && form.publishMode === 'scheduled') {
    if (!form.scheduledAt) {
      ElMessage.warning(t('请选择定时发布时间'));
      return;
    }
    if (new Date(form.scheduledAt).getTime() <= Date.now()) {
      ElMessage.warning(t('定时发布时间必须晚于当前时间'));
      return;
    }
  }

  if (!isEditingPublished.value && (form.publishMode === 'now' || form.publishMode === 'scheduled')) {
    try {
      await ClConfirm({
        title: form.publishMode === 'scheduled' ? t('确认定时发布') : t('确认发布公告'),
        content: buildConfirmMessage(),
        confirmButtonText: t('确定'),
        cancelButtonText: t('取消'),
        type: form.forcePopup || form.level === 'urgent' ? 'warning' : 'info',
      });
    } catch {
      return;
    }
  }

  const payload: SaveAnnouncementPayload = {
    title: form.title.trim(),
    summary: form.summary.trim(),
    contentMd: form.contentMd,
    targetType: form.targetType,
    targetGroupIds: form.targetType === 'groups' ? form.targetGroupIds : [],
    level: form.level,
    showBanner: form.showBanner,
    bannerExpireAt: form.showBanner ? form.bannerExpireAt : null,
    forcePopup: form.forcePopup,
    publishMode: isEditingPublished.value ? 'now' : form.publishMode,
    scheduledAt: !isEditingPublished.value && form.publishMode === 'scheduled' ? form.scheduledAt : null,
  };

  submitting.value = true;
  try {
    if (props.mode === 'edit' && props.announcementId) {
      await updateAdminAnnouncement({
        ...payload,
        _id: props.announcementId,
      });
    } else {
      await createAdminAnnouncement(payload);
    }
    const successText = isEditingPublished.value
      ? t('公告修订已保存')
      : form.publishMode === 'draft'
        ? t('草稿已保存')
        : form.publishMode === 'scheduled'
          ? t('已加入定时发布队列')
          : t('公告已发布推送');
    ElMessage.success(successText);
    emit('saved');
    handleVisibleChange(false);
  } catch {
    // 交由全局拦截器提示
  } finally {
    submitting.value = false;
  }
};
</script>

<style lang="scss" scoped>
.editor-wrapper {
  padding: 0 4px 12px;
}

.announcement-form {
  .form-grid-row {
    display: flex;
    flex-wrap: wrap;
    gap: 0 24px;

    .grid-item {
      flex: 1;
      min-width: 300px;
    }
  }

  .full-width {
    width: 100%;
  }

  .strategy-box {
    margin: 0 0 18px 116px;
    padding: 12px 14px;
    border-radius: 6px;
    border: 1px solid var(--el-border-color-lighter);
    background: var(--el-fill-color-light);
    display: flex;
    flex-direction: column;
    gap: 12px;

    .strategy-item {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .strategy-header {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 8px;
    }

    .strategy-label {
      font-size: 13px;
      font-weight: 500;
      color: var(--text-primary);
    }

    .strategy-desc {
      font-size: 12px;
      color: var(--text-secondary);
    }

    .strategy-extra {
      display: flex;
      align-items: center;
      gap: 10px;
      padding-left: 48px;
      flex-wrap: wrap;

      .extra-label {
        font-size: 12px;
        color: var(--text-secondary);
      }
    }
  }

  .publish-mode-wrap {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 14px;

    .schedule-picker {
      width: 240px;
    }
  }

  .published-edit-tip {
    margin: 0 0 18px 116px;
    width: calc(100% - 116px);
  }

  .markdown-form-item {
    :deep(.el-form-item__content) {
      display: block;
    }
  }
}

.group-option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .group-option-meta {
    font-size: 12px;
    color: var(--text-tertiary);
  }
}

.drawer-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;

  .footer-right {
    display: flex;
    align-items: center;
    gap: 8px;
  }
}

.preview-dialog-body {
  max-height: 68vh;
  overflow-y: auto;
  padding-right: 4px;
}
</style>

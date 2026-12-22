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
            <el-tag v-if="isTeamScoped" type="primary" effect="light">
              {{ t('仅推送当前团队：{name}', { name: scopedGroupName || scopedGroupId }) }}
            </el-tag>
            <el-radio-group v-else v-model="form.targetType">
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
          v-if="!isTeamScoped && form.targetType === 'groups'"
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

        <el-form-item :label="t('公告附件')" class="attachment-form-item">
          <div class="attachment-uploader-box">
            <div class="uploader-toolbar">
              <el-upload
                action="#"
                multiple
                :show-file-list="false"
                :accept="attachmentAccept"
                :before-upload="handleBeforeAttachmentUpload"
                :http-request="handleCustomAttachmentUpload"
                :disabled="form.attachments.length + uploadingCount >= ANNOUNCEMENT_ATTACHMENT_MAX_COUNT"
              >
                <el-button
                  :loading="uploadingCount > 0"
                  :disabled="form.attachments.length + uploadingCount >= ANNOUNCEMENT_ATTACHMENT_MAX_COUNT"
                >
                  <Upload :size="14" class="mr-1" />
                  <span>{{ uploadingCount > 0 ? t('正在上传附件...') : t('上传附件') }}</span>
                </el-button>
              </el-upload>
              <span class="attachment-counter">
                {{ t('已添加 {count} / {max} 个附件', { count: form.attachments.length, max: ANNOUNCEMENT_ATTACHMENT_MAX_COUNT }) }}
              </span>
            </div>
            <p class="uploader-tip">
              {{ t('支持 PDF、Office 文档、TXT/Markdown/JSON/YAML、压缩包、图片与常见音视频，单个文件不超过 200MB') }}
            </p>
            <div v-if="uploadingTasks.length > 0" class="uploading-task-list">
              <div
                v-for="task in uploadingTasks"
                :key="task.id"
                class="uploading-task-row"
              >
                <div class="uploading-task-header">
                  <span class="uploading-task-name" :title="task.fileName">{{ task.fileName }}</span>
                  <span class="uploading-task-meta">
                    {{ formatAttachmentFileSize(task.size) }} · {{ task.percent }}%
                  </span>
                </div>
                <el-progress :percentage="task.percent" :stroke-width="6" :show-text="false" />
              </div>
            </div>
            <div v-if="form.attachments.length > 0" class="uploaded-file-list">
              <div
                v-for="item in form.attachments"
                :key="item.fileId"
                class="uploaded-file-row"
              >
                <div class="uploaded-file-meta">
                  <Paperclip :size="14" class="file-clip-icon" />
                  <span class="uploaded-file-name" :title="item.fileName">{{ item.fileName }}</span>
                  <span class="uploaded-file-size">{{ formatAttachmentFileSize(item.size) }}</span>
                </div>
                <div class="uploaded-file-actions">
                  <el-button
                    link
                    type="primary"
                    size="small"
                    :loading="downloadingFileId === item.fileId"
                    @click="handleDownloadDraftAttachment(item)"
                  >
                    <Download :size="13" class="mr-1" />
                    <span>{{ t('下载') }}</span>
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    @click="handleRemoveAttachment(item.fileId)"
                  >
                    <Trash2 :size="13" class="mr-1" />
                    <span>{{ t('移除') }}</span>
                  </el-button>
                </div>
              </div>
            </div>
          </div>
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
          <el-button type="primary" :loading="submitting" :disabled="uploadingCount > 0" @click="handleSubmit">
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
        <AnnouncementArticle
          :announcement="previewArticleData"
          :download-scope="isTeamScoped ? 'team' : 'admin'"
          :scoped-group-id="scopedGroupId"
        />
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
import {
  ElMessage,
  type FormInstance,
  type FormRules,
  type UploadRawFile,
  type UploadRequestOptions,
} from 'element-plus';
import { Download, Eye, Paperclip, Trash2, Upload } from 'lucide-vue-next';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import MarkdownSplitEditor from '@/components/common/markdown/MarkdownSplitEditor.vue';
import AnnouncementArticle, {
  type AnnouncementArticleData,
} from '@/components/common/notification/AnnouncementArticle.vue';
import {
  ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS,
  ANNOUNCEMENT_ATTACHMENT_MAX_COUNT,
  ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_BYTES,
  createAdminAnnouncement,
  createTeamAnnouncement,
  downloadAnnouncementAttachment,
  fetchAdminAnnouncementDetail,
  fetchTeamAnnouncementDetail,
  formatAttachmentFileSize,
  isAllowedAttachmentFileName,
  updateAdminAnnouncement,
  updateTeamAnnouncement,
  uploadAdminAnnouncementAttachment,
  uploadTeamAnnouncementAttachment,
} from '@/api/announcement';
import { useRuntime } from '@/store/runtime/runtimeStore';
import type {
  AdminAnnouncementItem,
  AdminGroupOption,
  AnnouncementAttachmentItem,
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
  scopedGroupId?: string;
  scopedGroupName?: string;
}>(), {
  modelValue: false,
  mode: 'create',
  announcementId: '',
  groupOptions: () => [],
  scopedGroupId: '',
  scopedGroupName: '',
});

const isTeamScoped = computed(() => Boolean(props.scopedGroupId));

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
const uploadingTasks = ref<Array<{ id: string; fileName: string; size: number; percent: number }>>([]);
const uploadingCount = computed(() => uploadingTasks.value.length);
const downloadingFileId = ref('');
const attachmentAccept = ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS.join(',');

const form = reactive<{
  title: string;
  summary: string;
  contentMd: string;
  attachments: AnnouncementAttachmentItem[];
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
  attachments: [],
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
  if (isTeamScoped.value) {
    if (props.mode === 'edit') return t('编辑团队公告');
    if (props.mode === 'copy') return t('复制并新建团队公告');
    return t('新建团队公告');
  }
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
  if (props.scopedGroupId && props.scopedGroupName) {
    groupMap.set(props.scopedGroupId, props.scopedGroupName);
  }
  const effectiveTargetType: AnnouncementTargetType = isTeamScoped.value ? 'groups' : form.targetType;
  const effectiveGroupIds = isTeamScoped.value ? [props.scopedGroupId] : form.targetGroupIds;
  return {
    _id: props.mode === 'edit' ? props.announcementId : undefined,
    title: form.title.trim() || t('未命名公告'),
    summary: form.summary.trim(),
    contentMd: form.contentMd,
    attachments: form.attachments,
    level: form.level,
    targetType: effectiveTargetType,
    targetGroupSnapshots: effectiveGroupIds.map(id => ({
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
  uploadingTasks.value = [];
  downloadingFileId.value = '';
  form.title = '';
  form.summary = '';
  form.contentMd = '';
  form.attachments = [];
  form.targetType = isTeamScoped.value ? 'groups' : 'all';
  form.targetGroupIds = isTeamScoped.value ? [props.scopedGroupId] : [];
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
  form.attachments = (detail.attachments || []).map(item => ({ ...item }));
  form.targetType = isTeamScoped.value ? 'groups' : (detail.targetType || 'all');
  form.targetGroupIds = isTeamScoped.value
    ? (isCopy ? [props.scopedGroupId] : [...(detail.targetGroupIds || [props.scopedGroupId])])
    : [...(detail.targetGroupIds || [])];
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
      const res = isTeamScoped.value
        ? await fetchTeamAnnouncementDetail(props.announcementId, props.scopedGroupId)
        : await fetchAdminAnnouncementDetail(props.announcementId);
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

const handleBeforeAttachmentUpload = (rawFile: UploadRawFile) => {
  if (form.attachments.length + uploadingCount.value >= ANNOUNCEMENT_ATTACHMENT_MAX_COUNT) {
    ElMessage.warning(t('单条公告最多支持上传 {max} 个附件', { max: ANNOUNCEMENT_ATTACHMENT_MAX_COUNT }));
    return false;
  }
  if (!rawFile.size) {
    ElMessage.warning(t('不支持上传空文件'));
    return false;
  }
  if (rawFile.size > ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_BYTES) {
    ElMessage.warning(t('单个附件大小不能超过 200MB'));
    return false;
  }
  if (!isAllowedAttachmentFileName(rawFile.name)) {
    ElMessage.warning(t('不支持该附件格式'));
    return false;
  }
  return true;
};

const handleCustomAttachmentUpload = async (options: UploadRequestOptions) => {
  const taskId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  uploadingTasks.value.push({
    id: taskId,
    fileName: options.file.name,
    size: options.file.size,
    percent: 0,
  });
  const updateProgress = (percent: number) => {
    const task = uploadingTasks.value.find(item => item.id === taskId);
    if (task) {
      task.percent = percent;
    }
  };
  try {
    const res = isTeamScoped.value
      ? await uploadTeamAnnouncementAttachment(options.file, props.scopedGroupId, updateProgress)
      : await uploadAdminAnnouncementAttachment(options.file, updateProgress);
    const uploaded = res.data;
    if (uploaded && !form.attachments.some(item => item.fileId === uploaded.fileId)) {
      form.attachments.push(uploaded);
    }
    ElMessage.success(t('附件上传成功'));
  } catch {
    // 交由全局拦截器提示
  } finally {
    uploadingTasks.value = uploadingTasks.value.filter(item => item.id !== taskId);
  }
};

const handleRemoveAttachment = (fileId: string) => {
  form.attachments = form.attachments.filter(item => item.fileId !== fileId);
};

const handleDownloadDraftAttachment = async (item: AnnouncementAttachmentItem) => {
  if (downloadingFileId.value) return;
  downloadingFileId.value = item.fileId;
  try {
    await downloadAnnouncementAttachment({
      scope: isTeamScoped.value ? 'team' : 'admin',
      fileId: item.fileId,
      fileName: item.fileName,
      announcementId: props.mode === 'edit' ? props.announcementId : undefined,
      groupId: isTeamScoped.value ? props.scopedGroupId : undefined,
    });
  } catch {
    // 交由全局拦截器提示
  } finally {
    downloadingFileId.value = '';
  }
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
  if (uploadingCount.value > 0) {
    ElMessage.warning(t('附件正在上传中，请稍候再提交'));
    return;
  }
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
    targetType: isTeamScoped.value ? 'groups' : form.targetType,
    targetGroupIds: isTeamScoped.value
      ? (form.targetGroupIds.length > 0 ? form.targetGroupIds : [props.scopedGroupId])
      : (form.targetType === 'groups' ? form.targetGroupIds : []),
    level: form.level,
    showBanner: form.showBanner,
    bannerExpireAt: form.showBanner ? form.bannerExpireAt : null,
    forcePopup: form.forcePopup,
    publishMode: isEditingPublished.value ? 'now' : form.publishMode,
    scheduledAt: !isEditingPublished.value && form.publishMode === 'scheduled' ? form.scheduledAt : null,
    attachmentIds: form.attachments.map(item => item.fileId),
  };

  submitting.value = true;
  try {
    if (props.mode === 'edit' && props.announcementId) {
      if (isTeamScoped.value) {
        await updateTeamAnnouncement({
          ...payload,
          _id: props.announcementId,
        });
      } else {
        await updateAdminAnnouncement({
          ...payload,
          _id: props.announcementId,
        });
      }
    } else if (isTeamScoped.value) {
      await createTeamAnnouncement(payload);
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

  .attachment-form-item {
    :deep(.el-form-item__content) {
      display: block;
    }

    .attachment-uploader-box {
      padding: 12px 14px;
      border-radius: 6px;
      border: 1px dashed var(--el-border-color);
      background: var(--el-fill-color-lighter);
      display: flex;
      flex-direction: column;
      gap: 8px;

      .uploader-toolbar {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;

        .attachment-counter {
          font-size: 12px;
          color: var(--text-secondary);
        }
      }

      .uploader-tip {
        margin: 0;
        font-size: 12px;
        color: var(--text-tertiary);
        line-height: 1.5;
      }

      .uploading-task-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
        margin-top: 2px;
      }

      .uploading-task-row {
        padding: 8px 10px;
        border-radius: 6px;
        background: var(--bg-primary);
        border: 1px solid var(--el-color-primary-light-7);
        display: flex;
        flex-direction: column;
        gap: 6px;

        .uploading-task-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          font-size: 12px;
        }

        .uploading-task-name {
          color: var(--text-primary);
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }

        .uploading-task-meta {
          color: var(--el-color-primary);
          flex-shrink: 0;
          font-variant-numeric: tabular-nums;
        }
      }

      .uploaded-file-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        margin-top: 4px;
      }

      .uploaded-file-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 7px 10px;
        border-radius: 6px;
        background: var(--bg-primary);
        border: 1px solid var(--el-border-color-lighter);

        .uploaded-file-meta {
          display: flex;
          align-items: center;
          gap: 8px;
          min-width: 0;
          flex: 1;

          .file-clip-icon {
            color: var(--el-color-primary);
            flex-shrink: 0;
          }

          .uploaded-file-name {
            font-size: 13px;
            color: var(--text-primary);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .uploaded-file-size {
            font-size: 12px;
            color: var(--text-tertiary);
            flex-shrink: 0;
          }
        }

        .uploaded-file-actions {
          display: flex;
          align-items: center;
          gap: 6px;
          flex-shrink: 0;
        }
      }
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

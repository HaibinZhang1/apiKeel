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
            :placeholder="t('可选，留空自动从正文或表格提取摘要')"
          />
        </el-form-item>

        <div class="form-grid-row">
          <el-form-item :label="t('推送对象')" prop="targetType" class="grid-item">
            <el-radio-group v-if="isTeamScoped" v-model="form.targetType" @change="handleTargetTypeChange">
              <el-radio value="groups">
                {{ t('当前团队全员（{name}）', { name: scopedGroupName || scopedGroupId }) }}
              </el-radio>
              <el-radio value="users">{{ t('当前团队指定成员') }}</el-radio>
            </el-radio-group>
            <el-radio-group v-else v-model="form.targetType" @change="handleTargetTypeChange">
              <el-radio value="all">{{ t('全员推送') }}</el-radio>
              <el-radio value="groups">{{ t('指定团队') }}</el-radio>
              <el-radio value="users">{{ t('指定成员') }}</el-radio>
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
            @change="handleTargetGroupsChange"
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

        <el-form-item
          v-if="form.targetType === 'users'"
          prop="targetUserIds"
        >
          <template #label>
            <span class="label-with-tip">
              <span>{{ t('指定推送人') }}</span>
              <el-tooltip :content="t('答复指定人及表格答复人将自动限定在已选推送成员范围内')" placement="top">
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </span>
          </template>
          <div class="user-selector-wrap">
            <div class="user-selector-row">
              <el-select
                v-model="form.targetUserIds"
                multiple
                filterable
                remote
                reserve-keyword
                collapse-tags
                collapse-tags-tooltip
                :max-collapse-tags="6"
                :remote-method="handleSearchPushUsers"
                :loading="loadingPushUsers"
                :placeholder="t('搜索用户名或邮箱多选成员')"
                class="full-width"
                @visible-change="handlePushUserDropdownVisible"
                @change="handleTargetUsersChange"
              >
                <el-option
                  v-for="user in pushUserSelectOptions"
                  :key="user.userId"
                  :label="user.userName"
                  :value="user.userId"
                >
                  <div class="user-option-row">
                    <span class="user-option-name">{{ user.userName }}</span>
                    <span class="user-option-meta">
                      <template v-if="user.groupNames && user.groupNames.length > 0">
                        {{ user.groupNames.slice(0, 2).join('、') }}
                      </template>
                      <template v-if="user.email">
                        {{ user.groupNames && user.groupNames.length > 0 ? ' · ' : '' }}{{ user.email }}
                      </template>
                    </span>
                  </div>
                </el-option>
              </el-select>
              <span class="count-chip">{{ t('{count} 人', { count: form.targetUserIds.length }) }}</span>
              <el-button
                v-if="pushUserOptions.length > 0"
                size="small"
                @click="selectAllPushCandidates"
              >
                {{ t('全选列表') }}
              </el-button>
              <el-button
                v-if="form.targetUserIds.length > 0"
                size="small"
                @click="clearPushUsers"
              >
                {{ t('清空') }}
              </el-button>
            </div>
          </div>
        </el-form-item>

        <!-- 提醒方式（渐进式展示：仅开启横幅时展开截止时间） -->
        <el-form-item class="compact-strategy-item">
          <template #label>
            <span class="label-with-tip">
              <span>{{ t('顶部横幅') }}</span>
              <el-tooltip :content="t('开启后在工作台顶部显示静态公告条，用户可手动关闭')" placement="top">
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </span>
          </template>
          <div class="inline-control-row">
            <el-switch v-model="form.showBanner" />
            <template v-if="form.showBanner">
              <span class="inline-divider"></span>
              <span class="inline-sub-label">{{ t('横幅截止') }}</span>
              <el-date-picker
                v-model="form.bannerExpireAt"
                type="datetime"
                size="small"
                :placeholder="t('不限时间')"
                value-format="YYYY-MM-DDTHH:mm:ss.SSSZ"
                :disabled-date="disablePastDate"
                clearable
                class="compact-date-picker"
              />
            </template>
          </div>
        </el-form-item>

        <!-- 确认与答复（渐进式展示：未开启确认/答复/表格时保持极简一行） -->
        <el-form-item class="compact-strategy-item">
          <template #label>
            <span class="label-with-tip">
              <span>{{ t('确认与答复') }}</span>
              <el-tooltip :content="t('强制确认将在登录后自动弹出，支持点击「稍后处理」收起至顶部不可关闭提醒条直至完成')" placement="top">
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </span>
          </template>
          <div class="interaction-panel">
            <div class="inline-control-row">
              <el-radio-group v-model="form.confirmMode" size="small" @change="handleConfirmModeChange">
                <el-radio-button value="none">{{ t('无需确认') }}</el-radio-button>
                <el-radio-button value="optional">{{ t('可选确认') }}</el-radio-button>
                <el-radio-button value="required">{{ t('强制确认') }}</el-radio-button>
              </el-radio-group>

              <span class="inline-divider"></span>

              <div class="inline-toggle-group">
                <el-switch
                  :model-value="form.replyMode !== 'disabled'"
                  size="small"
                  @update:model-value="handleToggleTextReply"
                />
                <span class="toggle-text">{{ t('文字答复') }}</span>
                <el-radio-group
                  v-if="form.replyMode !== 'disabled'"
                  v-model="form.replyMode"
                  size="small"
                  class="ml-1"
                >
                  <el-radio-button value="optional">{{ t('可选') }}</el-radio-button>
                  <el-radio-button value="required">{{ t('必填') }}</el-radio-button>
                </el-radio-group>
              </div>
            </div>

            <!-- 仅开启确认、文字答复或已添加可回填表格时，渐进展示关联配置 -->
            <div v-if="hasInteractionEnabled" class="interaction-expand-card">
              <div class="expand-top-row">
                <div class="inline-control-row">
                  <span class="inline-sub-label with-tip">
                    <span>{{ t('答复对象') }}</span>
                    <el-tooltip :content="t('指定人员需完成确认/答复，其余推送对象仅阅览且不弹强制框；答复人须包含在推送对象内')" placement="top">
                      <CircleAlert :size="12" class="tip-icon" />
                    </el-tooltip>
                  </span>
                  <el-radio-group
                    v-model="form.replyTargetType"
                    size="small"
                    @change="handleReplyTargetTypeChange"
                  >
                    <el-radio-button value="all">{{ t('全部推送对象') }}</el-radio-button>
                    <el-radio-button value="users">{{ t('指定人员') }}</el-radio-button>
                  </el-radio-group>
                </div>

                <button
                  type="button"
                  class="advanced-toggle-btn"
                  @click="advancedStrategyVisible = !advancedStrategyVisible"
                >
                  <span class="advanced-summary">{{ advancedStrategySummary }}</span>
                  <span class="advanced-label">{{ t('高级设置') }}</span>
                  <ChevronUp v-if="advancedStrategyVisible" :size="13" />
                  <ChevronDown v-else :size="13" />
                </button>
              </div>

              <el-form-item
                v-if="form.replyTargetType === 'users'"
                prop="replyTargetUserIds"
                label-width="0"
                class="reply-target-select-item"
              >
                <div class="user-selector-row">
                  <el-select
                    v-model="form.replyTargetUserIds"
                    multiple
                    filterable
                    :remote="form.targetType !== 'users'"
                    :filter-method="form.targetType === 'users' ? handleFilterLocalReplyUsers : undefined"
                    reserve-keyword
                    collapse-tags
                    collapse-tags-tooltip
                    :max-collapse-tags="6"
                    :remote-method="form.targetType !== 'users' ? handleSearchReplyUsers : undefined"
                    :loading="loadingReplyUsers"
                    :disabled="form.targetType === 'users' && form.targetUserIds.length === 0"
                    :placeholder="replyUserSelectPlaceholder"
                    class="full-width"
                    @visible-change="handleReplyUserDropdownVisible"
                    @change="pruneReplyTargetsOutsidePushScope"
                  >
                    <el-option
                      v-for="user in replyUserSelectOptions"
                      :key="user.userId"
                      :label="user.userName"
                      :value="user.userId"
                    >
                      <div class="user-option-row">
                        <span class="user-option-name">{{ user.userName }}</span>
                        <span class="user-option-meta">
                          <template v-if="user.groupNames && user.groupNames.length > 0">
                            {{ user.groupNames.slice(0, 2).join('、') }}
                          </template>
                          <template v-if="user.email">
                            {{ user.groupNames && user.groupNames.length > 0 ? ' · ' : '' }}{{ user.email }}
                          </template>
                        </span>
                      </div>
                    </el-option>
                  </el-select>
                  <span class="count-chip">
                    {{
                      form.targetType === 'users'
                        ? `${form.replyTargetUserIds.length}/${form.targetUserIds.length}`
                        : t('{count} 人', { count: form.replyTargetUserIds.length })
                    }}
                  </span>
                  <el-button
                    v-if="form.targetType === 'users' && form.targetUserIds.length > 0"
                    size="small"
                    @click="selectAllFromPushTargets"
                  >
                    {{ t('全选推送人') }}
                  </el-button>
                  <el-button
                    v-if="form.replyTargetUserIds.length > 0"
                    size="small"
                    @click="form.replyTargetUserIds = []"
                  >
                    {{ t('清空') }}
                  </el-button>
                </div>
              </el-form-item>

              <div v-if="advancedStrategyVisible" class="advanced-options-grid">
                <div class="adv-field">
                  <span class="inline-sub-label with-tip">
                    <span>{{ t('结果互见') }}</span>
                    <el-tooltip :content="t('控制接收人之间是否可以互相查看确认进度与表格回填内容')" placement="top">
                      <CircleAlert :size="12" class="tip-icon" />
                    </el-tooltip>
                  </span>
                  <el-radio-group v-model="form.responseVisibility" size="small">
                    <el-radio-button value="all_recipients">{{ t('互相可见') }}</el-radio-button>
                    <el-radio-button value="admin_only">{{ t('仅管理员可见') }}</el-radio-button>
                  </el-radio-group>
                </div>
                <div class="adv-field">
                  <span class="inline-sub-label with-tip">
                    <span>{{ t('截止时间') }}</span>
                    <el-tooltip :content="t('到达截止时间后停止强制提醒并禁止提交或修改')" placement="top">
                      <CircleAlert :size="12" class="tip-icon" />
                    </el-tooltip>
                  </span>
                  <el-date-picker
                    v-model="form.deadlineAt"
                    type="datetime"
                    size="small"
                    :placeholder="t('不限时间')"
                    value-format="YYYY-MM-DDTHH:mm:ss.SSSZ"
                    :disabled-date="disablePastDate"
                    clearable
                    class="compact-date-picker"
                  />
                </div>
                <div class="adv-field">
                  <el-switch v-model="form.allowEditAfterSubmit" size="small" />
                  <span class="inline-sub-label">{{ t('提交后允许修改') }}</span>
                </div>
              </div>
            </div>
          </div>
        </el-form-item>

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
            :height="340"
            :placeholder="t('支持 Markdown 格式编写完整公告内容，如标题、列表、代码块、表格与链接...')"
          />
        </el-form-item>

        <el-form-item class="interactive-tables-form-item">
          <template #label>
            <span class="label-with-tip">
              <span>{{ t('可回填表格') }}</span>
              <el-tooltip :content="t('表格将自动展示在公告正文下方，支持自定义回填列、指定答复人与结果互见')" placement="top">
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </span>
          </template>
          <div class="interactive-tables-box">
            <div class="tables-toolbar">
              <el-button
                size="small"
                type="primary"
                plain
                :disabled="form.interactiveTables.length >= 5"
                @click="openCreateInteractiveTable"
              >
                <Table2 :size="14" class="mr-1" />
                <span>{{ t('新建可回填表格') }}</span>
              </el-button>
              <span class="tables-counter">
                {{ form.interactiveTables.length }} / 5
              </span>
            </div>
            <div v-if="form.interactiveTables.length > 0" class="configured-table-list">
              <div
                v-for="(tbl, tIdx) in form.interactiveTables"
                :key="tbl.tableId"
                class="configured-table-card"
              >
                <div class="tbl-card-left">
                  <div class="tbl-title-line">
                    <Table2 :size="14" class="tbl-icon" />
                    <span class="tbl-name">{{ tbl.title }}</span>
                    <el-tag size="small" effect="plain" type="info">
                      {{ tbl.rowResponseMode === 'single_claim' ? t('单人认领') : t('多人协作') }}
                    </el-tag>
                    <el-tag
                      v-if="tbl.responderTargetType === 'users' && (tbl.responderUserIds || []).length > 0"
                      size="small"
                      effect="light"
                      type="warning"
                    >
                      {{ t('本表指定 {count} 人答复', { count: tbl.responderUserIds!.length }) }}
                    </el-tag>
                    <el-tag
                      v-if="getAssignedRowCount(tbl) > 0"
                      size="small"
                      effect="plain"
                      type="primary"
                    >
                      {{ t('{count} 行指定答复人', { count: getAssignedRowCount(tbl) }) }}
                    </el-tag>
                  </div>
                  <div class="tbl-meta-line">
                    <span>{{ t('{rows} 行数据', { rows: tbl.rows.length }) }}</span>
                    <span>·</span>
                    <span>
                      {{
                        t('只读列 {d} / 回填列 {f}', {
                          d: tbl.columns.filter(c => c.role === 'display').length,
                          f: tbl.columns.filter(c => c.role === 'fillable').length,
                        })
                      }}
                    </span>
                    <span v-if="getFillableColumnLabels(tbl).length > 0" class="fillable-preview">
                      · {{ t('回填列：{cols}', { cols: getFillableColumnLabels(tbl).join('、') }) }}
                    </span>
                  </div>
                </div>
                <div class="tbl-card-actions">
                  <el-button link type="primary" size="small" @click="openEditInteractiveTable(tIdx)">
                    {{ t('编辑') }}
                  </el-button>
                  <el-button
                    link
                    type="danger"
                    size="small"
                    :disabled="isTableLockedByResponses(tbl.tableId)"
                    @click="removeInteractiveTable(tIdx)"
                  >
                    {{ t('移除') }}
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </el-form-item>

        <el-form-item class="attachment-form-item">
          <template #label>
            <span class="label-with-tip">
              <span>{{ t('公告附件') }}</span>
              <el-tooltip :content="t('支持 PDF、Office 文档、TXT/Markdown/JSON/YAML、压缩包、图片与常见音视频，单个文件不超过 200MB')" placement="top">
                <CircleAlert :size="13" class="tip-icon" />
              </el-tooltip>
            </span>
          </template>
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
                  size="small"
                  :loading="uploadingCount > 0"
                  :disabled="form.attachments.length + uploadingCount >= ANNOUNCEMENT_ATTACHMENT_MAX_COUNT"
                >
                  <Upload :size="14" class="mr-1" />
                  <span>{{ uploadingCount > 0 ? t('正在上传附件...') : t('上传附件') }}</span>
                </el-button>
              </el-upload>
              <span class="attachment-counter">
                {{ form.attachments.length }} / {{ ANNOUNCEMENT_ATTACHMENT_MAX_COUNT }}
              </span>
            </div>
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
      :width="form.interactiveTables.length > 0 ? '960px' : '780px'"
      top="6vh"
      append-to-body
      destroy-on-close
    >
      <div class="preview-dialog-body">
        <AnnouncementArticle
          :announcement="previewArticleData"
          :preview-mode="true"
          :download-scope="isTeamScoped ? 'team' : 'admin'"
          :scoped-group-id="scopedGroupId"
        />
      </div>
      <template #footer>
        <el-button @click="previewVisible = false">{{ t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <AnnouncementTableBuilderDialog
      v-model="tableBuilderVisible"
      :initial-table="editingTableData"
      :response-usage="responseUsage"
      :source-markdown="form.contentMd"
      :is-team-scoped="isTeamScoped"
      :scoped-group-id="scopedGroupId"
      :target-type="isTeamScoped ? (form.targetType === 'users' ? 'users' : 'groups') : form.targetType"
      :target-group-ids="isTeamScoped ? [scopedGroupId] : form.targetGroupIds"
      :target-user-ids="form.targetUserIds"
      :reply-target-type="form.replyTargetType"
      :reply-target-user-ids="form.replyTargetUserIds"
      :user-directory="userDirectoryMap"
      @save="handleSaveInteractiveTable"
    />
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
import { ChevronDown, ChevronUp, CircleAlert, Download, Eye, Paperclip, Table2, Trash2, Upload } from 'lucide-vue-next';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import MarkdownSplitEditor from '@/components/common/markdown/MarkdownSplitEditor.vue';
import AnnouncementArticle, {
  type AnnouncementArticleData,
} from '@/components/common/notification/AnnouncementArticle.vue';
import AnnouncementTableBuilderDialog from './AnnouncementTableBuilderDialog.vue';
import {
  ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS,
  ANNOUNCEMENT_ATTACHMENT_MAX_COUNT,
  ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_BYTES,
  createAdminAnnouncement,
  createTeamAnnouncement,
  downloadAnnouncementAttachment,
  fetchAdminAnnouncementDetail,
  fetchAdminAnnouncementUsers,
  fetchTeamAnnouncementDetail,
  fetchTeamAnnouncementUsers,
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
  AnnouncementCandidateUser,
  AnnouncementConfirmMode,
  AnnouncementInteractiveTable,
  AnnouncementLevel,
  AnnouncementPublishMode,
  AnnouncementReplyMode,
  AnnouncementReplyTargetType,
  AnnouncementResponseUsage,
  AnnouncementResponseVisibility,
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
const advancedStrategyVisible = ref(false);
const editingStatus = ref<AnnouncementStatus | null>(null);
const responseUsage = ref<AnnouncementResponseUsage | null>(null);
const tableBuilderVisible = ref(false);
const editingTableIndex = ref<number>(-1);
const editingTableData = ref<AnnouncementInteractiveTable | null>(null);
const uploadingTasks = ref<Array<{ id: string; fileName: string; size: number; percent: number }>>([]);
const uploadingCount = computed(() => uploadingTasks.value.length);
const downloadingFileId = ref('');
const attachmentAccept = ANNOUNCEMENT_ATTACHMENT_ALLOWED_EXTENSIONS.join(',');

const loadingPushUsers = ref(false);
const loadingReplyUsers = ref(false);
const pushUserOptions = ref<AnnouncementCandidateUser[]>([]);
const replyUserOptions = ref<AnnouncementCandidateUser[]>([]);
const replyLocalKeyword = ref('');
const userDirectoryMap = reactive<Record<string, AnnouncementCandidateUser>>({});
let pushSearchTimer: ReturnType<typeof setTimeout> | null = null;
let replySearchTimer: ReturnType<typeof setTimeout> | null = null;

const form = reactive<{
  title: string;
  summary: string;
  contentMd: string;
  attachments: AnnouncementAttachmentItem[];
  targetType: AnnouncementTargetType;
  targetGroupIds: string[];
  targetUserIds: string[];
  level: AnnouncementLevel;
  showBanner: boolean;
  bannerExpireAt: string | null;
  forcePopup: boolean;
  confirmMode: AnnouncementConfirmMode;
  replyMode: AnnouncementReplyMode;
  replyTargetType: AnnouncementReplyTargetType;
  replyTargetUserIds: string[];
  responseVisibility: AnnouncementResponseVisibility;
  deadlineAt: string | null;
  allowEditAfterSubmit: boolean;
  interactiveTables: AnnouncementInteractiveTable[];
  publishMode: AnnouncementPublishMode;
  scheduledAt: string | null;
}>({
  title: '',
  summary: '',
  contentMd: '',
  attachments: [],
  targetType: 'all',
  targetGroupIds: [],
  targetUserIds: [],
  level: 'info',
  showBanner: false,
  bannerExpireAt: null,
  forcePopup: false,
  confirmMode: 'none',
  replyMode: 'disabled',
  replyTargetType: 'all',
  replyTargetUserIds: [],
  responseVisibility: 'all_recipients',
  deadlineAt: null,
  allowEditAfterSubmit: true,
  interactiveTables: [],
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
        if (!isTeamScoped.value && form.targetType === 'groups' && (!value || value.length === 0)) {
          callback(new Error(t('请至少选择一个目标团队')));
          return;
        }
        callback();
      },
      trigger: 'change',
    },
  ],
  targetUserIds: [
    {
      validator: (_rule, value: string[], callback) => {
        if (form.targetType === 'users' && (!value || value.length === 0)) {
          callback(new Error(t('请至少选择一位推送成员')));
          return;
        }
        callback();
      },
      trigger: 'change',
    },
  ],
  replyTargetUserIds: [
    {
      validator: (_rule, value: string[], callback) => {
        if (form.replyTargetType === 'users') {
          if (!value || value.length === 0) {
            callback(new Error(t('请至少选择一位答复指定人')));
            return;
          }
          if (form.targetType === 'users') {
            const pushSet = new Set(form.targetUserIds);
            const invalid = value.filter(uid => !pushSet.has(uid));
            if (invalid.length > 0) {
              callback(new Error(t('答复指定人必须包含在推送对象范围内')));
              return;
            }
          }
        }
        callback();
      },
      trigger: 'change',
    },
  ],
  contentMd: [
    {
      validator: (_rule, value: string, callback) => {
        if ((!value || !value.trim()) && form.interactiveTables.length === 0) {
          callback(new Error(t('请输入公告正文或至少添加一张可回填表格')));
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
  const effectiveTargetType: AnnouncementTargetType = isTeamScoped.value
    ? (form.targetType === 'users' ? 'users' : 'groups')
    : form.targetType;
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
    targetUserSnapshots: form.targetUserIds.map(uid => ({
      userId: uid,
      userName: userDirectoryMap[uid]?.userName || uid,
    })),
    forcePopup: form.confirmMode === 'required',
    confirmMode: form.confirmMode,
    replyMode: form.replyMode,
    replyTargetType: form.replyTargetType,
    replyTargetUserSnapshots: form.replyTargetUserIds.map(uid => ({
      userId: uid,
      userName: userDirectoryMap[uid]?.userName || uid,
    })),
    responseVisibility: form.responseVisibility,
    deadlineAt: form.deadlineAt,
    allowEditAfterSubmit: form.allowEditAfterSubmit,
    interactiveTables: form.interactiveTables,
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

const registerUsersToDirectory = (users: AnnouncementCandidateUser[]) => {
  for (const user of users) {
    if (!user?.userId) continue;
    const prev = userDirectoryMap[user.userId];
    userDirectoryMap[user.userId] = {
      userId: user.userId,
      userName: user.userName || prev?.userName || user.userId,
      email: user.email || prev?.email || '',
      groupNames: user.groupNames && user.groupNames.length > 0
        ? user.groupNames
        : (prev?.groupNames || []),
    };
  }
};

// 合并当前搜索列表与已选用户（防止搜索关键词切换后已选标签回退显示 ID）
const pushUserSelectOptions = computed<AnnouncementCandidateUser[]>(() => {
  const map = new Map<string, AnnouncementCandidateUser>();
  for (const uid of form.targetUserIds) {
    const cached = userDirectoryMap[uid];
    if (cached) {
      map.set(uid, cached);
    }
  }
  for (const item of pushUserOptions.value) {
    map.set(item.userId, item);
  }
  return Array.from(map.values());
});

// 答复指定人候选列表：推送对象为指定人时严格限定在推送指定人子集内（并支持姓名/邮箱/团队模糊过滤）
const replyUserSelectOptions = computed<AnnouncementCandidateUser[]>(() => {
  if (form.targetType === 'users') {
    const allPush = form.targetUserIds.map(uid => (
      userDirectoryMap[uid] || { userId: uid, userName: uid, email: '', groupNames: [] }
    ));
    const kw = replyLocalKeyword.value.trim().toLowerCase();
    if (!kw) return allPush;
    const selectedSet = new Set(form.replyTargetUserIds);
    return allPush.filter(user =>
      selectedSet.has(user.userId) ||
      user.userName.toLowerCase().includes(kw) ||
      (user.email || '').toLowerCase().includes(kw) ||
      (user.groupNames || []).some(g => g.toLowerCase().includes(kw))
    );
  }
  const map = new Map<string, AnnouncementCandidateUser>();
  for (const uid of form.replyTargetUserIds) {
    const cached = userDirectoryMap[uid];
    if (cached) {
      map.set(uid, cached);
    }
  }
  for (const item of replyUserOptions.value) {
    map.set(item.userId, item);
  }
  return Array.from(map.values());
});

const handleFilterLocalReplyUsers = (query: string) => {
  replyLocalKeyword.value = query || '';
};

const replyUserSelectPlaceholder = computed(() => {
  if (form.targetType === 'users') {
    return form.targetUserIds.length === 0
      ? t('请先在上方选择推送指定人')
      : t('从已选推送成员中搜索并多选答复指定人');
  }
  if (form.targetType === 'groups') {
    return t('输入用户名或邮箱模糊搜索所选团队成员并多选');
  }
  return t('输入用户名或邮箱模糊搜索并多选答复指定人');
});

const fetchPushCandidateUsers = async (keyword = '') => {
  loadingPushUsers.value = true;
  try {
    const res = isTeamScoped.value
      ? await fetchTeamAnnouncementUsers({
        groupId: props.scopedGroupId,
        keyword: keyword.trim() || undefined,
        limit: 200,
      })
      : await fetchAdminAnnouncementUsers({
        keyword: keyword.trim() || undefined,
        limit: 200,
      });
    const list = res.data || [];
    registerUsersToDirectory(list);
    pushUserOptions.value = list;
  } catch {
    // 忽略瞬时异常
  } finally {
    loadingPushUsers.value = false;
  }
};

const fetchReplyCandidateUsers = async (keyword = '') => {
  if (form.targetType === 'users') {
    return;
  }
  loadingReplyUsers.value = true;
  try {
    if (isTeamScoped.value) {
      const res = await fetchTeamAnnouncementUsers({
        groupId: props.scopedGroupId,
        keyword: keyword.trim() || undefined,
        limit: 200,
      });
      const list = res.data || [];
      registerUsersToDirectory(list);
      replyUserOptions.value = list;
      return;
    }
    const groupIds = form.targetType === 'groups' ? form.targetGroupIds : undefined;
    if (form.targetType === 'groups' && (!groupIds || groupIds.length === 0)) {
      replyUserOptions.value = [];
      return;
    }
    const res = await fetchAdminAnnouncementUsers({
      keyword: keyword.trim() || undefined,
      groupIds,
      limit: 200,
    });
    const list = res.data || [];
    registerUsersToDirectory(list);
    replyUserOptions.value = list;
  } catch {
    // 忽略瞬时异常
  } finally {
    loadingReplyUsers.value = false;
  }
};

const handleSearchPushUsers = (query: string) => {
  if (pushSearchTimer) clearTimeout(pushSearchTimer);
  pushSearchTimer = setTimeout(() => {
    void fetchPushCandidateUsers(query);
  }, 220);
};

const handleSearchReplyUsers = (query: string) => {
  if (form.targetType === 'users') return;
  if (replySearchTimer) clearTimeout(replySearchTimer);
  replySearchTimer = setTimeout(() => {
    void fetchReplyCandidateUsers(query);
  }, 220);
};

const handlePushUserDropdownVisible = (visible: boolean) => {
  if (visible && pushUserOptions.value.length === 0) {
    void fetchPushCandidateUsers('');
  }
};

const handleReplyUserDropdownVisible = (visible: boolean) => {
  if (!visible) {
    replyLocalKeyword.value = '';
    return;
  }
  if (form.targetType !== 'users') {
    void fetchReplyCandidateUsers('');
  }
};

const pruneTableRespondersOutsideScope = (allowedSet: Set<string>) => {
  let prunedTotal = 0;
  for (const tbl of form.interactiveTables) {
    if (tbl.responderTargetType === 'users' && Array.isArray(tbl.responderUserIds)) {
      const next = tbl.responderUserIds.filter(uid => allowedSet.has(uid));
      if (next.length !== tbl.responderUserIds.length) {
        prunedTotal += tbl.responderUserIds.length - next.length;
        tbl.responderUserIds = next;
        tbl.responderUserSnapshots = (tbl.responderUserSnapshots || []).filter(u =>
          allowedSet.has(u.userId)
        );
        if (next.length === 0) {
          tbl.responderTargetType = 'all';
        }
      }
    }
    const rowAllowedSet =
      tbl.responderTargetType === 'users' && (tbl.responderUserIds || []).length > 0
        ? new Set(tbl.responderUserIds)
        : allowedSet;
    for (const row of tbl.rows || []) {
      if (Array.isArray(row.assigneeUserIds) && row.assigneeUserIds.length > 0) {
        const nextRowAssignees = row.assigneeUserIds.filter(uid => rowAllowedSet.has(uid));
        if (nextRowAssignees.length !== row.assigneeUserIds.length) {
          prunedTotal += row.assigneeUserIds.length - nextRowAssignees.length;
          row.assigneeUserIds = nextRowAssignees;
          row.assigneeUserSnapshots = (row.assigneeUserSnapshots || []).filter(u =>
            rowAllowedSet.has(u.userId)
          );
        }
      }
    }
  }
  if (prunedTotal > 0) {
    ElMessage.info(t('已同步移除可回填表格中超出新推送/答复范围的指定答复人'));
  }
};

const pruneReplyTargetsOutsidePushScope = async () => {
  if (form.targetType === 'users') {
    const pushSet = new Set(form.targetUserIds);
    if (form.replyTargetType === 'users' && form.replyTargetUserIds.length > 0) {
      const removed = form.replyTargetUserIds.filter(uid => !pushSet.has(uid));
      if (removed.length > 0) {
        form.replyTargetUserIds = form.replyTargetUserIds.filter(uid => pushSet.has(uid));
        const names = removed.map(uid => userDirectoryMap[uid]?.userName || uid).join('、');
        ElMessage.info(t('已自动移除不在推送对象内的答复指定人：{names}', { names }));
      }
    }
    const tableScope =
      form.replyTargetType === 'users' && form.replyTargetUserIds.length > 0
        ? new Set(form.replyTargetUserIds)
        : pushSet;
    pruneTableRespondersOutsideScope(tableScope);
    return;
  }

  if (form.targetType === 'groups') {
    const groupIds = isTeamScoped.value ? [props.scopedGroupId] : form.targetGroupIds;
    if (groupIds.length === 0) {
      form.replyTargetUserIds = [];
      pruneTableRespondersOutsideScope(new Set());
      return;
    }
    try {
      const res = isTeamScoped.value
        ? await fetchTeamAnnouncementUsers({ groupId: props.scopedGroupId, limit: 500 })
        : await fetchAdminAnnouncementUsers({ groupIds, limit: 500 });
      const allowedList = res.data || [];
      registerUsersToDirectory(allowedList);
      replyUserOptions.value = allowedList;
      const allowedSet = new Set(allowedList.map(u => u.userId));
      if (form.replyTargetType === 'users' && form.replyTargetUserIds.length > 0) {
        const removed = form.replyTargetUserIds.filter(uid => !allowedSet.has(uid));
        if (removed.length > 0) {
          form.replyTargetUserIds = form.replyTargetUserIds.filter(uid => allowedSet.has(uid));
          const names = removed.map(uid => userDirectoryMap[uid]?.userName || uid).join('、');
          ElMessage.info(t('已自动移除不在所选团队内的答复指定人：{names}', { names }));
        }
      }
      const tableScope =
        form.replyTargetType === 'users' && form.replyTargetUserIds.length > 0
          ? new Set(form.replyTargetUserIds)
          : allowedSet;
      pruneTableRespondersOutsideScope(tableScope);
    } catch {
      // 忽略异常，提交时由服务端兜底校验
    }
    return;
  }

  if (form.replyTargetType === 'users' && form.replyTargetUserIds.length > 0) {
    pruneTableRespondersOutsideScope(new Set(form.replyTargetUserIds));
  }
};

const handleTargetTypeChange = () => {
  if (form.targetType === 'users' && pushUserOptions.value.length === 0) {
    void fetchPushCandidateUsers('');
  }
  void pruneReplyTargetsOutsidePushScope();
};

const handleTargetGroupsChange = () => {
  void pruneReplyTargetsOutsidePushScope();
};

const handleTargetUsersChange = () => {
  void pruneReplyTargetsOutsidePushScope();
};

const handleReplyTargetTypeChange = () => {
  if (form.replyTargetType === 'users') {
    if (
      form.confirmMode === 'none' &&
      form.replyMode === 'disabled' &&
      form.interactiveTables.length === 0
    ) {
      form.replyMode = 'optional';
    }
    if (form.targetType !== 'users') {
      void fetchReplyCandidateUsers('');
    }
    void pruneReplyTargetsOutsidePushScope();
  }
};

const selectAllPushCandidates = () => {
  const merged = new Set(form.targetUserIds);
  for (const u of pushUserOptions.value) {
    merged.add(u.userId);
  }
  form.targetUserIds = Array.from(merged);
};

const clearPushUsers = () => {
  form.targetUserIds = [];
  void pruneReplyTargetsOutsidePushScope();
};

const selectAllFromPushTargets = () => {
  form.replyTargetUserIds = [...form.targetUserIds];
};

const hasInteractionEnabled = computed(() => {
  return (
    form.confirmMode !== 'none' ||
    form.replyMode !== 'disabled' ||
    form.interactiveTables.length > 0
  );
});

const advancedStrategySummary = computed(() => {
  const parts: string[] = [];
  parts.push(form.responseVisibility === 'admin_only' ? t('仅管理员可见') : t('互相可见'));
  if (form.deadlineAt) {
    parts.push(dayjs(form.deadlineAt).format('MM-DD HH:mm'));
  }
  if (!form.allowEditAfterSubmit) {
    parts.push(t('不可修改'));
  }
  return parts.join(' · ');
});

const handleToggleTextReply = (enabled: string | number | boolean) => {
  if (enabled) {
    if (form.replyMode === 'disabled') {
      form.replyMode = 'optional';
    }
  } else {
    form.replyMode = 'disabled';
  }
};

const handleConfirmModeChange = (mode: string | number | boolean | undefined) => {
  form.forcePopup = mode === 'required';
};

const getFillableColumnLabels = (tbl: AnnouncementInteractiveTable) => {
  return (tbl.columns || []).filter(c => c.role === 'fillable').map(c => c.label);
};

const getAssignedRowCount = (tbl: AnnouncementInteractiveTable) => {
  return (tbl.rows || []).filter(r => (r.assigneeUserIds || []).length > 0).length;
};

const isTableLockedByResponses = (tableId: string) => {
  return Boolean(responseUsage.value?.tableIds?.includes(tableId));
};

const openCreateInteractiveTable = () => {
  if (form.interactiveTables.length >= 5) {
    ElMessage.warning(t('单条公告最多支持 5 张可回填表格'));
    return;
  }
  editingTableIndex.value = -1;
  editingTableData.value = null;
  tableBuilderVisible.value = true;
};

const openEditInteractiveTable = (index: number) => {
  editingTableIndex.value = index;
  editingTableData.value = form.interactiveTables[index] || null;
  tableBuilderVisible.value = true;
};

const handleSaveInteractiveTable = (table: AnnouncementInteractiveTable) => {
  registerUsersToDirectory(
    (table.responderUserSnapshots || []).map(u => ({
      userId: u.userId,
      userName: u.userName,
      email: '',
      groupNames: [],
    }))
  );
  for (const r of table.rows || []) {
    registerUsersToDirectory(
      (r.assigneeUserSnapshots || []).map(u => ({
        userId: u.userId,
        userName: u.userName,
        email: '',
        groupNames: [],
      }))
    );
  }
  if (editingTableIndex.value >= 0) {
    form.interactiveTables.splice(editingTableIndex.value, 1, table);
  } else {
    form.interactiveTables.push(table);
    if (form.confirmMode === 'none') {
      form.confirmMode = 'optional';
    }
  }
};

const removeInteractiveTable = (index: number) => {
  const target = form.interactiveTables[index];
  if (!target || isTableLockedByResponses(target.tableId)) return;
  form.interactiveTables.splice(index, 1);
  const anchorPattern = new RegExp(`\\n*:::table\\[${target.tableId}\\]:::\\n*`, 'g');
  form.contentMd = form.contentMd.replace(anchorPattern, '\n\n').trim();
};

const cloneTablesForCopy = (
  tables: AnnouncementInteractiveTable[],
  contentMd: string
): { clonedTables: AnnouncementInteractiveTable[]; updatedMd: string } => {
  let nextMd = contentMd;
  const genCopyId = (prefix: string) =>
    `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  const clonedTables = (tables || []).map(tbl => {
    const nextTableId = genCopyId('tbl');
    nextMd = nextMd.replaceAll(`:::table[${tbl.tableId}]:::`, `:::table[${nextTableId}]:::`);
    const colIdMap = new Map<string, string>();
    const columns = (tbl.columns || []).map(col => {
      const nextColId = genCopyId('col');
      colIdMap.set(col.colId, nextColId);
      return {
        ...col,
        colId: nextColId,
        options: Array.isArray(col.options) ? [...col.options] : [],
      };
    });
    const rows = (tbl.rows || [])
      .filter(row => !row.isArchived)
      .map(row => {
        const nextCells: Record<string, string> = {};
        for (const [oldColId, val] of Object.entries(row.cells || {})) {
          const mappedId = colIdMap.get(oldColId);
          if (mappedId) {
            nextCells[mappedId] = val;
          }
        }
        return {
          rowId: genCopyId('row'),
          cells: nextCells,
          assigneeUserIds: Array.isArray(row.assigneeUserIds) ? [...row.assigneeUserIds] : [],
          assigneeUserSnapshots: Array.isArray(row.assigneeUserSnapshots)
            ? [...row.assigneeUserSnapshots]
            : [],
          isArchived: false,
        };
      });
    return {
      ...tbl,
      tableId: nextTableId,
      columns,
      rows,
    };
  });
  return { clonedTables, updatedMd: nextMd };
};

const resetForm = () => {
  editingStatus.value = null;
  responseUsage.value = null;
  advancedStrategyVisible.value = false;
  uploadingTasks.value = [];
  downloadingFileId.value = '';
  form.title = '';
  form.summary = '';
  form.contentMd = '';
  form.attachments = [];
  form.targetType = isTeamScoped.value ? 'groups' : 'all';
  form.targetGroupIds = isTeamScoped.value ? [props.scopedGroupId] : [];
  form.targetUserIds = [];
  form.level = 'info';
  form.showBanner = false;
  form.bannerExpireAt = null;
  form.forcePopup = false;
  form.confirmMode = 'none';
  form.replyMode = 'disabled';
  form.replyTargetType = 'all';
  form.replyTargetUserIds = [];
  form.responseVisibility = 'all_recipients';
  form.deadlineAt = null;
  form.allowEditAfterSubmit = true;
  form.interactiveTables = [];
  form.publishMode = 'now';
  form.scheduledAt = null;
  pushUserOptions.value = [];
  replyUserOptions.value = [];
};

const applyAnnouncementToForm = (detail: AdminAnnouncementItem, isCopy: boolean) => {
  editingStatus.value = isCopy ? null : detail.status;
  responseUsage.value = isCopy ? null : (detail.responseUsage || null);
  form.title = isCopy ? `${detail.title} (${t('副本')})` : detail.title;
  form.summary = detail.summary || '';
  const rawContentMd = detail.contentMd || '';
  const rawTables = (detail.interactiveTables || []) as AnnouncementInteractiveTable[];
  if (isCopy && rawTables.length > 0) {
    const { clonedTables, updatedMd } = cloneTablesForCopy(rawTables, rawContentMd);
    form.contentMd = updatedMd;
    form.interactiveTables = clonedTables;
  } else {
    form.contentMd = rawContentMd;
    form.interactiveTables = JSON.parse(JSON.stringify(rawTables)) as AnnouncementInteractiveTable[];
  }
  form.attachments = (detail.attachments || []).map(item => ({ ...item }));
  form.targetType = isTeamScoped.value
    ? (detail.targetType === 'users' ? 'users' : 'groups')
    : (detail.targetType || 'all');
  form.targetGroupIds = isTeamScoped.value
    ? (isCopy ? [props.scopedGroupId] : [...(detail.targetGroupIds || [props.scopedGroupId])])
    : [...(detail.targetGroupIds || [])];
  form.targetUserIds = [...(detail.targetUserIds || [])];
  registerUsersToDirectory(
    (detail.targetUserSnapshots || []).map(u => ({
      userId: u.userId,
      userName: u.userName,
      email: '',
      groupNames: [],
    }))
  );
  registerUsersToDirectory(
    (detail.replyTargetUserSnapshots || []).map(u => ({
      userId: u.userId,
      userName: u.userName,
      email: '',
      groupNames: [],
    }))
  );
  for (const tbl of rawTables) {
    registerUsersToDirectory(
      (tbl.responderUserSnapshots || []).map(u => ({
        userId: u.userId,
        userName: u.userName,
        email: '',
        groupNames: [],
      }))
    );
    for (const r of tbl.rows || []) {
      registerUsersToDirectory(
        (r.assigneeUserSnapshots || []).map(u => ({
          userId: u.userId,
          userName: u.userName,
          email: '',
          groupNames: [],
        }))
      );
    }
  }
  form.level = detail.level || 'info';
  form.showBanner = Boolean(detail.showBanner);
  form.bannerExpireAt = detail.bannerExpireAt || null;
  const resolvedConfirmMode: AnnouncementConfirmMode = detail.confirmMode
    ? detail.confirmMode
    : (detail.forcePopup ? 'required' : 'none');
  form.confirmMode = resolvedConfirmMode;
  form.forcePopup = resolvedConfirmMode === 'required';
  form.replyMode = detail.replyMode || 'disabled';
  form.replyTargetType = detail.replyTargetType || 'all';
  form.replyTargetUserIds = [...(detail.replyTargetUserIds || [])];
  form.responseVisibility = detail.responseVisibility || 'all_recipients';
  form.deadlineAt = isCopy ? null : (detail.deadlineAt || null);
  form.allowEditAfterSubmit = detail.allowEditAfterSubmit !== false;
  advancedStrategyVisible.value = Boolean(
    form.responseVisibility === 'admin_only' ||
    form.deadlineAt ||
    !form.allowEditAfterSubmit
  );
  if (form.targetType === 'users') {
    void fetchPushCandidateUsers('');
  }
  if (form.replyTargetType === 'users' && form.targetType !== 'users') {
    void fetchReplyCandidateUsers('');
  }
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
    : form.targetType === 'users'
      ? t('指定成员（{count} 人）', { count: form.targetUserIds.length })
      : t('指定团队（{count} 个）', { count: isTeamScoped.value ? 1 : form.targetGroupIds.length });
  const features: string[] = [];
  if (form.showBanner) features.push(t('顶部横幅提醒'));
  if (form.confirmMode === 'required') features.push(t('必须强制确认'));
  else if (form.confirmMode === 'optional') features.push(t('支持确认'));
  if (form.replyMode !== 'disabled') features.push(form.replyMode === 'required' ? t('必填回复') : t('支持回复'));
  if (form.replyTargetType === 'users') {
    features.push(t('指定 {count} 人答复', { count: form.replyTargetUserIds.length }));
  }
  if (form.interactiveTables.length > 0) {
    features.push(t('{count} 张可回填表格', { count: form.interactiveTables.length }));
  }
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
  } catch (invalidFields) {
    if (invalidFields && typeof invalidFields === 'object') {
      const firstKey = Object.keys(invalidFields as Record<string, unknown>)[0];
      if (firstKey) {
        formRef.value.scrollToField(firstKey);
        const list = (invalidFields as Record<string, Array<{ message?: string }>>)[firstKey];
        if (list?.[0]?.message) {
          ElMessage.warning(list[0].message);
        }
      }
    }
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

  const effectiveTargetType: AnnouncementTargetType = isTeamScoped.value
    ? (form.targetType === 'users' ? 'users' : 'groups')
    : form.targetType;
  const payload: SaveAnnouncementPayload = {
    title: form.title.trim(),
    summary: form.summary.trim(),
    contentMd: form.contentMd,
    targetType: effectiveTargetType,
    targetGroupIds: isTeamScoped.value
      ? (form.targetGroupIds.length > 0 ? form.targetGroupIds : [props.scopedGroupId])
      : (effectiveTargetType === 'groups' ? form.targetGroupIds : []),
    targetUserIds: effectiveTargetType === 'users' ? form.targetUserIds : [],
    level: form.level,
    showBanner: form.showBanner,
    bannerExpireAt: form.showBanner ? form.bannerExpireAt : null,
    forcePopup: form.confirmMode === 'required',
    confirmMode: form.confirmMode,
    replyMode: form.replyMode,
    replyTargetType: form.replyTargetType,
    replyTargetUserIds: form.replyTargetType === 'users' ? form.replyTargetUserIds : [],
    responseVisibility: form.responseVisibility,
    deadlineAt: form.deadlineAt || null,
    allowEditAfterSubmit: form.allowEditAfterSubmit,
    interactiveTables: form.interactiveTables,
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
    handleVisibleChange(false);
    emit('saved');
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

  .label-with-tip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .tip-icon {
    color: var(--text-tertiary);
    cursor: help;
    flex-shrink: 0;
    transition: color 0.15s;

    &:hover {
      color: var(--el-color-primary);
    }
  }

  .compact-strategy-item {
    :deep(.el-form-item__content) {
      display: block;
    }
  }

  .inline-control-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 10px;
  }

  .inline-divider {
    width: 1px;
    height: 16px;
    background: var(--el-border-color);
  }

  .inline-sub-label {
    font-size: 12.5px;
    color: var(--text-secondary);
    white-space: nowrap;

    &.with-tip {
      display: inline-flex;
      align-items: center;
      gap: 4px;
    }
  }

  .inline-toggle-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;

    .toggle-text {
      font-size: 13px;
      color: var(--text-primary);
    }
  }

  .compact-date-picker {
    width: 210px;
  }

  .count-chip {
    font-size: 12px;
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
  }

  .interaction-panel {
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
  }

  .interaction-expand-card {
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--el-fill-color-lighter);
    border: 1px solid var(--el-border-color-lighter);
    display: flex;
    flex-direction: column;
    gap: 10px;

    .expand-top-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px 12px;
    }

    .advanced-toggle-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: none;
      background: transparent;
      color: var(--el-color-primary);
      font-size: 12px;
      cursor: pointer;
      padding: 2px 4px;
      border-radius: 4px;

      &:hover {
        background: var(--el-color-primary-light-9);
      }

      .advanced-summary {
        color: var(--text-tertiary);
        margin-right: 4px;
      }

      .advanced-label {
        font-weight: 500;
      }
    }

    .reply-target-select-item {
      margin-bottom: 0;

      :deep(.el-form-item__content) {
        display: block;
      }
    }

    .advanced-options-grid {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 20px;
      padding-top: 8px;
      border-top: 1px dashed var(--el-border-color-lighter);

      .adv-field {
        display: inline-flex;
        align-items: center;
        gap: 8px;
      }
    }
  }

  .user-selector-wrap {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .user-selector-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
  }

  .interactive-tables-form-item {
    :deep(.el-form-item__content) {
      display: block;
    }

    .interactive-tables-box {
      padding: 12px 14px;
      border-radius: 6px;
      border: 1px dashed var(--el-border-color);
      background: var(--el-fill-color-lighter);
      display: flex;
      flex-direction: column;
      gap: 10px;

      .tables-toolbar {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;

        .tables-counter {
          font-size: 12px;
          color: var(--text-secondary);
        }
      }

      .configured-table-list {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .configured-table-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 9px 12px;
        border-radius: 6px;
        background: var(--bg-primary);
        border: 1px solid var(--el-border-color-lighter);

        .tbl-card-left {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          flex: 1;

          .tbl-title-line {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;

            .tbl-icon {
              color: var(--el-color-primary);
            }

            .tbl-name {
              font-size: 13px;
              font-weight: 600;
              color: var(--text-primary);
            }
          }

          .tbl-meta-line {
            display: flex;
            align-items: center;
            flex-wrap: wrap;
            gap: 6px;
            font-size: 12px;
            color: var(--text-secondary);

            .fillable-preview {
              color: var(--el-color-primary);
            }
          }
        }

        .tbl-card-actions {
          display: flex;
          align-items: center;
          gap: 4px;
          flex-shrink: 0;
        }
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

.group-option-row,
.user-option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .group-option-meta,
  .user-option-meta {
    font-size: 12px;
    color: var(--text-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 55%;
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

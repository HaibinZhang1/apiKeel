<template>
  <div v-loading="loading" class="project-group">
    <div class="d-flex">
      <!-- 左侧团队列表 -->
      <div class="side-menu-container">
        <div class="menu-title f-mid">{{ t('团队列表') }}</div>
        <div class="search-ElMessageBox">
          <el-input v-model="searchText" :placeholder="t('搜索团队')" clearable :prefix-icon="Search" />
        </div>
        <div class="group-title f-mid">
          <div>{{ isSystemAdmin ? t('全部团队') : t('我的团队') }} ({{ filteredGroupList.length }})</div>
          <el-icon v-if="isSystemAdmin" :title="t('创建团队')" class="create-icon" @click="dialogVisible = true">
            <Plus />
          </el-icon>
        </div>
        <el-menu :default-active="selectedGroupId" class="vertical-menu" @select="handleSelectGroup">
          <el-menu-item v-for="item in filteredGroupList" :key="item._id" :index="item._id">
            <div class="group-menu-row">
              <span class="text-ellipsis" :title="item.groupName">{{ item.groupName }}</span>
              <span class="group-module-badge">{{ item.totalModuleCount || 0 }}</span>
            </div>
            <el-icon v-if="isSystemAdmin" class="del-icon" @click.stop="handleDeleteGroup(item._id)">
              <Delete />
            </el-icon>
          </el-menu-item>
        </el-menu>
      </div>

      <!-- 右侧团队详情 -->
      <div class="group-content">
        <!-- 空状态 -->
        <div v-if="groupList.length === 0 && !loading" class="empty-state-card">
          <div class="illustration-wrapper">
            <el-icon :size="80" color="var(--el-color-primary)">
              <User />
            </el-icon>
          </div>
          <h2 class="prompt-title">{{ isSystemAdmin ? t('开始创建您的第一个团队') : t('暂未加入任何团队') }}</h2>
          <p class="prompt-subtitle">
            {{ isSystemAdmin ? t('点击下方按钮立即创建团队，按项目组统一管理微服务模块与成员') : t('请联系系统管理员将您的账号分配至对应团队') }}
          </p>
          <el-button v-if="isSystemAdmin" :icon="Plus" type="success" @click="dialogVisible = true">{{ t('创建团队') }}</el-button>
        </div>

        <!-- 团队详情多页签 -->
        <div v-else-if="groupInfo" class="group-detail-wrap">
          <div class="group-detail-header">
            <div>
              <div class="d-flex a-center" style="gap: 8px;">
                <h3 class="group-detail-title">{{ groupInfo.groupName }}</h3>
                <el-tag v-if="isSystemAdmin" size="small" type="danger" effect="light">{{ t('系统管理员') }}</el-tag>
                <el-tag v-else-if="canManageCurrentGroup" size="small" type="primary" effect="light">{{ t('团队管理员') }}</el-tag>
                <el-tag v-else size="small" type="info" effect="plain">{{ t('仅查看') }}</el-tag>
              </div>
              <div class="f-xs gray-500 mt-1">
                <span>{{ `${t('由')}【${groupInfo.creator.userName}】${t('创建于')} ${dayjs(groupInfo.createdAt).format('YYYY-MM-DD HH:mm')}` }}</span>
                <span v-if="groupInfo.updator" class="ml-3">{{ `${t('由')}【${groupInfo.updator.userName}】${t('更新于')} ${dayjs(groupInfo.updatedAt).format('YYYY-MM-DD HH:mm')}` }}</span>
              </div>
            </div>
          </div>

          <el-tabs v-model="activeDetailTab" class="group-detail-tabs">
            <!-- 页签 1：成员与配置 -->
            <el-tab-pane :label="`${t('成员与配置')} (${groupInfo.members.length})`" name="members">
              <el-form :model="groupInfo" label-width="auto" label-position="top" @submit.prevent>
                <el-row :gutter="20">
                  <el-col :span="12">
                    <el-form-item :label="t('团队名称')">
                      <el-input v-model="groupInfo.groupName" :disabled="!canManageCurrentGroup" show-word-limit maxlength="50" />
                    </el-form-item>
                  </el-col>
                  <el-col :span="12">
                    <el-form-item :label="t('团队邀请限制')">
                      <el-checkbox v-model="groupInfo.isAllowInvite" :disabled="!canManageCurrentGroup">
                        {{ t('允许作为协防团队关联到其他模块') }}
                      </el-checkbox>
                    </el-form-item>
                  </el-col>
                </el-row>

                <el-form-item :label="t('团队描述')">
                  <el-input v-model="groupInfo.description" :disabled="!canManageCurrentGroup" type="textarea" :rows="2" show-word-limit maxlength="255" />
                </el-form-item>

                <el-form-item v-if="canManageCurrentGroup">
                  <el-button
                    type="primary"
                    :title="isEdited ? '' : t('修改数据后可以保存')"
                    :disabled="!isEdited"
                    @click="handleSaveGroupInfo"
                  >{{ t('保存基本信息') }}</el-button>
                  <el-button v-if="isSystemAdmin" type="danger" plain class="ml-2" @click="handleDeleteGroup(groupInfo!._id)">
                    {{ t('删除团队') }}
                  </el-button>
                </el-form-item>
              </el-form>

              <!-- 团队成员管理 -->
              <el-divider content-position="left">{{ t('团队成员') }} ({{ groupInfo.members.length }})</el-divider>
              <div class="member-toolbar mb-2">
                <div class="f-xs gray-500">
                  {{ canManageCurrentGroup ? t('权限修改和成员增删立即生效，自动同步至本团队所有模块') : t('团队成员列表（仅团队管理员或系统管理员可增删成员）') }}
                </div>
                <div v-if="canManageCurrentGroup" class="member-toolbar__actions">
                  <el-popover
                    :visible="popoverVisible"
                    placement="bottom-end"
                    :width="320"
                  >
                    <template #reference>
                      <el-button size="small" :icon="Plus" @click.stop="popoverVisible = true, popoverVisibleId = ''">
                        {{ t('拉入已有用户') }}
                      </el-button>
                    </template>
                    <template #default>
                      <div @click.stop="">
                        <RemoteSelector
                          v-if="popoverVisible"
                          v-model="remoteQueryName"
                          :remote-methods="getRemoteUserByName"
                          :loading="loading2"
                          embedded
                          auto-focus
                          :placeholder="t('输入用户名查找用户')"
                        >
                          <RemoteSelectorItem v-for="(item, index) in remoteMembers" :key="index">
                            <div class="d-flex a-center j-between w-100 h-100" @click="handleAddUser(item)">
                              <span>{{ item.userName }}</span>
                            </div>
                          </RemoteSelectorItem>
                          <div v-if="remoteMembers.length === 0" class="d-flex a-center j-center w-100 h-40px gray-500">{{ t('暂无数据') }}</div>
                        </RemoteSelector>
                      </div>
                    </template>
                  </el-popover>
                  <el-button size="small" type="primary" plain @click="openCreateMemberDialog">
                    {{ t('新建成员账号') }}
                  </el-button>
                  <el-button size="small" @click="openImportMemberDialog">
                    {{ t('批量导入成员') }}
                  </el-button>
                </div>
              </div>

              <el-table :data="groupInfo.members" border max-height="360px">
                <el-table-column prop="userName" :label="t('成员名称')" min-width="200" sortable>
                  <template #default="{ row }">
                    <div class="d-flex a-center" style="gap: 6px;">
                      <span>{{ row.userName }}</span>
                      <el-tag v-if="row.isSystemAdmin" size="small" type="danger" effect="plain">
                        {{ t('系统管理员') }}
                      </el-tag>
                    </div>
                  </template>
                </el-table-column>
                <el-table-column prop="permission" :label="t('团队角色')" width="180" sortable>
                  <template #default="{ row }">
                    <el-popover
                      v-if="canManageCurrentGroup"
                      :visible="(popoverVisibleId === row.userId)"
                      placement="bottom-start"
                      :popper-style="{ padding: '0' }"
                      :hide-after="0"
                      :width="180"
                    >
                      <template #reference>
                        <div class="permission d-flex a-center" @click.stop="popoverVisibleId === row.userId ? (popoverVisibleId = '') : (popoverVisibleId = row.userId), popoverVisible = false">
                          <span v-if="row.permission === 'readOnly'" class="f-xs cursor-pointer">{{ t('只读') }}</span>
                          <span v-if="row.permission === 'readAndWrite'" class="f-xs cursor-pointer">{{ t('可编辑') }}</span>
                          <span v-if="row.permission === 'admin'" class="f-xs cursor-pointer">{{ t('团队管理员') }}</span>
                          <el-icon class="ml-1 cursor-pointer"><ArrowDown /></el-icon>
                        </div>
                      </template>
                      <template #default>
                        <div class="permission-list">
                          <div class="permission-item" :class="{ active: row.permission === 'readOnly' }"
                            @click="handleChangePermission(groupInfo!._id, row.userId, 'readOnly')">
                            <span>{{ t('只读') }}</span>
                            <el-icon v-if="row.permission === 'readOnly'"><Check /></el-icon>
                          </div>
                          <div class="permission-item" :class="{ active: row.permission === 'readAndWrite' }"
                            @click="handleChangePermission(groupInfo!._id, row.userId, 'readAndWrite')">
                            <span>{{ t('可编辑') }}</span>
                            <el-icon v-if="row.permission === 'readAndWrite'"><Check /></el-icon>
                          </div>
                          <div class="permission-item" :class="{ active: row.permission === 'admin' }"
                            @click="handleChangePermission(groupInfo!._id, row.userId, 'admin')">
                            <span>{{ t('团队管理员') }}</span>
                            <el-icon v-if="row.permission === 'admin'"><Check /></el-icon>
                          </div>
                        </div>
                      </template>
                    </el-popover>
                    <span v-else class="f-xs">
                      {{ row.permission === 'admin' ? t('团队管理员') : (row.permission === 'readAndWrite' ? t('可编辑') : t('只读')) }}
                    </span>
                  </template>
                </el-table-column>
                <el-table-column v-if="canManageCurrentGroup" :label="t('操作')" width="180" align="center">
                  <template #default="{ row }">
                    <el-tooltip
                      v-if="!row.canResetPassword"
                      :content="row.resetPasswordDisabledReason || t('无权重置该成员密码')"
                      placement="top"
                    >
                      <span>
                        <el-button link type="primary" disabled>{{ t('重置密码') }}</el-button>
                      </span>
                    </el-tooltip>
                    <el-button v-else link type="primary" @click="openResetPwdDialog(row)">
                      {{ t('重置密码') }}
                    </el-button>
                    <el-button
                      v-if="row.userId === runtimeStore.userInfo.id"
                      link
                      type="danger"
                      class="ml-2"
                      @click="handleRemoveMember(groupInfo!._id, row.userId)"
                    >{{ t('退出') }}</el-button>
                    <el-button
                      v-else
                      link
                      type="danger"
                      class="ml-2"
                      @click="handleRemoveMember(groupInfo!._id, row.userId)"
                    >{{ t('移除') }}</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </el-tab-pane>

            <!-- 页签 2：归属模块 -->
            <el-tab-pane :label="`${t('归属模块')} (${groupModules.length})`" name="modules">
              <el-table v-loading="modulesLoading" :data="groupModules" border max-height="560px" :empty-text="t('该团队暂无归属模块')">
                <el-table-column prop="projectName" :label="t('模块名称')" min-width="200" show-overflow-tooltip />
                <el-table-column :label="t('可见范围')" width="110" align="center">
                  <template #default="{ row }">
                    <el-tag v-if="row.isPublic" size="small" type="success">{{ t('对外开放') }}</el-tag>
                    <el-tag v-else size="small" type="info">{{ t('仅内部') }}</el-tag>
                  </template>
                </el-table-column>
                <el-table-column prop="docNum" :label="t('接口数')" width="90" align="center">
                  <template #default="{ row }">{{ row.docNum || 0 }}</template>
                </el-table-column>
                <el-table-column :label="t('创建者')" width="120" align="center">
                  <template #default="{ row }">{{ row.owner?.name || '-' }}</template>
                </el-table-column>
                <el-table-column :label="t('最新更新')" width="160" align="center">
                  <template #default="{ row }">{{ row.updatedAt ? dayjs(row.updatedAt).format('YYYY-MM-DD HH:mm') : '-' }}</template>
                </el-table-column>
                <el-table-column :label="t('操作')" width="90" align="center">
                  <template #default="{ row }">
                    <el-button link type="primary" @click="handleJumpToModule(row)">{{ t('进入') }}</el-button>
                  </template>
                </el-table-column>
              </el-table>
            </el-tab-pane>

            <!-- 页签 3：团队公告（仅团队管理员或系统管理员可见） -->
            <el-tab-pane v-if="canManageCurrentGroup" :label="t('团队公告')" name="announcements">
              <AnnouncementManager
                v-if="activeDetailTab === 'announcements'"
                :scoped-group-id="groupInfo._id"
                :scoped-group-name="groupInfo.groupName"
              />
            </el-tab-pane>
          </el-tabs>
        </div>
      </div>
    </div>

    <!-- 创建团队弹窗（仅系统管理员） -->
    <AddGroupDialog v-if="dialogVisible" v-model="dialogVisible" @success="handleGroupCreated" />

    <!-- 团队管理员新建普通成员账号弹窗 -->
    <el-dialog v-model="createMemberVisible" width="460px" :title="t('新建成员账号')" destroy-on-close>
      <el-alert
        class="mb-3"
        type="info"
        :closable="false"
        :title="t('新账号系统角色为「普通用户」，初始密码 {password}（首次登录需强制修改密码），创建后自动加入当前团队', { password: defaultUserPassword })"
      />
      <el-form label-width="95px" @submit.prevent="handleCreateMemberUser">
        <el-form-item :label="`${t('登录名称')}：`">
          <el-input v-model="createMemberForm.loginName" :placeholder="t('请输入登录名称')" clearable @keydown.enter="handleCreateMemberUser" />
        </el-form-item>
        <el-form-item :label="`${t('团队角色')}：`">
          <el-select v-model="createMemberForm.permission" class="w-100">
            <el-option :label="t('只读（仅查看模块文档与临时调试）')" value="readOnly" />
            <el-option :label="t('可编辑（新建模块、维护调试用例与Mock）')" value="readAndWrite" />
            <el-option :label="t('团队管理员（管理本团队成员、模块与团队公告）')" value="admin" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createMemberVisible = false">{{ t('取消') }}</el-button>
        <el-button type="primary" :loading="createMemberLoading" @click="handleCreateMemberUser">{{ t('确定') }}</el-button>
      </template>
    </el-dialog>

    <!-- 团队管理员 CSV 批量导入成员弹窗 -->
    <el-dialog v-model="importMemberVisible" width="560px" :title="t('批量导入团队成员')" destroy-on-close>
      <el-alert
        class="mb-3"
        type="info"
        :closable="false"
        :title="t('CSV 列：loginName,permission（permission 可选：readOnly | readAndWrite | admin）。不存在的账号自动创建为普通用户（初始密码 {password}，首次登录需强制修改密码），已有账号直接拉入本团队。', { password: defaultUserPassword })"
      />
      <div class="d-flex a-center j-between mb-3">
        <div class="d-flex a-center" style="gap: 8px;">
          <span class="f-sm">{{ t('默认团队角色') }}：</span>
          <el-select v-model="importDefaultPermission" size="small" style="width: 150px;">
            <el-option :label="t('只读')" value="readOnly" />
            <el-option :label="t('可编辑')" value="readAndWrite" />
            <el-option :label="t('团队管理员')" value="admin" />
          </el-select>
        </div>
        <el-button size="small" @click="handleDownloadMemberTemplate">{{ t('下载模板') }}</el-button>
      </div>

      <el-upload
        class="member-upload mb-3"
        drag
        action=""
        :show-file-list="false"
        :before-upload="handleBeforeImportUpload"
        :http-request="handleParseImportCsv"
        accept=".csv"
      >
        <div class="f-sm gray-600">{{ t('将 CSV 文件拖到此处，或点击上传') }}</div>
      </el-upload>

      <el-alert v-if="importFileName" class="mb-2" type="info" :closable="false" :title="importFileName" />
      <el-alert v-if="importParseErrors.length" class="mb-2" type="warning" :closable="false" :title="importParseErrors.slice(0, 3).join('；')" />
      <el-table
        v-if="!importParseErrors.length && importParsedRows.length"
        :data="importParsedRows"
        size="small"
        border
        max-height="180"
        class="mb-2"
      >
        <el-table-column prop="loginName" :label="t('登录名称')" />
        <el-table-column prop="permission" :label="t('团队角色')" width="150">
          <template #default="{ row }">{{ formatTeamPermLabel(row.permission || importDefaultPermission) }}</template>
        </el-table-column>
      </el-table>
      <el-alert
        v-if="importSummaryText"
        class="mb-2"
        type="success"
        :closable="false"
        :title="importSummaryText"
      />
      <div v-if="importFails.length" class="import-fail-box">
        <div v-for="item in importFails.slice(0, 15)" :key="`${item.index}-${item.loginName}`" class="f-xs">
          #{{ item.index + 1 }} {{ item.loginName || '-' }}：{{ item.reason }}
        </div>
      </div>

      <template #footer>
        <el-button @click="importMemberVisible = false">{{ t('取消') }}</el-button>
        <el-button
          type="primary"
          :loading="importMemberLoading"
          :disabled="importMemberLoading || importParseErrors.length > 0 || importParsedRows.length === 0"
          @click="handleSubmitImportMembers"
        >{{ t('开始导入') }}</el-button>
      </template>
    </el-dialog>

    <!-- 团队管理员重置成员密码弹窗 -->
    <el-dialog v-model="resetPwdVisible" width="480px" :title="t('重置成员密码')" destroy-on-close>
      <el-alert
        class="mb-3"
        type="info"
        :closable="false"
        :title="t('密码要求：8~64位，至少包含大写字母、小写字母、数字、特殊字符中的3类，不含空白字符，且不能与用户名相同；重置后该用户下次登录需强制修改密码')"
      />
      <el-form label-width="95px" @submit.prevent="handleResetMemberPassword">
        <el-form-item :label="`${t('目标成员')}：`">
          <span>{{ resetPwdForm.userName }}</span>
        </el-form-item>
        <el-form-item :label="`${t('新密码')}：`">
          <el-input v-model="resetPwdForm.password" type="password" show-password maxlength="64" :placeholder="t('请输入新密码（8~64位，含大小写/数字/特殊字符至少3类）')" @keydown.enter="handleResetMemberPassword" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="resetPwdVisible = false">{{ t('取消') }}</el-button>
        <el-button type="primary" :loading="resetPwdLoading" @click="handleResetMemberPassword">{{ t('确定') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { Plus, User, Search, ArrowDown, Check, Delete } from '@element-plus/icons-vue'
import { computed, onMounted, ref } from 'vue';
import AddGroupDialog from '../dialog/addGroup/AddGroup.vue'
import AnnouncementManager from '@/pages/settings/adminAnnouncement/AnnouncementManager.vue'
import { request } from '@/api/api';
import type {
  ApidocGroupItem,
  ApidocGroupUser,
  ApidocProjectPermission,
  PermissionUserBaseInfo,
  CommonResponse,
  GroupModuleItem,
} from '@src/types';
import { nanoid } from 'nanoid/non-secure';
import { cloneDeep } from 'lodash-es';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import RemoteSelector from '@/components/common/remoteSelect/ClRemoteSelect.vue';
import RemoteSelectorItem from '@/components/common/remoteSelect/ClRemoteSelectItem.vue';
import { useWindowEvent } from '@/hooks/useWindowEvent';
import dayjs from 'dayjs'
import { useRuntime } from '@/store/runtime/runtimeStore';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { router } from '@/router';
import { downloadStringAsText, message } from '@/helper'
import {
  DEFAULT_USER_PASSWORD_FALLBACK,
  fetchDefaultUserPasswordHint,
  validatePasswordStrength,
} from '@/utils/password'

const { t } = useI18n()
const runtimeStore = useRuntime();
const projectWorkbenchStore = useProjectWorkbench();
const isSystemAdmin = computed(() => runtimeStore.userInfo.role === 'admin');

const searchText = ref('')
const selectedGroupId = ref('')
const activeDetailTab = ref<'members' | 'modules' | 'announcements'>('members')
const groupList = ref<ApidocGroupItem[]>([]);
const groupModules = ref<GroupModuleItem[]>([]);
const loading = ref(false);
const modulesLoading = ref(false);
const loading2 = ref(false);
const dialogVisible = ref(false);
const popoverVisible = ref(false)
const popoverVisibleId = ref('')
const groupInfo = ref<ApidocGroupItem | null>(null)
const originGroupInfo = ref<ApidocGroupItem | null>(null)
const remoteQueryName = ref('');
const remoteMembers = ref<PermissionUserBaseInfo[]>([]);

// 新建成员账号弹窗
const createMemberVisible = ref(false);
const createMemberLoading = ref(false);
const createMemberForm = ref<{ loginName: string; permission: ApidocProjectPermission }>({
  loginName: '',
  permission: 'readAndWrite',
});

// 批量导入成员弹窗
const importMemberVisible = ref(false);
const importMemberLoading = ref(false);
const importDefaultPermission = ref<ApidocProjectPermission>('readAndWrite');
const importFileName = ref('');
const importParsedRows = ref<{ loginName: string; permission?: string }[]>([]);
const importParseErrors = ref<string[]>([]);
const importSummaryText = ref('');
const importFails = ref<{ index: number; loginName: string; reason: string }[]>([]);

// 重置成员密码弹窗
const defaultUserPassword = ref(DEFAULT_USER_PASSWORD_FALLBACK);
const defaultUserPasswordLoaded = ref(false);
const resetPwdVisible = ref(false);
const resetPwdLoading = ref(false);
const resetPwdForm = ref({
  userId: '',
  userName: '',
  password: '',
});

const ensureDefaultUserPasswordLoaded = async () => {
  if (defaultUserPasswordLoaded.value) return;
  defaultUserPassword.value = await fetchDefaultUserPasswordHint();
  defaultUserPasswordLoaded.value = true;
};

const filteredGroupList = computed(() => {
  const kw = searchText.value.trim().toLowerCase();
  if (!kw) return groupList.value;
  return groupList.value.filter(item => item.groupName.toLowerCase().includes(kw));
});

const canManageCurrentGroup = computed(() => {
  if (!groupInfo.value) return false;
  if (isSystemAdmin.value) return true;
  if (groupInfo.value.canManage !== undefined) return Boolean(groupInfo.value.canManage);
  return groupInfo.value.members.some(
    m => m.userId === runtimeStore.userInfo.id && m.permission === 'admin'
  );
});

const isEdited = computed(() => {
  if (!groupInfo.value || !originGroupInfo.value) return false;
  const isSameGroupName = groupInfo.value.groupName === originGroupInfo.value.groupName;
  const isSameDescription = groupInfo.value.description === originGroupInfo.value.description;
  const isSameInvitedState = groupInfo.value.isAllowInvite === originGroupInfo.value.isAllowInvite;
  return !isSameGroupName || !isSameDescription || !isSameInvitedState;
})

const formatTeamPermLabel = (perm: string) => {
  if (perm === 'admin') return t('团队管理员');
  if (perm === 'readOnly') return t('只读');
  return t('可编辑');
};

const fetchGroupModules = async (groupId: string) => {
  if (!groupId) {
    groupModules.value = [];
    return;
  }
  modulesLoading.value = true;
  try {
    const res = await request.get<CommonResponse<GroupModuleItem[]>, CommonResponse<GroupModuleItem[]>>('/api/group/projects', {
      params: { groupId },
    });
    groupModules.value = res.data || [];
  } catch (err) {
    console.error(err);
    groupModules.value = [];
  } finally {
    modulesLoading.value = false;
  }
};

const handleSelectGroup = (groupId: string) => {
  selectedGroupId.value = groupId;
  const groupItem = groupList.value.find(item => item._id === groupId) || null;
  groupInfo.value = groupItem ? cloneDeep(groupItem) : null;
  originGroupInfo.value = groupItem ? cloneDeep(groupItem) : null;
  if (!canManageCurrentGroup.value && activeDetailTab.value === 'announcements') {
    activeDetailTab.value = 'members';
  }
  if (groupId) {
    fetchGroupModules(groupId);
  } else {
    groupModules.value = [];
  }
}

const getRemoteUserByName = (query: string) => {
  if (!query.trim()) return;
  loading2.value = true;
  request.get('/api/security/userListByName', { params: { name: query } }).then((res) => {
    remoteMembers.value = res.data;
  }).catch((err) => {
    console.error(err);
  }).finally(() => {
    loading2.value = false;
  });
}

const handleAddUser = (item: PermissionUserBaseInfo) => {
  remoteMembers.value = [];
  remoteQueryName.value = '';
  const hasUser = groupInfo.value?.members.find((val) => val.userId === item.userId);
  if (hasUser) {
    message.warning(t('用户已存在、请勿重复添加'));
    return;
  }
  popoverVisible.value = false;
  const params = {
    groupId: groupInfo.value!._id,
    userId: item.userId,
    userName: item.userName,
    permission: 'readAndWrite',
  }
  request.post<CommonResponse<void>, CommonResponse<void>>('/api/group/member/add', params).then(() => {
    message.success(t('添加成功'));
    getGroupList(groupInfo.value!._id);
  }).catch(err => {
    console.error(err)
  })
}

const openCreateMemberDialog = () => {
  createMemberForm.value = { loginName: '', permission: 'readAndWrite' };
  createMemberVisible.value = true;
  ensureDefaultUserPasswordLoaded();
};

const handleCreateMemberUser = async () => {
  if (!groupInfo.value) return;
  const loginName = createMemberForm.value.loginName.trim();
  if (!loginName) {
    message.warning(t('请输入登录名称'));
    return;
  }
  createMemberLoading.value = true;
  try {
    await request.post('/api/group/member/create_user', {
      groupId: groupInfo.value._id,
      loginName,
      permission: createMemberForm.value.permission,
    });
    message.success(t('成员账号创建成功并已加入当前团队'));
    createMemberVisible.value = false;
    getGroupList(groupInfo.value._id);
  } catch (err) {
    console.error(err);
  } finally {
    createMemberLoading.value = false;
  }
};

const openImportMemberDialog = () => {
  importDefaultPermission.value = 'readAndWrite';
  importFileName.value = '';
  importParsedRows.value = [];
  importParseErrors.value = [];
  importSummaryText.value = '';
  importFails.value = [];
  importMemberVisible.value = true;
  ensureDefaultUserPasswordLoaded();
};

const handleDownloadMemberTemplate = () => {
  const content = '\ufeffloginName,permission\ndev_zhang,readAndWrite\nqa_li,readOnly\nlead_wang,admin\n';
  downloadStringAsText(content, 'team-members-template.csv', 'text/csv;charset=utf-8');
};

const handleBeforeImportUpload = (file: File) => {
  const isCsv = file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv';
  if (!isCsv) {
    message.warning(t('仅支持 CSV 文件'));
    return false;
  }
  return true;
};

const handleParseImportCsv = async (options: { file: File }) => {
  importFileName.value = options.file.name;
  importParsedRows.value = [];
  importParseErrors.value = [];
  importSummaryText.value = '';
  importFails.value = [];
  try {
    const raw = (await options.file.text()).replace(/^\ufeff/, '');
    const lines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) {
      importParseErrors.value = [t('CSV 内容为空')];
      return raw;
    }
    const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''));
    const loginIdx = headers.findIndex(h => h === 'loginName' || h === t('登录名称'));
    const permIdx = headers.findIndex(h => h === 'permission' || h === t('团队角色'));
    if (loginIdx === -1) {
      importParseErrors.value = [t('表头必须包含 loginName 列')];
      return raw;
    }
    const validPerms = new Set(['', 'readOnly', 'readAndWrite', 'admin']);
    const seen = new Set<string>();
    const rows: { loginName: string; permission?: string }[] = [];
    const errors: string[] = [];
    for (let i = 1; i < lines.length; i += 1) {
      const cols = lines[i].split(',').map(c => c.trim().replace(/^"|"$/g, ''));
      const loginName = cols[loginIdx] || '';
      const perm = permIdx >= 0 ? (cols[permIdx] || '') : '';
      if (!loginName) {
        errors.push(`第 ${i + 1} 行登录名称不能为空`);
        continue;
      }
      if (seen.has(loginName)) {
        errors.push(`登录名称重复：${loginName}`);
        continue;
      }
      if (!validPerms.has(perm)) {
        errors.push(`第 ${i + 1} 行权限不合法：${perm}`);
        continue;
      }
      seen.add(loginName);
      rows.push({ loginName, permission: perm });
    }
    importParseErrors.value = errors;
    importParsedRows.value = errors.length ? [] : rows;
    return raw;
  } catch (err) {
    console.error(err);
    importParseErrors.value = [t('文件解析失败')];
    return '';
  }
};

const handleSubmitImportMembers = async () => {
  if (!groupInfo.value || !importParsedRows.value.length) return;
  importMemberLoading.value = true;
  importSummaryText.value = '';
  importFails.value = [];
  try {
    const res = await request.post<
      CommonResponse<{
        createdCount: number;
        joinedExistingCount: number;
        successCount: number;
        failCount: number;
        fails: { index: number; loginName: string; reason: string }[];
      }>,
      CommonResponse<{
        createdCount: number;
        joinedExistingCount: number;
        successCount: number;
        failCount: number;
        fails: { index: number; loginName: string; reason: string }[];
      }>
    >('/api/group/member/import_users', {
      groupId: groupInfo.value._id,
      defaultPermission: importDefaultPermission.value,
      users: importParsedRows.value,
    });
    const d = res.data;
    importSummaryText.value = t('导入完成：新建 {created} 人，关联已有账号 {joined} 人，失败 {fail} 条', {
      created: d.createdCount,
      joined: d.joinedExistingCount,
      fail: d.failCount,
    });
    importFails.value = d.fails || [];
    getGroupList(groupInfo.value._id);
    if (!d.failCount) {
      message.success(importSummaryText.value);
      importMemberVisible.value = false;
    }
  } catch (err) {
    console.error(err);
  } finally {
    importMemberLoading.value = false;
  }
};

const openResetPwdDialog = (row: ApidocGroupUser) => {
  resetPwdForm.value = {
    userId: row.userId,
    userName: row.userName,
    password: '',
  };
  resetPwdVisible.value = true;
};

const handleResetMemberPassword = async () => {
  if (!groupInfo.value) return;
  const password = resetPwdForm.value.password;
  const validation = validatePasswordStrength(password, {
    loginName: resetPwdForm.value.userName,
    emptyMessageKey: '请输入新密码',
  });
  if (!validation.valid) {
    message.warning(t(validation.errorKey || '密码需包含大写字母、小写字母、数字、特殊字符中的至少3类'));
    return;
  }
  resetPwdLoading.value = true;
  try {
    await request.put('/api/group/member/reset_password', {
      groupId: groupInfo.value._id,
      userId: resetPwdForm.value.userId,
      password,
    });
    message.success(t('密码重置成功'));
    resetPwdVisible.value = false;
  } catch (err) {
    console.error(err);
  } finally {
    resetPwdLoading.value = false;
  }
};

const handleRemoveMember = (groupId: string, userId: string) => {
  const removeTip = userId === runtimeStore.userInfo.id ? t('确认要退出当前团队吗') : t('确定要移除该用户吗？')
  ClConfirm({
    content: removeTip,
    title: t('提示'),
    confirmButtonText: userId === runtimeStore.userInfo.id ? t('确定/GroupManagerLeaveGroup') : t('确定/GroupManagerRemoveMember'),
    cancelButtonText: t('取消'),
    type: 'warning',
  }).then(() => {
    request.delete<CommonResponse<void>, CommonResponse<void>>('/api/group/member/remove', { data: { groupId, userId } }).then(() => {
      message.success(t('移除成功'));
      getGroupList(groupId);
    }).catch(err => {
      console.error(err)
    })
  }).catch(() => {
  });
}

const getGroupList = (preferGroupId?: string) => {
  loading.value = true
  request.get<CommonResponse<ApidocGroupItem[]>, CommonResponse<ApidocGroupItem[]>>('/api/group/list').then(res => {
    groupList.value = res.data || [];
    const targetId = preferGroupId || selectedGroupId.value;
    const matched = groupList.value.find(item => item._id === targetId) || groupList.value[0] || null;
    if (matched) {
      handleSelectGroup(matched._id);
    } else {
      selectedGroupId.value = '';
      groupInfo.value = null;
      originGroupInfo.value = null;
      groupModules.value = [];
    }
  }).catch(err => {
    console.error(err)
  }).finally(() => {
    loading.value = false
  })
}

const handleGroupCreated = (data?: { _id?: string }) => {
  getGroupList(data?._id);
};

const changeGroupInfo = () => {
  const editGroup = groupList.value.find(item => item._id === groupInfo.value?._id);
  if (editGroup) {
    editGroup.groupName = groupInfo.value!.groupName;
    editGroup.description = groupInfo.value!.description;
  }
  groupInfo.value!.updatedAt = dayjs().format('YYYY-MM-DD HH:mm');
  if (!groupInfo.value?.updator) {
    groupInfo.value!.updator = {
      userId: nanoid(),
      userName: runtimeStore.userInfo.loginName,
      _id: nanoid(),
    }
  } else {
    groupInfo.value!.updator.userName = runtimeStore.userInfo.loginName;
  }
}

const handleSaveGroupInfo = () => {
  if (!groupInfo.value) return;
  const { _id, groupName, description, isAllowInvite } = groupInfo.value;
  request.put<CommonResponse<ApidocGroupItem>, CommonResponse<ApidocGroupItem>>('/api/group/update', {
    _id,
    groupName,
    description,
    isAllowInvite
  }).then(() => {
    message.success(t('保存成功'))
    changeGroupInfo()
    originGroupInfo.value = cloneDeep(groupInfo.value);
  }).catch(err => {
    console.error(err)
  })
}

const handleChangePermission = (groupId: string, userId: string, permission: 'admin' | 'readOnly' | 'readAndWrite') => {
  popoverVisibleId.value = '';
  request.put<CommonResponse<ApidocGroupItem>, CommonResponse<ApidocGroupItem>>('/api/group/member/permission', {
    groupId,
    userId,
    permission
  }).then(() => {
    message.success(t('修改成功'));
    getGroupList(groupId);
  }).catch(err => {
    console.error(err)
  })
}

const handleDeleteGroup = (groupId: string) => {
  ClConfirm({
    content: t('确定要删除该团队吗？'),
    title: t('提示'),
    confirmButtonText: t('确定/GroupManagerDeleteGroup'),
    cancelButtonText: t('取消'),
    type: 'warning',
  }).then(() => {
    request.delete<CommonResponse<void>, CommonResponse<void>>('/api/group/remove', { data: { ids: [groupId] } }).then(() => {
      message.success(t('删除成功'));
      getGroupList();
    }).catch(err => {
      console.error(err)
    })
  }).catch(() => {
  });
}

const handleJumpToModule = (row: GroupModuleItem) => {
  projectWorkbenchStore.changeProjectId(row._id);
  router.push({
    path: '/workbench',
    query: {
      id: row._id,
      name: row.projectName,
      mode: 'edit',
    },
  });
};

useWindowEvent('click', () => {
  popoverVisibleId.value = '';
  popoverVisible.value = false;
})

onMounted(() => {
  getGroupList()
})
</script>

<style lang='scss' scoped>
.project-group {
  height: calc(100vh - 150px);
}

.empty-state-card {
  background: white;
  text-align: center;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  height: calc(100vh - 175px);

  .illustration-wrapper {
    margin-bottom: 1.5rem;
  }

  .prompt-title {
    color: var(--color-header-bg-start);
    font-size: 1.5rem;
    font-weight: 600;
    margin-bottom: 0.75rem;
  }

  .prompt-subtitle {
    color: var(--text-secondary);
    font-size: 1rem;
    margin-bottom: 2rem;
    line-height: 1.5;
  }
}

.side-menu-container {
  width: 260px;
  height: calc(100vh - 150px);
  border: 1px solid var(--gray-300);
  padding: 10px 0;
  display: flex;
  flex-direction: column;

  .menu-title {
    padding: 0 12px 10px;
    display: flex;
    align-items: center;
    font-weight: 600;
  }

  .search-ElMessageBox {
    padding: 0 12px;
  }

  .vertical-menu {
    flex: 1;
    overflow-y: auto;
    border-right: none;
  }

  .group-menu-row {
    width: 100%;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-right: 18px;
  }

  .group-module-badge {
    font-size: 11px;
    line-height: 18px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--gray-100);
    color: var(--gray-500);
    flex-shrink: 0;
  }

  .el-menu-item {
    height: 36px;
    line-height: 36px;
    position: relative;

    .del-icon {
      position: absolute;
      right: 6px;
      top: 11px;
      font-size: 14px;
      cursor: pointer;
      color: var(--gray-600);
      display: none;

      &:hover {
        color: var(--el-color-danger);
      }
    }

    &:hover {
      background-color: var(--gray-200);

      .del-icon {
        display: inline-flex;
      }
    }

    &.is-active {
      background-color: var(--color-active-highlight);
      color: var(--gray-800);
    }
  }

  .group-title {
    padding: 0 15px;
    margin-top: 10px;
    display: flex;
    align-items: center;
    height: 36px;
    font-size: 13px;
    color: var(--gray-600);

    .create-icon {
      margin-left: auto;
      cursor: pointer;
      width: 22px;
      height: 22px;
      border-radius: 50%;

      &:hover {
        background-color: var(--gray-200);
      }
    }
  }
}

.group-content {
  flex: 1;
  min-width: 0;
  height: calc(100vh - 150px);
  overflow-y: auto;
  border-top: 1px solid var(--gray-300);
  border-right: 1px solid var(--gray-300);
  border-bottom: 1px solid var(--gray-300);
  padding: 16px 24px;

  .group-detail-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    margin-bottom: 10px;
  }

  .group-detail-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--gray-800);
  }

  .member-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;

    &__actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
  }
}

.member-upload {
  :deep(.el-upload) {
    width: 100%;
  }

  :deep(.el-upload-dragger) {
    width: 100%;
    padding: 18px 12px;
  }
}

.import-fail-box {
  max-height: 120px;
  overflow-y: auto;
  padding: 8px 10px;
  border-radius: 4px;
  border: 1px solid var(--gray-200);
  background: var(--gray-50);
  color: var(--gray-700);
}

.permission-list {
  padding: 5px 0;

  .permission-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 10px;
    cursor: pointer;

    &.active {
      color: var(--theme-color);
    }

    &:hover {
      background-color: var(--gray-200);
    }
  }
}
</style>

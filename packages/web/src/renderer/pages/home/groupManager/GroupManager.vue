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

        <!-- 配置与成员界面 -->
        <el-form v-else-if="groupInfo" :model="groupInfo" label-width="auto" label-position="top" @submit.prevent>
          <div class="group-detail-header">
            <div>
              <h3 class="group-detail-title">{{ groupInfo.groupName }}</h3>
              <div class="f-xs gray-500 mt-1">
                <span>{{ `${t('由')}【${groupInfo.creator.userName}】${t('创建于')} ${dayjs(groupInfo.createdAt).format('YYYY-MM-DD HH:mm')}` }}</span>
                <span v-if="groupInfo.updator" class="ml-3">{{ `${t('由')}【${groupInfo.updator.userName}】${t('更新于')} ${dayjs(groupInfo.updatedAt).format('YYYY-MM-DD HH:mm')}` }}</span>
              </div>
            </div>
            <el-tag v-if="!canManageCurrentGroup" size="small" type="info">{{ t('仅查看') }}</el-tag>
          </div>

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

          <!-- 团队成员 -->
          <el-divider content-position="left">{{ t('团队成员') }} ({{ groupInfo.members.length }})</el-divider>
          <div class="d-flex a-center j-between mb-2">
            <div class="f-xs gray-500">
              {{ canManageCurrentGroup ? t('权限修改和成员增删立即生效，自动同步至本团队所有模块') : t('团队成员列表（仅团队管理员或系统管理员可增删成员）') }}
            </div>
            <el-popover
              v-if="canManageCurrentGroup"
              :visible="popoverVisible"
              placement="bottom-end"
              :width="320"
            >
              <template #reference>
                <el-button size="small" type="primary" plain :icon="Plus" @click.stop="popoverVisible = true, popoverVisibleId = ''">
                  {{ t('添加成员') }}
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
          </div>

          <el-table :data="groupInfo.members" border max-height="300px" class="mb-4">
            <el-table-column prop="userName" :label="t('成员名称')" min-width="180" sortable />
            <el-table-column prop="permission" :label="t('权限')" width="180" sortable>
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
                      <span v-if="row.permission === 'admin'" class="f-xs cursor-pointer">{{ t('管理员') }}</span>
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
                        <span>{{ t('管理员') }}</span>
                        <el-icon v-if="row.permission === 'admin'"><Check /></el-icon>
                      </div>
                    </div>
                  </template>
                </el-popover>
                <span v-else class="f-xs">
                  {{ row.permission === 'admin' ? t('管理员') : (row.permission === 'readAndWrite' ? t('可编辑') : t('只读')) }}
                </span>
              </template>
            </el-table-column>
            <el-table-column v-if="canManageCurrentGroup" :label="t('操作')" width="90" align="center">
              <template #default="{ row }">
                <el-button v-if="row.userId === runtimeStore.userInfo.id" link type="primary" @click="handleRemoveMember(groupInfo!._id, row.userId)">{{ t('退出') }}</el-button>
                <el-button v-else link type="primary" @click="handleRemoveMember(groupInfo!._id, row.userId)">{{ t('删除') }}</el-button>
              </template>
            </el-table-column>
          </el-table>

          <!-- 团队归属模块列表 -->
          <el-divider content-position="left">{{ t('归属模块') }} ({{ groupModules.length }})</el-divider>
          <el-table v-loading="modulesLoading" :data="groupModules" border max-height="300px" :empty-text="t('该团队暂无归属模块')">
            <el-table-column prop="projectName" :label="t('模块名称')" min-width="180" show-overflow-tooltip />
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
        </el-form>
      </div>
    </div>
    <AddGroupDialog v-if="dialogVisible" v-model="dialogVisible" @success="handleGroupCreated" />
  </div>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { Plus, User, Search, ArrowDown, Check, Delete } from '@element-plus/icons-vue'
import { computed, onMounted, ref } from 'vue';
import AddGroupDialog from '../dialog/addGroup/AddGroup.vue'
import { request } from '@/api/api';
import type { ApidocGroupItem, ApidocGroupUser, PermissionUserBaseInfo, CommonResponse, GroupModuleItem } from '@src/types';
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
import { message } from '@/helper'

const { t } = useI18n()
const runtimeStore = useRuntime();
const projectWorkbenchStore = useProjectWorkbench();
const isSystemAdmin = computed(() => runtimeStore.userInfo.role === 'admin');

const searchText = ref('')
const selectedGroupId = ref('')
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
  const userInfo: ApidocGroupUser = {
    ...item,
    permission: 'readAndWrite',
  }
  groupInfo.value!.members.push(userInfo);
  popoverVisible.value = false;
  const params = {
    groupId: groupInfo.value!._id,
    userId: item.userId,
    userName: item.userName,
    permission: 'readAndWrite',
  }
  request.post<CommonResponse<void>, CommonResponse<void>>('/api/group/member/add', params).then(() => {
    changeGroupInfo();
    getGroupList(groupInfo.value!._id);
  }).catch(err => {
    console.error(err)
    getGroupList(groupInfo.value?._id);
  })
}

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
    margin-bottom: 16px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--gray-200);
  }

  .group-detail-title {
    margin: 0;
    font-size: 18px;
    font-weight: 600;
    color: var(--gray-800);
  }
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

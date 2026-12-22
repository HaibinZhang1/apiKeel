<template>
  <div class="project-manager" :class="{ 'is-online-layout': !isStandalone }">
    <!-- 左侧团队导航栏（仅在线模式展示） -->
    <aside v-if="!isStandalone" class="team-sidebar" v-loading="directoryLoading">
      <div class="team-sidebar__search">
        <el-input
          v-model="teamKeyword"
          size="small"
          clearable
          :prefix-icon="SearchIcon"
          :placeholder="t('搜索团队名称')"
        />
      </div>

      <div class="team-sidebar__body">
        <!-- 我的全部模块汇总入口 -->
        <div
          class="team-nav-item team-nav-item--summary"
          :class="{ 'is-active': selectedGroupId === '__my__' }"
          @click="handleSelectGroup('__my__')"
        >
          <span class="team-nav-item__name">{{ t('我的全部模块') }}</span>
        </div>

        <!-- 我的团队 -->
        <div class="team-section-title">
          <span>{{ t('我的团队') }}</span>
          <span class="team-section-count">{{ filteredMyGroups.length }}</span>
        </div>
        <div v-if="filteredMyGroups.length === 0" class="team-empty-tip">
          {{ teamKeyword.trim() ? t('无匹配团队') : t('暂未加入团队，可浏览下方其他团队对外开放的模块') }}
        </div>
        <div
          v-for="group in filteredMyGroups"
          :key="group._id"
          class="team-nav-item"
          :class="{ 'is-active': selectedGroupId === group._id }"
          :title="group.description || group.groupName"
          @click="handleSelectGroup(group._id)"
        >
          <span class="team-nav-item__name text-ellipsis">{{ group.groupName }}</span>
          <span class="team-nav-item__meta">
            <span
              v-if="group.myPermission"
              class="role-badge"
              :class="`role-badge--${group.myPermission}`"
              :title="group.myPermission === 'admin' ? t('团队管理员') : (group.myPermission === 'readAndWrite' ? t('可编辑') : t('只读'))"
            >{{ formatRoleShort(group.myPermission) }}</span>
            <span class="count-pill">{{ group.totalModuleCount }}</span>
          </span>
        </div>

        <!-- 其他团队（跨团队查看对方对外开放的模块） -->
        <div class="team-section-title team-section-title--other">
          <span>{{ t('其他团队') }}</span>
          <span class="team-section-count">{{ filteredOtherGroups.length }}</span>
        </div>
        <div v-if="filteredOtherGroups.length === 0" class="team-empty-tip">
          {{ t('暂无其他团队') }}
        </div>
        <div
          v-for="group in filteredOtherGroups"
          :key="group._id"
          class="team-nav-item"
          :class="{ 'is-active': selectedGroupId === group._id }"
          :title="group.description || group.groupName"
          @click="handleSelectGroup(group._id)"
        >
          <span class="team-nav-item__name text-ellipsis">{{ group.groupName }}</span>
          <span class="team-nav-item__meta">
            <span
              v-if="isSystemAdmin"
              class="count-pill"
              :title="t('该团队模块总数')"
            >{{ group.totalModuleCount }}</span>
            <span
              v-else
              class="count-pill"
              :class="{ 'count-pill--public': group.publicModuleCount > 0 }"
              :title="t('对外开放模块数')"
            >{{ group.publicModuleCount > 0 ? `${t('开放')} ${group.publicModuleCount}` : '0' }}</span>
          </span>
        </div>
      </div>
    </aside>

    <!-- 右侧模块内容区 -->
    <div class="module-main">
      <!-- 当前团队上下文头（仅在线模式） -->
      <div v-if="!isStandalone" class="team-context-bar">
        <div class="team-context-bar__left">
          <div class="team-context-bar__title-row">
            <span class="team-context-bar__title">{{ currentContextTitle }}</span>
            <el-tag v-if="currentSelectedGroup && isViewingMyGroup" size="small" type="primary" effect="plain">
              {{ t('我的团队') }}
            </el-tag>
            <el-tag v-else-if="currentSelectedGroup && !isViewingMyGroup && !isSystemAdmin" size="small" type="success" effect="plain">
              {{ t('跨团队只读浏览') }}
            </el-tag>
            <el-tag v-else-if="currentSelectedGroup && !isViewingMyGroup && isSystemAdmin" size="small" type="danger" effect="plain">
              {{ t('系统管理员全局视角') }}
            </el-tag>
          </div>
          <div v-if="currentContextSubtitle" class="team-context-bar__desc">
            {{ currentContextSubtitle }}
          </div>
        </div>
      </div>

      <!-- 搜索与筛选工具栏 -->
      <div class="search-item d-flex a-center flex-wrap mb-3">
        <el-input
          v-model="projectName"
          :placeholder="t('搜索模块名称')"
          :prefix-icon="SearchIcon"
          class="w-220px mr-3"
          data-testid="home-project-search-input"
          @input="debounceSearch"
          @change="debounceSearch"
          @keyup.enter="debounceSearch"
        >
          <template #suffix>
            <div class="d-flex a-center" style="gap: 8px;">
              <el-icon
                v-show="projectName.trim().length > 0"
                :title="t('清空')"
                class="cursor-pointer"
                data-testid="home-search-clear-btn"
                @click.stop="handleClearSearch"
              >
                <CircleCloseIcon />
              </el-icon>
              <el-icon
                v-if="isStandalone"
                :title="t('高级搜索')"
                class="cursor-pointer"
                :color="showAdvancedSearch ? 'var(--el-color-primary)' : 'var(--gray-400)'"
                data-testid="home-advanced-search-btn"
                @click.stop="handleAdvancedSearchClick"
              >
                <Tools />
              </el-icon>
            </div>
          </template>
        </el-input>

        <el-radio-group
          v-if="!isStandalone && showVisibilityFilter"
          v-model="visibilityFilter"
          size="default"
          class="mr-3"
          @change="handleVisibilityChange"
        >
          <el-radio-button value="all">{{ t('全部') }}</el-radio-button>
          <el-radio-button value="public">{{ t('对外开放') }}</el-radio-button>
          <el-radio-button value="private">{{ t('仅内部') }}</el-radio-button>
        </el-radio-group>

        <el-button
          v-if="canShowCreateButton"
          type="primary"
          :icon="PlusIcon"
          data-testid="home-add-project-btn"
          @click="dialogVisible = true"
        >{{ t('新建模块') }}</el-button>
      </div>

      <!-- 高级搜索面板（离线模式） -->
      <AdvancedSearchPanel
        v-model="searchConditions"
        :is-standalone="isStandalone"
        :is-visible="showAdvancedSearch"
        @reset="handleResetSearch"
      />
      <!-- 搜索结果 -->
      <SearchResults
        v-if="searchMode === 'advanced'"
        :results="searchResults"
        :loading="isSearching"
        @jump-to-node="handleJumpToNode"
        @load-more="handleLoadMore"
      />

      <!-- 模块列表主体 -->
      <div v-if="searchMode === 'simple'">
        <Loading :loading="!isStandalone && projectLoading">
          <!-- 收藏的模块（支持跨团队收藏） -->
          <h2 v-show="starProjects.length > 0" class="section-heading">
            <span>{{ t('收藏的模块') }} ({{ starProjects.length }})</span>
          </h2>
          <div v-show="starProjects.length > 0" class="project-wrap" data-testid="home-star-projects-wrap">
            <div
              v-for="(item, index) in starProjects"
              :key="`star-${item._id}`"
              class="project-list"
              :data-testid="`home-star-project-card-${index}`"
            >
              <div class="project-header">
                <div :title="item.projectName" class="title project-name theme-color text-ellipsis">
                  <Emphasize :value="item.projectName" :keyword="projectName"></Emphasize>
                </div>
                <div class="operator">
                  <div v-if="canManageProject(item)" :title="t('编辑')" @click="handleOpenEditDialog(item)">
                    <el-icon :size="16"><EditIcon /></el-icon>
                  </div>
                  <div v-if="!isStandalone && canManageProject(item)" :title="t('成员管理')" @click="handleOpenPermissionDialog(item)">
                    <el-icon :size="16"><UserIcon /></el-icon>
                  </div>
                  <div v-if="!item.isStared" :title="t('收藏')" data-testid="home-star-project-star-btn" @click="handleStar(item)">
                    <el-icon v-if="!starLoading" :size="16"><StarIcon /></el-icon>
                    <el-icon v-if="starLoading" :size="16" class="is-loading"><LoadingIcon /></el-icon>
                  </div>
                  <div v-if="item.isStared" :title="t('取消收藏')" data-testid="home-star-project-unstar-btn" @click="handleUnStar(item)">
                    <el-icon v-if="!unStarLoading" :size="19" class="yellow"><StarFilledIcon /></el-icon>
                    <el-icon v-if="unStarLoading" :size="16" class="is-loading"><LoadingIcon /></el-icon>
                  </div>
                  <div v-if="canManageProject(item)" :title="t('删除')" data-testid="home-star-project-delete-btn" @click="deleteProject(item._id)">
                    <el-icon :size="16"><DeleteIcon /></el-icon>
                  </div>
                </div>
              </div>
              <div v-if="!isStandalone" class="module-tags">
                <el-tag v-if="item.ownerGroupName" size="small" type="info" effect="plain">{{ item.ownerGroupName }}</el-tag>
                <el-tag v-if="item.isPublic" size="small" type="success" effect="light">{{ t('对外开放') }}</el-tag>
                <el-tag v-else size="small" type="info" effect="light">{{ t('仅内部') }}</el-tag>
                <el-tag v-if="item.permission === 'readOnly'" size="small" type="warning" effect="plain">{{ t('只读') }}</el-tag>
              </div>
              <div v-if="item.remark" class="module-remark text-ellipsis" :title="item.remark">{{ item.remark }}</div>
              <div class="module-meta">
                <span>{{ t('创建者') }}：{{ item.owner?.name || '-' }}</span>
                <span>{{ formatDate(item.updatedAt) }}</span>
              </div>
              <div class="project-bottom d-flex">
                <div class="project-api-count">
                  <span class="f-sm">{{ t('接口数') }}:</span>
                  <span class="teal ml-1">{{ item.docNum || 0 }}</span>
                </div>
                <div class="ml-auto">
                  <el-button type="default" data-testid="home-star-project-enter-btn" @click="handleJumpToProject(item)">
                    {{ item.permission === 'readOnly' ? t('查看') : t('进入') }}
                  </el-button>
                </div>
              </div>
            </div>
          </div>

          <!-- 当前视图下的模块列表 -->
          <h2 class="section-heading">
            <span class="cursor-pointer d-flex a-center" @click="toggleCollapse">
              <el-icon v-if="!isFold" class="mr-1" :size="16"><CaretBottomIcon /></el-icon>
              <el-icon v-if="isFold" class="mr-1" :size="16"><CaretRightIcon /></el-icon>
              <span>{{ moduleListHeading }} ({{ projectList.length }})</span>
            </span>
          </h2>

          <!-- 空状态 -->
          <div v-if="isEmptyState && !isFold" class="empty-container">
            <el-empty :description="emptyStateText" />
          </div>
          <!-- 搜索无结果提示 -->
          <div v-if="!isEmptyState && projectList.length === 0 && projectName.trim().length > 0 && !isFold" class="empty-container">
            <el-empty :description="t('暂无搜索结果')" />
          </div>

          <!-- 模块卡片网格 -->
          <div
            v-show="!isFold && !isEmptyState && !(projectList.length === 0 && projectName.trim().length > 0)"
            class="project-wrap"
            data-testid="home-projects-wrap"
          >
            <div
              v-for="(item, index) in projectList"
              :key="item._id"
              class="project-list"
              :data-testid="`home-project-card-${index}`"
            >
              <div class="project-header">
                <div :title="item.projectName" class="title project-name theme-color text-ellipsis">
                  <Emphasize :value="item.projectName" :keyword="projectName"></Emphasize>
                </div>
                <div class="operator">
                  <div v-if="canManageProject(item)" :title="t('编辑')" @click="handleOpenEditDialog(item)">
                    <el-icon :size="16"><EditIcon /></el-icon>
                  </div>
                  <div v-if="!isStandalone && canManageProject(item)" :title="t('成员管理')" @click="handleOpenPermissionDialog(item)">
                    <el-icon :size="16"><UserIcon /></el-icon>
                  </div>
                  <div v-if="!item.isStared" :title="t('收藏')" @click="handleStar(item)">
                    <el-icon v-if="!starLoading" :size="16"><StarIcon /></el-icon>
                    <el-icon v-if="starLoading" :size="16" class="is-loading"><LoadingIcon /></el-icon>
                  </div>
                  <div v-if="item.isStared" :title="t('取消收藏')" data-testid="home-project-unstar-btn" @click="handleUnStar(item)">
                    <el-icon v-if="!unStarLoading" :size="19" class="yellow"><StarFilledIcon /></el-icon>
                    <el-icon v-if="unStarLoading" :size="16" class="is-loading"><LoadingIcon /></el-icon>
                  </div>
                  <div v-if="canManageProject(item)" :title="t('删除')" data-testid="home-project-delete-btn" @click="deleteProject(item._id)">
                    <el-icon :size="16"><DeleteIcon /></el-icon>
                  </div>
                </div>
              </div>
              <div v-if="!isStandalone" class="module-tags">
                <el-tag v-if="item.ownerGroupName && selectedGroupId === '__my__'" size="small" type="info" effect="plain">{{ item.ownerGroupName }}</el-tag>
                <el-tag v-if="item.isPublic" size="small" type="success" effect="light">{{ t('对外开放') }}</el-tag>
                <el-tag v-else size="small" type="info" effect="light">{{ t('仅内部') }}</el-tag>
                <el-tag v-if="item.permission === 'readOnly'" size="small" type="warning" effect="plain">{{ t('只读') }}</el-tag>
              </div>
              <div v-if="item.remark" class="module-remark text-ellipsis" :title="item.remark">{{ item.remark }}</div>
              <div class="module-meta">
                <span>{{ t('创建者') }}：{{ item.owner?.name || '-' }}</span>
                <span>{{ formatDate(item.updatedAt) }}</span>
              </div>
              <div class="project-bottom d-flex">
                <div class="project-api-count">
                  <span class="f-sm">{{ t('接口数') }}:</span>
                  <span class="teal ml-1">{{ item.docNum || 0 }}</span>
                </div>
                <div class="ml-auto">
                  <el-button type="default" data-testid="home-project-enter-btn" @click="handleJumpToProject(item)">
                    {{ item.permission === 'readOnly' ? t('查看') : t('进入') }}
                  </el-button>
                </div>
              </div>
            </div>
          </div>
        </Loading>
      </div>
    </div>
  </div>

  <AddProjectDialog
    v-if="dialogVisible"
    v-model="dialogVisible"
    :default-group-id="defaultCreateGroupId"
    @success="handleAddSuccess"
  />
  <EditProjectDialog
    v-if="dialogVisible2"
    v-model="dialogVisible2"
    :project-id="currentEditProject._id"
    :project-name="currentEditProject.projectName"
    :remark="currentEditProject.remark"
    :owner-group-id="currentEditProject.ownerGroupId"
    :owner-group-name="currentEditProject.ownerGroupName"
    :is-public="currentEditProject.isPublic"
    @success="handleEditSuccess"
  />
  <EditPermissionDialog
    v-if="dialogVisible4"
    v-model="dialogVisible4"
    :project-id="currentEditProject._id"
    @leave="refreshAll"
  />
  <Import v-if="importDialogVisible" v-model="importDialogVisible" />
  <UndoNotification
    v-if="showUndoNotification"
    :message="undoMessage"
    :duration="60000"
    :show-progress="true"
    @undo="handleUndoDelete"
    @close="handleCloseUndo"
  />
</template>

<script lang="ts" setup>
import {
  Edit as EditIcon,
  User as UserIcon,
  Loading as LoadingIcon,
  Star as StarIcon,
  StarFilled as StarFilledIcon,
  Delete as DeleteIcon,
  Plus as PlusIcon,
  Search as SearchIcon,
  CaretBottom as CaretBottomIcon,
  CaretRight as CaretRightIcon,
  Tools,
  CircleClose as CircleCloseIcon,
} from '@element-plus/icons-vue'
import Loading from '@/components/common/loading/ClLoading.vue'
import Emphasize from '@/components/common/emphasize/ClEmphasize.vue'
import AddProjectDialog from '../dialog/addProject/AddProject.vue'
import EditProjectDialog from '../dialog/editProject/EditProject.vue'
import EditPermissionDialog from '../dialog/editPermission/EditPermission.vue'
import Import from '../dialog/import/import.vue'
import UndoNotification from '@/components/common/undoNotification/UndoNotification.vue'
import AdvancedSearchPanel from './advancedSearch/AdvancedSearchPanel.vue'
import SearchResults from './advancedSearch/SearchResults.vue'
import { useI18n } from 'vue-i18n'
import type { ApidocProjectInfo, ApiNode, ApidocProjectPermission, GroupDirectoryItem } from '@src/types';
import type { AdvancedSearchConditions, GroupedSearchResults, SearchResultItem } from '@src/types/advancedSearch';
import { performAdvancedSearch } from '@/composables/useAdvancedSearch';
import { computed, onMounted, ref, watch } from 'vue';
import 'element-plus/es/components/message-box/style/css';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import { router } from '@/router';
import { formatDate } from '@/helper';
import { debounce } from 'lodash-es';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore'
import { apiNodesCache } from '@/cache/nodes/nodesCache'
import { useProjectManagerStore } from '@/store/projectManager/projectManagerStore'
import { useRuntime } from '@/store/runtime/runtimeStore'
import { httpMockLogsCache } from '@/cache/mock/httpMock/httpMockLogsCache';
import { appStateCache } from '@/cache/appState/appStateCache';
import { IPC_EVENTS } from '@src/types/ipc';
import { createExampleProject } from '@/helper/exampleProject';
import { runtimeCache } from '@/cache/runtime/runtimeCache';

const { t } = useI18n()
const projectManagerStore = useProjectManagerStore();
const projectWorkbenchStore = useProjectWorkbench();
const runtimeStore = useRuntime();
const isStandalone = computed(() => runtimeStore.networkMode === 'offline');
const isSystemAdmin = computed(() => projectManagerStore.groupDirectory.isSystemAdmin || runtimeStore.userInfo.role === 'admin');

const directoryLoading = ref(false);
const projectLoading = ref(false);
const teamKeyword = ref('');
const projectName = ref('');
const visibilityFilter = computed({
  get: () => projectManagerStore.visibilityFilter,
  set: (val) => {
    projectManagerStore.visibilityFilter = val;
  },
});
const selectedGroupId = computed(() => projectManagerStore.selectedGroupId);

const filteredMyGroups = computed<GroupDirectoryItem[]>(() => {
  const kw = teamKeyword.value.trim().toLowerCase();
  const list = projectManagerStore.groupDirectory.myGroups || [];
  if (!kw) return list;
  return list.filter(g => g.groupName.toLowerCase().includes(kw));
});

const filteredOtherGroups = computed<GroupDirectoryItem[]>(() => {
  const kw = teamKeyword.value.trim().toLowerCase();
  const list = projectManagerStore.groupDirectory.otherGroups || [];
  if (!kw) return list;
  return list.filter(g => g.groupName.toLowerCase().includes(kw));
});

const currentSelectedGroup = computed<GroupDirectoryItem | null>(() => {
  if (!selectedGroupId.value || selectedGroupId.value === '__my__') return null;
  const dir = projectManagerStore.groupDirectory;
  return [...dir.myGroups, ...dir.otherGroups].find(g => g._id === selectedGroupId.value) || null;
});

const isViewingMyGroup = computed(() => {
  if (!currentSelectedGroup.value) return false;
  return projectManagerStore.groupDirectory.myGroups.some(g => g._id === currentSelectedGroup.value?._id);
});

const showVisibilityFilter = computed(() => {
  if (selectedGroupId.value === '__my__') return true;
  return isViewingMyGroup.value || isSystemAdmin.value;
});

const creatableGroups = computed(() => {
  const dir = projectManagerStore.groupDirectory;
  return [...dir.myGroups, ...dir.otherGroups].filter(g => g.canCreateModule);
});

const canShowCreateButton = computed(() => {
  if (isStandalone.value) return true;
  if (selectedGroupId.value === '__my__') {
    return creatableGroups.value.length > 0;
  }
  return Boolean(currentSelectedGroup.value?.canCreateModule);
});

const defaultCreateGroupId = computed(() => {
  if (currentSelectedGroup.value?.canCreateModule) {
    return currentSelectedGroup.value._id;
  }
  return creatableGroups.value[0]?._id || '';
});

const currentContextTitle = computed(() => {
  if (selectedGroupId.value === '__my__' || !currentSelectedGroup.value) {
    return t('我的全部模块');
  }
  return currentSelectedGroup.value.groupName;
});

const currentContextSubtitle = computed(() => {
  if (!currentSelectedGroup.value) {
    return t('汇总展示你所属团队的模块，以及被单独授权的跨团队模块');
  }
  const g = currentSelectedGroup.value;
  if (!isViewingMyGroup.value && !isSystemAdmin.value) {
    return t('当前仅展示对方团队对外开放的模块（及单独授权给你的模块），支持只读查看文档与在线临时调试');
  }
  const summary = t('成员 {members} 人 · 共 {total} 个模块（对外开放 {pub} 个）', {
    members: g.memberCount,
    total: g.totalModuleCount,
    pub: g.publicModuleCount,
  });
  return g.description ? `${g.description}  |  ${summary}` : summary;
});

const moduleListHeading = computed(() => {
  if (isStandalone.value) return t('全部模块');
  if (selectedGroupId.value === '__my__' || !currentSelectedGroup.value) {
    return t('我的全部模块');
  }
  if (!isViewingMyGroup.value && !isSystemAdmin.value) {
    return t('对外开放的模块');
  }
  return t('团队模块');
});

const emptyStateText = computed(() => {
  if (isStandalone.value) {
    return t('暂无模块，点击上方按钮新建第一个模块');
  }
  if (currentSelectedGroup.value && !isViewingMyGroup.value && !isSystemAdmin.value) {
    return t('该团队暂无对外开放的模块');
  }
  if (projectManagerStore.groupDirectory.myGroups.length === 0 && !isSystemAdmin.value) {
    return t('暂未加入任何团队，可先在左侧选择其他团队查看对方对外开放的模块');
  }
  return canShowCreateButton.value
    ? t('当前团队暂无模块，点击上方按钮新建第一个模块')
    : t('当前团队暂无模块');
});

const formatRoleShort = (perm: ApidocProjectPermission) => {
  if (perm === 'admin') return t('管');
  if (perm === 'readAndWrite') return t('编');
  return t('读');
};

const canManageProject = (item: ApidocProjectInfo) => {
  if (isStandalone.value) return true;
  return item.permission === 'admin' || isSystemAdmin.value;
};

const projectListCopy = ref<ApidocProjectInfo[]>([]);
watch(() => projectManagerStore.projectList, (list) => {
  projectListCopy.value = list.slice();
}, { deep: true, immediate: true });

const currentEditProject = ref<{
  _id: string;
  projectName: string;
  remark: string;
  ownerGroupId: string;
  ownerGroupName: string;
  isPublic: boolean;
}>({
  _id: '',
  projectName: '',
  remark: '',
  ownerGroupId: '',
  ownerGroupName: '',
  isPublic: false,
});

const isFold = ref(false);
const starLoading = ref(false);
const unStarLoading = ref(false);
const showUndoNotification = ref(false);
const undoMessage = ref('');
const deletedProjectData = ref<{ project: ApidocProjectInfo; apiNodes: ApiNode[] } | null>(null);
let deleteTimer: NodeJS.Timeout | null = null;
const dialogVisible = ref(false);
const dialogVisible2 = ref(false);
const dialogVisible4 = ref(false);
const importDialogVisible = ref(false);
const showAdvancedSearch = ref(false);
const searchMode = ref<'simple' | 'advanced'>('simple');
const searchConditions = ref<AdvancedSearchConditions>({
  keyword: '',
  searchScope: {
    projectName: true,
    docName: true,
    url: true,
    creator: true,
    maintainer: true,
    method: true,
    remark: true,
    folder: true,
    http: true,
    websocket: true,
    httpMock: true,
    query: true,
    path: true,
    headers: true,
    body: true,
    response: true,
    preScript: true,
    afterScript: true,
    wsMessage: true
  },
  dateRange: {
    type: 'unlimited'
  }
});
const searchResults = ref<GroupedSearchResults[]>([]);
const isSearching = ref(false);
const expandedProjects = ref<Set<string>>(new Set());
const allSearchResults = ref<Map<string, SearchResultItem[]>>(new Map());

const matchKeyword = (item: ApidocProjectInfo, kw: string) => {
  if (!kw) return true;
  const lower = kw.toLowerCase();
  return (
    (item.projectName || '').toLowerCase().includes(lower) ||
    (item.remark || '').toLowerCase().includes(lower) ||
    (item.ownerGroupName || '').toLowerCase().includes(lower)
  );
};

const projectList = computed<ApidocProjectInfo[]>(() => {
  const kw = projectName.value.trim();
  const starIdSet = new Set(projectManagerStore.starProjectList.map(p => p._id));
  return projectListCopy.value
    .filter(val => matchKeyword(val, kw))
    .map(val => ({
      ...val,
      isStared: isStandalone.value ? val.isStared : (val.isStared || starIdSet.has(val._id)),
    }));
});

const starProjects = computed<ApidocProjectInfo[]>(() => {
  const kw = projectName.value.trim();
  return projectManagerStore.starProjectList
    .filter(val => matchKeyword(val, kw))
    .map(val => ({
      ...val,
      isStared: true,
    }));
});

const isEmptyState = computed(() => {
  const hasSearchCondition = projectName.value.trim().length > 0;
  return !hasSearchCondition && projectList.value.length === 0;
});

const getProjectList = async () => {
  projectLoading.value = true;
  try {
    await projectManagerStore.getProjectList();
  } catch (err) {
    console.error(err);
  } finally {
    projectLoading.value = false;
  }
};

const refreshAll = async () => {
  if (!isStandalone.value) {
    directoryLoading.value = true;
    try {
      await projectManagerStore.getGroupDirectory();
    } finally {
      directoryLoading.value = false;
    }
  }
  await getProjectList();
};

const handleSelectGroup = async (groupId: string) => {
  if (selectedGroupId.value === groupId) return;
  projectManagerStore.setSelectedGroupId(groupId);
  if (groupId !== '__my__') {
    const isMy = projectManagerStore.groupDirectory.myGroups.some(g => g._id === groupId);
    if (!isMy && !isSystemAdmin.value && visibilityFilter.value !== 'all') {
      visibilityFilter.value = 'all';
    }
  }
  await getProjectList();
};

const handleVisibilityChange = async () => {
  await getProjectList();
};

const handleOpenEditDialog = (item: ApidocProjectInfo) => {
  currentEditProject.value = {
    _id: item._id,
    projectName: item.projectName,
    remark: item.remark || '',
    ownerGroupId: item.ownerGroupId || '',
    ownerGroupName: item.ownerGroupName || '',
    isPublic: Boolean(item.isPublic),
  };
  dialogVisible2.value = true;
}

const handleOpenPermissionDialog = (item: ApidocProjectInfo) => {
  currentEditProject.value = {
    _id: item._id,
    projectName: item.projectName,
    remark: item.remark || '',
    ownerGroupId: item.ownerGroupId || '',
    ownerGroupName: item.ownerGroupName || '',
    isPublic: Boolean(item.isPublic),
  };
  dialogVisible4.value = true;
}

const deleteProject = (_id: string) => {
  ClConfirm({
    content: t('确定要删除此模块吗?'),
    title: t('提示'),
    confirmButtonText: t('确定/ProjectManagerDeleteProject'),
    cancelButtonText: t('取消'),
    type: 'warning'
  }).then(async () => {
    const notifyProjectDeleted = () => {
      window.desktopAPI?.ipcManager.sendToMain(IPC_EVENTS.apikeel.contentToTopBar.projectDeleted, _id);
    }
    const cleanupMockLogs = async () => {
      try {
        await httpMockLogsCache.clearLogsByProjectId(_id);
      } catch (err) {
        console.error('清理Mock日志失败:', err);
      }
    };
    if (isStandalone.value) {
      try {
        const project = projectManagerStore.projectList.find((p) => p._id === _id);
        if (!project) return;
        const name = project.projectName;
        const backupData = await projectManagerStore.deleteProject(_id);
        if (backupData) {
          deletedProjectData.value = backupData;
        }
        notifyProjectDeleted();
        undoMessage.value = t('已删除模块 "{name}"', { name });
        showUndoNotification.value = true;
        if (deleteTimer) clearTimeout(deleteTimer);
        deleteTimer = setTimeout(async () => {
          await cleanupMockLogs();
          deletedProjectData.value = null;
          deleteTimer = null;
        }, 60000);
      } catch (err) {
        console.error(err);
      }
      return;
    }
    await projectManagerStore.deleteProject(_id);
    await cleanupMockLogs();
    notifyProjectDeleted();
  }).catch((err: Error | string) => {
    if (err === 'cancel' || err === 'close') return;
    console.error(err);
  });
}

const handleUndoDelete = async () => {
  if (!deletedProjectData.value) return;
  if (deleteTimer) {
    clearTimeout(deleteTimer);
    deleteTimer = null;
  }
  showUndoNotification.value = false;
  try {
    await projectManagerStore.restoreProjectFromBackup(deletedProjectData.value);
    deletedProjectData.value = null;
  } catch (err) {
    console.error('撤回删除失败:', err);
  }
}

const handleCloseUndo = async () => {
  showUndoNotification.value = false;
  if (deleteTimer) {
    clearTimeout(deleteTimer);
    deleteTimer = null;
  }
  if (deletedProjectData.value) {
    const projectId = deletedProjectData.value.project._id;
    try {
      await httpMockLogsCache.clearLogsByProjectId(projectId);
    } catch (err) {
      console.error('清理Mock日志失败:', err);
    }
    deletedProjectData.value = null;
  }
}

const handleStar = async (item: ApidocProjectInfo) => {
  if (starLoading.value) return;
  starLoading.value = true;
  try {
    await projectManagerStore.starProject(item._id);
  } catch (err) {
    console.error(err);
  } finally {
    starLoading.value = false;
  }
}

const handleUnStar = async (item: ApidocProjectInfo) => {
  if (unStarLoading.value) return;
  unStarLoading.value = true;
  try {
    await projectManagerStore.unstarProject(item._id);
  } catch (err) {
    console.error(err);
  } finally {
    unStarLoading.value = false;
  }
}

const initCahce = () => {
  const savedState = appStateCache.getProjectManagerSearchState();
  if (savedState) {
    projectName.value = savedState.keyword || '';
    showAdvancedSearch.value = isStandalone.value ? (savedState.showAdvancedSearch || false) : false;
    searchMode.value = isStandalone.value ? (savedState.searchMode || 'simple') : 'simple';
    isFold.value = savedState.isFold || false;
    if (savedState.searchConditions) {
      searchConditions.value = savedState.searchConditions;
    }
    if (isStandalone.value && savedState.keyword && savedState.showAdvancedSearch) {
      debouncedAdvancedSearch();
    }
  }
}

const handleJumpToProject = (item: ApidocProjectInfo) => {
  projectManagerStore.recordVisited(item._id);
  router.push({
    path: '/workbench',
    query: {
      id: item._id,
      name: item.projectName,
      mode: item.permission === 'readOnly' ? 'view' : 'edit',
    },
  });
  window.desktopAPI?.ipcManager.sendToMain(IPC_EVENTS.apikeel.contentToTopBar.projectChanged, {
    projectId: item._id,
    projectName: item.projectName
  })
  projectWorkbenchStore.changeProjectId(item._id);
}

const handleAddSuccess = async (data: { projectId: string, projectName: string }) => {
  if (isStandalone.value) {
    await getProjectList();
  }
  dialogVisible.value = false;
  router.push({
    path: '/workbench',
    query: {
      id: data.projectId,
      name: data.projectName,
      mode: 'edit'
    }
  });
}

const handleEditSuccess = (data?: { id: string, name: string }) => {
  refreshAll();
  if (data) {
    window.desktopAPI?.ipcManager.sendToMain(IPC_EVENTS.apikeel.contentToTopBar.projectRenamed, {
      projectId: data.id,
      projectName: data.name
    });
  }
}

const toggleCollapse = () => {
  isFold.value = !isFold.value;
  saveSearchState();
}

const handleClearSearch = () => {
  projectName.value = '';
}

const debounceSearch = debounce(() => {
  if (showAdvancedSearch.value) {
    searchConditions.value.keyword = projectName.value;
    debouncedAdvancedSearch();
  }
}, 300)

const hasKeyword = (conditions: AdvancedSearchConditions): boolean => {
  return conditions.keyword.trim().length > 0;
};

const debouncedAdvancedSearch = debounce(async () => {
  if (!hasKeyword(searchConditions.value)) {
    searchResults.value = [];
    searchMode.value = 'simple';
    return;
  }
  isSearching.value = true;
  try {
    const results = await performAdvancedSearch(searchConditions.value, isStandalone.value);
    searchResults.value = results;
    allSearchResults.value.clear();
    for (const group of results) {
      const projectId = group.projectId;
      const nodes = await apiNodesCache.getNodesByProjectId(projectId);
      const project = projectListCopy.value.find(p => p._id === projectId);
      if (project) {
        const matchedNodes: SearchResultItem[] = [];
        for (const node of nodes.filter(n => !n.isDeleted)) {
          const match = await matchNode(node, searchConditions.value, project);
          if (match) matchedNodes.push(match);
        }
        allSearchResults.value.set(projectId, matchedNodes);
      }
    }
    searchMode.value = 'advanced';
  } finally {
    isSearching.value = false;
  }
}, 300);

async function matchNode(node: ApiNode, conditions: AdvancedSearchConditions, project: ApidocProjectInfo): Promise<SearchResultItem | null> {
  const { performAdvancedSearch } = await import('@/composables/useAdvancedSearch');
  const tempResults = await performAdvancedSearch(conditions, isStandalone.value);
  for (const group of tempResults) {
    if (group.projectId === project._id) {
      const matchedNode = group.nodes.find(n => n.nodeId === node._id);
      if (matchedNode) return matchedNode;
    }
  }
  return null;
}

const toggleAdvancedSearch = () => {
  showAdvancedSearch.value = !showAdvancedSearch.value;
  if (!showAdvancedSearch.value) {
    searchMode.value = 'simple';
    searchResults.value = [];
    projectName.value = '';
    searchConditions.value.keyword = '';
  }
};

const handleAdvancedSearchClick = () => {
  if (!isStandalone.value) return;
  if (showAdvancedSearch.value) return;
  toggleAdvancedSearch();
};

const handleResetSearch = () => {
  const currentKeyword = searchConditions.value.keyword;
  searchConditions.value = {
    keyword: currentKeyword,
    searchScope: {
      projectName: true,
      docName: true,
      url: true,
      creator: true,
      maintainer: true,
      method: true,
      remark: true,
      folder: true,
      http: true,
      websocket: true,
      httpMock: true,
      query: true,
      path: true,
      headers: true,
      body: true,
      response: true,
      preScript: true,
      afterScript: true,
      wsMessage: true
    },
    dateRange: {
      type: 'unlimited'
    }
  };
  expandedProjects.value.clear();
  allSearchResults.value.clear();
};

const handleJumpToNode = async (item: SearchResultItem) => {
  await projectWorkbenchStore.initProjectBaseInfo({ projectId: item.projectId });
  window.desktopAPI?.ipcManager.sendToMain(IPC_EVENTS.apikeel.contentToTopBar.projectChanged, {
    projectId: item.projectId,
    projectName: item.projectName
  })
  router.push({
    path: '/workbench',
    query: {
      id: item.projectId,
      name: item.projectName,
      mode: 'edit',
      nodeId: item.nodeId
    }
  });
};

const handleLoadMore = async (projectId: string) => {
  expandedProjects.value.add(projectId);
  const allNodes = allSearchResults.value.get(projectId);
  if (allNodes) {
    const group = searchResults.value.find(g => g.projectId === projectId);
    if (group) {
      group.nodes = allNodes;
      group.displayCount = allNodes.length;
      group.hasMore = false;
    }
  }
};

watch(searchConditions, () => {
  debouncedAdvancedSearch();
}, { deep: true });

const saveSearchState = () => {
  appStateCache.setProjectManagerSearchState({
    keyword: projectName.value,
    showAdvancedSearch: showAdvancedSearch.value,
    searchMode: searchMode.value,
    searchConditions: searchConditions.value,
    isFold: isFold.value,
  });
};

watch([projectName, showAdvancedSearch, searchMode, searchConditions], () => {
  saveSearchState();
}, { deep: true });

const createExampleProjectIfNeeded = async () => {
  if (runtimeCache.hasCreatedExampleProject()) return;
  if (runtimeStore.networkMode !== 'offline') return;
  if (projectManagerStore.projectList.length > 0) return;
  try {
    const projectId = await createExampleProject();
    runtimeCache.setExampleProjectCreated();
    await projectManagerStore.getProjectList();
    const project = projectManagerStore.projectList.find(p => p._id === projectId);
    if (project) {
      handleJumpToProject(project);
    }
  } catch (error) {
    console.error('创建示例模块失败:', error);
  }
}

onMounted(async () => {
  initCahce();
  await refreshAll();
  createExampleProjectIfNeeded();
})
</script>

<style lang='scss' scoped>
.project-manager {
  &.is-online-layout {
    display: flex;
    align-items: flex-start;
    gap: 20px;

    @media only screen and (max-width: 900px) {
      flex-direction: column;
    }
  }

  .team-sidebar {
    width: 264px;
    flex-shrink: 0;
    border: 1px solid var(--gray-200);
    border-radius: 6px;
    background: var(--bg-primary, #fff);
    display: flex;
    flex-direction: column;
    max-height: calc(100vh - 140px);

    @media only screen and (max-width: 900px) {
      width: 100%;
      max-height: 280px;
    }

    &__search {
      padding: 12px 12px 8px;
      border-bottom: 1px solid var(--gray-200);
    }

    &__body {
      padding: 8px;
      overflow-y: auto;
      flex: 1;
    }
  }

  .team-section-title {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 8px 4px;
    font-size: 12px;
    font-weight: 600;
    color: var(--gray-500);

    &--other {
      margin-top: 8px;
      padding-top: 12px;
      border-top: 1px dashed var(--gray-200);
    }
  }

  .team-section-count {
    font-size: 11px;
    color: var(--gray-400);
  }

  .team-empty-tip {
    padding: 8px 10px;
    font-size: 12px;
    line-height: 1.5;
    color: var(--gray-400);
  }

  .team-nav-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 10px;
    border-radius: 5px;
    cursor: pointer;
    font-size: 13px;
    color: var(--gray-700);
    transition: background-color 0.15s ease;

    &:hover {
      background: var(--gray-100);
    }

    &.is-active {
      background: var(--el-color-primary-light-9, #ecf5ff);
      color: var(--el-color-primary);
      font-weight: 600;
    }

    &--summary {
      margin-bottom: 4px;
      font-weight: 500;
    }

    &__name {
      flex: 1;
      min-width: 0;
    }

    &__meta {
      display: flex;
      align-items: center;
      gap: 4px;
      flex-shrink: 0;
    }
  }

  .role-badge {
    font-size: 10px;
    line-height: 16px;
    padding: 0 4px;
    border-radius: 3px;
    font-weight: 500;

    &--admin {
      background: #fef0f0;
      color: #f56c6c;
    }

    &--readAndWrite {
      background: #ecf5ff;
      color: #409eff;
    }

    &--readOnly {
      background: #f4f4f5;
      color: #909399;
    }
  }

  .count-pill {
    font-size: 11px;
    line-height: 18px;
    padding: 0 6px;
    border-radius: 10px;
    background: var(--gray-100);
    color: var(--gray-500);

    &--public {
      background: #f0f9eb;
      color: #67c23a;
    }
  }

  .module-main {
    flex: 1;
    min-width: 0;
  }

  .team-context-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 16px;
    margin-bottom: 14px;
    border: 1px solid var(--gray-200);
    border-radius: 6px;
    background: var(--gray-50, #fafafa);

    &__title-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    &__title {
      font-size: 16px;
      font-weight: 600;
      color: var(--gray-800);
    }

    &__desc {
      margin-top: 4px;
      font-size: 12px;
      color: var(--gray-500);
    }
  }

  .section-heading {
    font-size: 15px;
    font-weight: 600;
    margin: 6px 0 12px;
    color: var(--gray-800);
  }

  .empty-container {
    min-height: 360px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .search-item {
    gap: 8px 0;
  }

  .project-wrap {
    display: flex;
    flex-wrap: wrap;
    align-items: stretch;
    gap: 16px;
    margin-bottom: 22px;

    @media only screen and (max-width: 720px) {
      justify-content: center;
    }
  }

  .project-list {
    width: 300px;
    border: 1px solid var(--gray-200);
    border-radius: 6px;
    box-shadow: var(--box-shadow-sm);
    padding: 12px 14px;
    position: relative;
    display: flex;
    flex-direction: column;
    background: var(--bg-primary, #fff);
    transition: border-color 0.15s ease, box-shadow 0.15s ease;

    &:hover {
      border-color: var(--el-color-primary-light-5);
    }

    @media only screen and (max-width: 720px) {
      width: 100%;
    }

    .project-header {
      min-height: 32px;
      display: flex;
      align-items: center;

      .title {
        font-size: 15px;
        font-weight: 600;
        flex: 1;
        min-width: 0;
        margin-right: 8px;
      }

      .operator {
        margin-left: auto;
        display: flex;
        flex-shrink: 0;

        & > div {
          width: 24px;
          height: 24px;
          margin-left: 2px;
          cursor: pointer;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 4px;

          &:hover {
            background: var(--gray-200);
          }
        }
      }
    }

    .module-tags {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 6px;
    }

    .module-remark {
      margin-top: 8px;
      font-size: 12px;
      color: var(--gray-500);
    }

    .module-meta {
      margin-top: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: var(--gray-500);
    }

    .project-bottom {
      width: 100%;
      margin-top: auto;
      padding: 10px 0 0;
      display: flex;
      align-items: center;
    }
  }
}
</style>

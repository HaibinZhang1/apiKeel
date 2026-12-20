import { defineStore } from "pinia"
import { computed, ref } from "vue";
import { projectWorkbenchCache } from '@/cache/projectWorkbench/projectWorkbenchCache.ts';
import { appStateCache } from '@/cache/appState/appStateCache';
import { request } from '@/api/api';
import { ApidocProjectBaseInfoState, ApidocProjectPermission, CommonResponse, ProjectEnvelopeConfig, ProjectMockSummary, ProjectSyncStatusSummary } from "@src/types";
import { useVariable } from './variablesStore';
import { projectCache } from '@/cache/project/projectCache';
import { nodeVariableCache } from '@/cache/variable/nodeVariableCache';
import { useRuntime } from '../runtime/runtimeStore';
import { useEnvironment } from './environmentStore';

export const useProjectWorkbench = defineStore('projectWorkbench', () => {
  const projectId = ref('');
  const projectName = ref('');
  const ownerGroupId = ref('');
  const ownerGroupName = ref('');
  const isPublic = ref(false);
  const isOwnerTeamMember = ref(true);
  const permission = ref<ApidocProjectPermission>('readAndWrite');
  const isAdmin = computed(() => permission.value === 'admin');
  const canEdit = computed(() => permission.value === 'admin' || permission.value === 'readAndWrite');
  const isReadOnly = computed(() => permission.value === 'readOnly');
  const layout = ref<'vertical' | 'horizontal'>('horizontal');
  const userPreferredLayout = ref<'vertical' | 'horizontal'>('horizontal');
  const responseHeight = ref(350);
  const envelopeConfig = ref<ProjectEnvelopeConfig>({
    enabled: false,
    bodyField: 'bizBody',
    commonHeaderTemplate: '{}',
    bizHeaderTemplate: '{}',
    onlyMethods: ['POST'],
    autoDetectWrapped: true,
  });
  const syncStatus = ref<ProjectSyncStatusSummary>({
    enabled: false,
    lastSyncStatus: 'idle',
    lastSyncAt: null,
    lastErrorMessage: '',
    consecutiveFailures: 0,
  });
  const mockSummary = ref<ProjectMockSummary>({
    enabled: false,
    hasToken: false,
    responseEnvelopeEnabled: false,
  });
  const pendingServerMockTab = ref<'config' | 'logs' | 'guide' | null>(null);
  const setPendingServerMockTab = (tab: 'config' | 'logs' | 'guide' | null): void => {
    pendingServerMockTab.value = tab;
  };
  const setEnvelopeConfig = (cfg?: Partial<ProjectEnvelopeConfig> | null): void => {
    envelopeConfig.value = {
      enabled: Boolean(cfg?.enabled),
      bodyField: cfg?.bodyField || 'bizBody',
      commonHeaderTemplate: cfg?.commonHeaderTemplate ?? '{}',
      bizHeaderTemplate: cfg?.bizHeaderTemplate ?? '{}',
      onlyMethods: Array.isArray(cfg?.onlyMethods) && cfg.onlyMethods.length > 0 ? cfg.onlyMethods : ['POST'],
      autoDetectWrapped: cfg?.autoDetectWrapped !== false,
    };
  };
  const setSyncStatus = (status?: Partial<ProjectSyncStatusSummary> | null): void => {
    syncStatus.value = {
      enabled: Boolean(status?.enabled),
      lastSyncStatus: status?.lastSyncStatus || 'idle',
      lastSyncAt: status?.lastSyncAt ?? null,
      lastErrorMessage: status?.lastErrorMessage || '',
      consecutiveFailures: status?.consecutiveFailures || 0,
    };
  };
  const setMockSummary = (summary?: Partial<ProjectMockSummary> | null): void => {
    mockSummary.value = {
      enabled: Boolean(summary?.enabled),
      hasToken: Boolean(summary?.hasToken),
      responseEnvelopeEnabled: Boolean(summary?.responseEnvelopeEnabled),
    };
  };
  //改变项目id
  const changeProjectId = (id: string): void => {
    projectId.value = id;
  }
  //改变项目权限
  const changePermission = (nextPermission?: ApidocProjectPermission): void => {
    permission.value = nextPermission || 'readAndWrite';
  }
  //改变项目名称
  const changeProjectName = (name: string): void => {
    projectName.value = name;
  }
  //改变布局方式
  const changeLayout = (layoutOption: 'horizontal' | 'vertical'): void => {
    layout.value = layoutOption;
    userPreferredLayout.value = layoutOption;
    projectWorkbenchCache.setProjectWorkbenchLayout(layoutOption)
  }
  //根据窗口宽度自动调整布局
  const autoAdjustLayout = (windowWidth: number): void => {
    if (windowWidth < 1400) {
      layout.value = 'vertical';
    } else {
      layout.value = userPreferredLayout.value;
    }
  }
  //初始化布局
  const initLayout = (): void => {
    const cachedLayout = projectWorkbenchCache.getProjectWorkbenchLayout();
    layout.value = cachedLayout;
    userPreferredLayout.value = cachedLayout;
  }
  //更新响应区域高度 CSS 变量
  const updateResponseHeightCssVar = (height: number): void => {
    document.documentElement.style.setProperty('--apikeel-response-height', `${height}px`);
  }
  //改变响应区域高度
  const changeResponseHeight = (height: number): void => {
    responseHeight.value = height;
    appStateCache.setResponseHeight(height);
    updateResponseHeightCssVar(height);
  }
  //初始化响应区域高度
  const initResponseHeight = (): void => {
    responseHeight.value = appStateCache.getResponseHeight();
    updateResponseHeightCssVar(responseHeight.value);
  }
  //初始化项目基本信息
  const initProjectBaseInfo = async (payload: { projectId: string }): Promise<void> => {
    const runtimeStore = useRuntime();
    const environmentStore = useEnvironment();
    const isOffline = runtimeStore.networkMode === 'offline';
    changeProjectId(payload.projectId);
    await environmentStore.ensureProjectLoaded(payload.projectId);
    const { replaceVariables } = useVariable();
    if (isOffline) {
      changePermission('admin');
      const projectInfo = await projectCache.getProjectInfo(payload.projectId);
      if (projectInfo) {
        changeProjectName(projectInfo.projectName);
        changeProjectId(projectInfo._id);
      }
      const response = await nodeVariableCache.getVariableByProjectId(payload.projectId);
      if (response.code === 0) {
        replaceVariables(response.data);
        return Promise.resolve();
      }
      return Promise.reject();
    }
    return new Promise((resolve, reject) => {
      const params = {
        _id: payload.projectId,
      }
      request.get<CommonResponse<ApidocProjectBaseInfoState>, CommonResponse<ApidocProjectBaseInfoState>>('/api/project/project_full_info', { params }).then((res) => {
        changeProjectId(res.data._id);
        changeProjectName(res.data.projectName);
        changePermission(res.data.permission);
        ownerGroupId.value = res.data.ownerGroupId || '';
        ownerGroupName.value = res.data.ownerGroupName || '';
        isPublic.value = Boolean(res.data.isPublic);
        isOwnerTeamMember.value = res.data.isOwnerTeamMember !== false;
        replaceVariables(res.data.variables)
        setEnvelopeConfig(res.data.envelopeConfig)
        setSyncStatus(res.data.syncStatus)
        setMockSummary(res.data.mockSummary)
        resolve()
      }).catch((err) => {
        console.error(err);
        reject(err);
      })
    });
  }
  return {
    projectId,
    projectName,
    ownerGroupId,
    ownerGroupName,
    isPublic,
    isOwnerTeamMember,
    permission,
    isAdmin,
    canEdit,
    isReadOnly,
    layout,
    responseHeight,
    envelopeConfig,
    syncStatus,
    mockSummary,
    pendingServerMockTab,
    setEnvelopeConfig,
    setSyncStatus,
    setMockSummary,
    setPendingServerMockTab,
    changeProjectId,
    changeProjectName,
    changePermission,
    changeLayout,
    autoAdjustLayout,
    initLayout,
    changeResponseHeight,
    initResponseHeight,
    initProjectBaseInfo,
  }
})

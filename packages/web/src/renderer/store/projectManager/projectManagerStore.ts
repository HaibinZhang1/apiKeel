import { request } from '@/api/api';
import { projectCache } from '@/cache/project/projectCache';
import { apiNodesCache } from '@/cache/nodes/nodesCache';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { generateEmptyProject } from '@/helper';
import { nanoid } from 'nanoid';
import type {
  ApidocProjectInfo,
  ApidocProjectListInfo,
  CommonResponse,
  ApiNode,
  GroupDirectoryResponse,
} from '@src/types';
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { trackEvent } from '@/utils/analytics';

const SELECTED_GROUP_CACHE_KEY = 'apikeel:home:selectedGroupId';

export type AddProjectOptions = {
  users?: { userId: string; userName: string; permission: string }[];
  groups?: { groupId: string; groupName: string }[];
  ownerGroupId?: string;
  isPublic?: boolean;
  remark?: string;
};

export type UpdateProjectPayload = {
  projectName: string;
  remark?: string;
  ownerGroupId?: string;
  isPublic?: boolean;
};

export const useProjectManagerStore = defineStore('projectManager', () => {
  const runtimeStore = useRuntime();
  const projectList = ref<ApidocProjectInfo[]>([]);
  const starProjectList = ref<ApidocProjectInfo[]>([]);
  const deletedProjects = ref<ApidocProjectInfo[]>([]);
  const hasSyncedProjectDocNum = ref(false);
  const groupDirectory = ref<GroupDirectoryResponse>({
    isSystemAdmin: false,
    myGroups: [],
    otherGroups: [],
  });
  const selectedGroupId = ref<string>(localStorage.getItem(SELECTED_GROUP_CACHE_KEY) || '');
  const visibilityFilter = ref<'all' | 'public' | 'private'>('all');
  const isStandalone = computed(() => runtimeStore.networkMode === 'offline');

  const setSelectedGroupId = (groupId: string) => {
    selectedGroupId.value = groupId;
    try {
      localStorage.setItem(SELECTED_GROUP_CACHE_KEY, groupId);
    } catch {
      // ignore storage errors
    }
  };

  // 获取首页团队目录（我的团队 + 其他团队）
  const getGroupDirectory = async (): Promise<GroupDirectoryResponse> => {
    if (isStandalone.value) {
      return groupDirectory.value;
    }
    try {
      const res = await request.get<CommonResponse<GroupDirectoryResponse>, CommonResponse<GroupDirectoryResponse>>('/api/group/directory');
      groupDirectory.value = res.data || { isSystemAdmin: false, myGroups: [], otherGroups: [] };
      const allGroupIds = new Set([
        ...groupDirectory.value.myGroups.map(g => g._id),
        ...groupDirectory.value.otherGroups.map(g => g._id),
      ]);
      // 恢复或自动确定默认选中团队：优先保留上次有效选择，否则默认选中第一个归属团队，否则我的全部模块或首个有开放模块的团队
      if (!selectedGroupId.value || (selectedGroupId.value !== '__my__' && !allGroupIds.has(selectedGroupId.value))) {
        if (groupDirectory.value.myGroups.length > 0) {
          setSelectedGroupId(groupDirectory.value.myGroups[0]._id);
        } else if (groupDirectory.value.otherGroups.length > 0) {
          const firstWithPublic = groupDirectory.value.otherGroups.find(g => g.publicModuleCount > 0 || groupDirectory.value.isSystemAdmin);
          setSelectedGroupId(firstWithPublic ? firstWithPublic._id : '__my__');
        } else {
          setSelectedGroupId('__my__');
        }
      }
      return groupDirectory.value;
    } catch (err) {
      console.error(err);
      return groupDirectory.value;
    }
  };

  // 获取模块列表
  const getProjectList = async (options?: { groupId?: string; visibility?: 'all' | 'public' | 'private' }): Promise<ApidocProjectInfo[]> => {
    try {
      if (isStandalone.value) {
        const list = await projectCache.getProjectList();
        if (!hasSyncedProjectDocNum.value) {
          hasSyncedProjectDocNum.value = true;
          const refreshedList = await Promise.all(list.map(async (project) => {
            const refreshedDocNum = await apiNodesCache.refreshProjectNodeNum(project._id);
            if (refreshedDocNum === null || refreshedDocNum === project.docNum) {
              return project;
            }
            return { ...project, docNum: refreshedDocNum };
          }));
          projectList.value = refreshedList;
          starProjectList.value = refreshedList.filter(item => item.isStared);
          return refreshedList;
        }
        projectList.value = list;
        starProjectList.value = list.filter(item => item.isStared);
        return list;
      }
      const queryGroupId = options?.groupId !== undefined ? options.groupId : selectedGroupId.value;
      const queryVisibility = options?.visibility !== undefined ? options.visibility : visibilityFilter.value;
      const params: Record<string, string> = {};
      if (queryGroupId) {
        params.groupId = queryGroupId;
      }
      if (queryVisibility && queryVisibility !== 'all') {
        params.visibility = queryVisibility;
      }
      const res = await request.get<CommonResponse<ApidocProjectListInfo>, CommonResponse<ApidocProjectListInfo>>('/api/project/project_list', { params });
      projectList.value = res.data.list || [];
      starProjectList.value = res.data.starList || projectList.value.filter(item => item.isStared);
      return projectList.value;
    } catch (err) {
      console.error(err);
      return [];
    }
  };

  // 新增模块
  const addProject = async (projectName: string, options?: AddProjectOptions): Promise<{ projectId: string; projectName: string } | null> => {
    try {
      if (isStandalone.value) {
        const projectId = nanoid();
        const project = generateEmptyProject(projectId);
        project.projectName = projectName;
        await projectCache.addProject(project);
        await getProjectList();
        trackEvent('project_created', { project_name: projectName });
        return { projectId, projectName };
      }
      const params = {
        projectName,
        remark: options?.remark || '',
        ownerGroupId: options?.ownerGroupId || '',
        isPublic: Boolean(options?.isPublic),
        users: options?.users || [],
        groups: options?.groups || [],
      };
      const res = await request.post<CommonResponse<string>, CommonResponse<string>>('/api/project/add_project', params);
      if (options?.ownerGroupId) {
        setSelectedGroupId(options.ownerGroupId);
      }
      await Promise.all([getGroupDirectory(), getProjectList()]);
      return { projectId: res.data, projectName };
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  // 更新模块
  const updateProject = async (projectId: string, payload: string | UpdateProjectPayload): Promise<boolean> => {
    const normalized: UpdateProjectPayload = typeof payload === 'string'
      ? { projectName: payload }
      : payload;
    try {
      if (isStandalone.value) {
        await projectCache.updateProject(projectId, { projectName: normalized.projectName, updatedAt: new Date().toISOString() });
        await getProjectList();
        return true;
      }
      await request.put('/api/project/edit_project', {
        _id: projectId,
        projectName: normalized.projectName,
        remark: normalized.remark,
        ownerGroupId: normalized.ownerGroupId,
        isPublic: normalized.isPublic,
      });
      await Promise.all([getGroupDirectory(), getProjectList()]);
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 删除模块（软删除），返回备份数据用于撤回
  const deleteProject = async (projectId: string): Promise<{ project: ApidocProjectInfo; apiNodes: ApiNode[] } | null> => {
    try {
      if (isStandalone.value) {
        const list = await projectCache.getProjectList();
        const project = list.find((p) => p._id === projectId);
        if (!project) return null;
        const apiNodes = await apiNodesCache.getAllNodes();
        const projectApiNodes = apiNodes.filter((node) => node.projectId === projectId);
        const backupData = {
          project: JSON.parse(JSON.stringify(project)) as ApidocProjectInfo,
          apiNodes: projectApiNodes.length > 0 ? (JSON.parse(JSON.stringify(projectApiNodes)) as ApiNode[]) : [],
        };
        await projectCache.deleteProject(projectId);
        await getProjectList();
        trackEvent('project_deleted', { project_id: projectId });
        return backupData;
      }
      await request.delete('/api/project/delete_project', { data: { ids: [projectId] } });
      await Promise.all([getGroupDirectory(), getProjectList()]);
      return null;
    } catch (err) {
      console.error(err);
      return null;
    }
  };

  // 恢复项目（从备份数据恢复，用于撤回删除）
  const restoreProjectFromBackup = async (backupData: { project: ApidocProjectInfo; apiNodes: ApiNode[] }): Promise<boolean> => {
    try {
      const projectId = backupData.project._id;
      const restoredProject = JSON.parse(JSON.stringify(backupData.project)) as ApidocProjectInfo;
      restoredProject.isDeleted = false;
      const updateResult = await projectCache.updateProject(projectId, restoredProject);
      if (!updateResult) {
        await projectCache.addProject(restoredProject);
      }
      const savedNodes = backupData.apiNodes;
      if (savedNodes && savedNodes.length > 0) {
        const restorePromises = savedNodes.map((node) => {
          const clonedNode = JSON.parse(JSON.stringify(node)) as ApiNode;
          clonedNode.isDeleted = false;
          return apiNodesCache.addNode(clonedNode);
        });
        await Promise.all(restorePromises);
      }
      await getProjectList();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 获取已删除模块列表
  const getDeletedProjects = async (): Promise<ApidocProjectInfo[]> => {
    try {
      if (!isStandalone.value) {
        const res = await request.get<CommonResponse<ApidocProjectInfo[]>, CommonResponse<ApidocProjectInfo[]>>('/api/project/project_deleted_list');
        deletedProjects.value = res.data || [];
        return deletedProjects.value;
      }
      const projects = await projectCache.getDeletedProjectList();
      deletedProjects.value = projects;
      return projects;
    } catch (err) {
      console.error(err);
      return [];
    }
  };

  // 恢复已删除模块（从回收站恢复）
  const recoverProject = async (projectId: string): Promise<boolean> => {
    try {
      if (!isStandalone.value) {
        const res = await request.put<CommonResponse<string[]>, CommonResponse<string[]>>('/api/project/project_restore', { ids: [projectId] });
        const restoredIds = res.data || [];
        const success = restoredIds.includes(projectId);
        if (success) {
          await Promise.all([getDeletedProjects(), getGroupDirectory(), getProjectList()]);
        }
        return success;
      }
      const success = await projectCache.recoverProject(projectId);
      if (success) {
        const apiNodes = await apiNodesCache.getAllNodes(true);
        const projectApiNodes = apiNodes.filter((node) => node.projectId === projectId && node.isDeleted);
        if (projectApiNodes.length > 0) {
          for (const node of projectApiNodes) {
            const updatedNode = { ...node, isDeleted: false };
            await apiNodesCache.replaceNode(updatedNode);
          }
        }
        await apiNodesCache.refreshProjectNodeNum(projectId);
        await getDeletedProjects();
        await getProjectList();
      }
      return success;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 批量恢复已删除模块
  const batchRecoverProjects = async (projectIds: string[]): Promise<{ successCount: number; failCount: number }> => {
    if (!isStandalone.value) {
      const uniqueIds = Array.from(new Set(projectIds));
      const res = await request.put<CommonResponse<string[]>, CommonResponse<string[]>>('/api/project/project_restore', { ids: uniqueIds });
      const restoredIds = new Set(res.data || []);
      const successCount = uniqueIds.filter(id => restoredIds.has(id)).length;
      const failCount = uniqueIds.length - successCount;
      await Promise.all([getDeletedProjects(), getGroupDirectory(), getProjectList()]);
      return { successCount, failCount };
    }
    let successCount = 0;
    let failCount = 0;
    for (const projectId of projectIds) {
      try {
        const success = await projectCache.recoverProject(projectId);
        if (success) {
          const apiNodes = await apiNodesCache.getAllNodes(true);
          const projectApiNodes = apiNodes.filter((node) => node.projectId === projectId && node.isDeleted);
          if (projectApiNodes.length > 0) {
            for (const node of projectApiNodes) {
              const updatedNode = { ...node, isDeleted: false };
              await apiNodesCache.replaceNode(updatedNode);
            }
          }
          await apiNodesCache.refreshProjectNodeNum(projectId);
          successCount++;
        } else {
          failCount++;
        }
      } catch {
        failCount++;
      }
    }
    await getDeletedProjects();
    await getProjectList();
    return { successCount, failCount };
  };

  // 收藏模块
  const starProject = async (projectId: string): Promise<boolean> => {
    try {
      if (isStandalone.value) {
        const list = await projectCache.getProjectList();
        const project = list.find((p) => p._id === projectId);
        if (project) {
          project.isStared = true;
          await projectCache.setProjectList(list);
          projectList.value = list;
          starProjectList.value = list.filter(p => p.isStared);
        }
        return true;
      }
      await request.put('/api/project/star', { projectId });
      const project = projectList.value.find((p) => p._id === projectId);
      if (project) {
        project.isStared = true;
        if (!starProjectList.value.some(p => p._id === projectId)) {
          starProjectList.value = [{ ...project, isStared: true }, ...starProjectList.value];
        }
      }
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 取消收藏模块
  const unstarProject = async (projectId: string): Promise<boolean> => {
    try {
      if (isStandalone.value) {
        const list = await projectCache.getProjectList();
        const project = list.find((p) => p._id === projectId);
        if (project) {
          project.isStared = false;
          await projectCache.setProjectList(list);
          projectList.value = list;
          starProjectList.value = list.filter(p => p.isStared);
        }
        return true;
      }
      await request.put('/api/project/unstar', { projectId });
      const project = projectList.value.find((p) => p._id === projectId);
      if (project) {
        project.isStared = false;
      }
      starProjectList.value = starProjectList.value.filter(p => p._id !== projectId);
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  };

  // 记录模块访问
  const recordVisited = async (projectId: string): Promise<void> => {
    try {
      if (!isStandalone.value) {
        await request.put('/api/project/visited', { projectId });
      }
    } catch (err) {
      console.error(err);
    }
  };

  return {
    projectList,
    starProjectList,
    deletedProjects,
    groupDirectory,
    selectedGroupId,
    visibilityFilter,
    setSelectedGroupId,
    getGroupDirectory,
    getProjectList,
    addProject,
    updateProject,
    deleteProject,
    restoreProjectFromBackup,
    getDeletedProjects,
    recoverProject,
    batchRecoverProjects,
    starProject,
    unstarProject,
    recordVisited,
  };
});

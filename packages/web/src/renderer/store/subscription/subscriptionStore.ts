import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  fetchProjectSubscriptionStatus,
  toggleApiSubscription,
  updateApiSubscriptionPreference,
} from '@/api/changeLog';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { brandConfig } from '@src/config/brand';
import type {
  ProjectSubscriptionStatus,
  SubscriptionNotifyLevel,
  SubscriptionTargetType,
} from '@src/types/changeLog/changeLog';

export const useSubscriptionStore = defineStore('apiSubscription', () => {
  const runtimeStore = useRuntime();
  const statusByProject = ref<Record<string, ProjectSubscriptionStatus>>({});
  const loadingByProject = ref<Record<string, boolean>>({});

  const isOnlineFeatureAvailable = () => {
    return (
      !brandConfig.offlineOnly &&
      runtimeStore.networkMode === 'online' &&
      Boolean(runtimeStore.userInfo.id) &&
      Boolean(runtimeStore.userInfo.token)
    );
  };

  const loadProjectSubscriptions = async (projectId: string, force = false) => {
    if (!projectId || !isOnlineFeatureAvailable()) return;
    if (!force && statusByProject.value[projectId]) return;
    if (loadingByProject.value[projectId]) return;

    loadingByProject.value[projectId] = true;
    try {
      const res = await fetchProjectSubscriptionStatus(projectId);
      statusByProject.value[projectId] = res.data;
    } catch {
      // 忽略瞬时错误，避免干扰工作台加载
    } finally {
      loadingByProject.value[projectId] = false;
    }
  };

  const getProjectStatus = (projectId: string): ProjectSubscriptionStatus | null => {
    return statusByProject.value[projectId] || null;
  };

  const isDirectSubscribed = (
    projectId: string,
    targetType: SubscriptionTargetType,
    targetId: string
  ): boolean => {
    const status = statusByProject.value[projectId];
    if (!status) return false;
    if (targetType === 'project') return status.projectSubscribed;
    if (targetType === 'folder') {
      return status.folderSubscriptions.some(item => item.targetId === targetId);
    }
    return status.docSubscriptions.some(item => item.targetId === targetId);
  };

  const getDirectNotifyLevel = (
    projectId: string,
    targetType: SubscriptionTargetType,
    targetId: string
  ): SubscriptionNotifyLevel => {
    const status = statusByProject.value[projectId];
    if (!status) return 'all';
    if (targetType === 'project') return status.projectNotifyLevel || 'all';
    if (targetType === 'folder') {
      return (
        status.folderSubscriptions.find(item => item.targetId === targetId)?.notifyLevel ||
        'all'
      );
    }
    return (
      status.docSubscriptions.find(item => item.targetId === targetId)?.notifyLevel ||
      'all'
    );
  };

  const toggle = async (payload: {
    projectId: string;
    targetType: SubscriptionTargetType;
    targetId: string;
    subscribed: boolean;
    notifyLevel?: SubscriptionNotifyLevel;
  }) => {
    if (!isOnlineFeatureAvailable()) return;
    await toggleApiSubscription(payload);
    await loadProjectSubscriptions(payload.projectId, true);
  };

  const updatePreference = async (payload: {
    projectId: string;
    targetType: SubscriptionTargetType;
    targetId: string;
    notifyLevel: SubscriptionNotifyLevel;
  }) => {
    if (!isOnlineFeatureAvailable()) return;
    await updateApiSubscriptionPreference(payload);
    await loadProjectSubscriptions(payload.projectId, true);
  };

  const reset = () => {
    statusByProject.value = {};
    loadingByProject.value = {};
  };

  return {
    statusByProject,
    loadingByProject,
    isOnlineFeatureAvailable,
    loadProjectSubscriptions,
    getProjectStatus,
    isDirectSubscribed,
    getDirectNotifyLevel,
    toggle,
    updatePreference,
    reset,
  };
});

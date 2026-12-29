<template>
  <el-dialog
    :model-value="visible"
    :width="dialogWidth"
    top="5vh"
    :close-on-click-modal="false"
    :close-on-press-escape="false"
    :show-close="false"
    append-to-body
    align-center
    class="force-announcement-modal"
  >
    <template #header>
      <div class="modal-header">
        <div class="header-title-wrap">
          <AlertTriangle :size="18" class="header-alert-icon" />
          <span class="header-title">{{ t('重要系统公告确认') }}</span>
        </div>
        <span v-if="pendingCount > 1" class="queue-badge">
          {{ t('待确认公告进度', { current: 1, total: pendingCount }) }}
        </span>
      </div>
    </template>

    <div v-if="currentPopup" class="modal-body">
      <el-skeleton v-if="loadingFullDetail && !activeDetail" :rows="6" animated />
      <template v-else-if="activeDetail">
        <AnnouncementArticle
          :announcement="activeDetail"
          :table-responses="activeDetail.tableResponses || []"
          :can-submit="Boolean(activeDetail.canSubmit !== false)"
          :allow-edit-after-submit="activeDetail.allowEditAfterSubmit !== false"
          :refreshing-responses="refreshingResponses"
          @table-responded="handleRefreshActiveResponses"
          @refresh-responses="handleRefreshActiveResponses"
        />
        <AnnouncementAckPanel
          :detail="activeDetail"
          :primary-button-text="pendingCount > 1 ? t('提交确认（下一条）') : t('提交并完成确认')"
          @confirmed="handleAfterConfirmed"
        />
      </template>
    </div>

    <template #footer>
      <div class="modal-footer">
        <div class="footer-left">
          <el-button size="small" @click="handleDefer">
            <Clock3 :size="14" class="mr-1" />
            <span>{{ t('稍后处理') }}</span>
          </el-button>
          <el-tooltip
            :content="t('收起后可在工作台查阅资料，顶部将保留不可关闭提醒条直至完成确认')"
            placement="top"
          >
            <CircleAlert :size="14" class="footer-tip-icon" />
          </el-tooltip>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { ElMessage } from 'element-plus';
import { AlertTriangle, CircleAlert, Clock3 } from 'lucide-vue-next';
import {
  fetchUserAnnouncementDetail,
  fetchUserAnnouncementResponsesApi,
} from '@/api/announcement';
import { useNotificationStore } from '@/store/notification/notificationStore';
import type { UserAnnouncementDetail } from '@src/types/announcement/announcement';
import AnnouncementArticle from './AnnouncementArticle.vue';
import AnnouncementAckPanel from './AnnouncementAckPanel.vue';

const { t } = useI18n();
const route = useRoute();
const notificationStore = useNotificationStore();

const loadingFullDetail = ref(false);
const refreshingResponses = ref(false);
const activeDetail = ref<UserAnnouncementDetail | null>(null);
let liveRefreshTimer: ReturnType<typeof setInterval> | null = null;

const currentPopup = computed(() => {
  return notificationStore.activeForcePopupQueue[0] || null;
});

const pendingCount = computed(() => {
  return notificationStore.activeForcePopupQueue.length;
});

const visible = computed(() => {
  if (!notificationStore.isOnlineLoggedIn) return false;
  if (['/login', '/share'].includes(route.path)) return false;
  if (!currentPopup.value) return false;
  // 若用户正在详情弹窗中查看同一条公告，避免双弹窗叠加
  if (
    notificationStore.detailDialogVisible &&
    notificationStore.currentDetail?._id === currentPopup.value._id
  ) {
    return false;
  }
  return true;
});

const dialogWidth = computed(() => {
  const hasTables =
    Boolean(activeDetail.value?.interactiveTables?.length) ||
    Boolean(currentPopup.value?.hasInteractiveTables);
  return hasTables ? 'min(1120px, 92vw)' : '780px';
});

const stopLiveRefresh = () => {
  if (liveRefreshTimer) {
    clearInterval(liveRefreshTimer);
    liveRefreshTimer = null;
  }
};

const loadFullPopupDetail = async (id: string) => {
  loadingFullDetail.value = true;
  try {
    const res = await fetchUserAnnouncementDetail(id);
    if (currentPopup.value?._id === id) {
      activeDetail.value = res.data;
    }
  } catch {
    if (currentPopup.value?._id === id) {
      activeDetail.value = currentPopup.value;
    }
  } finally {
    loadingFullDetail.value = false;
  }
};

const handleRefreshActiveResponses = async () => {
  const id = activeDetail.value?._id;
  if (!id || refreshingResponses.value) return;
  refreshingResponses.value = true;
  try {
    const res = await fetchUserAnnouncementResponsesApi(id);
    if (activeDetail.value && activeDetail.value._id === id) {
      activeDetail.value = {
        ...activeDetail.value,
        isCollectionLocked: res.data.isCollectionLocked,
        deadlineAt: res.data.deadlineAt ?? activeDetail.value.deadlineAt,
        canSubmit: res.data.canSubmit,
        announcementReplies: res.data.announcementReplies,
        tableResponses: res.data.tableResponses,
        serverTime: res.data.serverTime,
      };
    }
  } catch {
    // 静默忽略刷新失败
  } finally {
    refreshingResponses.value = false;
  }
};

watch(
  () => [visible.value, currentPopup.value?._id] as const,
  ([isVis, popupId]) => {
    stopLiveRefresh();
    if (!isVis || !popupId) {
      if (!popupId) {
        activeDetail.value = null;
      }
      return;
    }
    if (activeDetail.value?._id !== popupId) {
      activeDetail.value = null;
      void loadFullPopupDetail(popupId);
    }
    liveRefreshTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void handleRefreshActiveResponses();
    }, 20_000);
  },
  { immediate: true }
);

const handleAfterConfirmed = () => {
  activeDetail.value = null;
};

const handleDefer = () => {
  if (!currentPopup.value) return;
  notificationStore.deferForcePopup(currentPopup.value._id);
  ElMessage.info(t('已收起至顶部提醒条，查阅完资料后可点击顶部「立即处理」继续确认'));
};

onBeforeUnmount(() => {
  stopLiveRefresh();
});
</script>

<style lang="scss" scoped>
.modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .header-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;

    .header-alert-icon {
      color: var(--el-color-danger);
    }

    .header-title {
      font-size: 16px;
      font-weight: 600;
      color: var(--text-primary);
    }
  }

  .queue-badge {
    font-size: 12px;
    padding: 2px 10px;
    border-radius: 12px;
    background: var(--el-color-danger-light-9);
    color: var(--el-color-danger);
    font-weight: 500;
  }
}

.modal-body {
  max-height: 70vh;
  overflow-y: auto;
  padding-right: 4px;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .footer-left {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
  }

  .footer-tip-icon {
    color: var(--text-tertiary);
    cursor: help;
    transition: color 0.15s;

    &:hover {
      color: var(--el-color-primary);
    }
  }
}
</style>

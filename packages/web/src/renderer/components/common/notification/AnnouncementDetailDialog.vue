<template>
  <el-dialog
    v-model="notificationStore.detailDialogVisible"
    :title="t('公告详情')"
    :width="dialogWidth"
    top="5vh"
    append-to-body
    destroy-on-close
    class="announcement-detail-dialog"
  >
    <div class="detail-body">
      <el-skeleton v-if="notificationStore.loadingDetail" :rows="6" animated />
      <template v-else-if="notificationStore.currentDetail">
        <AnnouncementArticle
          :announcement="notificationStore.currentDetail"
          :table-responses="notificationStore.currentDetail.tableResponses || []"
          :can-submit="Boolean(notificationStore.currentDetail.canSubmit && notificationStore.currentDetail.isReplyTarget !== false)"
          :allow-edit-after-submit="notificationStore.currentDetail.allowEditAfterSubmit !== false"
          :refreshing-responses="refreshingResponses"
          @table-responded="handleManualRefresh"
          @refresh-responses="handleManualRefresh"
        />
        <AnnouncementAckPanel
          :detail="notificationStore.currentDetail"
          @confirmed="handleManualRefresh"
        />
      </template>
    </div>
    <template #footer>
      <div class="detail-footer">
        <span v-if="needConfirm" class="confirm-hint">
          {{ t('该公告要求完成确认，请在上方确认区提交') }}
        </span>
        <div class="footer-buttons">
          <el-button @click="notificationStore.closeDetailDialog()">
            {{ t('关闭') }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNotificationStore } from '@/store/notification/notificationStore';
import AnnouncementArticle from './AnnouncementArticle.vue';
import AnnouncementAckPanel from './AnnouncementAckPanel.vue';

const { t } = useI18n();
const notificationStore = useNotificationStore();
const refreshingResponses = ref(false);
let liveRefreshTimer: ReturnType<typeof setInterval> | null = null;

const hasInteractiveTables = computed(() => {
  return Boolean((notificationStore.currentDetail?.interactiveTables || []).length > 0);
});

const dialogWidth = computed(() => {
  return hasInteractiveTables.value ? 'min(1120px, 92vw)' : '780px';
});

const needConfirm = computed(() => {
  const detail = notificationStore.currentDetail;
  if (!detail || detail.isReplyTarget === false) return false;
  const mode = detail.confirmMode || (detail.forcePopup ? 'required' : 'none');
  return mode === 'required' && !(detail.isConfirmed || detail.isPopupConfirmed);
});

const handleManualRefresh = async () => {
  if (refreshingResponses.value) return;
  refreshingResponses.value = true;
  try {
    await notificationStore.refreshCurrentDetailResponses();
  } finally {
    refreshingResponses.value = false;
  }
};

const stopLiveRefresh = () => {
  if (liveRefreshTimer) {
    clearInterval(liveRefreshTimer);
    liveRefreshTimer = null;
  }
};

watch(
  () => [notificationStore.detailDialogVisible, notificationStore.currentDetail?._id] as const,
  ([visible, detailId]) => {
    stopLiveRefresh();
    if (visible && detailId) {
      liveRefreshTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
        void notificationStore.refreshCurrentDetailResponses(detailId);
      }, 20_000);
    }
  }
);

onBeforeUnmount(() => {
  stopLiveRefresh();
});
</script>

<style lang="scss" scoped>
.detail-body {
  max-height: 72vh;
  overflow-y: auto;
  padding-right: 4px;
}

.detail-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .confirm-hint {
    font-size: 12px;
    color: var(--el-color-warning);
  }

  .footer-buttons {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 8px;
  }
}
</style>

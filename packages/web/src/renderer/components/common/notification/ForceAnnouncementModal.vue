<template>
  <el-dialog
    :model-value="visible"
    width="760px"
    top="6vh"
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
      <AnnouncementArticle :announcement="currentPopup" />
    </div>

    <template #footer>
      <div class="modal-footer">
        <span class="footer-tip">{{ t('请阅读以上公告内容并点击确认后继续使用') }}</span>
        <el-button
          type="primary"
          :loading="notificationStore.confirmingPopup"
          @click="handleConfirm"
        >
          {{ pendingCount > 1 ? t('我已阅读并确认（下一条）') : t('我已阅读并确认') }}
        </el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { AlertTriangle } from 'lucide-vue-next';
import { useNotificationStore } from '@/store/notification/notificationStore';
import AnnouncementArticle from './AnnouncementArticle.vue';

const { t } = useI18n();
const route = useRoute();
const notificationStore = useNotificationStore();

const currentPopup = computed(() => {
  return notificationStore.pendingForcePopups[0] || null;
});

const pendingCount = computed(() => {
  return notificationStore.pendingForcePopups.length;
});

const visible = computed(() => {
  if (!notificationStore.isOnlineLoggedIn) return false;
  if (['/login', '/share'].includes(route.path)) return false;
  return Boolean(currentPopup.value);
});

const handleConfirm = async () => {
  if (!currentPopup.value) return;
  try {
    await notificationStore.confirmForcePopup(currentPopup.value._id);
  } catch {
    // 交由全局拦截器提示
  }
};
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
  max-height: 60vh;
  overflow-y: auto;
  padding-right: 4px;
}

.modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;

  .footer-tip {
    font-size: 12.5px;
    color: var(--text-secondary);
  }
}
</style>

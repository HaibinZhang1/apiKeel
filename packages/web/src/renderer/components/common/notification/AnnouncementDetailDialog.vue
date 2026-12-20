<template>
  <el-dialog
    v-model="notificationStore.detailDialogVisible"
    :title="t('公告详情')"
    width="780px"
    top="6vh"
    append-to-body
    destroy-on-close
    class="announcement-detail-dialog"
  >
    <div class="detail-body">
      <el-skeleton v-if="notificationStore.loadingDetail" :rows="6" animated />
      <AnnouncementArticle
        v-else-if="notificationStore.currentDetail"
        :announcement="notificationStore.currentDetail"
      />
    </div>
    <template #footer>
      <div class="detail-footer">
        <span v-if="needConfirm" class="confirm-hint">
          {{ t('该公告要求确认已读') }}
        </span>
        <div class="footer-buttons">
          <el-button
            v-if="needConfirm"
            type="primary"
            :loading="notificationStore.confirmingPopup"
            @click="handleConfirm"
          >
            {{ t('我已阅读并确认') }}
          </el-button>
          <el-button @click="notificationStore.closeDetailDialog()">
            {{ t('关闭') }}
          </el-button>
        </div>
      </div>
    </template>
  </el-dialog>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { useNotificationStore } from '@/store/notification/notificationStore';
import AnnouncementArticle from './AnnouncementArticle.vue';

const { t } = useI18n();
const notificationStore = useNotificationStore();

const needConfirm = computed(() => {
  const detail = notificationStore.currentDetail;
  return Boolean(detail && detail.forcePopup && !detail.isPopupConfirmed);
});

const handleConfirm = async () => {
  const detail = notificationStore.currentDetail;
  if (!detail) return;
  try {
    await notificationStore.confirmForcePopup(detail._id);
    ElMessage.success(t('已确认公告'));
  } catch {
    // 交由全局拦截器提示
  }
};
</script>

<style lang="scss" scoped>
.detail-body {
  max-height: 66vh;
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

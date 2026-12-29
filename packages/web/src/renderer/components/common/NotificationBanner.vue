<template>
  <div v-if="currentNotification" class="notification-banner" :class="`variant-${currentNotification.variant || 'warning'}`" role="alert">
    <div class="content d-flex a-center j-between">
      <div class="left d-flex a-center">
        <component :is="currentNotification.icon" :size="18" :stroke-width="1.5" class="lucide-icon" aria-hidden="true"/>
        <span class="text" :title="currentNotification.message">{{ currentNotification.message }}</span>
        <span v-if="currentNotification.data?.extraMessage" class="extra-text" :title="currentNotification.data.extraMessage">{{ currentNotification.data.extraMessage }}</span>
        <button v-if="currentNotification.data?.extraActionText && currentNotification.data?.extraOnAction" class="btn-action extra-action" @click="handleExtraAction">
          {{ currentNotification.data.extraActionText }}
        </button>
        <button v-if="currentNotification.actionText && currentNotification.onAction" class="btn-action" @click="handleAction">
          {{ currentNotification.actionText }}
        </button>
      </div>
      <div class="right d-flex a-center">
        <div v-if="bannerPagerCount > 1" class="banner-pager">
          <button type="button" class="btn-pager" :aria-label="t('上一条')" @click="handlePrevBanner">
            <ChevronLeft :size="14" />
          </button>
          <span class="pager-index">{{ currentPagerIndex + 1 }} / {{ bannerPagerCount }}</span>
          <button type="button" class="btn-pager" :aria-label="t('下一条')" @click="handleNextBanner">
            <ChevronRight :size="14" />
          </button>
        </div>
        <button v-if="currentNotification.closeable" class="btn-close" @click="handleClose" :aria-label="t('关闭')">
          <X :size="18" :stroke-width="1.5" class="lucide-icon" aria-hidden="true"/>
        </button>
      </div>
    </div>
    <BindEmailDialog v-model="bindEmailDialogVisible" @success="handleBindEmailSuccess" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute } from 'vue-router';
import { AlertTriangle, ChevronLeft, ChevronRight, KeyRound, Megaphone, X } from 'lucide-vue-next';
import { getQuickLoginCredential, clearQuickLoginCredential, clearQuickLoginTipDismissed } from '@/cache/runtime/quickLoginSession';
import { isNotificationDismissed, setNotificationDismissed, clearNotificationDismissed } from '@/cache/runtime/notificationSession';
import type { QuickLoginCredential } from '@src/types/security/quickLogin';
import type { BannerNotification } from '@src/types/common/notification';
import { IPC_EVENTS } from '@src/types/ipc';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { useNotificationStore } from '@/store/notification/notificationStore';
import BindEmailDialog from '@/pages/settings/commonSettings/userConfig/BindEmailDialog.vue';

const { t } = useI18n();
const route = useRoute();
const runtimeStore = useRuntime();
const notificationStore = useNotificationStore();
const bindEmailDialogVisible = ref(false);
const quickLoginCredential = ref<QuickLoginCredential | null>(getQuickLoginCredential());
const quickLoginDismissed = ref(isNotificationDismissed('quick-login'));
const currentBannerIndex = ref(0);
const currentDeferredIndex = ref(0);

// 构建快速登录通知（合并邮箱绑定提示）
const quickLoginNotification = computed<BannerNotification | null>(() => {
  if (!quickLoginCredential.value) return null;
  if (quickLoginDismissed.value) return null;
  const user = runtimeStore.userInfo;
  const needBindEmail = user && !user.email;
  return {
    id: 'quick-login',
    type: 'quick-login',
    message: t('快速登录账号密码提示', {
      loginName: quickLoginCredential.value.loginName,
      password: quickLoginCredential.value.password,
    }),
    icon: KeyRound,
    closeable: true,
    variant: 'warning',
    data: needBindEmail ? {
      extraMessage: t('账号未绑定邮箱提示'),
      extraActionText: t('立即绑定'),
      extraOnAction: () => {
        bindEmailDialogVisible.value = true;
      },
    } : undefined,
  };
});

const activeBannerCount = computed(() => notificationStore.activeBanners.length);
const deferredForceCount = computed(() => notificationStore.deferredForceBanners.length);

watch(activeBannerCount, (count) => {
  if (count === 0) {
    currentBannerIndex.value = 0;
  } else if (currentBannerIndex.value >= count) {
    currentBannerIndex.value = count - 1;
  }
});

watch(deferredForceCount, (count) => {
  if (count === 0) {
    currentDeferredIndex.value = 0;
  } else if (currentDeferredIndex.value >= count) {
    currentDeferredIndex.value = count - 1;
  }
});

// 构建用户“稍后处理”暂缓的强制确认公告提醒条（不可关闭，必须处理后消除）
const deferredForceNotification = computed<BannerNotification | null>(() => {
  if (!notificationStore.isOnlineLoggedIn) return null;
  if (['/login', '/share'].includes(route.path)) return null;
  const list = notificationStore.deferredForceBanners;
  if (list.length === 0) return null;
  const index = Math.min(currentDeferredIndex.value, list.length - 1);
  const item = list[index];
  if (!item) return null;
  const tableHint = item.hasInteractiveTables
    ? t('（含待回填确认表格）')
    : '';
  return {
    id: item._id,
    type: 'announcement',
    message: `${t('[待强制确认]')} ${item.title}`,
    icon: AlertTriangle,
    actionText: t('立即处理'),
    onAction: () => {
      notificationStore.resumeDeferredForcePopup(item._id);
    },
    closeable: false,
    variant: 'error',
    data: {
      extraMessage: item.summary ? `— ${item.summary} ${tableHint}`.trim() : tableHint,
    },
  };
});

// 构建系统公告横幅通知
const announcementBannerNotification = computed<BannerNotification | null>(() => {
  if (!notificationStore.isOnlineLoggedIn) return null;
  if (['/login', '/share'].includes(route.path)) return null;
  const banners = notificationStore.activeBanners;
  if (banners.length === 0) return null;
  const index = Math.min(currentBannerIndex.value, banners.length - 1);
  const banner = banners[index];
  if (!banner) return null;
  const variant = banner.level === 'urgent' ? 'error' : banner.level === 'important' ? 'warning' : 'info';
  const attachmentHint = banner.attachmentCount && banner.attachmentCount > 0
    ? t('[{count} 个附件]', { count: banner.attachmentCount })
    : '';
  const extraParts = [
    banner.summary ? `— ${banner.summary}` : '',
    attachmentHint,
  ].filter(Boolean);
  return {
    id: banner._id,
    type: 'announcement',
    message: banner.title,
    icon: banner.level === 'urgent' ? AlertTriangle : Megaphone,
    actionText: t('查看详情'),
    onAction: () => {
      void notificationStore.openAnnouncementDetail(banner._id);
    },
    closeable: true,
    variant,
    data: extraParts.length > 0 ? {
      extraMessage: extraParts.join(' '),
    } : undefined,
  };
});

const isDeferredForceMode = computed(() => {
  return !quickLoginNotification.value && Boolean(deferredForceNotification.value);
});

const isAnnouncementMode = computed(() => {
  return (
    !quickLoginNotification.value &&
    !deferredForceNotification.value &&
    Boolean(announcementBannerNotification.value)
  );
});

const bannerPagerCount = computed(() => {
  if (isDeferredForceMode.value) return deferredForceCount.value;
  if (isAnnouncementMode.value) return activeBannerCount.value;
  return 0;
});

const currentPagerIndex = computed(() => {
  if (isDeferredForceMode.value) return currentDeferredIndex.value;
  return currentBannerIndex.value;
});

// 当前显示的通知（优先级：快速登录凭证提示 > 暂缓的强制确认待办条 > 普通顶部横幅公告）
const currentNotification = computed<BannerNotification | null>(() => {
  return (
    quickLoginNotification.value ||
    deferredForceNotification.value ||
    announcementBannerNotification.value
  );
});

const handlePrevBanner = () => {
  if (isDeferredForceMode.value) {
    const count = deferredForceCount.value;
    if (count <= 1) return;
    currentDeferredIndex.value = (currentDeferredIndex.value - 1 + count) % count;
    return;
  }
  const count = activeBannerCount.value;
  if (count <= 1) return;
  currentBannerIndex.value = (currentBannerIndex.value - 1 + count) % count;
};

const handleNextBanner = () => {
  if (isDeferredForceMode.value) {
    const count = deferredForceCount.value;
    if (count <= 1) return;
    currentDeferredIndex.value = (currentDeferredIndex.value + 1) % count;
    return;
  }
  const count = activeBannerCount.value;
  if (count <= 1) return;
  currentBannerIndex.value = (currentBannerIndex.value + 1) % count;
};

// 处理操作按钮点击
const handleAction = () => {
  if (currentNotification.value?.onAction) {
    currentNotification.value.onAction();
  }
};
// 处理额外操作按钮点击
const handleExtraAction = () => {
  if (currentNotification.value?.data?.extraOnAction) {
    currentNotification.value.data.extraOnAction();
  }
};
// 处理关闭按钮点击
const handleClose = () => {
  if (!currentNotification.value) return;
  const notificationId = currentNotification.value.id;
  if (currentNotification.value.type === 'announcement') {
    void notificationStore.dismissBanner(notificationId);
    return;
  }
  setNotificationDismissed(notificationId, true);
  if (notificationId === 'quick-login') {
    quickLoginDismissed.value = true;
  }
};
// 绑定邮箱成功后的处理
const handleBindEmailSuccess = (email: string) => {
  if (runtimeStore.userInfo) {
    runtimeStore.updateUserInfo({ ...runtimeStore.userInfo, email });
  }
  bindEmailDialogVisible.value = false;
};
// 清除快速登录数据
const clearQuickLoginData = () => {
  quickLoginCredential.value = null;
  clearQuickLoginCredential();
  clearQuickLoginTipDismissed();
  clearNotificationDismissed('quick-login');
  quickLoginDismissed.value = false;
};

// 监听路由变化，跳转到登录页时清除快速登录数据
watch(
  () => route.path,
  (newPath) => {
    if (newPath === '/login') {
      clearQuickLoginData();
    }
  }
);
// 监听网络模式变化，切换到离线模式时清除快速登录数据
watch(
  () => runtimeStore.networkMode,
  (newMode) => {
    if (newMode === 'offline') {
      clearQuickLoginData();
    }
  }
);
// 监听 IPC 事件，接收快速登录凭证
window.desktopAPI?.ipcManager.onMain(IPC_EVENTS.apikeel.contentToTopBar.quickLoginCredentialChanged, (credential: QuickLoginCredential) => {
  quickLoginCredential.value = credential;
  clearNotificationDismissed('quick-login');
  quickLoginDismissed.value = false;
});
</script>

<style lang="scss" scoped>
.notification-banner {
  width: 100%;
  height: 40px;
  display: flex;
  align-items: center;
  padding: 0 16px;
  box-sizing: border-box;
  border-bottom: 1px solid rgba(0, 0, 0, 0.04);
  color: var(--el-text-color-primary);
  &.variant-warning {
    background-color: var(--el-color-warning-light-9);
    border-bottom-color: var(--el-color-warning-light-7);
  }
  &.variant-info {
    background-color: var(--el-color-primary-light-9);
    border-bottom-color: var(--el-color-primary-light-7);
  }
  &.variant-success {
    background-color: var(--el-color-success-light-9);
    border-bottom-color: var(--el-color-success-light-7);
  }
  &.variant-error {
    background-color: var(--el-color-danger-light-9);
    border-bottom-color: var(--el-color-danger-light-7);
    color: var(--el-color-danger-dark-2, var(--el-color-danger));
  }
  .content {
    width: 100%;
    align-items: center;
    gap: 12px;
    .left {
      gap: 8px;
      flex: 1;
      min-width: 0;
      .lucide-icon {
        flex-shrink: 0;
      }
      .text {
        font-weight: 600;
        white-space: nowrap;
        flex-shrink: 0;
        max-width: 42%;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .extra-text {
        font-size: 13px;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        opacity: 0.88;
        min-width: 0;
      }
      .btn-action {
        background: rgba(0, 0, 0, 0.07);
        border: none;
        border-radius: 4px;
        cursor: pointer;
        color: inherit;
        padding: 4px 10px;
        font-size: 12px;
        font-weight: 500;
        display: flex;
        align-items: center;
        justify-content: center;
        transition: background 0.2s;
        white-space: nowrap;
        flex-shrink: 0;
        &:hover {
          background: rgba(0, 0, 0, 0.13);
        }
        &.extra-action {
          background: rgba(0, 0, 0, 0.12);
          &:hover {
            background: rgba(0, 0, 0, 0.16);
          }
        }
      }
    }
    .right {
      margin-left: auto;
      flex-shrink: 0;
      gap: 8px;
      .banner-pager {
        display: inline-flex;
        align-items: center;
        gap: 2px;
        font-size: 12px;
        opacity: 0.85;
        .btn-pager {
          background: transparent;
          border: none;
          cursor: pointer;
          color: inherit;
          width: 22px;
          height: 22px;
          border-radius: 4px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          &:hover {
            background: rgba(0, 0, 0, 0.08);
          }
        }
        .pager-index {
          min-width: 32px;
          text-align: center;
          font-variant-numeric: tabular-nums;
        }
      }
      .btn-close {
        background: transparent;
        border: none;
        cursor: pointer;
        color: inherit;
        padding: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        &:hover {
          opacity: 0.8;
        }
      }
    }
  }
}
</style>

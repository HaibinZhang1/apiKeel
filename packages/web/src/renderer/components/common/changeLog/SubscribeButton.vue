<template>
  <template v-if="isVisible">
    <el-dropdown
      v-if="directSubscribed"
      trigger="click"
      @command="handleCommand"
    >
      <el-button :size="size" type="primary" plain :loading="submitting">
        <BellRing :size="13" class="mr-1" />
        <span>{{ subscribedLabel }}</span>
        <ChevronDown :size="12" class="ml-1" />
      </el-button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item disabled class="dropdown-header-item">
            {{ t('通知范围设置') }}
          </el-dropdown-item>
          <el-dropdown-item command="level:all">
            <span class="menu-check">{{ notifyLevel === 'all' ? '✓' : '' }}</span>
            <span>{{ t('全部变更（含说明/示例）') }}</span>
          </el-dropdown-item>
          <el-dropdown-item command="level:structural">
            <span class="menu-check">{{ notifyLevel === 'structural' ? '✓' : '' }}</span>
            <span>{{ t('仅结构与破坏性变更') }}</span>
          </el-dropdown-item>
          <el-dropdown-item command="level:breaking">
            <span class="menu-check">{{ notifyLevel === 'breaking' ? '✓' : '' }}</span>
            <span>{{ t('仅破坏性变更') }}</span>
          </el-dropdown-item>
          <el-dropdown-item divided command="unsubscribe" class="danger-item">
            <BellOff :size="13" class="mr-1" />
            <span>{{ t('取消订阅') }}</span>
          </el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <el-tooltip
      v-else
      :content="inheritedHint || t('订阅后接口发生增删改将自动推送站内信提醒')"
      placement="bottom"
    >
      <el-button
        :size="size"
        :plain="inheritedSubscribed"
        :type="inheritedSubscribed ? 'success' : 'default'"
        :loading="submitting"
        @click="handleSubscribe"
      >
        <Bell :size="13" class="mr-1" />
        <span>{{ inheritedSubscribed ? t('已继承订阅') : (label || t('订阅变更')) }}</span>
      </el-button>
    </el-tooltip>
  </template>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { Bell, BellOff, BellRing, ChevronDown } from 'lucide-vue-next';
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore';
import type {
  SubscriptionNotifyLevel,
  SubscriptionTargetType,
} from '@src/types/changeLog/changeLog';

const props = withDefaults(
  defineProps<{
    projectId: string;
    targetType: SubscriptionTargetType;
    targetId: string;
    size?: 'small' | 'default' | 'large';
    label?: string;
    ancestorFolderIds?: string[];
  }>(),
  {
    size: 'small',
    label: '',
    ancestorFolderIds: () => [],
  }
);

const { t } = useI18n();
const subscriptionStore = useSubscriptionStore();
const submitting = ref(false);

const isVisible = computed(() => {
  if (!props.projectId || !props.targetId || props.targetId.startsWith('local_')) {
    return false;
  }
  return subscriptionStore.isOnlineFeatureAvailable();
});

const directSubscribed = computed(() => {
  return subscriptionStore.isDirectSubscribed(
    props.projectId,
    props.targetType,
    props.targetId
  );
});

const notifyLevel = computed(() => {
  return subscriptionStore.getDirectNotifyLevel(
    props.projectId,
    props.targetType,
    props.targetId
  );
});

const inheritedSubscribed = computed(() => {
  if (directSubscribed.value || props.targetType === 'project') return false;
  const status = subscriptionStore.getProjectStatus(props.projectId);
  if (!status) return false;
  if (status.projectSubscribed) return true;
  if (props.ancestorFolderIds && props.ancestorFolderIds.length > 0) {
    return status.folderSubscriptions.some(f => props.ancestorFolderIds.includes(f.targetId));
  }
  return false;
});

const inheritedHint = computed(() => {
  if (!inheritedSubscribed.value) return '';
  const status = subscriptionStore.getProjectStatus(props.projectId);
  if (status?.projectSubscribed) {
    return t('你已订阅整个模块，将自动接收该接口变更通知（点击可单独订阅并定制阈值）');
  }
  return t('你已订阅其上级目录，将自动接收该接口变更通知（点击可单独订阅并定制阈值）');
});

const subscribedLabel = computed(() => {
  if (notifyLevel.value === 'breaking') return t('已订阅 · 仅破坏性');
  if (notifyLevel.value === 'structural') return t('已订阅 · 仅结构');
  return t('已订阅');
});

const handleSubscribe = async () => {
  if (submitting.value) return;
  submitting.value = true;
  try {
    await subscriptionStore.toggle({
      projectId: props.projectId,
      targetType: props.targetType,
      targetId: props.targetId,
      subscribed: true,
      notifyLevel: 'all',
    });
    ElMessage.success(t('订阅成功，接口发生变更将自动推送站内信'));
  } catch {
    // 拦截器提示
  } finally {
    submitting.value = false;
  }
};

const handleCommand = async (command: string) => {
  if (submitting.value) return;
  submitting.value = true;
  try {
    if (command === 'unsubscribe') {
      await subscriptionStore.toggle({
        projectId: props.projectId,
        targetType: props.targetType,
        targetId: props.targetId,
        subscribed: false,
      });
      ElMessage.success(t('已取消订阅'));
    } else if (command.startsWith('level:')) {
      const nextLevel = command.replace('level:', '') as SubscriptionNotifyLevel;
      await subscriptionStore.updatePreference({
        projectId: props.projectId,
        targetType: props.targetType,
        targetId: props.targetId,
        notifyLevel: nextLevel,
      });
      ElMessage.success(t('已更新订阅通知范围'));
    }
  } catch {
    // 拦截器提示
  } finally {
    submitting.value = false;
  }
};

watch(
  () => props.projectId,
  (pid) => {
    if (pid && isVisible.value) {
      void subscriptionStore.loadProjectSubscriptions(pid);
    }
  },
  { immediate: true }
);
</script>

<style lang="scss" scoped>
.menu-check {
  display: inline-block;
  width: 16px;
  font-weight: 700;
  color: var(--el-color-primary);
}

.dropdown-header-item {
  font-size: 11.5px;
  color: var(--text-tertiary);
}

.danger-item {
  color: var(--el-color-danger);
}
</style>

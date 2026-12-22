<template>
  <div
    v-if="visible"
    class="user-dropdown-menu"
    data-test-id="user-menu"
    :style="menuStyle"
    @click.stop
    role="menu"
  >
    <div v-if="runtimeStore.userInfo.loginName" class="user-menu-header">
      <div class="user-menu-name">{{ runtimeStore.userInfo.loginName }}</div>
      <span
        class="user-role-pill"
        :class="runtimeStore.userInfo.role === 'admin' ? 'is-system-admin' : 'is-normal-user'"
      >
        {{ runtimeStore.userInfo.role === 'admin' ? t('系统管理员') : t('普通用户') }}
      </span>
    </div>
    <div
      class="user-menu-item"
      data-test-id="user-menu-change-password-btn"
      role="menuitem"
      tabindex="0"
      @click="handleChangePassword"
      @keydown.enter="handleChangePassword"
      @keydown.space.prevent="handleChangePassword"
    >
      <KeyRound class="user-menu-icon" :size="14" />
      <span class="user-menu-text">{{ t('修改密码') }}</span>
    </div>
    <div
      class="user-menu-item"
      data-test-id="user-menu-logout-btn"
      role="menuitem"
      tabindex="0"
      @click="handleLogout"
      @keydown.enter="handleLogout"
      @keydown.space.prevent="handleLogout"
    >
      <LogOut class="user-menu-icon" :size="14" />
      <span class="user-menu-text">{{ t('退出登录') }}</span>
    </div>
  </div>

  <div
    v-if="visible"
    class="user-menu-overlay"
    data-test-id="user-menu-overlay"
    @click="handleClose"
  ></div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { LogOut, KeyRound } from 'lucide-vue-next'
import type { AnchorRect } from '@src/types/common'
import { useRuntime } from '@/store/runtime/runtimeStore'

const props = withDefaults(defineProps<{
  visible: boolean
  position: AnchorRect
}>(), {
  visible: false,
  position: () => ({ x: 0, y: 0, width: 0, height: 0 })
})

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'logout'): void
  (e: 'change-password'): void
}>()

const { t } = useI18n()
const runtimeStore = useRuntime()

const menuStyle = computed(() => {
  const rightDistance = window.innerWidth - props.position.x - props.position.width
  return {
    position: 'fixed' as const,
    right: `${rightDistance}px`,
    top: `${props.position.y + 2}px`,
    zIndex: '9999'
  }
})

const handleChangePassword = () => {
  emit('change-password')
  emit('close')
}
const handleLogout = () => {
  emit('logout')
  emit('close')
}

const handleClose = () => {
  emit('close')
}
</script>

<style scoped>
.user-dropdown-menu {
  background: var(--bg-primary);
  border: 1px solid var(--border-gray-400);
  border-radius: 8px;
  box-shadow:
    0 8px 24px var(--shadow-xl),
    0 0 1px var(--shadow-sm);
  min-width: 160px;
  padding: 6px 0;
  font-size: 13px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Helvetica Neue', Arial, sans-serif;
  backdrop-filter: blur(10px);
}

.user-menu-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 14px 10px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--border-gray-200, #ebeef5);
}

.user-menu-name {
  font-weight: 600;
  font-size: 13px;
  color: var(--text-primary);
  max-width: 110px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.user-role-pill {
  font-size: 11px;
  line-height: 18px;
  padding: 0 6px;
  border-radius: 10px;
  flex-shrink: 0;
}

.user-role-pill.is-system-admin {
  background: #fef0f0;
  color: #f56c6c;
}

.user-role-pill.is-normal-user {
  background: #f4f4f5;
  color: #606266;
}

.user-menu-icon {
  margin-right: 8px;
  flex: 0 0 auto;
}

.user-menu-item {
  display: flex;
  align-items: center;
  padding: 10px 16px;
  cursor: pointer;
  color: var(--text-primary);
  position: relative;
  margin: 0 4px;
  border-radius: 4px;
}

.user-menu-item:hover {
  background-color: var(--bg-gray-100);
}

.user-menu-text {
  flex: 1;
  font-size: 13px;
  line-height: 1.4;
}

.user-menu-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: var(--zIndex-language);
  background: transparent;
}
</style>

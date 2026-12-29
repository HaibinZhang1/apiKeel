<template>
  <el-dialog
    v-model="visible"
    :title="force ? t('请先修改密码') : t('修改密码')"
    width="460px"
    :close-on-click-modal="false"
    :close-on-press-escape="!force"
    :show-close="!force"
    @close="handleClose"
  >
    <el-alert
      v-if="force"
      class="mb-4"
      type="warning"
      :closable="false"
      :title="t('您当前使用的是初始密码或被管理员重置的密码，请先修改密码后再继续使用')"
    />
    <el-form ref="formRef" :model="formData" :rules="rules" label-width="0">
      <el-form-item prop="oldPassword">
        <el-input v-model="formData.oldPassword" type="password" show-password :placeholder="t('请输入原密码')" maxlength="128">
          <template #prefix>
            <Lock :size="18" class="input-icon" />
          </template>
        </el-input>
      </el-form-item>
      <el-form-item prop="newPassword">
        <el-input v-model="formData.newPassword" type="password" show-password :placeholder="t('请输入新密码')" maxlength="64">
          <template #prefix>
            <KeyRound :size="18" class="input-icon" />
          </template>
        </el-input>
      </el-form-item>
      <el-form-item prop="confirmPassword">
        <el-input v-model="formData.confirmPassword" type="password" show-password :placeholder="t('请输入确认密码')" maxlength="64">
          <template #prefix>
            <KeyRound :size="18" class="input-icon" />
          </template>
        </el-input>
      </el-form-item>
    </el-form>
    <div class="password-policy-tip">
      {{ t('密码要求：8~64位，至少包含大写字母、小写字母、数字、特殊字符中的3类，不含空白字符，且不能与用户名或原密码相同') }}
    </div>
    <template #footer>
      <div class="dialog-footer">
        <el-button v-if="force" @click="handleLogout">{{ t('退出登录') }}</el-button>
        <el-button v-else @click="handleClose">{{ t('取消') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="handleSubmit">{{ t('确定') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { ref, reactive, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { FormInstance, FormRules } from 'element-plus'
import { Lock, KeyRound } from 'lucide-vue-next'
import { request } from '@/api/api'
import { useRuntime } from '@/store/runtime/runtimeStore'
import { validatePasswordStrength } from '@/utils/password'
import type { CommonResponse } from '@src/types'
import { IPC_EVENTS } from '@src/types/ipc'

const props = withDefaults(defineProps<{
  modelValue: boolean
  force?: boolean
}>(), {
  force: false,
})

const emit = defineEmits<{
  (e: 'update:modelValue', value: boolean): void
  (e: 'success', payload: { forced: boolean }): void
  (e: 'logout'): void
}>()

const { t } = useI18n()
const runtimeStore = useRuntime()
const formRef = ref<FormInstance>()
const submitting = ref(false)

const visible = ref(props.modelValue)
const formData = reactive({
  oldPassword: '',
  newPassword: '',
  confirmPassword: '',
})

watch(() => props.modelValue, (val) => {
  visible.value = val
  if (val) {
    formData.oldPassword = ''
    formData.newPassword = ''
    formData.confirmPassword = ''
    formRef.value?.clearValidate()
  }
})

watch(visible, (val) => {
  if (!val && props.force) {
    visible.value = true
    return
  }
  emit('update:modelValue', val)
})

watch(() => formData.oldPassword, () => {
  if (formData.newPassword) {
    formRef.value?.validateField('newPassword').catch(() => {})
  }
})

const passwordValidator = (_rule: unknown, value: string, callback: (error?: Error) => void) => {
  const result = validatePasswordStrength(value, {
    loginName: runtimeStore.userInfo.loginName,
    oldPassword: formData.oldPassword || undefined,
    emptyMessageKey: '请输入新密码',
  })
  if (!result.valid) {
    callback(new Error(t(result.errorKey || '密码需包含大写字母、小写字母、数字、特殊字符中的至少3类')))
    return
  }
  if (formData.confirmPassword) {
    formRef.value?.validateField('confirmPassword').catch(() => {})
  }
  callback()
}

const confirmPasswordValidator = (_rule: unknown, value: string, callback: (error?: Error) => void) => {
  if (!value) {
    callback(new Error(t('请输入确认密码')))
  } else if (value !== formData.newPassword) {
    callback(new Error(t('两次输入的密码不一致')))
  } else {
    callback()
  }
}

const rules: FormRules = {
  oldPassword: [{ required: true, message: t('请输入原密码'), trigger: 'blur' }],
  newPassword: [{ validator: passwordValidator, trigger: 'blur' }],
  confirmPassword: [{ validator: confirmPasswordValidator, trigger: 'blur' }],
}

const handleClose = () => {
  if (props.force) return
  visible.value = false
}

const handleLogout = () => {
  emit('logout')
}

const handleSubmit = async () => {
  try {
    await formRef.value?.validate()
    submitting.value = true
    const wasForced = props.force
    const res = await request.put<
      CommonResponse<{ token?: string; mustChangePassword?: boolean }>,
      CommonResponse<{ token?: string; mustChangePassword?: boolean }>
    >('/api/security/user_password', {
      oldPassword: formData.oldPassword,
      newPassword: formData.newPassword,
    })
    const nextToken = res?.data?.token || runtimeStore.userInfo.token
    runtimeStore.updateUserInfo({
      token: nextToken,
      mustChangePassword: false,
    })
    window.desktopAPI?.ipcManager.sendToMain(IPC_EVENTS.apikeel.contentToTopBar.userInfoChanged, {
      id: runtimeStore.userInfo.id,
      loginName: runtimeStore.userInfo.loginName,
      role: runtimeStore.userInfo.role,
      token: nextToken,
      avatar: runtimeStore.userInfo.avatar,
      mustChangePassword: false,
    })
    emit('success', { forced: wasForced })
    visible.value = false
    emit('update:modelValue', false)
  } catch (error) {
    console.error('Change password error:', error)
  } finally {
    submitting.value = false
  }
}
</script>

<style lang="scss" scoped>
.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
}

.input-icon {
  color: var(--text-secondary);
}

.password-policy-tip {
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-secondary);
  margin-top: -6px;
}

:deep(.el-form-item) {
  margin-bottom: 20px;
}

:deep(.el-input__prefix) {
  display: flex;
  align-items: center;
  margin-left: 8px;
}
</style>

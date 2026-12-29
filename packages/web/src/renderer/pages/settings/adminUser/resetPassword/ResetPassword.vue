
<template>
  <el-dialog :model-value="modelValue" width="480px" :title="t('重置密码')" :before-close="handleClose">
    <el-alert
      class="mb-4"
      type="info"
      :closable="false"
      :title="t('密码要求：8~64位，至少包含大写字母、小写字母、数字、特殊字符中的3类，不含空白字符，且不能与用户名相同；重置后该用户下次登录需强制修改密码')"
    />
    <el-form ref="formRef" :model="formData" :rules="rules" label-width="100px" v-loading="loading2">
      <el-row>
        <el-col :span="24">
          <el-form-item :label="t('新密码') + '：'" prop="password">
            <el-input
              v-model="formData.password"
              type="password"
              show-password
              maxlength="64"
              :placeholder="t('请输入') + t('新密码')"
              clearable
            />
          </el-form-item>
        </el-col>
      </el-row>
    </el-form>
    <template #footer>
      <div>
        <el-button @click="handleClose">{{ t("取消") }}</el-button>
        <el-button :loading="loading" type="primary" @click="handleEditUser">{{ t('确定/AdminUserResetPassword') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { request } from '@/api/api';
import type { FormInstance, FormRules } from 'element-plus';
import { useI18n } from 'vue-i18n'
import { nextTick, ref, watch } from 'vue';
import { message } from '@/helper'
import { validatePasswordStrength } from '@/utils/password'

const modelValue = defineModel<boolean>({
  default: false
})
const props = defineProps({
  userId: {
    type: String,
    default: ''
  },
  loginName: {
    type: String,
    default: ''
  },
})
const emits = defineEmits(['success'])
const { t } = useI18n()

const loading = ref(false);
const loading2 = ref(false);
const formRef = ref<FormInstance>()
const formData = ref({
  password: ''
})

watch(modelValue, (visible) => {
  if (visible) {
    formData.value.password = '';
    formRef.value?.clearValidate();
  }
})

const passwordValidator = (_rule: unknown, value: string, callback: (error?: Error) => void) => {
  const result = validatePasswordStrength(value, {
    loginName: props.loginName,
    emptyMessageKey: '请输入新密码',
  })
  if (!result.valid) {
    callback(new Error(t(result.errorKey || '密码需包含大写字母、小写字母、数字、特殊字符中的至少3类')))
    return
  }
  callback()
}

const rules: FormRules = {
  password: [
    { validator: passwordValidator, trigger: 'blur' },
  ]
}
/*
|--------------------------------------------------------------------------
| 方法定义
|--------------------------------------------------------------------------
*/
//修改用户
const handleEditUser = () => {
  formRef.value?.validate((valid) => {
    if (valid) {
      const params = {
        userId: props.userId,
        password: formData.value.password,
      };
      loading.value = true;
      request.put('/api/security/reset_password', params).then(() => {
        emits('success');
        message.success(t('重置成功'))
        handleClose();
      }).catch((err) => {
        console.error(err);
      }).finally(() => {
        loading.value = false;
      });
    } else {
      nextTick(() => (document.querySelector('.el-form-item.is-error input') as HTMLInputElement)?.focus());
      message.warning(t('请完善必填信息'));
      loading.value = false;
    }
  });
}
//关闭弹窗
const handleClose = () => {
  modelValue.value = false;
}
</script>

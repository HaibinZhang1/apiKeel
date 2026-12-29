<template>
  <el-dialog :model-value="modelValue" width="560px" :title="t('新增用户')" :before-close="handleClose">
    <el-divider content-position="left">{{ t('基础信息') }}</el-divider>
    <el-form ref="formRef" :model="formData" :rules="rules" label-width="110px">
      <el-form-item :label="t('登录名称') + '：'" prop="loginName">
        <el-input v-model="formData.loginName" :placeholder="t('请输入') + t('登录名称')" clearable />
      </el-form-item>
      <el-form-item :label="t('所属团队') + '：'">
        <el-select
          v-model="selectedGroupIds"
          multiple
          filterable
          clearable
          collapse-tags
          collapse-tags-tooltip
          class="w-100"
          :placeholder="t('可选，选择该用户归属的团队（支持多选）')"
        >
          <el-option
            v-for="group in groupOptions"
            :key="group._id"
            :label="group.groupName"
            :value="group._id"
          />
        </el-select>
      </el-form-item>
      <el-form-item v-if="selectedGroupIds.length > 0" :label="t('团队权限') + '：'">
        <el-select v-model="groupPermission" class="w-100">
          <el-option :label="t('只读（仅查看模块文档与临时调试）')" value="readOnly" />
          <el-option :label="t('可编辑（新建模块、维护调试用例与Mock）')" value="readAndWrite" />
          <el-option :label="t('团队管理员（管理本团队成员、模块与团队公告）')" value="admin" />
        </el-select>
      </el-form-item>
    </el-form>
    <el-divider content-position="left">{{ t('系统角色') }}</el-divider>
    <el-checkbox v-model="isAdmin" class="mb-3">{{ t('设为系统管理员（可管理全部团队、用户与系统设置）') }}</el-checkbox>
    <el-alert
      :title="t('新添加的用户初始密码：{password}（首次登录需强制修改密码）', { password: defaultUserPassword })"
      type="warning"
      :closable="false"
    />
    <template #footer>
      <div>
        <el-button @click="handleClose">{{ t('取消') }}</el-button>
        <el-button :loading="loading" type="primary" @click="handleAddUser">{{ t('确定/AdminUserAdd') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { request } from '@/api/api';
import type { PermissionRoleEnum, CommonResponse, ApidocGroupItem, ApidocProjectPermission } from '@src/types'
import { useI18n } from 'vue-i18n'
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { FormInstance } from 'element-plus';
import { message } from '@/helper'
import { DEFAULT_USER_PASSWORD_FALLBACK, fetchDefaultUserPasswordHint } from '@/utils/password'

const modelValue = defineModel<boolean>({
  default: false
})
const emits = defineEmits(['success']);
const roleIds = ref<string[]>([]);
const roleEnum = ref<PermissionRoleEnum>([]);
const groupOptions = ref<ApidocGroupItem[]>([]);
const selectedGroupIds = ref<string[]>([]);
const groupPermission = ref<ApidocProjectPermission>('readAndWrite');
const { t } = useI18n()

const loading = ref(false);
const defaultUserPassword = ref(DEFAULT_USER_PASSWORD_FALLBACK);
const formRef = ref<FormInstance | null>(null);
const formData = ref({
  loginName: ''
})
const rules = {
  loginName: [{ required: true, message: t('请输入') + t('登录名称'), trigger: 'blur' }]
}

const ADMIN_ROLE_ID = '5edf71f2193c7d5fa0ec9b98'
const USER_ROLE_ID = '5ede0ba06f76185204584700'

const getSystemAdminRoleId = () =>
  roleEnum.value.find(role => role._id === ADMIN_ROLE_ID)?.['_id']
  || roleEnum.value.find(role => role.roleName === '系统管理员' || role.roleName === '管理员')?._id

const getNormalUserRoleId = () =>
  roleEnum.value.find(role => role._id === USER_ROLE_ID)?.['_id']
  || roleEnum.value.find(role => role.roleName === '普通用户')?._id

const initDefaultRoleIds = () => {
  const userRoleId = getNormalUserRoleId()
  if (!userRoleId || roleIds.value.length > 0) {
    return
  }
  roleIds.value = [userRoleId]
}

const updateRoleIdsByAdmin = (checked: boolean) => {
  const userRoleId = getNormalUserRoleId()
  const adminRoleId = getSystemAdminRoleId()
  if (!userRoleId) return
  const roleIdSet = new Set(roleIds.value)
  roleIdSet.add(userRoleId)
  if (checked) {
    if (adminRoleId) roleIdSet.add(adminRoleId)
  } else if (adminRoleId) {
    roleIdSet.delete(adminRoleId)
  }
  roleIds.value = Array.from(roleIdSet)
}

const isAdmin = computed({
  get: () => {
    const adminRoleId = getSystemAdminRoleId()
    if (!adminRoleId) return false
    return roleIds.value.includes(adminRoleId)
  },
  set: (checked: boolean) => {
    updateRoleIdsByAdmin(checked)
  },
})

const getRoleEnum = () => {
  request.get<CommonResponse<PermissionRoleEnum>, CommonResponse<PermissionRoleEnum>>('/api/security/role_enum').then((res) => {
    roleEnum.value = res.data;
    initDefaultRoleIds();
  }).catch((err) => {
    console.error(err);
  });
}

const getGroupOptions = () => {
  request.get<CommonResponse<ApidocGroupItem[]>, CommonResponse<ApidocGroupItem[]>>('/api/group/list').then((res) => {
    groupOptions.value = res.data || [];
  }).catch((err) => {
    console.error(err);
  });
}

const loadDefaultUserPassword = async () => {
  defaultUserPassword.value = await fetchDefaultUserPasswordHint();
}

watch(modelValue, (visible) => {
  if (visible) {
    formData.value.loginName = '';
    selectedGroupIds.value = [];
    groupPermission.value = 'readAndWrite';
    initDefaultRoleIds();
    getGroupOptions();
    loadDefaultUserPassword();
  }
});

const handleAddUser = () => {
  formRef.value?.validate((valid) => {
    if (valid) {
      const loginName = formData.value.loginName.trim()
      const roleNames = roleIds.value.map((val) => {
        const role = roleEnum.value.find((item) => item._id === val);
        return role ? role.roleName : '';
      });
      const params = {
        loginName,
        roleIds: roleIds.value,
        roleNames,
        groupIds: selectedGroupIds.value,
        groupPermission: groupPermission.value,
      };
      loading.value = true;
      request.post('/api/security/useradd', params).then(() => {
        emits('success');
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

const handleClose = () => {
  modelValue.value = false;
}

onMounted(() => {
  getRoleEnum();
  getGroupOptions();
})
</script>

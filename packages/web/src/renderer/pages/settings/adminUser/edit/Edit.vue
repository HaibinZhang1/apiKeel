<template>
  <el-dialog :model-value="modelValue" width="560px" :title="t('修改用户')" :before-close="handleClose">
    <el-divider content-position="left">{{ t('基础信息') }}</el-divider>
    <el-form ref="formRef" v-loading="loading2" :model="formInfo" :rules="rules" label-width="110px">
      <el-form-item :label="t('登录名称') + '：'" prop="loginName">
        <el-input v-model="formInfo.loginName" :placeholder="t('请输入登录名称')" />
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
        <div class="f-xs gray-500 mt-1">{{ t('勾选新增团队默认授予下方所选权限；已有团队的细粒度权限请在「团队管理」中调整') }}</div>
      </el-form-item>
      <el-form-item v-if="selectedGroupIds.length > 0" :label="t('新入组权限') + '：'">
        <el-select v-model="groupPermission" class="w-100">
          <el-option :label="t('只读（仅查看模块文档与临时调试）')" value="readOnly" />
          <el-option :label="t('可编辑（新建模块、维护调试用例与Mock）')" value="readAndWrite" />
          <el-option :label="t('团队管理员（管理本团队成员、模块与团队公告）')" value="admin" />
        </el-select>
      </el-form-item>
    </el-form>
    <el-divider content-position="left">{{ t('系统角色') }}</el-divider>
    <el-checkbox v-model="isAdmin">{{ t('设为系统管理员（可管理全部团队、用户与系统设置）') }}</el-checkbox>
    <template #footer>
      <div>
        <el-button @click="handleClose">{{ t('取消') }}</el-button>
        <el-button :loading="loading" type="primary" @click="handleEditUser">{{ t('确定/AdminUserEdit') }}</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import type { PermissionRoleEnum, CommonResponse, ApidocGroupItem, ApidocProjectPermission } from '@src/types'
import { computed, nextTick, onMounted, ref } from 'vue'
import { request } from '@/api/api'
import { message } from '@/helper'
import type { FormInstance, FormRules } from 'element-plus'

const modelValue = defineModel<boolean>({
  default: false
})
const props = defineProps({
  userId: {
    type: String,
    default: ''
  },
})
const emits = defineEmits(['success'])
const formInfo = ref<{ loginName: string }>({ loginName: '' })
const roleIds = ref<string[]>([])
const roleEnum = ref<PermissionRoleEnum>([])
const groupOptions = ref<ApidocGroupItem[]>([])
const selectedGroupIds = ref<string[]>([])
const groupPermission = ref<ApidocProjectPermission>('readAndWrite')
const { t } = useI18n()
const loading = ref(false)
const loading2 = ref(false)
const formRef = ref<FormInstance>()
const rules: FormRules = {
  loginName: [{ required: true, message: t('请输入登录名称'), trigger: 'blur' }]
}

const ADMIN_ROLE_ID = '5edf71f2193c7d5fa0ec9b98'
const USER_ROLE_ID = '5ede0ba06f76185204584700'

const getSystemAdminRoleId = () =>
  roleEnum.value.find(role => role._id === ADMIN_ROLE_ID)?.['_id']
  || roleEnum.value.find(role => role.roleName === '系统管理员' || role.roleName === '管理员')?._id

const getNormalUserRoleId = () =>
  roleEnum.value.find(role => role._id === USER_ROLE_ID)?.['_id']
  || roleEnum.value.find(role => role.roleName === '普通用户')?._id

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

const getUserInfo = () => {
  loading2.value = true
  request.get('/api/security/user_info_by_id', { params: { _id: props.userId } }).then((res) => {
    formInfo.value.loginName = res.data.loginName
    roleIds.value = res.data.roleIds || []
    selectedGroupIds.value = res.data.groupIds || []
  }).catch((err) => {
    console.error(err)
  }).finally(() => {
    loading2.value = false
  })
}

const getRoleEnum = () => {
  request.get<CommonResponse<PermissionRoleEnum>, CommonResponse<PermissionRoleEnum>>('/api/security/role_enum').then((res) => {
    roleEnum.value = res.data
  }).catch((err) => {
    console.error(err)
  })
}

const getGroupOptions = () => {
  request.get<CommonResponse<ApidocGroupItem[]>, CommonResponse<ApidocGroupItem[]>>('/api/group/list').then((res) => {
    groupOptions.value = res.data || []
  }).catch((err) => {
    console.error(err)
  })
}

const handleEditUser = () => {
  formRef.value?.validate((valid) => {
    if (valid) {
      const roleNames = roleIds.value.map((val) => {
        const role = roleEnum.value.find((item) => item._id === val)
        return role ? role.roleName : ''
      })
      const params = {
        _id: props.userId,
        loginName: formInfo.value.loginName.trim(),
        roleIds: roleIds.value,
        roleNames,
        groupIds: selectedGroupIds.value,
        groupPermission: groupPermission.value,
      }
      loading.value = true
      request.put('/api/security/user_permission', params).then(() => {
        emits('success')
        handleClose()
      }).catch((err) => {
        console.error(err)
      }).finally(() => {
        loading.value = false
      })
    } else {
      nextTick(() => (document.querySelector('.el-form-item.is-error input') as HTMLInputElement)?.focus())
      message.warning(t('请完善必填信息'))
    }
  })
}

const handleClose = () => {
  modelValue.value = false
}

onMounted(() => {
  getRoleEnum()
  getGroupOptions()
  getUserInfo()
})
</script>

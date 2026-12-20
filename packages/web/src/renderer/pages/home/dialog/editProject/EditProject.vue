<template>
  <el-dialog :model-value="modelValue" top="10vh" width="520px" :title="t('编辑模块')" :before-close="handleClose" @opened="handleDialogOpened">
    <el-form ref="form" :model="formInfo" :rules="rules" label-width="110px" @submit.prevent="() => {}">
      <el-form-item :label="`${t('模块名称')}：`" prop="projectName">
        <el-input ref="projectNameInput" v-model="formInfo.projectName" :size="config.renderConfig.layout.size"
          maxlength="30" show-word-limit :placeholder="t('请输入模块名称')" @keydown.enter="handleEditProject"></el-input>
      </el-form-item>
      <el-form-item v-if="!isStandalone" :label="`${t('归属团队')}：`">
        <el-select v-model="formInfo.ownerGroupId" class="w-100" filterable :placeholder="t('请选择归属团队')" :disabled="transferableGroups.length <= 1">
          <el-option
            v-for="group in transferableGroups"
            :key="group._id"
            :label="group.groupName"
            :value="group._id"
          />
        </el-select>
        <div class="f-xs gray-500 mt-1">{{ t('仅目标团队管理员或系统管理员可调整模块归属团队') }}</div>
      </el-form-item>
      <el-form-item v-if="!isStandalone" :label="`${t('对外开放')}：`">
        <div class="d-flex flex-column">
          <el-switch v-model="formInfo.isPublic" :active-text="t('对外开放')" :inactive-text="t('仅团队内部')" />
          <div class="f-xs gray-500 mt-1">{{ t('开启后，其他团队成员可只读查看接口文档与在线临时调试，不可修改') }}</div>
        </div>
      </el-form-item>
      <el-form-item :label="`${t('模块备注')}：`">
        <el-input v-model="formInfo.remark" type="textarea" :rows="2" maxlength="200" show-word-limit :placeholder="t('可选，填写该微服务模块的职责说明')" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="handleClose">{{ t('取消') }}</el-button>
      <el-button :loading="loading" type="primary" @click="handleEditProject">{{ t('确定/EditProject') }}</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { config } from '@src/config/config';
import { FormInstance } from 'element-plus';
import { useI18n } from 'vue-i18n'
import { computed, nextTick, ref, watch } from 'vue';
import { useProjectManagerStore } from '@/store/projectManager/projectManagerStore';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { message } from '@/helper'

const modelValue = defineModel<boolean>({
  default: false
})
const props = defineProps({
  projectId: {
    type: String,
    default: '',
  },
  projectName: {
    type: String,
    default: '',
  },
  remark: {
    type: String,
    default: '',
  },
  ownerGroupId: {
    type: String,
    default: '',
  },
  ownerGroupName: {
    type: String,
    default: '',
  },
  isPublic: {
    type: Boolean,
    default: false,
  },
  isFocus: {
    type: Boolean,
    default: true,
  },
})
const emits = defineEmits(['success'])
const { t } = useI18n()

const projectManagerStore = useProjectManagerStore();
const runtimeStore = useRuntime();
const isStandalone = computed(() => runtimeStore.networkMode === 'offline');
const projectNameInput = ref()
const formInfo = ref({
  projectName: '',
  remark: '',
  ownerGroupId: '',
  isPublic: false,
})

const transferableGroups = computed(() => {
  const dir = projectManagerStore.groupDirectory;
  const all = [...dir.myGroups, ...dir.otherGroups];
  const manageable = all.filter(g => g.canManage);
  const map = new Map<string, { _id: string; groupName: string }>();
  if (props.ownerGroupId) {
    const existing = all.find(g => g._id === props.ownerGroupId);
    map.set(props.ownerGroupId, {
      _id: props.ownerGroupId,
      groupName: existing?.groupName || props.ownerGroupName || props.ownerGroupId,
    });
  }
  manageable.forEach(g => {
    map.set(g._id, { _id: g._id, groupName: g.groupName });
  });
  return Array.from(map.values());
});

const handleDialogOpened = () => {
  if (props.isFocus) {
    nextTick(() => {
      const inputEl = projectNameInput.value?.$el?.querySelector('input') || projectNameInput.value?.$el;
      if (inputEl && inputEl.tagName === 'INPUT') {
        inputEl.focus();
        inputEl.select();
      }
    });
  }
};
const rules = ref({
  projectName: [
    { required: true, trigger: 'blur', message: t('请填写模块名称') },
    {
      validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
        if (!value || !value.trim()) {
          callback(new Error(t('模块名称不能为空或仅包含空格')));
        } else {
          callback();
        }
      },
      trigger: 'blur',
    },
  ],
})
const loading = ref(false);
const form = ref<FormInstance>();

watch(
  () => [props.projectName, props.remark, props.ownerGroupId, props.isPublic],
  () => {
    formInfo.value.projectName = props.projectName || '';
    formInfo.value.remark = props.remark || '';
    formInfo.value.ownerGroupId = props.ownerGroupId || '';
    formInfo.value.isPublic = Boolean(props.isPublic);
  },
  { immediate: true }
)

const handleClose = () => {
  modelValue.value = false;
}

const handleEditProject = () => {
  form.value?.validate(async (valid) => {
    if (valid) {
      loading.value = true;
      try {
        const success = await projectManagerStore.updateProject(props.projectId, {
          projectName: formInfo.value.projectName.trim(),
          remark: formInfo.value.remark.trim(),
          ownerGroupId: !isStandalone.value && formInfo.value.ownerGroupId ? formInfo.value.ownerGroupId : undefined,
          isPublic: !isStandalone.value ? formInfo.value.isPublic : undefined,
        });
        if (success) {
          handleClose();
          emits('success', {
            id: props.projectId,
            name: formInfo.value.projectName.trim(),
          });
        }
      } catch (err) {
        console.error(err);
      } finally {
        loading.value = false;
      }
    } else {
      nextTick(() => {
        const input: HTMLInputElement = document.querySelector('.el-form-item.is-error input') as HTMLInputElement;
        if (input) {
          input.focus();
        }
      });
      message.warning(t('请完善必填信息'));
      loading.value = false;
    }
  })
}
</script>

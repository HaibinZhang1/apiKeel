<template>
  <el-dialog :model-value="modelValue" width="560px" top="8vh" :title="t('新建模块')" :before-close="handleClose" data-testid="add-project-dialog" @opened="handleDialogOpened">
    <el-form ref="form" :model="formInfo" :rules="rules" label-width="110px" data-testid="add-project-form" @submit.prevent="() => {}">
      <el-form-item :label="`${t('模块名称')}：`" prop="projectName">
        <el-input ref="projectNameInput" v-model="formInfo.projectName" :size="config.renderConfig.layout.size" :placeholder="t('请输入模块名称，如：order-service')" maxlength="30" show-word-limit data-testid="add-project-name-input" @keydown.enter="handleAddProject"></el-input>
      </el-form-item>
      <el-form-item v-if="!isStandalone" :label="`${t('归属团队')}：`" prop="ownerGroupId">
        <el-select v-model="formInfo.ownerGroupId" class="w-100" filterable :placeholder="t('请选择归属团队')">
          <el-option
            v-for="group in creatableGroups"
            :key="group._id"
            :label="group.groupName"
            :value="group._id"
          >
            <div class="d-flex a-center j-between">
              <span>{{ group.groupName }}</span>
              <span class="f-xs gray-500">{{ group.totalModuleCount }} {{ t('个模块') }}</span>
            </div>
          </el-option>
        </el-select>
        <div class="f-xs gray-500 mt-1">{{ t('归属团队的成员将自动按团队角色继承该模块的访问权限') }}</div>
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
      <el-form-item v-if="!isStandalone" :label="`${t('额外协作者')}：`">
        <RemoteSelector v-model="remoteQueryName" :remote-methods="getRemoteUserOrGroupByName" :loading="loading" :placeholder="t('可选，搜索需单独授权的跨团队成员或团队')" data-testid="add-project-member-select">
          <RemoteSelectorItem v-for="(item, index) in remoteUserOrGroupList" :key="index">
            <div class="d-flex a-center j-between w-100 h-100" @click="handleSelectUser(item)">
              <span>{{ item.name }}</span>
              <el-tag v-if="item.type === 'user'">{{ t('用户') }}</el-tag>
              <el-tag v-if="item.type === 'group'" type="success">{{ t('团队') }}</el-tag>
            </div>
          </RemoteSelectorItem>
          <div v-if="remoteUserOrGroupList.length === 0" class="d-flex a-center j-center w-100 h-40px gray-500">{{ t('暂无数据') }}</div>
        </RemoteSelector>
      </el-form-item>
    </el-form>
    <!-- 额外协作者表格 -->
    <el-table v-if="!isStandalone && selectMemberData.length > 0" :data="selectMemberData" border max-height="220px">
      <el-table-column prop="name" :label="t('名称')" align="center"></el-table-column>
      <el-table-column prop="type" :label="t('类型')" align="center" width="80px">
        <template #default="{ row }">
          <el-tag v-if="row.type === 'user'" size="small">{{ t('用户') }}</el-tag>
          <el-tag v-if="row.type === 'group'" size="small" type="success">{{ t('团队') }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="t('角色(权限)')" align="center">
        <template #default="scope">
          <el-select v-if="scope.row.type === 'user'" v-model="scope.row.permission" :size="config.renderConfig.layout.size">
            <el-option :label="t('只读')" value="readOnly">
              <span>{{ t('只读') }}</span>
              <span class="gray-500">({{ t('仅查看模块') }})</span>
            </el-option>
            <el-option :label="t('读写')" value="readAndWrite">
              <span>{{ t('读写') }}</span>
              <span class="gray-500">({{ t('新增和编辑文档') }})</span>
            </el-option>
            <el-option :label="t('模块管理员')" value="admin">
              <span>{{ t('模块管理员') }}</span>
              <span class="gray-500">({{ t('管理模块配置与协作者') }})</span>
            </el-option>
          </el-select>
          <span v-else class="f-xs gray-500">{{ t('按团队角色继承') }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="t('操作')" align="center" width="80px">
        <template #default="scope">
          <el-button link type="primary" text @click="handleDeleteMember(scope.$index)">{{ t('删除') }}</el-button>
        </template>
      </el-table-column>
    </el-table>
    <template #footer>
      <el-button data-testid="add-project-cancel-btn" @click="handleClose">{{ t('取消') }}</el-button>
      <el-button :loading="loading2" type="primary" data-testid="add-project-confirm-btn" @click="handleAddProject">{{ t('确定/AddProject') }}</el-button>
    </template>
  </el-dialog>
</template>

<script lang="ts" setup>
import { request } from '@/api/api';
import { config } from '@src/config/config';
import type { ApidocProjectMemberInfo, GroupDirectoryItem } from '@src/types'
import { FormInstance } from 'element-plus';
import { useI18n } from 'vue-i18n'
import { computed, nextTick, ref, watch } from 'vue';
import RemoteSelector from '@/components/common/remoteSelect/ClRemoteSelect.vue';
import RemoteSelectorItem from '@/components/common/remoteSelect/ClRemoteSelectItem.vue';
import { useProjectManagerStore } from '@/store/projectManager/projectManagerStore';
import { useRuntime } from '@/store/runtime/runtimeStore';
import { message } from '@/helper'

const modelValue = defineModel<boolean>({
  default: false
})
const props = defineProps({
  isFocus: {
    type: Boolean,
    default: true,
  },
  defaultGroupId: {
    type: String,
    default: '',
  },
})
const form = ref<FormInstance>()
const projectNameInput = ref()
const emits = defineEmits(['success'])
const { t } = useI18n()

const runtimeStore = useRuntime();
const projectManagerStore = useProjectManagerStore();
const isStandalone = computed(() => runtimeStore.networkMode === 'offline')

const creatableGroups = computed<GroupDirectoryItem[]>(() => {
  const dir = projectManagerStore.groupDirectory;
  const all = [...dir.myGroups, ...dir.otherGroups];
  return all.filter(g => g.canCreateModule);
});

const formInfo = ref({
  projectName: '',
  remark: '',
  ownerGroupId: '',
  isPublic: false,
})

const initDefaultOwnerGroup = () => {
  if (isStandalone.value) return;
  const list = creatableGroups.value;
  if (props.defaultGroupId && list.some(g => g._id === props.defaultGroupId)) {
    formInfo.value.ownerGroupId = props.defaultGroupId;
  } else if (list.length > 0 && !list.some(g => g._id === formInfo.value.ownerGroupId)) {
    formInfo.value.ownerGroupId = list[0]._id;
  }
};

watch(() => [modelValue.value, props.defaultGroupId, creatableGroups.value], () => {
  if (modelValue.value) {
    initDefaultOwnerGroup();
  }
}, { immediate: true });

const handleDialogOpened = () => {
  initDefaultOwnerGroup();
  if (props.isFocus) {
    nextTick(() => {
      const inputEl = projectNameInput.value?.$el?.querySelector('input') || projectNameInput.value?.$el;
      if (inputEl && inputEl.tagName === 'INPUT') {
        inputEl.focus();
      }
    });
  }
};

const rules = computed(() => ({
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
  ownerGroupId: isStandalone.value
    ? []
    : [{ required: true, trigger: 'change', message: t('请选择归属团队') }],
}));

const remoteUserOrGroupList = ref<ApidocProjectMemberInfo[]>([])
const selectMemberData = ref<ApidocProjectMemberInfo[]>([])
const remoteQueryName = ref('')
const loading = ref(false)
const loading2 = ref(false)

const getRemoteUserOrGroupByName = (query: string) => {
  if (!query.trim()) return;
  loading.value = true;
  request.get('/api/security/userOrGroupListByName', { params: { name: query } }).then((res) => {
    remoteUserOrGroupList.value = (res.data || []).filter(
      (item: ApidocProjectMemberInfo) => !(item.type === 'group' && item.id === formInfo.value.ownerGroupId)
    );
  }).catch((err) => {
    console.error(err);
  }).finally(() => {
    loading.value = false;
  });
}

const handleAddProject = () => {
  form.value?.validate(async (valid) => {
    if (valid) {
      loading2.value = true;
      try {
        const options = isStandalone.value ? undefined : {
          ownerGroupId: formInfo.value.ownerGroupId,
          isPublic: formInfo.value.isPublic,
          remark: formInfo.value.remark.trim(),
          users: selectMemberData.value.filter(v => v.type === 'user').map((val) => ({
            userId: val.id,
            userName: val.name,
            permission: val.permission || 'readAndWrite',
          })),
          groups: selectMemberData.value
            .filter(v => v.type === 'group' && v.id !== formInfo.value.ownerGroupId)
            .map((val) => ({
              groupId: val.id,
              groupName: val.name,
            })),
        };
        const result = await projectManagerStore.addProject(formInfo.value.projectName.trim(), options);
        if (result) {
          emits('success', result);
        }
      } catch (err) {
        console.error(err);
      } finally {
        loading2.value = false;
      }
    } else {
      nextTick(() => {
        const input: HTMLInputElement = document.querySelector('.el-form-item.is-error input') as HTMLInputElement;
        if (input) {
          input.focus();
        }
      });
      loading.value = false;
    }
  });
}

const handleSelectUser = (item: ApidocProjectMemberInfo) => {
  remoteUserOrGroupList.value = [];
  remoteQueryName.value = '';
  if (item.type === 'group' && item.id === formInfo.value.ownerGroupId) {
    message.warning(t('归属团队成员已自动继承权限，无需重复添加'));
    return;
  }
  const matchedMember = selectMemberData.value.find((val) => val.id === item.id);
  if (matchedMember) {
    message.warning(t('请勿重复添加'));
    return;
  }
  const memberInfo: ApidocProjectMemberInfo = {
    ...item,
    permission: 'readAndWrite',
  }
  if (item.type === 'group') {
    delete memberInfo.permission;
  }
  selectMemberData.value.push(memberInfo);
}

const handleDeleteMember = (index: number) => {
  selectMemberData.value.splice(index, 1);
}

const handleClose = () => {
  modelValue.value = false;
}
</script>

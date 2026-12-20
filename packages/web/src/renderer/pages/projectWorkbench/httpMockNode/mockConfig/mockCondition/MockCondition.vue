<template>
  <div class="condition-content">
    <div class="config-title">{{ t('触发条件配置') }}</div>
    <div class="config-form">
      <div class="form-row">
        <div v-if="isDesktopEnv" class="form-item flex-item">
          <label class="form-label">{{ t('监听端口') }} *</label>
          <el-input-number
            v-model="httpMock.requestCondition.port"
            :placeholder="t('监听端口')"
            :min="1"
            :max="65535"
            :controls="false"
            class="port-input"
          />
        </div>
        <div class="form-item flex-item">
          <label class="form-label">{{ t('允许的HTTP方法') }}</label>
          <el-checkbox-group v-model="httpMock.requestCondition.method" class="methods-group">
            <el-checkbox label="ALL">ALL</el-checkbox>
            <el-checkbox label="GET">GET</el-checkbox>
            <el-checkbox label="POST">POST</el-checkbox>
            <el-checkbox label="PUT">PUT</el-checkbox>
            <el-checkbox label="PATCH">PATCH</el-checkbox>
            <el-checkbox label="DELETE">DELETE</el-checkbox>
            <el-checkbox label="OPTIONS">OPTIONS</el-checkbox>
            <el-checkbox label="HEAD">HEAD</el-checkbox>
          </el-checkbox-group>
        </div>
      </div>
      <div class="form-row">
        <div class="form-item url-field-item">
          <label class="form-label">
            {{ t('请求URL') }}
            <el-tooltip placement="top" :open-delay="500">
              <template #content>
                <div class="url-tooltip-content">
                  <div>{{ t('支持通配符URL') }}:</div>
                  <div class="url-example">:param - {{ t('路径参数') }} ({{ t('如') }} /api/users/:id)</div>
                  <div class="url-example">* - {{ t('单一通配符') }} ({{ t('如') }} /api/*/list)</div>
                  <div class="url-example">** - {{ t('多级通配符') }} ({{ t('如') }} /api/**)</div>
                </div>
              </template>
              <CircleHelp class="help-icon" :size="14" />
            </el-tooltip>
          </label>
          <el-input
            v-model="httpMock.requestCondition.url"
            :placeholder="t('请求URL')"
            class="url-input"
          />
          <div v-if="isDesktopEnv" class="mock-urls-wrapper">
            <div class="mock-url-item">
              <div class="mock-url-text">{{ localMockUrl }}</div>
              <el-icon 
                v-copy="localMockUrl"
                class="copy-icon"
              >
                <CopyDocument />
              </el-icon>
            </div>
            <div class="mock-url-item">
              <div class="mock-url-text">{{ networkMockUrl }}</div>
              <el-icon 
                v-copy="networkMockUrl"
                class="copy-icon"
              >
                <CopyDocument />
              </el-icon>
            </div>
          </div>
          <div v-else class="mock-urls-wrapper">
            <div class="mock-url-item">
              <div class="mock-url-text">{{ serverMockUrl }}</div>
              <el-icon
                class="copy-icon"
                :title="t('复制地址')"
                @click="handleCopyServerUrl"
              >
                <CopyDocument />
              </el-icon>
            </div>
          </div>
        </div>
        <div class="form-item flex-item">
          <label class="form-label">{{ t('启用Mock API') }}</label>
          <div class="enabled-switch-wrapper">
            <el-switch 
              v-model="enabled" 
              @change="handleEnabledToggle"
              :loading="enabledStatusLoading"
              :disabled="!isDesktopEnv && !projectWorkbenchStore.canEdit"
            />
            <div v-if="!isDesktopEnv && !projectWorkbenchStore.mockSummary.enabled" class="mock-warning">
              {{ t('项目尚未开启服务端 Mock，请先在左侧工具栏「Mock 服务」中开启') }}
            </div>
            <div v-else-if="mockError" class="mock-error">
              {{ mockError }}
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import { watch, ref, onMounted, onUnmounted, computed } from 'vue'
import { ElSwitch, ElInputNumber, ElCheckboxGroup, ElCheckbox, ElIcon, ElTooltip, ElMessage } from 'element-plus'
import { CopyDocument } from '@element-plus/icons-vue'
import { CircleHelp } from 'lucide-vue-next'
import { useI18n } from 'vue-i18n'
import { storeToRefs } from 'pinia'
import { useHttpMockNode } from '@/store/httpMockNode/httpMockNodeStore'
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore'
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore'
import { appSettingsCache } from '@/cache/settings/appSettingsCache'
import { request } from '@/api/api'
import { router } from '@/router/index.ts'
import { isDesktop, eventEmitter, copyTextToClipboard } from '@/helper'

const { t } = useI18n()
const httpMockNodeStore = useHttpMockNode()
const { httpMock } = storeToRefs(httpMockNodeStore)
const projectNavStore = useProjectNav()
const projectWorkbenchStore = useProjectWorkbench()
const { currentSelectNav } = storeToRefs(projectNavStore)

// 平台环境检测
const isDesktopEnv = isDesktop()

// 触发条件相关状态
const enabled = ref(false)
const enabledStatusLoading = ref(false)
const mockError = ref('')

// 获取本机IP地址，失败则使用默认值
const getLocalIp = () => {
  try {
    return window.desktopAPI?.ip || '127.0.0.1'
  } catch (error) {
    console.warn('获取本机IP失败，使用默认值:', error)
    return '127.0.0.1'
  }
}
// 生成本地回环地址URL
const localMockUrl = computed(() => {
  const port = httpMock.value.requestCondition.port
  const url = httpMock.value.requestCondition.url
  return `http://127.0.0.1:${port}${url}`
})
// 生成局域网地址URL
const networkMockUrl = computed(() => {
  const ip = getLocalIp()
  const port = httpMock.value.requestCondition.port
  const url = httpMock.value.requestCondition.url
  return `http://${ip}:${port}${url}`
})
// 生成服务端共享 Mock URL（网页端展示）
const serverMockUrl = computed(() => {
  const serverUrl = appSettingsCache.getServerUrl().replace(/\/+$/, '')
  const origin = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '')
  const projectId = (router.currentRoute.value.query.id as string) || projectWorkbenchStore.projectId || ''
  const rawPath = (httpMock.value.requestCondition.url || '').trim()
  const normalizedPath = rawPath ? (rawPath.startsWith('/') ? rawPath : `/${rawPath}`) : '/'
  return `${origin}/api/mock/${projectId}${normalizedPath}`
})
const handleCopyServerUrl = async () => {
  const ok = await copyTextToClipboard(serverMockUrl.value)
  if (ok) {
    ElMessage.success(t('复制成功'))
  } else {
    ElMessage.error(t('复制失败'))
  }
}

// 监听HTTP方法变更
watch(
  () => httpMock.value.requestCondition.method,
  (newMethods, oldMethods) => {
    if (!Array.isArray(newMethods) || !Array.isArray(oldMethods)) {
      return
    }

    if (newMethods.length === 0) {
      httpMockNodeStore.changeHttpMockNodeMethod(['ALL'])
      return
    }

    const hasNewAll = newMethods.includes('ALL') && !oldMethods.includes('ALL')
    const hasNewOther = newMethods.some((method) => method !== 'ALL' && !oldMethods.includes(method))

    if (hasNewAll) {
      httpMockNodeStore.changeHttpMockNodeMethod(['ALL'])
    } else if (hasNewOther && newMethods.includes('ALL')) {
      const methodsWithoutAll = newMethods.filter((method) => method !== 'ALL')
      httpMockNodeStore.changeHttpMockNodeMethod(methodsWithoutAll)
    }
  }
)

// 监听 currentSelectTab 变化，重新加载状态
watch(
  () => currentSelectNav.value?._id,
  () => {
    checkEnabledStatus()
    mockError.value = ''
  }
)

// 监听服务端模式下节点的 serverEnabled 同步到开关
watch(
  () => httpMock.value.config?.serverEnabled,
  (val) => {
    if (!isDesktopEnv) {
      enabled.value = val !== false
    }
  },
  { immediate: true }
)

// 处理enabled状态切换
const handleEnabledToggle = (val: string | number | boolean) => {
  const newEnabled = Boolean(val)
  const currentEnabled = enabled.value

  // 网页端：直接切换服务端 Mock 节点启用状态并持久化
  if (!isDesktopEnv) {
    const projectId = (router.currentRoute.value.query.id as string) || projectWorkbenchStore.projectId
    const nodeId = currentSelectNav.value?._id || httpMock.value._id
    if (!projectId || !nodeId) {
      enabled.value = !newEnabled
      return Promise.resolve()
    }
    enabledStatusLoading.value = true
    mockError.value = ''
    return request.put('/api/project/mock/node_enabled', {
      projectId,
      _id: nodeId,
      serverEnabled: newEnabled,
    }).then(() => {
      httpMock.value.config.serverEnabled = newEnabled
      enabled.value = newEnabled
      ElMessage.success(newEnabled ? t('已启用该 Mock 规则') : t('已停用该 Mock 规则'))
    }).catch((error) => {
      enabled.value = !newEnabled
      mockError.value = error instanceof Error ? error.message : t('切换状态失败')
    }).finally(() => {
      enabledStatusLoading.value = false
    })
  }
  
  // 如果是关闭操作，先恢复switch状态，显示loading
  if (!newEnabled && currentEnabled) {
    enabled.value = true // 保持开启状态
  }
  
  enabledStatusLoading.value = true
  mockError.value = '' // 清除之前的错误
  
  return Promise.resolve()
    .then(() => {
      if (!currentSelectNav.value?._id) {
        throw new Error('Mock配置ID不存在')
      }

      if (newEnabled) {
        const projectId = router.currentRoute.value.query.id as string;
        const mockData = { ...httpMock.value, projectId };
        return window.desktopAPI!.mock.startServer(JSON.parse(JSON.stringify(mockData)))
          .then((result) => {
            if (result.code === 0) {
              enabled.value = true
              console.log('Mock API已启用')
            } else {
              enabled.value = false
              mockError.value = result.msg || '启动Mock服务失败'
            }
          })
      } else {
        return window.desktopAPI!.mock.stopServer(currentSelectNav.value._id)
          .then(async (result) => {
            if (result.code === 0) {
              // 验证服务器确实已关闭
              if (currentSelectNav.value?._id) {
                const checkResult = await httpMockNodeStore.checkMockNodeEnabledStatus(currentSelectNav.value._id);
                if (checkResult) {
                  console.warn('服务器关闭验证失败，但主进程报告成功');
                  enabled.value = true
                  mockError.value = '服务器关闭验证失败'
                } else {
                  enabled.value = false
                  console.log('Mock API已禁用')
                }
              } else {
                enabled.value = false
                console.log('Mock API已禁用')
              }
            } else {
              enabled.value = true
              mockError.value = result.msg || '停止Mock服务失败'
            }
          })
      }
    })
    .catch((error) => {
      console.error('切换Mock状态失败:', error)
      mockError.value = `操作失败: ${error instanceof Error ? error.message : '未知错误'}`
      // 恢复到操作前的状态
      enabled.value = currentEnabled
    })
    .finally(() => {
      enabledStatusLoading.value = false
    })
}

// 检查Mock启用状态
const checkEnabledStatus = () => {
  if (!isDesktopEnv) {
    enabled.value = httpMock.value.config?.serverEnabled !== false
    return Promise.resolve()
  }
  if (currentSelectNav.value?._id) {
    enabledStatusLoading.value = true
    return httpMockNodeStore.checkMockNodeEnabledStatus(currentSelectNav.value._id)
      .then((isEnabled) => {
        enabled.value = isEnabled
      })
      .catch((error) => {
        console.error('检查Mock状态失败:', error)
        mockError.value = '无法检查Mock服务状态'
      })
      .finally(() => {
        enabledStatusLoading.value = false
      })
  }
  return Promise.resolve()
}

// 组件挂载时初始化
onMounted(() => {
  checkEnabledStatus()
  eventEmitter.on('mock/server/statusChanged', handleMockStatusChanged)
})
onUnmounted(() => {
  eventEmitter.off('mock/server/statusChanged', handleMockStatusChanged)
})
// 处理mock服务器状态变化事件
const handleMockStatusChanged = (data: { nodeId: string; status: 'running' | 'stopped' }) => {
  if (data.nodeId === currentSelectNav.value?._id) {
    checkEnabledStatus()
  }
}
</script>

<style scoped>
.condition-content {
  margin-bottom: 12px;
}

.config-title {
  font-size: var(--font-size-base);
  font-weight: bold;
  color: var(--gray-800);
  margin-bottom: 10px;
}

.config-form {
  margin-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px 24px;
  align-items: flex-start;
}

.form-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.flex-item {
  flex: 0 0 auto;
}

.url-field-item {
  flex: 1 1 360px;
  min-width: 260px;
  max-width: 520px;
}

.form-label {
  display: flex;
  align-items: center;
  font-size: var(--font-size-sm);
  color: var(--gray-700);
  font-weight: 500;
}

.port-input {
  max-width: 200px;
}

.url-input {
  width: 100%;
  max-width: 520px;
}

.methods-group {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.methods-group :deep(.el-checkbox) {
  margin-right: 20px;
}
.mock-urls-wrapper {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.mock-url-item {
  display: flex;
  align-items: center;
  gap: 6px;
}
.mock-url-text {
  font-size: 12px;
  color: var(--gray-600);
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  word-break: break-all;
  line-height: 1.4;
}
.copy-icon {
  flex-shrink: 0;
  cursor: pointer;
  color: var(--gray-500);
  transition: color 0.2s ease;
}
.copy-icon:hover {
  color: var(--primary);
}

.enabled-switch-wrapper {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.mock-error {
  font-size: var(--font-size-xs);
  color: var(--el-color-danger);
  line-height: 1.4;
  background: var(--bg-danger-10);
  padding: 6px 8px;
  border-radius: var(--border-radius-sm);
  border-left: 3px solid var(--el-color-danger);
}

.mock-warning {
  font-size: var(--font-size-xs);
  color: var(--el-color-warning);
  line-height: 1.4;
  background: var(--bg-warning-10);
  padding: 6px 8px;
  border-radius: var(--border-radius-sm);
  border-left: 3px solid var(--el-color-warning);
}

.help-icon {
  margin-left: 4px;
  color: var(--gray-500);
  vertical-align: middle;
}
</style>

<style>
.url-tooltip-content {
  font-size: 12px;
  line-height: 1.6;
}
.url-tooltip-content .url-example {
  margin-left: 8px;
}
</style>

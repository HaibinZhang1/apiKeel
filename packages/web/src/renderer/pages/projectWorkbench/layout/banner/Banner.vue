<template>
  <SResizeX :min="280" :max="450" :width="300" name="banner" class="banner" tabindex="1">
    <STool @fresh="getBannerData" @filter="handleFilterNode" @changeProject="handleChangeProject"></STool>
    <div class="banner-view-switcher">
      <CleanTabs v-model="bannerViewMode" size="small" type="card" data-testid="banner-tabs">
        <CleanTabPane :label="t('接口列表')" name="list" data-testid="banner-tab-list" />
        <CleanTabPane :label="t('调用历史')" name="history" data-testid="banner-tab-history" />
      </CleanTabs>
    </div>
    <SLoading v-if="bannerViewMode === 'list'" :loading="loading" class="tree-wrap" @contextmenu.prevent="handleWrapContextmenu">
      <el-tree 
        ref="docTree" 
        :class="{ 'show-more': showMoreNodeInfo }" 
        :data="bannerData"
        :default-expanded-keys="defaultExpandedKeys" 
        node-key="_id" 
        :empty-text="t('点击工具栏按钮新建接口或者鼠标右键新增')"
        :draggable="enableDrag"
        :allow-drag="handleCheckNodeCouldDrag"
        :allow-drop="handleCheckNodeCouldDrop"
        :filter-node-method="filterNode"
        data-testid="banner-doc-tree"
        @node-drop="handleNodeDropSuccess" 
        @node-contextmenu="handleShowContextmenu">
        <template #default="scope">
          <div class="custom-tree-node" :class="{
            'select-node': selectNodes.find(v => v._id === scope.data._id),
            'active-node': activeNode && activeNode._id === scope.data._id,
            'cut-node': cutNodes.find(v => v._id === scope.data._id),
            'managed-node': isManagedNode(scope.data),
            'archived-node': isArchivedNode(scope.data),
            'mock-root-folder': isMockRootFolder(scope.data),
            'mock-local-folder': isMockLocalFolder(scope.data)
          }" 
            :data-test-node-id="scope.data._id"
            :data-test-node-type="scope.data.type"
            tabindex="0"
            @keydown.stop="handleNodeKeydown($event)"
            @mouseenter.stop="handleNodeHover" 
            @click="handleClickNode($event, scope.data)"
            @dblclick="handleDbclickNode(scope.data)">
            <!-- http -->
            <template v-if="scope.data.type === 'http'">
              <template v-for="(req) in requestMethods">
                <span v-if="scope.data.method.toLowerCase() === req.value.toLowerCase()" :key="req.name"
                  class="file-icon" :style="{ color: req.iconColor }">{{ req.name }}</span>
              </template>
              <div v-if="editNode?._id !== scope.data._id" class="node-label-wrap">
                <SEmphasize
                  class="node-top"
                  :title="scope.data.description ? `${scope.data.name} (${scope.data.description})` : scope.data.name"
                  :value="scope.data.name"
                  :keyword="filterString"
                >
                </SEmphasize>
                <SEmphasize v-show="showMoreNodeInfo" class="node-bottom" :title="scope.data.url"
                  :value="scope.data.url" :keyword="filterString"></SEmphasize>
              </div>
              <input 
                v-else 
                v-model="editNodeName"
                :placeholder="t('不能为空')" 
                type="text" 
                class="rename-ipt"
                :class="{ error: editNodeName.trim() === '' }"
                @blur="handleChangeNodeName($event, scope.data)"
                @keydown.stop.enter="handleChangeNodeName($event, scope.data)"
              >
              <span
                v-if="isNodeSubscribed('doc', scope.data._id)"
                class="subscribed-bell-icon"
                :title="t('已订阅此接口变更')"
              >
                <BellRing :size="12" />
              </span>
              <span
                v-if="isManagedNode(scope.data)"
                class="managed-lock-icon"
                :title="isArchivedNode(scope.data) ? t('自动同步（已归档，只读）') : t('自动同步（只读）')"
              >
                <Lock :size="12" />
              </span>
              <div
                v-if="!isManagedNode(scope.data) || canEditProject || isOnlineSubscriptionAvailable"
                class="more"
                data-testid="banner-node-more-btn"
                @click.stop="handleShowContextmenu($event, scope.data)"
              >
                <el-icon class="more-op" :title="t('更多操作')" :size="16">
                  <more-filled />
                </el-icon>
              </div>
            </template>
            <!-- http mock -->
            <template v-else-if="scope.data.type === 'httpMock'">
              <span class="mock-icon">
                <span>mock</span>
                <!-- <span>ck</span> -->
              </span>
              <div v-if="editNode?._id !== scope.data._id" class="node-label-wrap">
                <SEmphasize
                  class="node-top"
                  :title="scope.data.description ? `${scope.data.name} (${scope.data.description})` : scope.data.name"
                  :value="scope.data.name"
                  :keyword="filterString"
                >
                </SEmphasize>
                <SEmphasize v-show="showMoreNodeInfo" class="node-bottom" :title="scope.data.url"
                  :value="scope.data.url" :keyword="filterString"></SEmphasize>
              </div>
              <input 
                v-else 
                v-model="editNodeName"
                :placeholder="t('不能为空')" 
                type="text" 
                class="rename-ipt"
                :class="{ error: editNodeName.trim() === '' }"
                @blur="handleChangeNodeName($event, scope.data)"
                @keydown.stop.enter="handleChangeNodeName($event, scope.data)"
              >
              <!-- Mock状态指示器 -->
              <div v-if="scope.data.state" class="mock-status">
                <span 
                  v-if="scope.data.state === 'running'" 
                  class="status-dot running"
                  :title="t('运行中') + (scope.data.port ? ` (${t('端口')}: ${scope.data.port})` : '')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'starting'" 
                  class="status-dot starting"
                  :title="t('启动中...')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'stopping'" 
                  class="status-dot stopping"
                  :title="t('停止中...')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'error'" 
                  class="status-dot error"
                  :title="t('错误')"
                ></span>
              </div>
              <div class="more" @click.stop="handleShowContextmenu($event, scope.data)">
                <el-icon class="more-op" :title="t('更多操作')" :size="16">
                  <more-filled />
                </el-icon>
              </div>
            </template>
            <!-- 文件夹渲染 -->
            <template v-if="scope.data.type === 'folder'">
              <FolderCode
                v-if="isMockContainerFolder(scope.data)"
                class="mock-folder-icon"
                :class="{ 'is-root': isMockRootFolder(scope.data) }"
                :size="15"
              />
              <i
                v-else
                class="iconfont folder-icon iconweibiaoti-_huabanfuben"
                :class="{ 'mock-sub-folder-icon': isMockScopeFolder(scope.data) }"
              ></i>
              <div v-if="editNode?._id !== scope.data._id" class="node-label-wrap">
                <SEmphasize
                  class="node-top"
                  :title="isMockRootFolder(scope.data) ? t('公共 Mock 目录（独立新建及下线归档的 Mock 均收纳于此）') : isMockLocalFolder(scope.data) ? t('当前目录专属 Mock 文件夹') : scope.data.name"
                  :value="scope.data.name"
                  :keyword="filterString"
                >
                </SEmphasize>
                <div v-show="showMoreNodeInfo" class="node-bottom">{{ scope.data.url }}</div>
              </div>
              <input v-else v-model="editNodeName" :placeholder="t('不能为空')" type="text" class="rename-ipt"
                :class="{ error: editNodeName.trim() === '' }" @blur="handleChangeNodeName($event, scope.data)"
                @keydown.stop.enter="handleChangeNodeName($event, scope.data)">
              <span 
                v-if="foldersWithRunningMock.has(scope.data._id)" 
                class="folder-mock-indicator"
                :title="t('此目录包含正在运行的Mock接口')"
              ></span>
              <span
                v-if="isNodeSubscribed('folder', scope.data._id)"
                class="subscribed-bell-icon"
                :title="t('已订阅此目录变更')"
              >
                <BellRing :size="12" />
              </span>
              <span
                v-if="isManagedNode(scope.data)"
                class="managed-lock-icon"
                :title="t('自动同步目录（只读）')"
              >
                <Lock :size="12" />
              </span>
              <div
                v-if="!isManagedNode(scope.data) || isOnlineSubscriptionAvailable"
                class="more"
                data-testid="banner-node-more-btn"
                @click.stop="handleShowContextmenu($event, scope.data)"
              >
                <el-icon class="more-op" :title="t('更多操作')" :size="16">
                  <more-filled />
                </el-icon>
              </div>
            </template>
            <!-- websocket -->
            <template v-if="scope.data.type === 'websocket'">
              <span class="ws-icon">{{ scope.data.protocol.toUpperCase() }}</span>
              <div v-if="editNode?._id !== scope.data._id" class="node-label-wrap">
                <SEmphasize class="node-top" :title="scope.data.name" :value="scope.data.name" :keyword="filterString">
                </SEmphasize>
                <SEmphasize v-show="showMoreNodeInfo" class="node-bottom" :title="scope.data.url.path"
                  :value="scope.data.url.path" :keyword="filterString"></SEmphasize>
              </div>
              <input 
                v-else 
                v-model="editNodeName"
                :placeholder="t('不能为空')" 
                type="text" 
                class="rename-ipt"
                :class="{ error: editNodeName.trim() === '' }"
                @blur="handleChangeNodeName($event, scope.data)"
                @keydown.stop.enter="handleChangeNodeName($event, scope.data)"
              >
              <span
                v-if="isNodeSubscribed('doc', scope.data._id)"
                class="subscribed-bell-icon"
                :title="t('已订阅此接口变更')"
              >
                <BellRing :size="12" />
              </span>
              <div class="more" @click.stop="handleShowContextmenu($event, scope.data)">
                <el-icon class="more-op" :title="t('更多操作')" :size="16">
                  <more-filled />
                </el-icon>
              </div>
            </template>
            <!-- websocket mock -->
            <template v-else-if="scope.data.type === 'websocketMock'">
              <Radio class="ws-mock-icon" :size="14" />
              <div v-if="editNode?._id !== scope.data._id" class="node-label-wrap">
                <SEmphasize class="node-top" :title="scope.data.name" :value="scope.data.name" :keyword="filterString">
                </SEmphasize>
                <SEmphasize v-show="showMoreNodeInfo" class="node-bottom" :title="scope.data.path"
                  :value="scope.data.path" :keyword="filterString"></SEmphasize>
              </div>
              <input 
                v-else 
                v-model="editNodeName"
                :placeholder="t('不能为空')" 
                type="text" 
                class="rename-ipt"
                :class="{ error: editNodeName.trim() === '' }"
                @blur="handleChangeNodeName($event, scope.data)"
                @keydown.stop.enter="handleChangeNodeName($event, scope.data)"
              >
              <!-- WebSocket Mock 状态指示器 -->
              <div v-if="scope.data.state" class="mock-status">
                <span 
                  v-if="scope.data.state === 'running'" 
                  class="status-dot running"
                  :title="t('运行中') + (scope.data.port ? ` (${t('端口')}: ${scope.data.port})` : '')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'starting'" 
                  class="status-dot starting"
                  :title="t('启动中...')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'stopping'" 
                  class="status-dot stopping"
                  :title="t('停止中...')"
                ></span>
                <span 
                  v-else-if="scope.data.state === 'error'" 
                  class="status-dot error"
                  :title="t('错误')"
                ></span>
              </div>
              <div class="more" @click.stop="handleShowContextmenu($event, scope.data)">
                <el-icon class="more-op" :title="t('更多操作')" :size="16">
                  <more-filled />
                </el-icon>
              </div>
            </template>
          </div>
        </template>
      </el-tree>
    </SLoading>
    <SendHistory v-else-if="bannerViewMode === 'history'" />
    <!-- 鼠标右键 -->
    <teleport to="body">
      <!-- 单个节点操作 -->
      <SContextmenu v-if="showContextmenu && selectNodes.length <= 1" :left="contextmenuLeft"
        :top="contextmenuTop">
        <template v-if="currentOperationalNode && isManagedNode(currentOperationalNode)">
          <template v-if="currentOperationalNode.type === 'folder'">
            <SContextmenuItem
              v-if="isOnlineSubscriptionAvailable"
              :label="isNodeSubscribed('folder', currentOperationalNode._id) ? t('取消订阅目录') : t('订阅目录变更')"
              @click="handleToggleNodeSubscription('folder')"
            ></SContextmenuItem>
            <SContextmenuItem :label="t('自动同步目录（只读）')" disabled></SContextmenuItem>
          </template>
          <template v-else>
            <SContextmenuItem
              v-if="isOnlineSubscriptionAvailable"
              :label="isNodeSubscribed('doc', currentOperationalNode._id) ? t('取消订阅接口') : t('订阅接口变更')"
              @click="handleToggleNodeSubscription('doc')"
            ></SContextmenuItem>
            <SContextmenuItem
              v-if="isOnlineSubscriptionAvailable"
              :label="t('查看变更历史')"
              @click="handleOpenNodeChangeHistory"
            ></SContextmenuItem>
            <SContextmenuItem v-if="isOnlineSubscriptionAvailable && canEditProject" type="divider"></SContextmenuItem>
            <SContextmenuItem
              v-if="canEditProject"
              :label="t('创建 Mock 规则')"
              @click="handleCreateMockFromDoc"
            ></SContextmenuItem>
            <SContextmenuItem
              v-if="canEditProject"
              :label="t('复制为手工接口')"
              @click="handleForkNode"
            ></SContextmenuItem>
            <SContextmenuItem
              v-if="canEditProject"
              :label="t('复制')"
              hot-key="Ctrl + C"
              @click="handleCopyNode"
            ></SContextmenuItem>
            <SContextmenuItem :label="t('自动同步接口（只读）')" disabled></SContextmenuItem>
          </template>
        </template>
        <template v-else-if="currentOperationalNode && isMockContainerFolder(currentOperationalNode)">
          <SContextmenuItem :label="t('新建 Mock')" @click="handleOpenAddFileDialog"></SContextmenuItem>
          <SContextmenuItem :label="t('新建文件夹')" @click="handleOpenAddFolderDialog"></SContextmenuItem>
          <SContextmenuItem :label="t('粘贴')" hot-key="Ctrl + V" :disabled="!pasteValue" @click="handlePasteNode"></SContextmenuItem>
          <template v-if="isMockLocalFolder(currentOperationalNode)">
            <SContextmenuItem type="divider"></SContextmenuItem>
            <SContextmenuItem :label="t('删除')" hot-key="Delete" @click="handleDeleteNodes"></SContextmenuItem>
          </template>
        </template>
        <template v-else-if="currentOperationalNode && isMockScopeFolder(currentOperationalNode)">
          <SContextmenuItem :label="t('新建 Mock')" @click="handleOpenAddFileDialog"></SContextmenuItem>
          <SContextmenuItem :label="t('新建文件夹')" @click="handleOpenAddFolderDialog"></SContextmenuItem>
          <SContextmenuItem type="divider"></SContextmenuItem>
          <SContextmenuItem :label="t('剪切')" hot-key="Ctrl + X" @click="handleCutNode"></SContextmenuItem>
          <SContextmenuItem :label="t('复制')" hot-key="Ctrl + C" @click="handleCopyNode"></SContextmenuItem>
          <SContextmenuItem :label="t('粘贴')" hot-key="Ctrl + V" :disabled="!pasteValue" @click="handlePasteNode"></SContextmenuItem>
          <SContextmenuItem type="divider"></SContextmenuItem>
          <SContextmenuItem :label="t('重命名')" hot-key="F2" @click="handleRenameNode"></SContextmenuItem>
          <SContextmenuItem :label="t('删除')" hot-key="Delete" @click="handleDeleteNodes"></SContextmenuItem>
        </template>
        <template v-else>
          <template v-if="currentOperationalNode && currentOperationalNode.type === 'httpMock'">
            <SContextmenuItem v-if="!isMockServerRunning" :label="t('启动mock')" @click="handleStartMockServer"></SContextmenuItem>
            <SContextmenuItem v-else :label="t('停止mock')" @click="handleStopMockServer"></SContextmenuItem>
            <SContextmenuItem type="divider"></SContextmenuItem>
          </template>
          <SContextmenuItem v-show="!currentOperationalNode || currentOperationalNode?.type === 'folder'" :label="t('新建接口')"
            @click="handleOpenAddFileDialog"></SContextmenuItem>
          <SContextmenuItem v-show="!currentOperationalNode || currentOperationalNode?.type === 'folder'" :label="t('新建文件夹')"
            @click="handleOpenAddFolderDialog"></SContextmenuItem>
          <SContextmenuItem v-show="!currentOperationalNode || currentOperationalNode?.type === 'folder'" :label="t('设置公共请求头')"
            @click="handleJumpToCommonHeader"></SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode && currentOperationalNode.type === 'folder'" type="divider">
          </SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode" :label="t('剪切')" hot-key="Ctrl + X" @click="handleCutNode">
          </SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode" :label="t('复制')" hot-key="Ctrl + C" @click="handleCopyNode">
          </SContextmenuItem>
          <SContextmenuItem
            v-show="currentOperationalNode && (currentOperationalNode.type === 'http' || currentOperationalNode.type === 'websocket') && (canEditProject || isStandalone)"
            :label="t('创建 Mock 规则')"
            @click="handleCreateMockFromDoc"
          ></SContextmenuItem>
          <SContextmenuItem
            v-show="isOnlineSubscriptionAvailable && currentOperationalNode && currentOperationalNode.type === 'folder'"
            :label="currentOperationalNode && isNodeSubscribed('folder', currentOperationalNode._id) ? t('取消订阅目录') : t('订阅目录变更')"
            @click="handleToggleNodeSubscription('folder')"
          ></SContextmenuItem>
          <SContextmenuItem
            v-show="isOnlineSubscriptionAvailable && currentOperationalNode && (currentOperationalNode.type === 'http' || currentOperationalNode.type === 'websocket')"
            :label="currentOperationalNode && isNodeSubscribed('doc', currentOperationalNode._id) ? t('取消订阅接口') : t('订阅接口变更')"
            @click="handleToggleNodeSubscription('doc')"
          ></SContextmenuItem>
          <SContextmenuItem
            v-show="isOnlineSubscriptionAvailable && currentOperationalNode && (currentOperationalNode.type === 'http' || currentOperationalNode.type === 'websocket')"
            :label="t('查看变更历史')"
            @click="handleOpenNodeChangeHistory"
          ></SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode && currentOperationalNode.type !== 'folder'" :label="t('生成副本')"
            hot-key="Ctrl + V" @click="handleForkNode"></SContextmenuItem>
          <SContextmenuItem v-show="!currentOperationalNode || currentOperationalNode?.type === 'folder'" :label="t('粘贴')"
            hot-key="Ctrl + V" :disabled="!pasteValue" @click="handlePasteNode"></SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode" type="divider"></SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode && !currentOperationalNode.readonly" :label="t('重命名')"
            hot-key="F2" @click="handleRenameNode"></SContextmenuItem>
          <SContextmenuItem v-show="currentOperationalNode" :label="t('删除')" hot-key="Delete" @click="handleDeleteNodes">
          </SContextmenuItem>
        </template>
      </SContextmenu>
      <!-- 多个节点操作 -->
      <SContextmenu v-if="showContextmenu && selectNodes.length > 1" :left="contextmenuLeft"
        :top="contextmenuTop">
        <SContextmenuItem v-if="!hasProtectedMoveInSelection" :label="t('批量剪切')" hot-key="Ctrl + X" @click="handleCutNode"></SContextmenuItem>
        <SContextmenuItem v-if="!hasMockContainerInSelection" :label="t('批量复制')" hot-key="Ctrl + C" @click="handleCopyNode"></SContextmenuItem>
        <SContextmenuItem v-if="!hasProtectedDeleteInSelection" :label="t('批量删除')" hot-key="Delete" @click="handleDeleteNodes"></SContextmenuItem>
        <SContextmenuItem v-if="hasProtectedMoveInSelection || hasProtectedDeleteInSelection" :label="t('所选含受保护节点，部分操作不可用')" disabled></SContextmenuItem>
      </SContextmenu>
    </teleport>
  </SResizeX>
  <SAddFileDialog
    v-if="addFileDialogVisible"
    v-model="addFileDialogVisible"
    :pid="currentOperationalNode?._id"
    :mock-only="isMockScopeFolder(currentOperationalNode)"
    @success="handleAddFileAndFolderCb"
  ></SAddFileDialog>
  <SAddFolderDialog
    v-if="addFolderDialogVisible"
    v-model="addFolderDialogVisible"
    :pid="currentOperationalNode?._id"
    :is-mock-scope="isMockScopeFolder(currentOperationalNode)"
    @success="handleAddFileAndFolderCb"
  ></SAddFolderDialog>
</template>

<script lang="ts" setup>
import { computed, ref, Ref, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { storeToRefs } from 'pinia'
import { MoreFilled } from '@element-plus/icons-vue'
import { BellRing, FolderCode, Lock, Radio } from 'lucide-vue-next'
import type { ApidocBanner, CommonResponse } from '@src/types'
import { apiNodesCache } from '@/cache/nodes/nodesCache'
import { request } from '@/api/api'
import { useRuntime } from '@/store/runtime/runtimeStore'
import { router } from '@/router/index'
import { useI18n } from 'vue-i18n'
import SResizeX from '@/components/common/resize/ClResizeX.vue'
import SLoading from '@/components/common/loading/ClLoading.vue'
import SEmphasize from '@/components/common/emphasize/ClEmphasize.vue'
import SContextmenu from "@/components/common/contextmenu/ClContextmenu.vue";
import SContextmenuItem from "@/components/common/contextmenu/ClContextmenuItem.vue";
import SAddFileDialog from "../../dialog/addFile/AddFile.vue";
import SAddFolderDialog from "../../dialog/addFolder/AddFolder.vue";
import 'element-plus/es/components/message/style/css'
import { message } from '@/helper'
import STool from './tool/Tool.vue'
import { CleanTabs, CleanTabPane } from '@/components/ui/cleanDesign/tabs'
import SendHistory from './sendHistory/SendHistory.vue'
import { useBannerData } from './composables/banner-data'
import { deleteNode, addFileAndFolderCb, pasteNodes, forkNode, dragNode, renameNode } from './composables/curd-node'
import type { TreeNodeOptions } from 'element-plus/es/components/tree/src/tree.type.mjs'
import { requestMethods } from '@/data/data'
import { useBanner } from '@/store/projectWorkbench/bannerStore'
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore'
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore'
import { useHttpMockNode } from '@/store/httpMockNode/httpMockNodeStore'
import { useSubscriptionStore } from '@/store/subscription/subscriptionStore'
import { IPC_EVENTS } from '@src/types/ipc'
import { getAllAncestorIds, findNodeById, eventEmitter } from '@/helper'
import { appStateCache } from '@/cache/appState/appStateCache'


//搜索数据
type SearchData = {
  //接口名称或者接口路径
  iptValue: string,
  //限制最近访问数据id集合
  recentNumIds: string[] | null,
};
//带projectId的banner数据
type ApidocBannerWithProjectId = ApidocBanner & { projectId: string }
/*
|--------------------------------------------------------------------------
| 变量、函数等内容声明
| 获取banner数据
| 获取项目基本信息
|--------------------------------------------------------------------------
*/
const { t } = useI18n()
const projectId = ref(router.currentRoute.value.query.id as string);
const docTree: Ref<TreeNodeOptions['store'] | null | TreeNodeOptions> = ref(null);
const bannerViewMode = ref<'list' | 'history'>(appStateCache.getBannerViewMode());
watch(bannerViewMode, (newVal) => {
  appStateCache.setBannerViewMode(newVal)
})
const pasteValue: Ref<ApidocBanner[] | null> = ref(null); //需要粘贴的数据
const selectNodes: Ref<ApidocBannerWithProjectId[]> = ref([]); //当前选中节点
const editNode: Ref<ApidocBanner | null> = ref(null); //正在编辑的节点
const editNodeName = ref(''); //正在编辑的节点名称
const showMoreNodeInfo = ref(false); //banner是否显示更多内容
const enableDrag = ref(true);//是否允许拖拽
const bannerStore = useBanner();
const projectNavStore = useProjectNav();
const runtimeStore = useRuntime();
const isStandalone = computed(() => runtimeStore.networkMode === 'offline');
const projectWorkbenchStore = useProjectWorkbench();
const httpMockNodeStore = useHttpMockNode();
const subscriptionStore = useSubscriptionStore();
const canEditProject = computed(() => projectWorkbenchStore.canEdit);
const isOnlineSubscriptionAvailable = computed(() => subscriptionStore.isOnlineFeatureAvailable());
const isNodeSubscribed = (targetType: 'folder' | 'doc', targetId: string): boolean => {
  if (!projectId.value || !targetId || !isOnlineSubscriptionAvailable.value) return false;
  return subscriptionStore.isDirectSubscribed(projectId.value, targetType, targetId);
};
const handleToggleNodeSubscription = async (targetType: 'folder' | 'doc') => {
  const node = currentOperationalNode.value;
  showContextmenu.value = false;
  if (!node || !projectId.value || !isOnlineSubscriptionAvailable.value) return;
  const currentlySubscribed = subscriptionStore.isDirectSubscribed(projectId.value, targetType, node._id);
  try {
    await subscriptionStore.toggle({
      projectId: projectId.value,
      targetType,
      targetId: node._id,
      subscribed: !currentlySubscribed,
      notifyLevel: 'all',
    });
    message.success(
      currentlySubscribed
        ? t('已取消订阅')
        : t('订阅成功，接口发生变更将自动推送站内信')
    );
  } catch {
    // 拦截器提示
  }
};
const handleOpenNodeChangeHistory = () => {
  const node = currentOperationalNode.value;
  showContextmenu.value = false;
  if (!node || !projectId.value) return;
  void router.push({
    path: '/workbench',
    query: {
      id: projectId.value,
      docId: node._id,
      subTab: 'changes',
    },
  });
};
const isManagedNode = (node?: ApidocBanner | null): boolean => {
  if (!node) return false;
  return Boolean((node as { isManaged?: boolean }).isManaged);
};
const isArchivedNode = (node?: ApidocBanner | null): boolean => {
  if (!node) return false;
  return Boolean((node as { isArchived?: boolean }).isArchived || (node as { isArchiveFolder?: boolean }).isArchiveFolder);
};
const isMockRootFolder = (node?: ApidocBanner | null): boolean => {
  return Boolean(node && node.type === 'folder' && node.mockFolderRole === 'root');
};
const isMockLocalFolder = (node?: ApidocBanner | null): boolean => {
  return Boolean(node && node.type === 'folder' && node.mockFolderRole === 'local');
};
const isMockContainerFolder = (node?: ApidocBanner | null): boolean => {
  return isMockRootFolder(node) || isMockLocalFolder(node);
};
const isMockScopeFolder = (node?: ApidocBanner | null): boolean => {
  return Boolean(node && node.type === 'folder' && (node.isMockScope || node.mockFolderRole === 'root' || node.mockFolderRole === 'local'));
};
const isMockFileNode = (node?: ApidocBanner | null): boolean => {
  return Boolean(node && (node.type === 'httpMock' || node.type === 'websocketMock'));
};
const hasMockContainerInSelection = computed(() => selectNodes.value.some(node => isMockContainerFolder(node)));
const hasProtectedDeleteInSelection = computed(() => selectNodes.value.some(node => isManagedNode(node) || isMockRootFolder(node)));
const hasProtectedMoveInSelection = computed(() => selectNodes.value.some(node => isManagedNode(node) || isMockContainerFolder(node)));
const draggingSourceWasInLocalMock = ref(false);
const { bannerLoading: loading, defaultExpandedKeys, foldersWithRunningMock } = storeToRefs(bannerStore)
const { getBannerData } = useBannerData();
const isMockServerRunning = ref(false)

const activeNode = computed(() => projectNavStore.navs[projectId.value]?.find((v) => v.selected));
const bannerData = computed(() => {
  const originBannerData = bannerStore.banner;
  return originBannerData
})
/*
|--------------------------------------------------------------------------
| 鼠标移动到banner节点，显示更多操作。
| 鼠标右键显示更多操作
| 鼠标左键选中节点
| 判断显示是否允许粘贴
| banner鼠标右键
|--------------------------------------------------------------------------
*/
const currentOperationalNode: Ref<ApidocBanner | null> = ref(null); //点击工具栏按钮或者空白处右键这个值为null
const showContextmenu = ref(false); //是否显示contextmenu
const contextmenuLeft = ref(0); //contextmenu left值
const contextmenuTop = ref(0); //contextmenu top值

const handleShowContextmenu = async (evt: Event, data: ApidocBanner) => {
  const e = evt as MouseEvent;
  const bannerData = data;
  eventEmitter.emit('banner:contextmenu:open');
  currentOperationalNode.value = data;
  contextmenuLeft.value = e.clientX;
  contextmenuTop.value = e.clientY;
  pasteValue.value = null;
  showContextmenu.value = true;
  const isAlreadySelected = selectNodes.value.find(v => v._id === bannerData._id);
  if (!isAlreadySelected) {
    selectNodes.value = [{
      ...bannerData,
      projectId: projectId.value,
    }];
  }
  if (bannerData.type === 'httpMock') {
    isMockServerRunning.value = await httpMockNodeStore.checkMockNodeEnabledStatus(bannerData._id);
  }
  try {
    
    const copyData = await navigator.clipboard.readText();
    const copyDataJson = JSON.parse(copyData) as { type?: string; data?: ApidocBanner[] };
    pasteValue.value = copyDataJson?.type === 'apikeel-apidoc-node' && Array.isArray(copyDataJson.data) ? copyDataJson.data : null;
  } catch {
    pasteValue.value = null;
  }
}
const handleWrapContextmenu = async (e: MouseEvent) => {
  eventEmitter.emit('banner:contextmenu:open');
  selectNodes.value = [];
  currentOperationalNode.value = null;
  contextmenuLeft.value = e.clientX;
  contextmenuTop.value = e.clientY;
  pasteValue.value = null;
  showContextmenu.value = true;
  try {
    const copyData = await navigator.clipboard.readText();
    const copyDataJson = JSON.parse(copyData) as { type?: string; data?: ApidocBanner[] };
    pasteValue.value = copyDataJson?.type === 'apikeel-apidoc-node' && Array.isArray(copyDataJson.data) ? copyDataJson.data : null;
  } catch {
    pasteValue.value = null;
  }
}
/*
|--------------------------------------------------------------------------
| 鼠标右键或则点击更多按钮，对节点的 新增、修改、删除、复制、粘贴、拷贝、批量操作
|--------------------------------------------------------------------------
*/
const addFileDialogVisible = ref(false); //新增接口弹窗
const addFolderDialogVisible = ref(false); //新增文件夹弹窗
const pressCtrl = ref(false); //是否按住ctrl建委
const handleNodeKeyUp = () => {
  pressCtrl.value = false;
}
//点击节点，如果按住ctrl则可以多选
const addNavForNode = (data: ApidocBanner) => {
  if (data.type === 'http') {
    projectNavStore.addNav({
      _id: data._id,
      projectId: projectId.value,
      tabType: 'http',
      label: data.name,
      saved: true,
      fixed: false,
      selected: true,
      head: {
        icon: data.method,
        color: ""
      },
    })
  } else if (data.type === 'httpMock') {
    projectNavStore.addNav({
      _id: data._id,
      projectId: projectId.value,
      tabType: 'httpMock',
      label: data.name,
      saved: true,
      fixed: false,
      selected: true,
      head: {
        icon: 'MOCK',
        color: ''
      },
    })
  } else if (data.type === 'websocket') {
    projectNavStore.addNav({
      _id: data._id,
      projectId: projectId.value,
      tabType: 'websocket',
      label: data.name,
      saved: true,
      fixed: false,
      selected: true,
      head: {
        icon: data.protocol,
        color: ""
      },
    })
  } else if (data.type === 'websocketMock') {
    projectNavStore.addNav({
      _id: data._id,
      projectId: projectId.value,
      tabType: 'websocketMock',
      label: data.name,
      saved: true,
      fixed: false,
      selected: true,
      head: {
        icon: 'websocketMock',
        color: ''
      },
    })
  }
}
const handleClickNode = (e: MouseEvent, data: ApidocBanner) => {
  showContextmenu.value = false;
  currentOperationalNode.value = data;
  if (pressCtrl.value) {
    e.stopPropagation(); //如果按住ctrl键则阻止冒泡，防止点击文件夹展开
    const delIndex = selectNodes.value.findIndex((val) => val._id === data._id);
    if (delIndex !== -1) {
      selectNodes.value.splice(delIndex, 1);
    } else {
      selectNodes.value.push({
        ...data,
        projectId: projectId.value,
      });
    }
  } else {
    selectNodes.value = [{
      ...data,
      projectId: projectId.value,
    }];
    addNavForNode(data)
  }
}
//双击节点固定这个节点
const handleDbclickNode = (data: ApidocBanner) => {
  if (data.type === 'folder') {
    return;
  }
  projectNavStore.fixedNav({
    _id: data._id,
    projectId: projectId.value,
  })
}
//鼠标放到节点上面
const handleNodeHover = (e: MouseEvent) => {
  if (!editNode.value) { //防止focus导致输入框失焦
    (e.currentTarget as HTMLElement).focus({ preventScroll: true }); //使其能够触发keydown事件
  }
}
//打开新增文件弹窗
const FILE_IN_FOLDER_LIMIT = 255; //单个文件夹允许最大文件个数
const handleOpenAddFileDialog = () => {
  const childFileNodeNum = currentOperationalNode.value?.children.filter((v) => v.type !== 'folder').length || 0;
  if (!currentOperationalNode.value) { //在根节点操作,不作限制
    addFileDialogVisible.value = true;
  } else if (childFileNodeNum >= FILE_IN_FOLDER_LIMIT) {
    message.warning(t('单个文件夹里面文档个数不超过', { count: FILE_IN_FOLDER_LIMIT }));
  } else {
    addFileDialogVisible.value = true;
  }
}
//打开新增文件夹弹窗
const handleOpenAddFolderDialog = () => {
  addFolderDialogVisible.value = true;
};
//添加文件夹或文档成功回调函数
const handleAddFileAndFolderCb = (data: ApidocBanner) => {
  addFileAndFolderCb.call(this, currentOperationalNode, data);
  const expandIds = new Set(bannerStore.defaultExpandedKeys);
  if (currentOperationalNode.value?._id) {
    expandIds.add(currentOperationalNode.value._id);
  }
  expandIds.add(data._id);
  bannerStore.changeExpandItems(Array.from(expandIds));
};
//添加公共请求头
const handleJumpToCommonHeader = (e: MouseEvent) => {
  e.stopPropagation();
  showContextmenu.value = false;
  projectNavStore.addNav({
    _id: currentOperationalNode.value?._id || projectId.value,
    projectId: projectId.value,
    tabType: 'commonHeader',
    label: `【公共头】${currentOperationalNode.value ? currentOperationalNode.value.name : t('全局')}`,
    saved: true,
    fixed: true,
    selected: true,
    head: {
      icon: '',
      color: ''
    },
  })
}
//删除节点
const handleDeleteNodes = () => {
  deleteNode.call(this, selectNodes.value);
}
//启动mock
const handleStartMockServer = async () => {
  if (!currentOperationalNode.value) return;
  try {
    let mockData = null;
    if (currentOperationalNode.value._id === httpMockNodeStore.httpMock._id) {
      mockData = httpMockNodeStore.httpMock;
    } else {
      mockData = httpMockNodeStore.getCachedHttpMockNodeById(currentOperationalNode.value._id);
    }
    if (!mockData) {
      await httpMockNodeStore.getHttpMockNodeDetail({
        id: currentOperationalNode.value._id,
        projectId: projectId.value,
      });
      mockData = httpMockNodeStore.httpMock;
    }
    if (!mockData) {
      message.error(t('获取Mock配置失败'));
      return;
    }
    const mockDataWithProject = {
      ...mockData,
      projectId: projectId.value,
    };
    const result = await window.desktopAPI?.mock?.startServer(JSON.parse(JSON.stringify(mockDataWithProject)));
    if (result?.code === 0) {
      isMockServerRunning.value = true;
      eventEmitter.emit('mock/server/statusChanged', { nodeId: currentOperationalNode.value._id, status: 'running' });
      message.success(t('启动mock成功'));
    } else {
      console.error('启动mock失败:', result);
      message.error(result?.msg || t('启动mock失败'));
    }
  } catch (error) {
    console.error('启动mock异常:', error);
    message.error(t('启动mock失败'));
  }
}
//停止mock
const handleStopMockServer = async () => {
  if (!currentOperationalNode.value) return;
  try {
    const result = await window.desktopAPI?.mock?.stopServer(currentOperationalNode.value._id);
    if (result?.code === 0) {
      isMockServerRunning.value = false;
      eventEmitter.emit('mock/server/statusChanged', { nodeId: currentOperationalNode.value._id, status: 'stopped' });
      message.success(t('停止mock成功'));
    } else {
      message.error(result?.msg || t('停止mock失败'));
    }
  } catch (error) {
    message.error(t('停止mock失败'));
  }
}
//剪切节点
const cutNodes: Ref<ApidocBannerWithProjectId[]> = ref([]);
//复制节点
const handleCopyNode = () => {
  cutNodes.value = [];
  // const buffer = Buffer.from(JSON.stringify(selectNodes.value), 'utf8')
  // window.desktopAPI?.clipboard.writeBuffer('apikeel-apidoc-node', buffer)
  navigator.clipboard.writeText(JSON.stringify({
    type: "apikeel-apidoc-node",
    data: selectNodes.value
  }));
}
//针对文件生成一份拷贝
const handleForkNode = () => {
  forkNode.call(this, currentOperationalNode.value as ApidocBanner);
}
const handleCreateMockFromDoc = async () => {
  const target = currentOperationalNode.value;
  if (!target || (target.type !== 'http' && target.type !== 'websocket')) return;
  if (!isStandalone.value && !canEditProject.value) return;

  const expandAndOpenCreatedMock = async (created: { _id: string; name: string; type: 'httpMock' | 'websocketMock' }) => {
    await bannerStore.getDocBanner({ projectId: projectId.value }).catch(() => {});
    const ancestors = getAllAncestorIds(bannerStore.banner, created._id, { idKey: '_id' });
    if (ancestors.length > 0) {
      bannerStore.changeExpandItems(Array.from(new Set([...bannerStore.defaultExpandedKeys, ...ancestors])));
    }
    projectNavStore.addNav({
      _id: created._id,
      projectId: projectId.value,
      tabType: created.type,
      label: created.name,
      saved: true,
      fixed: true,
      selected: true,
      head: {
        icon: created.type === 'websocketMock' ? 'websocketMock' : 'httpMock',
        color: '',
      },
    });
    message.success(
      created.type === 'websocketMock'
        ? t('已基于当前接口创建 WebSocket Mock 规则')
        : t('已基于当前接口创建 HTTP Mock 规则')
    );
  };

  if (isStandalone.value) {
    try {
      const createdOffline = await apiNodesCache.createMockFromDoc(projectId.value, target._id);
      if (createdOffline) {
        await expandAndOpenCreatedMock({
          _id: createdOffline._id,
          name: createdOffline.info.name,
          type: createdOffline.info.type === 'websocketMock' ? 'websocketMock' : 'httpMock',
        });
      }
    } catch (error) {
      console.error('离线创建 Mock 规则失败:', error);
      message.error(t('创建 Mock 规则失败'));
    }
    return;
  }

  try {
    const res = await request.post<
      CommonResponse<{ _id: string; name: string; type?: 'httpMock' | 'websocketMock'; method?: string; url?: string; path?: string }>,
      CommonResponse<{ _id: string; name: string; type?: 'httpMock' | 'websocketMock'; method?: string; url?: string; path?: string }>
    >('/api/project/mock/create_from_doc', {
      projectId: projectId.value,
      docId: target._id,
    });
    const created = res.data;
    if (created?._id) {
      await expandAndOpenCreatedMock({
        _id: created._id,
        name: created.name,
        type: created.type === 'websocketMock' ? 'websocketMock' : 'httpMock',
      });
    }
  } catch {
    // 拦截器已提示
  }
}
const handleCutNode = () => {
  cutNodes.value = JSON.parse(JSON.stringify(selectNodes.value));
  // const buffer = Buffer.from(JSON.stringify(selectNodes.value), 'utf8')
  // window.desktopAPI?.clipboard.writeBuffer('apikeel-apidoc-node', buffer)
  navigator.clipboard.writeText(JSON.stringify({
    type: "apikeel-apidoc-node",
    data: selectNodes.value
  }));
}
//粘贴节点
const handlePasteNode = async () => {
  if (currentOperationalNode.value && currentOperationalNode.value.type !== 'folder') return //只允许根元素或者文件夹粘贴
  // const copyData = window.desktopAPI?.clipboard.readBuffer('apikeel-apidoc-node')?.toString();
  try {
    const copyData = await navigator.clipboard.readText();
    const copyDataJson = JSON.parse(copyData);
    if (copyDataJson.type !== 'apikeel-apidoc-node') {
      return
    }
    pasteValue.value = copyDataJson.data;
    pasteNodes.call(this, currentOperationalNode, pasteValue.value as ApidocBannerWithProjectId[]).then(() => {
      if (cutNodes.value.length > 0) { //剪切节点
        deleteNode.call(this, cutNodes.value, true);
        cutNodes.value = [];
      }
      if (currentOperationalNode.value) {
        bannerStore.changeExpandItems([currentOperationalNode.value._id])
      }
    })
  } catch{}
}
//判断是否允许拖起节点
const handleCheckNodeCouldDrag = (draggingNode: any) => {
  const draggingData = draggingNode?.data as ApidocBanner | undefined;
  if (!draggingData || isManagedNode(draggingData) || isMockContainerFolder(draggingData)) {
    return false;
  }
  const ancestors = getAllAncestorIds(bannerStore.banner, draggingData._id, { idKey: '_id' });
  draggingSourceWasInLocalMock.value = ancestors.some(aid =>
    isMockLocalFolder(findNodeById(bannerStore.banner, aid, { idKey: '_id' }))
  );
  return true;
}
//判断是否允许拖拽放置节点（遵循自动同步只读保护与 Mock 目录严格隔离）
const handleCheckNodeCouldDrop = (draggingNode: any, dropNode: any, type: 'inner' | 'prev' | 'next') => {
  const draggingData = draggingNode.data as ApidocBanner;
  const dropData = dropNode.data as ApidocBanner;
  const nextSiblingData = dropNode.nextSibling?.data as ApidocBanner;
  const dropParentData = dropNode.parent?.level > 0 ? (dropNode.parent.data as ApidocBanner) : undefined;

  if (isManagedNode(draggingData) || isMockContainerFolder(draggingData)) {
    return false;
  }
  if (type === 'inner' && isManagedNode(dropData)) {
    return false;
  }
  if ((type === 'prev' || type === 'next') && dropParentData && isManagedNode(dropParentData)) {
    return false;
  }
  // 置顶的公共根 Mock / 局部 Mock 容器前方不允许插入任何同级节点
  if (type === 'prev' && isMockContainerFolder(dropData)) {
    return false;
  }

  // 严格隔离校验：Mock 节点和 Mock 子目录只能在 Mock 作用域内移动；普通接口和普通目录禁止进入 Mock 作用域
  const targetParent = type === 'inner' ? dropData : dropParentData;
  const targetInMockScope = Boolean(targetParent && isMockScopeFolder(targetParent));
  if (isMockFileNode(draggingData)) {
    if (!targetInMockScope) return false;
  } else if (draggingData.type === 'folder') {
    const draggingInMockScope = isMockScopeFolder(draggingData);
    if (draggingInMockScope !== targetInMockScope) return false;
  } else {
    if (targetInMockScope) return false;
  }

  if (draggingData.type !== 'folder' && nextSiblingData?.type === 'folder' && (type === 'prev' || type === 'next')) { //不允许文件后面是文件夹
    return false;
  }
  if (draggingData.type !== 'folder' && dropData.type === 'folder' && type !== 'inner') { //不允许文件在文件夹前面
    return type !== 'prev';
  }
  if (draggingData.type === 'folder' && dropData.type !== 'folder') {
    return false;
  }
  if (dropData.type !== 'folder') {
    return type !== 'inner';
  }
  return true;
}
//拖拽节点
const handleNodeDropSuccess = (draggingNode: any, dropNode: any, type: 'before' | 'after' | 'inner') => {
  const sourceWasInLocalMock = draggingSourceWasInLocalMock.value;
  draggingSourceWasInLocalMock.value = false;
  dragNode.call(this, draggingNode.data as ApidocBanner, dropNode.data as ApidocBanner, type, {
    sourceWasInLocalMock,
  });
  if (type === 'inner') {
    bannerStore.changeExpandItems(Array.from(new Set([...bannerStore.defaultExpandedKeys, dropNode.data._id])));
  }
};
//重命名节点
const handleRenameNode = () => {
  editNodeName.value = currentOperationalNode.value?.name || '';
  editNode.value = currentOperationalNode.value;
  setTimeout(() => {
    (document.querySelector('.rename-ipt') as HTMLElement).focus();
    enableDrag.value = false;
  })
}
//处理enter和blur事件
const handleChangeNodeName = (e: FocusEvent | KeyboardEvent, data: ApidocBanner) => {
  renameNode.call(this, e, data);
  editNode.value = null;
  enableDrag.value = true;
}
/*
|--------------------------------------------------------------------------
| 节点过滤
|--------------------------------------------------------------------------
*/
const filterString = ref('');
//调用过滤方法
const handleFilterNode = (filterInfo: SearchData) => {
  if (docTree.value) {
    (docTree.value as TreeNodeOptions['store']).filter(filterInfo)
  }
  filterString.value = filterInfo.iptValue;
}
//过滤节点
const filterNode = (filterInfo: SearchData, data: Record<string, unknown>): boolean => {
  if (!filterInfo.iptValue && !filterInfo.recentNumIds) {
    const treeRef = docTree.value as TreeNodeOptions;
    Object.keys(treeRef.store.nodesMap).map((key) => {
      treeRef.store.nodesMap[key].expanded = false
    })
    showMoreNodeInfo.value = false;
    return true;
  }
  const bannerData = data as ApidocBanner;
  const keyword = (filterInfo.iptValue || '').trim().toLowerCase();
  const matchedUrl = keyword ? (
    bannerData.type === 'http'
      ? (bannerData.url || '').toLowerCase().includes(keyword)
      : bannerData.type === 'websocket'
        ? (bannerData.url.path || '').toLowerCase().includes(keyword)
        : bannerData.type === 'httpMock'
          ? (bannerData.url || '').toLowerCase().includes(keyword)
          : bannerData.type === 'websocketMock'
            ? (bannerData.path || '').toLowerCase().includes(keyword)
            : false
  ) : false;
  const matchedDocName = keyword ? (bannerData.name || '').toLowerCase().includes(keyword) : false;
  const matchedDescription = keyword && bannerData.type === 'http'
    ? (bannerData.description || '').toLowerCase().includes(keyword)
    : false;
  const matchedOthers = filterInfo.recentNumIds ? filterInfo.recentNumIds.find(v => v === bannerData._id) : false;
  showMoreNodeInfo.value = true;
  return (!!matchedUrl || !!matchedDocName || !!matchedDescription) || !!matchedOthers;
}
/*
|--------------------------------------------------------------------------
| 文档定位功能
|--------------------------------------------------------------------------
*/
//定位并高亮指定文档
const locateAndHighlightDoc = async (docId: string) => {
  if (!docTree.value) {
    return;
  }
  const allAncestorIds = getAllAncestorIds(bannerData.value, docId, {
    childrenKey: 'children',
    idKey: '_id'
  });
  if (allAncestorIds.length === 0 && !findNodeById(bannerData.value, docId, { idKey: '_id' })) {
    return;
  }
  bannerStore.changeExpandItems(allAncestorIds);
  await nextTick();
  await nextTick();
  const treeEl = (docTree.value as any)?.$el as HTMLElement;
  if (treeEl) {
    const targetEl = treeEl.querySelector(`[data-key="${docId}"]`) as HTMLElement;
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      const contentEl = targetEl.querySelector('.custom-tree-node');
      if (contentEl) {
        contentEl.classList.add('highlight-flash');
        setTimeout(() => {
          contentEl.classList.remove('highlight-flash');
        }, 2000);
      }
    }
  }
}
const openNodeById = async (nodeId: string) => {
  const matchedNode = findNodeById(bannerData.value, nodeId, { idKey: '_id' }) as ApidocBanner | null;
  if (!matchedNode) {
    return;
  }
  selectNodes.value = [{
    ...matchedNode,
    projectId: projectId.value,
  }];
  addNavForNode(matchedNode)
  await nextTick();
  setTimeout(() => {
    locateAndHighlightDoc(nodeId);
  }, 300);
}

/*
|--------------------------------------------------------------------------
| 其他操作
|--------------------------------------------------------------------------
| 1. 清空事件绑定
| 2. 处理全局点击某些弹窗隐藏
| 3. 快捷键处理
|
*/
//处理节点上面键盘事件
const handleNodeKeydown = (e: KeyboardEvent) => {
  if (e.code === 'ControlLeft' || e.code === 'ControlRight') {
    pressCtrl.value = true;
  }
  if (e.code === 'F2' && !currentOperationalNode.value?.readonly && !isManagedNode(currentOperationalNode.value) && !isMockContainerFolder(currentOperationalNode.value)) {
    e.preventDefault();
    handleRenameNode()
  } else if (!editNode.value && e.key === 'Delete') {
    e.preventDefault();
    if (!hasProtectedDeleteInSelection.value) {
      handleDeleteNodes();
    }
  } else if (!editNode.value && e.ctrlKey && (e.key === 'D' || e.key === 'd')) {
    e.preventDefault();
    if (!hasProtectedDeleteInSelection.value) {
      handleDeleteNodes();
    }
  } else if (!editNode.value && e.ctrlKey && (e.key === 'C' || e.key === 'c')) {
    e.preventDefault();
    if (!hasMockContainerInSelection.value) {
      handleCopyNode();
    }
  } else if (!editNode.value && e.ctrlKey && (e.key === 'V' || e.key === 'v')) {
    e.preventDefault();
    if (currentOperationalNode.value && currentOperationalNode.value.type !== 'folder') {
      handleForkNode();
    } else if (!isManagedNode(currentOperationalNode.value)) {
      handlePasteNode();
    }
  } else if (!editNode.value && e.ctrlKey && (e.key === 'X' || e.key === 'x')) {
    e.preventDefault();
    if (!hasProtectedMoveInSelection.value) {
      handleCutNode();
    }
  }
}
//改变项目
const handleChangeProject = (id: string) => {
  projectId.value = id;
}
const handleGlobalClick = () => {
  showContextmenu.value = false;
  selectNodes.value = [];
}

/*
|--------------------------------------------------------------------------
| 监听路由变化，当项目切换时重新获取数据
|--------------------------------------------------------------------------
*/
const handleRouteDocDeepLink = async (docId: string) => {
  const subTab = String(router.currentRoute.value.query.subTab || '');
  if (subTab === 'changes') {
    const matchedNode = findNodeById(bannerData.value, docId, { idKey: '_id' }) as ApidocBanner | null;
    if (matchedNode) {
      await openNodeById(docId);
    } else if (projectId.value) {
      // 目标接口已被删除时兜底打开模块变更历史
      projectNavStore.addNav({
        _id: 'history',
        projectId: projectId.value,
        tabType: 'history',
        label: t('变更历史'),
        head: { icon: '', color: '' },
        saved: true,
        fixed: true,
        selected: true,
      });
    }
    return;
  }
  await locateAndHighlightDoc(docId);
};

watch(() => router.currentRoute.value.query.id, async (newProjectId) => {
  if (newProjectId && newProjectId !== projectId.value) {
    projectId.value = newProjectId as string;
    await getBannerData();
    const docId = router.currentRoute.value.query.docId as string | undefined;
    if (docId) {
      await nextTick();
      setTimeout(() => {
        void handleRouteDocDeepLink(docId);
      }, 300);
    }
    const nodeId = router.currentRoute.value.query.nodeId as string | undefined;
    if (nodeId) {
      await nextTick();
      setTimeout(() => {
        openNodeById(nodeId);
      }, 300);
    }
  }
}, { immediate: false });
//监听路由 docId 参数，定位文档或直达变更历史
watch(
  () => [router.currentRoute.value.query.docId, router.currentRoute.value.query.subTab],
  async ([newDocId]) => {
    if (newDocId && typeof newDocId === 'string') {
      await nextTick();
      setTimeout(() => {
        void handleRouteDocDeepLink(newDocId);
      }, 200);
    }
  },
  { immediate: false }
);
watch(() => router.currentRoute.value.query.nodeId, async (newNodeId) => {
  if (newNodeId && typeof newNodeId === 'string') {
    await nextTick();
    setTimeout(() => {
      openNodeById(newNodeId);
    }, 300);
  }
}, { immediate: false });
//监听Mock状态变更
const handleMockStatusChanged = (payload: any) => {
  bannerStore.updateMockNodeState(payload);
}
//监听WebSocket Mock状态变更
const handleWebSocketMockStatusChanged = (payload: any) => {
  bannerStore.updateMockNodeState(payload);
}

onMounted(async () => {
  await getBannerData();
  const docId = router.currentRoute.value.query.docId as string;
  if (docId) {
    await nextTick();
    setTimeout(() => {
      void handleRouteDocDeepLink(docId);
    }, 350);
  }
  const nodeId = router.currentRoute.value.query.nodeId as string;
  if (nodeId) {
    await nextTick();
    setTimeout(() => {
      openNodeById(nodeId);
    }, 500);
  }
  document.documentElement.addEventListener('click', handleGlobalClick);
  document.addEventListener('keyup', handleNodeKeyUp);
  eventEmitter.on('nav:contextmenu:open', () => {
    showContextmenu.value = false;
  });
  if (window.desktopAPI?.ipcManager?.onMain) {
    window.desktopAPI.ipcManager.onMain(IPC_EVENTS.mock.mainToRenderer.statusChanged, handleMockStatusChanged);
    window.desktopAPI.ipcManager.onMain(IPC_EVENTS.websocketMock.mainToRenderer.statusChanged, handleWebSocketMockStatusChanged);
  }
})
onUnmounted(() => {
  document.documentElement.removeEventListener('click', handleGlobalClick);
  document.removeEventListener('keyup', handleNodeKeyUp);
  eventEmitter.off('nav:contextmenu:open');
  if (window.desktopAPI?.ipcManager?.removeListener) {
    window.desktopAPI.ipcManager.removeListener(IPC_EVENTS.mock.mainToRenderer.statusChanged, handleMockStatusChanged);
    window.desktopAPI.ipcManager.removeListener(IPC_EVENTS.websocketMock.mainToRenderer.statusChanged, handleWebSocketMockStatusChanged);
  }
})
</script>

<style lang='scss'>
.banner {
  flex: 0 0 auto;
  height: 100%;
  border-right: 1px solid var(--border-base);
  display: flex;
  flex-direction: column;
  position: relative;

  .banner-view-switcher {
    padding: 3px 5px;
    flex-shrink: 0;
  }

  //树形组件包裹框
  .tree-wrap {
    height: calc(100vh - var(--apikeel-banner-tool-height) - 63px);
    overflow-y: auto;

    &:hover::-webkit-scrollbar {
      display: block;
    }

    &::-webkit-scrollbar {
      width: 5px;
      height: 5px;
      display: none;
    }

    &::-webkit-scrollbar-thumb {
      background: var(--gray-500);
    }
  }

  //拖拽指示器样式
  .el-tree-node.is-drop-inner {
    >.el-tree-node__content {
      background: var(--bg-active);
    }

    .custom-tree-node.select-node {
      background-color: var(--bg-active);
    }
  }

  .el-tree__drop-indicator {
    height: 3px;
  }

  // 自定义节点
  .custom-tree-node {
    display: flex;
    align-items: center;
    width: 100%;
    overflow: hidden;
    min-height: 30px;

    &:hover {
      .more {
        visibility: visible;
        pointer-events: auto;
      }
    }
    .mock-icon {
      display: flex;
      flex-direction: column;
      font-size: 10px;
      border-radius: 50%;
      margin-right: 5px;
      color: var(--blue);
    }
    .mock-status {
      display: flex;
      align-items: center;
      margin-left: 4px;
      margin-right: 4px;
      
      .status-dot {
        width: 8px;
        height: 8px;
        border-radius: 50%;
        flex-shrink: 0;
        
        &.running {
          background-color: var(--el-color-success);
          animation: pulse 2s infinite;
        }
        
        &.starting,
        &.stopping {
          background-color: var(--el-color-warning);
          animation: pulse 2s infinite;
        }
        
        &.error {
          background-color: var(--el-color-danger);
        }
      }
    }
    .file-icon {
      font-size: 14px;
      margin-right: 5px;
    }
    .ws-icon {
      font-size: 14px;
      margin-right: 5px;
      color: var(--red);
    }
    .ws-mock-icon {
      margin-right: 5px;
      color: var(--purple);
      flex-shrink: 0;
    }
    .subscribed-bell-icon {
      display: inline-flex;
      align-items: center;
      margin-left: 4px;
      color: var(--el-color-primary);
      flex-shrink: 0;
    }

    .folder-icon {
      color: var(--yellow);
      flex: 0 0 auto;
      width: 16px;
      height: 16px;
      margin-right: 5px;

      &.mock-sub-folder-icon {
        color: #7c3aed;
        opacity: 0.8;
      }
    }

    .mock-folder-icon {
      color: #6366f1;
      flex: 0 0 auto;
      margin-right: 5px;

      &.is-root {
        color: #7c3aed;
      }
    }

    &.mock-root-folder {
      .node-top {
        font-weight: 600;
      }
    }

    .folder-mock-indicator {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background-color: var(--el-color-success);
      margin-left: 6px;
      margin-right: 4px;
      flex-shrink: 0;
    }

    .node-label-wrap {
      display: flex;
      flex-direction: column;
      flex: 1;
      overflow: hidden;

      .node-top {
        width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      .node-bottom {
        color: var(--text-tertiary);
        width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
    }

    //重命名输入框
    .rename-ipt {
      flex: 0 0 75%;
      height: 22px;
      border: 1px solid var(--theme-color);
      font-size: 1em;
      margin-left: -1px;

      &.error {
        border: 2px solid var(--red);
      }
    }

    .more {
      visibility: hidden;
      pointer-events: none;
      flex: 0 0 auto;
      margin-left: auto;
      padding: 5px 10px;
    }

    &.active-node {
      background-color: var(--bg-hover);
    }

    &.select-node {
      background-color: var(--bg-active);
    }

    &.cut-node {
      color: var(--text-tertiary);

      .file-icon {
        color: var(--text-tertiary) !important;
      }

      .folder-icon {
        color: var(--text-disabled) !important;
      }
    }

    .managed-lock-icon {
      display: inline-flex;
      align-items: center;
      color: var(--text-tertiary);
      margin-left: 4px;
      margin-right: 4px;
      flex-shrink: 0;
      opacity: 0.75;
    }

    &.archived-node {
      opacity: 0.62;
    }

    &.readonly {
      color: var(--text-secondary);

      .file-icon {
        color: var(--text-secondary) !important;
      }

      .folder-icon {
        color: var(--text-tertiary) !important;
      }
    }
  }

  // 禁用动画提高性能
  .el-collapse-transition-enter-active,
  .el-collapse-transition-leave-active {
    transition: none !important;
  }
  
  // 节点展示更多信息
  .show-more {
    .el-tree-node__content {
      align-items: flex-start;

      &>.el-tree-node__expand-icon {
        padding-top: 4px;
      }
    }

    .custom-tree-node {
      align-items: flex-start;
    }

    .file-icon {
      margin-top: 2px;
    }
  }

  .el-tree-node__content {
    height: auto;
    display: flex;
    align-items: center;
  }

  .el-tree-node__content>.el-tree-node__expand-icon {
    transition: none; //去除所有动画
    padding-top: 0;
    padding-bottom: 0;
    margin-top: -1px;
  }
}
//Mock状态圆点脉动动画
@keyframes pulse {
  0%, 100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.6;
    transform: scale(1.1);
  }
}
//文档定位闪烁动画
@keyframes highlight-flash {
  0%, 100% {
    background-color: transparent;
  }
  50% {
    background-color: var(--theme-color-light, rgba(64, 158, 255, 0.15));
  }
}
.highlight-flash {
  animation: highlight-flash 0.6s ease-in-out 3;
}

.banner-popover {
  .op-item {
    line-height: 2em;
    padding: 5px 25px;
    cursor: pointer;
    display: flex;
    &.disabled {
      color: var(--text-disabled);
      cursor: default;
      &:hover {
        background: inherit;
        color: var(--text-disabled);
      }
    }
    .hot-key {
      margin-left: auto;
      color: var(--text-tertiary);
    }
    &:hover {
      background: var(--bg-hover);
      color: var(--theme-color);
    }
  }
}
</style>

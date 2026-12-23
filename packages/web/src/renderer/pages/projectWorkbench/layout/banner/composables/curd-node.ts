import { Ref } from 'vue'
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import type { ApidocBanner, CommonResponse, HttpNode, FolderNode, HttpMockNode, WebSocketMockNode } from '@src/types'
import { message } from '@/helper'
import { WebSocketNode } from '@src/types/websocketNode'
import { uniqueByKey } from '@/helper'
import { eventEmitter } from '@/helper'
import { findNodeById, findParentById, findSiblingById, flatTree, forEachForest, getAllAncestorIds } from '@/helper'
import { router } from '@/router/index'
import { request } from '@/api/api'
import { i18n } from '@/i18n'
import { useBanner } from '@/store/projectWorkbench/bannerStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import { useHttpNode } from '@/store/httpNode/httpNodeStore';
import { useCommonHeader } from '@/store/projectWorkbench/commonHeaderStore';
import { apiNodesCache } from '@/cache/nodes/nodesCache';
import { getFolderMockScopeOffline, getNodeMockFolderRole, isMockContainerRole, isMockDocType } from '@/cache/nodes/mockFolderHelper';
import { nanoid } from 'nanoid';
import { useRuntime } from '@/store/runtime/runtimeStore';

type MapId = {
  oldId: string, //历史id
  newId: string, //新id
  oldPid: string, //历史pid
  newPid: string, //新pid
};
//带projectId的banner数据
type ApidocBannerWithProjectId = ApidocBanner & { projectId: string }
const isOffline = () => useRuntime().networkMode === 'offline';
const isBannerMockRootFolder = (node?: ApidocBanner | null): boolean =>
  Boolean(node && node.type === 'folder' && node.mockFolderRole === 'root');
const isBannerMockLocalFolder = (node?: ApidocBanner | null): boolean =>
  Boolean(node && node.type === 'folder' && node.mockFolderRole === 'local');
const isBannerMockContainer = (node?: ApidocBanner | null): boolean =>
  isBannerMockRootFolder(node) || isBannerMockLocalFolder(node);

const openNavForCreatedNode = (data: ApidocBanner) => {
  const projectNavStore = useProjectNav();
  const projectId = router.currentRoute.value.query.id as string;
  if (data.type === 'http') {
    projectNavStore.addNav({
      _id: data._id,
      projectId,
      tabType: 'http',
      label: data.name,
      saved: true,
      fixed: true,
      selected: true,
      head: {
        icon: data.method,
        color: ''
      }
    });
  } else if (data.type === 'websocket') {
    projectNavStore.addNav({
      _id: data._id,
      projectId,
      tabType: 'websocket',
      label: data.name,
      saved: true,
      fixed: true,
      selected: true,
      head: {
        icon: data.protocol || 'ws',
        color: ''
      }
    });
  } else if (data.type === 'httpMock') {
    projectNavStore.addNav({
      _id: data._id,
      projectId,
      tabType: 'httpMock',
      label: data.name,
      saved: true,
      fixed: true,
      selected: true,
      head: {
        icon: 'mock',
        color: ''
      }
    });
  } else if (data.type === 'websocketMock') {
    projectNavStore.addNav({
      _id: data._id,
      projectId,
      tabType: 'websocketMock',
      label: data.name,
      saved: true,
      fixed: true,
      selected: true,
      head: {
        icon: 'websocketMock',
        color: ''
      }
    });
  }
};

const expandAncestorsForNode = (bannerStore: ReturnType<typeof useBanner>, nodeId: string) => {
  const ancestors = getAllAncestorIds(bannerStore.banner, nodeId, { idKey: '_id' });
  if (ancestors.length > 0) {
    const merged = Array.from(new Set([...bannerStore.defaultExpandedKeys, ...ancestors]));
    bannerStore.changeExpandItems(merged);
  }
};

/**
 * 删除某个(多个)节点
 */
export const deleteNode = (selectNodes: ApidocBannerWithProjectId[], silent?: boolean): void => {
  const hasManaged = selectNodes.some(node => Boolean((node as { isManaged?: boolean }).isManaged));
  if (hasManaged) {
    message.warning(i18n.global.t('自动同步节点为只读，不允许删除'));
    return;
  }
  const hasRootMock = selectNodes.some(node => isBannerMockRootFolder(node));
  if (hasRootMock) {
    message.warning(i18n.global.t('公共 Mock 根目录不允许删除'));
    return;
  }
  const bannerStore = useBanner();
  const projectNavStore = useProjectNav()
  const currentProjectId = router.currentRoute.value.query.id;
  const nodeProjectId = selectNodes[0]?.projectId;
  const deleteIds: string[] = [];
  let mayCleanLocalMock = false;
  selectNodes.forEach((node) => {
    deleteIds.push(node._id); //删除自己
    if (!mayCleanLocalMock && node.pid) {
      const ancestorIds = getAllAncestorIds(bannerStore.banner, node._id, { idKey: '_id' });
      for (const aid of ancestorIds) {
        const anc = findNodeById(bannerStore.banner, aid, { idKey: '_id' });
        if (isBannerMockLocalFolder(anc)) {
          mayCleanLocalMock = true;
          break;
        }
      }
    }
    if (node.type === 'folder') { //如果是文件夹则删除所有子元素
      forEachForest(node.children, (item) => {
        if (!deleteIds.find((id) => id === item._id)) {
          deleteIds.push(item._id);
        }
      });
    }
  })
  const deleteTip = selectNodes.length > 1 ? `${i18n.global.t('确定批量删除')} ${deleteIds.length} ${i18n.global.t('个节点?')}` : `${i18n.global.t('确定删除')} ${selectNodes[0].name} ${i18n.global.t('节点')}`
  const deleteOperation = async () => {
    if(isOffline()){
      await apiNodesCache.deleteNodes(deleteIds);
      await bannerStore.getDocBanner({ projectId: nodeProjectId });
      //删除所有nav节点
      const delNodeIds: string[] = [];
      forEachForest(selectNodes, (node) => {
        if (node.type !== 'folder') {
          delNodeIds.push(node._id);
        }
      })
      projectNavStore.deleteNavByIds({
        projectId: nodeProjectId,
        ids: delNodeIds,
        force: true,
      })
      eventEmitter.emit('apidoc/deleteDocs')
      return
    }
    const params = {
      data: {
        projectId: nodeProjectId,
        ids: deleteIds,
      },
    };
    request.delete('/api/project/doc', params).then(async () => {
      if (currentProjectId === nodeProjectId) { //非跨项目删除
        if (mayCleanLocalMock) {
          await bannerStore.getDocBanner({ projectId: nodeProjectId }).catch(() => {});
        } else {
          selectNodes.forEach((node) => {
            const deletePid = node.pid;
            if (!deletePid) { //不存在pid代表在根元素删除
              const delIndex = bannerStore.banner.findIndex((val) => val._id === node._id);
              if (delIndex !== -1) {
                bannerStore.splice({
                  start: delIndex,
                  deleteCount: 1,
                })
              }
            } else {
              const parentNode = findNodeById(bannerStore.banner, node.pid, {
                idKey: '_id',
              });
              const delIndex = parentNode?.children.findIndex((val) => val._id === node._id);
              if (delIndex != null && delIndex !== -1) {
                bannerStore.splice({
                  start: delIndex,
                  deleteCount: 1,
                  opData: parentNode?.children,
                })
              }
            }
          })
        }
      }
      //删除所有nav节点
      const delNodeIds: string[] = [];
      forEachForest(selectNodes, (node) => {
        if (node.type !== 'folder') {
          delNodeIds.push(node._id);
        }
      })
      projectNavStore.deleteNavByIds({
        projectId: nodeProjectId,
        ids: delNodeIds,
        force: true,
      })
      eventEmitter.emit('apidoc/deleteDocs')
    }).catch((err) => {
      console.error(err);
    });
  }
  if (silent) { //不提示用户删除，静默删除
    deleteOperation();
    return;
  }
  ClConfirm({
    content: deleteTip,
    title: i18n.global.t('提示'),
    confirmButtonText: i18n.global.t('确定/CurdNodeDelete'),
    cancelButtonText: i18n.global.t('取消'),
    type: 'warning',
  }).then(() => {
    deleteOperation();
  }).catch((err) => {
    if (err === 'cancel' || err === 'close') {
      return;
    }
    console.error(err);
  });
}

/**
 * 新增文件和文件夹回调
 */
export const addFileAndFolderCb = (currentOperationalNode: Ref<ApidocBanner | null>, data: ApidocBanner): void => {
  const bannerStore = useBanner();
  const commonHeaderStore = useCommonHeader();
  const projectId = router.currentRoute.value.query.id as string;
  const requestedPid = currentOperationalNode.value?._id || '';
  const actualPid = data.pid || '';
  const targetParentInTree = actualPid
    ? findNodeById(bannerStore.banner, actualPid, { idKey: '_id' })
    : null;

  // 当后端/离线层自动将 Mock 路由至公共根 Mock 或局部 Mock 容器（且容器可能是刚刚懒创建的），直接刷新树并展开路径以确保完全同步
  if (actualPid !== requestedPid || (actualPid && !targetParentInTree)) {
    bannerStore.getDocBanner({ projectId }).then(() => {
      expandAncestorsForNode(bannerStore, data._id);
    }).catch(() => {});
    openNavForCreatedNode(data);
    return;
  }

  if (currentOperationalNode.value) { //插入到某个节点下面
    if (data.type === 'folder') {
      const lastFolderIndex = currentOperationalNode.value.children.findIndex((node) => node.type !== 'folder')
      if (lastFolderIndex === -1) {
        bannerStore.splice({
          start: currentOperationalNode.value.children.length,
          deleteCount: 0,
          item: data,
          opData: currentOperationalNode.value.children,
        })
      } else {
        bannerStore.splice({
          start: lastFolderIndex,
          deleteCount: 0,
          item: data,
          opData: currentOperationalNode.value.children,
        })
      }
    } else if (data) { //如果是http接口或者websocket接口
      bannerStore.splice({
        start: currentOperationalNode.value.children.length,
        deleteCount: 0,
        item: data,
        opData: currentOperationalNode.value.children,
      })
    }
  } else { //插入到根节点
    if (data.type === 'folder') {
      const lastFolderIndex = bannerStore.banner.findIndex((node) => node.type !== 'folder');
      if (lastFolderIndex === -1) {
        bannerStore.splice({
          start: bannerStore.banner.length,
          deleteCount: 0,
          item: data,
        })
      } else {
        bannerStore.splice({
          start: lastFolderIndex,
          deleteCount: 0,
          item: data,
        })
      }
    } else { //如果是api
      bannerStore.splice({
        start: bannerStore.banner.length,
        deleteCount: 0,
        item: data,
      })
    }
  }
  if (data.pid) { //查找
    // 变量找出父节点
    const parentNode = findNodeById(commonHeaderStore.commonHeaders, data.pid, {
      idKey: '_id',
    });
    parentNode?.children.push({
      _id: data._id,
      pid: data.pid,
      type: data.type as 'folder',
      commonHeaders: [],
      children: [],
    });
    // 非folder节点需要更新映射，以便能够继承父目录的公共请求头
    if (data.type !== 'folder') {
      commonHeaderStore.updateNodeIdToPidMap(data._id, data.pid);
    }
  } else {
    commonHeaderStore.commonHeaders.push({
      _id: data._id,
      pid: '',
      type: data.type as 'folder',
      commonHeaders: [],
      children: [],
    });
  }
  openNavForCreatedNode(data);
}
/**
 * 粘贴某个节点
 * 转换逻辑如下
 * 1. 将所有嵌套数据取出变为扁平一维数组
 * 2. 根据_id去重所有节点
 * 3. 从去重数据中寻找无父元素的节点(pid在数组中无_id对应)
 * 4. 将这些
 */
export const pasteNodes = (currentOperationalNode: Ref<ApidocBanner | null>, pastedNodes: ApidocBannerWithProjectId[]): Promise<ApidocBanner[]> => {
  const copyPasteNodes: ApidocBanner[] = JSON.parse(JSON.stringify(pastedNodes));
  return new Promise(async (resolve, reject) => {
    try {
      if (isOffline()) {
        // Standalone 模式下的严格隔离粘贴逻辑
        const bannerStore = useBanner();
        const currentProjectId = router.currentRoute.value.query.id as string;
        const fromProjectId = pastedNodes[0].projectId;

        // 1. 获取要粘贴的所有节点（扁平化）
        const flatNodes: ApidocBanner[] = [];
        copyPasteNodes.forEach((pasteNode) => {
          flatNodes.push(...flatTree(pasteNode))
        })
        const uniqueFlatNodes = uniqueByKey(flatNodes, '_id');

        const currentProjectDocs = await apiNodesCache.getNodesByProjectId(currentProjectId);
        const currentDocsMap = new Map(currentProjectDocs.map(doc => [doc._id, doc]));
        const sourceProjectDocs = fromProjectId === currentProjectId
          ? currentProjectDocs
          : await apiNodesCache.getNodesByProjectId(fromProjectId);
        const sourceDocsMap = new Map(sourceProjectDocs.map(doc => [doc._id, doc]));

        const docsToProcess = uniqueFlatNodes
          .map(node => {
            const fullDoc = sourceDocsMap.get(node._id);
            if (!fullDoc) {
              message.error(`粘贴的文档 ${node.name} 未找到`);
            }
            return fullDoc;
          })
          .filter((d): d is NonNullable<typeof d> => Boolean(d));

        if (docsToProcess.length === 0) {
          resolve([]);
          return;
        }

        const matchedIdSet = new Set(docsToProcess.map(d => d._id));
        const topLevelDocs = docsToProcess.filter(d => !matchedIdSet.has(d.pid || ''));

        if (topLevelDocs.some(d => isMockContainerRole(getNodeMockFolderRole(d)))) {
          message.warning(i18n.global.t('系统 Mock 容器目录不允许复制粘贴'));
          reject(new Error('mock-container-paste-forbidden'));
          return;
        }

        const mountedId = currentOperationalNode.value?._id || '';
        const targetScope = getFolderMockScopeOffline(mountedId, currentDocsMap);
        const hasRegularFile = docsToProcess.some(
          d => d.info.type !== 'folder' && !isMockDocType(d.info.type)
        );
        const isTopLevelMockItem = (d: typeof docsToProcess[number]): boolean => {
          if (d.info.type !== 'folder') {
            return isMockDocType(d.info.type);
          }
          return getFolderMockScopeOffline(d._id, sourceDocsMap).inMockScope;
        };
        const allTopLevelMockItems = topLevelDocs.every(isTopLevelMockItem);
        const anyTopLevelMockItem = topLevelDocs.some(isTopLevelMockItem);

        let effectiveMountedId = mountedId;
        if (targetScope.inMockScope) {
          if (hasRegularFile || !allTopLevelMockItems) {
            message.warning(i18n.global.t('Mock 目录内仅允许粘贴 Mock 规则或 Mock 子目录'));
            reject(new Error('mock-scope-paste-forbidden'));
            return;
          }
        } else if (anyTopLevelMockItem) {
          if (!allTopLevelMockItems) {
            message.warning(i18n.global.t('不支持同时粘贴普通接口与 Mock 规则到同一目录'));
            reject(new Error('mixed-paste-forbidden'));
            return;
          }
          effectiveMountedId = await apiNodesCache.resolveTargetPidForNewMock(currentProjectId, mountedId);
        }

        // 3. 生成ID映射并更新文档关系
        const idMapping = new Map<string, string>();
        const processedDocs: any[] = [];

        for (const doc of docsToProcess) {
          const oldId = doc._id;
          const newId = nanoid();
          idMapping.set(oldId, newId);

          const processedDoc: any = {
            ...JSON.parse(JSON.stringify(doc)),
            _id: newId,
            projectId: currentProjectId,
            updatedAt: new Date().toISOString(),
          };
          if (processedDoc.info?.type === 'folder' && processedDoc.mockMeta?.folderRole === 'local' && !targetScope.inMockScope && !allTopLevelMockItems) {
            processedDoc.mockMeta = {
              folderRole: 'local',
              sourceDocId: '',
              sourceOperationKey: '',
              sourceFolderPath: [],
            };
          } else {
            delete processedDoc.mockMeta;
          }
          processedDocs.push(processedDoc);
        }

        for (const doc of processedDocs) {
          if (doc.pid && idMapping.has(doc.pid)) {
            doc.pid = idMapping.get(doc.pid);
          } else {
            doc.pid = effectiveMountedId;
          }
        }

        for (const doc of processedDocs) {
          await apiNodesCache.addNode(doc);
        }

        await bannerStore.getDocBanner({ projectId: currentProjectId });
        if (effectiveMountedId) {
          const mergedExpand = Array.from(new Set([...bannerStore.defaultExpandedKeys, effectiveMountedId]));
          bannerStore.changeExpandItems(mergedExpand);
        }

        resolve(copyPasteNodes);
        return;
      }

      // 在线模式
      const bannerStore = useBanner();
      const projectId = router.currentRoute.value.query.id as string;
      const flatNodes: ApidocBanner[] = [];
      copyPasteNodes.forEach((pasteNode) => {
        flatNodes.push(...flatTree(pasteNode))
      })
      const uniqueFlatNodes = uniqueByKey(flatNodes, '_id');
      const requestedMountedId = currentOperationalNode.value?._id || '';
      const params = {
        projectId,
        fromProjectId: pastedNodes[0].projectId,
        mountedId: requestedMountedId,
        docs: uniqueFlatNodes.map((v) => ({
          _id: v._id,
        })),
      };
      request.post<CommonResponse<MapId[]>, CommonResponse<MapId[]>>('/api/project/paste_docs', params).then(async (res) => {
        const mapIds = res.data || [];
        const redirected = mapIds.some(
          m => !mapIds.some(other => other.newId === m.newPid) && (m.newPid || '') !== requestedMountedId
        );
        if (redirected) {
          await bannerStore.getDocBanner({ projectId }).catch(() => {});
          const firstNewId = mapIds[0]?.newId;
          if (firstNewId) {
            expandAncestorsForNode(bannerStore, firstNewId);
          }
          resolve(copyPasteNodes);
          return;
        }
        forEachForest(copyPasteNodes, (node) => {
          const matchedIdInfo = mapIds.find((v) => v.oldId === node._id)
          if (matchedIdInfo) {
            node._id = matchedIdInfo.newId;
            node.pid = matchedIdInfo.newPid;
          }
        });
        copyPasteNodes.forEach((pasteNode) => {
          pasteNode.pid = requestedMountedId;
          addFileAndFolderCb(currentOperationalNode, pasteNode);
        })
        resolve(copyPasteNodes);
      }).catch((err) => {
        console.error(err);
        reject(err);
      });
    } catch (error) {
      console.error('Paste nodes failed:', error);
      reject(error);
    }
  })
}

/**
 * 生成文件副本
 */
export const forkNode = async (currentOperationalNode: ApidocBanner): Promise<void> => {
  const bannerStore = useBanner();
  const projectId = router.currentRoute.value.query.id as string;

  if (isOffline()) {
    try {
      // 1. 获取原始文档的完整数据
      const originalDoc = await apiNodesCache.getNodeById(currentOperationalNode._id);
      if (!originalDoc) {
        console.error('原始文档不存在');
        return;
      }
      // 2. 计算副本的 sort 值
      const nextSibling = findSiblingById<ApidocBanner>(bannerStore.banner, currentOperationalNode._id, 'next', { idKey: '_id' });
      const newSort = nextSibling ? (currentOperationalNode.sort + nextSibling.sort) / 2 : Date.now();
      // 3. 生成副本文档
      const newId = nanoid();
      const copyDoc = {
        ...originalDoc,
        _id: newId,
        sort: newSort,
        updatedAt: new Date().toISOString(),
        info: {
          ...originalDoc.info,
          name: `${originalDoc.info.name}_副本`,
        }
      };
      // 4. 保存副本到数据库
      await apiNodesCache.addNode(copyDoc);
      // 5. 创建用于前端显示的 banner 数据
      let bannerData: ApidocBanner;
      if (copyDoc.info.type === 'http') {
        bannerData = {
          _id: newId,
          updatedAt: copyDoc.updatedAt,
          type: 'http',
          sort: newSort,
          pid: copyDoc.pid,
          name: copyDoc.info.name,
          maintainer: copyDoc.info.maintainer,
          method: (copyDoc as HttpNode).item.method,
          url: (copyDoc as HttpNode).item.url.path,
          readonly: false,
          children: [],
        };
      } else if (copyDoc.info.type === 'websocket') {
        bannerData = {
          _id: newId,
          updatedAt: copyDoc.updatedAt,
          type: 'websocket',
          sort: newSort,
          pid: copyDoc.pid,
          name: copyDoc.info.name,
          maintainer: copyDoc.info.maintainer,
          protocol: (copyDoc as WebSocketNode).item.protocol,
          url: (copyDoc as WebSocketNode).item.url,
          readonly: false,
          children: [],
        };
      } else if (copyDoc.info.type === 'httpMock') {
        bannerData = {
          _id: newId,
          updatedAt: copyDoc.updatedAt,
          type: 'httpMock',
          sort: newSort,
          pid: copyDoc.pid,
          name: copyDoc.info.name,
          maintainer: copyDoc.info.maintainer,
          method: (copyDoc as HttpMockNode).requestCondition.method[0] || 'ALL',
          url: (copyDoc as HttpMockNode).requestCondition.url,
          port: (copyDoc as HttpMockNode).requestCondition.port,
          state: 'stopped',
          readonly: false,
          children: [],
        };
      } else if (copyDoc.info.type === 'websocketMock') {
        bannerData = {
          _id: newId,
          updatedAt: copyDoc.updatedAt,
          type: 'websocketMock',
          sort: newSort,
          pid: copyDoc.pid,
          name: copyDoc.info.name,
          maintainer: copyDoc.info.maintainer,
          path: (copyDoc as WebSocketMockNode).requestCondition.path,
          port: (copyDoc as WebSocketMockNode).requestCondition.port,
          state: 'stopped',
          readonly: false,
          children: [],
        };
      } else {
        bannerData = {
          _id: newId,
          updatedAt: copyDoc.updatedAt,
          type: 'folder',
          sort: newSort,
          pid: copyDoc.pid,
          name: copyDoc.info.name,
          maintainer: copyDoc.info.maintainer,
          commonHeaders: (copyDoc as FolderNode).commonHeaders || [],
          readonly: false,
          children: [],
        };
      }
      // 6. 更新前端界面：找到当前节点的位置并在其后插入副本
      const pData = findParentById(bannerStore.banner, currentOperationalNode._id, { idKey: '_id' });
      if (!pData) {
        const currentIndex = bannerStore.banner.findIndex((node) => node._id === currentOperationalNode._id);
        bannerStore.splice({
          start: currentIndex + 1,
          deleteCount: 0,
          item: bannerData,
        });
      } else {
        const currentIndex = pData.children.findIndex((node) => node._id === currentOperationalNode._id);
        bannerStore.splice({
          start: currentIndex + 1,
          deleteCount: 0,
          item: bannerData,
          opData: pData.children
        });
      }
      return;
    } catch (error) {
      console.error('生成文件副本失败:', error);
      return;
    }
  }
  // 在线模式：同样插入到当前节点后面
  const params = {
    _id: currentOperationalNode._id,
    projectId,
  };
  request.post<CommonResponse<ApidocBanner>, CommonResponse<ApidocBanner>>('/api/project/copy_doc', params).then((res) => {
    const copied = res.data;
    const isRootCopy = !copied.pid;
    const pData = isRootCopy ? null : findParentById(bannerStore.banner, currentOperationalNode._id, { idKey: '_id' });
    if (!pData) {
      const currentIndex = bannerStore.banner.findIndex((node) => node._id === currentOperationalNode._id);
      const insertIndex = currentIndex !== -1 ? currentIndex + 1 : bannerStore.banner.length;
      bannerStore.splice({
        start: insertIndex,
        deleteCount: 0,
        item: copied,
      })
    } else {
      const currentIndex = pData.children.findIndex((node) => node._id === currentOperationalNode._id);
      bannerStore.splice({
        start: currentIndex + 1,
        deleteCount: 0,
        item: copied,
        opData: pData.children
      })
    }
    if ((currentOperationalNode as { isManaged?: boolean }).isManaged) {
      message.success(i18n.global.t('已复制为手工接口'));
    }
  }).catch((err) => {
    console.error(err);
  });
}

/**
 * 拖拽节点
 */
export const dragNode = async (
  dragData: ApidocBanner,
  dropData: ApidocBanner,
  type: 'before' | 'after' | 'inner',
  options?: { sourceWasInLocalMock?: boolean }
): Promise<void> => {
  const bannerStore = useBanner();
  const projectId = router.currentRoute.value.query.id as string;

  if (isOffline()) {
    try {
      const projectNodes = await apiNodesCache.getNodesByProjectId(projectId);
      const nodeMap = new Map(projectNodes.map(n => [n._id, n]));
      // 1. 获取被拖拽文档的完整数据
      const dragDoc = nodeMap.get(dragData._id) || (await apiNodesCache.getNodeById(dragData._id));
      if (!dragDoc) {
        message.error(`拖拽的文档 ${dragData.name} 未找到`);
        return;
      }
      // 2. 计算新的父节点ID和排序值
      let newPid = '';
      let newSort = 0;
      if (type === 'inner') {
        newPid = dropData._id;
        newSort = Date.now();
        dragData.pid = dropData._id;
      } else {
        const pData = findParentById(bannerStore.banner, dragData._id, { idKey: '_id' });
        newPid = pData ? pData._id : '';
        const nextSibling = findSiblingById<ApidocBanner>(bannerStore.banner, dragData._id, 'next', { idKey: '_id' });
        const previousSibling = findSiblingById<ApidocBanner>(bannerStore.banner, dragData._id, 'previous', { idKey: '_id' });
        const previousSiblingSort = previousSibling ? previousSibling.sort : 0;
        const nextSiblingSort = nextSibling ? nextSibling.sort : Date.now();
        newSort = (nextSiblingSort + previousSiblingSort) / 2;
        dragData.sort = newSort;
        dragData.pid = newPid;
      }
      const sourceScope = getFolderMockScopeOffline(dragDoc.pid, nodeMap);
      const targetScope = getFolderMockScopeOffline(newPid, nodeMap);

      // 3. 更新文档数据（Mock 离开原局部容器时解绑来源接口）
      const updatedDoc: any = {
        ...dragDoc,
        pid: newPid,
        sort: newSort,
        updatedAt: new Date().toISOString(),
      };
      if (
        isMockDocType(dragDoc.info?.type) &&
        sourceScope.containerFolder?._id &&
        sourceScope.containerFolder._id !== targetScope.containerFolder?._id &&
        updatedDoc.mockMeta
      ) {
        updatedDoc.mockMeta = {
          ...updatedDoc.mockMeta,
          sourceDocId: '',
          sourceOperationKey: '',
        };
      }
      // 4. 保存到数据库
      await apiNodesCache.replaceNode(updatedDoc);
      // 若从局部 Mock 移出导致局部 Mock 为空，自动清理并刷新目录树
      if (
        sourceScope.role === 'local' &&
        sourceScope.containerFolder?._id &&
        sourceScope.containerFolder._id !== targetScope.containerFolder?._id
      ) {
        const cleaned = await apiNodesCache.cleanupEmptyLocalMockFolders(projectId);
        if (cleaned.length > 0) {
          await bannerStore.getDocBanner({ projectId });
        }
      }
      return;
    } catch (error) {
      console.error('拖拽节点失败:', error);
      message.error('拖拽操作失败，请重试');
      await bannerStore.getDocBanner({ projectId }).catch(() => {});
      return;
    }
  }

  // 在线模式
  const params = {
    _id: dragData._id, //当前节点id
    pid: '', //父元素
    sort: 0, //当前节点排序效果
    projectId,
  };
  const pData = findParentById(bannerStore.banner, dragData._id, { idKey: '_id' });
  params.pid = pData ? pData._id : '';
  if (type === 'inner') {
    params.sort = Date.now();
    dragData.pid = dropData._id;
  } else {
    const nextSibling = findSiblingById<ApidocBanner>(bannerStore.banner, dragData._id, 'next', { idKey: '_id' });
    const previousSibling = findSiblingById<ApidocBanner>(bannerStore.banner, dragData._id, 'previous', { idKey: '_id' });
    const previousSiblingSort = previousSibling ? previousSibling.sort : 0;
    const nextSiblingSort = nextSibling ? nextSibling.sort : Date.now();
    params.sort = (nextSiblingSort + previousSiblingSort) / 2;
    dragData.sort = (nextSiblingSort + previousSiblingSort) / 2;
  }
  try {
    await request.put('/api/project/change_doc_pos', params);
    if (options?.sourceWasInLocalMock) {
      await bannerStore.getDocBanner({ projectId }).catch(() => {});
    }
  } catch (err) {
    console.error(err);
    await bannerStore.getDocBanner({ projectId }).catch(() => {});
  }
}

let isRename = false;
/**
 * 重命名节点
 */
export const renameNode = async (e: FocusEvent | KeyboardEvent, data: ApidocBanner): Promise<void> => {
  if ((data as { isManaged?: boolean }).isManaged || isBannerMockContainer(data)) {
    return;
  }
  const bannerStore = useBanner();
  const projectNavStore = useProjectNav()
  const httpNodeStore = useHttpNode()
  const { getCommonHeaders } = useCommonHeader()
  if (isRename) {
    return;
  }
  const projectId = router.currentRoute.value.query.id;
  const iptValue = (e.target as HTMLInputElement).value;
  const originValue = data.name;
  (e.target as HTMLInputElement).classList.remove('error');
  if (iptValue.trim() === '') {
    return;
  }
  isRename = true;
  //改变banner中当前节点名称
  bannerStore.changeBannerInfoById({
    id: data._id,
    field: 'name',
    value: iptValue,
  })
  //改变navs名称
  projectNavStore.changeNavInfoById({
    id: data._id,
    field: 'label',
    value: iptValue,
  })
  //改变httpNode名称
  httpNodeStore.changeHttpNodeName(iptValue);
  //=========================================================================//
  if (isOffline()) {
    try {
      // Standalone 模式下的重命名逻辑
      await apiNodesCache.updateNodeName(data._id, iptValue);

      // 如果是文件夹，需要重新拉取一次公共请求头
      if (data.type === 'folder') {
        getCommonHeaders();
      }

    } catch (error) {
      console.error('重命名失败:', error);

      // 重命名失败时回滚前端状态
      bannerStore.changeBannerInfoById({
        id: data._id,
        field: 'name',
        value: originValue,
      });
      projectNavStore.changeNavInfoById({
        id: data._id,
        field: 'label',
        value: originValue,
      });
      httpNodeStore.changeHttpNodeName(originValue);
    } finally {
      isRename = false;
    }
    return;
  }
  const params = {
    _id: data._id,
    projectId,
    name: iptValue,
  };
  request.put('/api/project/change_doc_info', params).then(() => {
    if (data.type === 'folder') { //如果是文件夹，需要重新拉取一次公共请求头
      getCommonHeaders()
    }
  }).catch((err) => {
    console.error(err);
    bannerStore.changeBannerInfoById({
      id: data._id,
      field: 'name',
      value: originValue,
    });
    httpNodeStore.changeHttpNodeName(originValue);
  }).finally(() => {
    isRename = false;
  });
}

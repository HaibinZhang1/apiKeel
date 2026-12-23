import type { ApidocType, ApiNode, FolderNode, HttpMockNode, HttpNode, WebSocketMockNode, WebSocketNode } from "@src/types";
import { nanoid } from "nanoid";
import type { IDBPDatabase } from 'idb';
import { config } from '@src/config/config';
import { logger } from '@/helper/logger';
import { convertNodesToBannerNodes, generateEmptyHttpMockNode, generateEmptyWebSocketMockNode } from '@/helper';
import { projectCache } from '@/cache/project/projectCache';
import { getWorkspaceDataDB } from '@/cache/workspaceDataCache';
import { onWorkspaceDataChange } from '@/cache/workspaceDataEvents';
import {
  createOfflineFolderNode,
  extractInitialContentForWsMock,
  extractInitialResponseForHttpMock,
  getBusinessFolderPathOffline,
  getFolderMockScopeOffline,
  getNodeMockFolderRole,
  isMockContainerRole,
  isMockDocType,
  MOCK_FOLDER_NAME,
  MOCK_LOCAL_SORT,
  MOCK_ROOT_SORT,
  normalizeOfflineMockPath,
} from './mockFolderHelper';
export class ApiNodesCache {
  private bannerCache = new Map<
    string,
    { data: ApiNode[]; timestamp: number }
  >();
  private readonly CACHE_TTL = 5 * 60 * 1000;
  private apiNodesDB: IDBPDatabase | null = null;
  private initPromise: Promise<void> | null = null;
  private storeName = config.cacheConfig.apiNodesCache.storeName;
  private migratedProjects = new Set<string>();
  constructor() {
    onWorkspaceDataChange(stores => {
      if (stores.includes('httpNodeList')) {
        this.bannerCache.clear();
        this.migratedProjects.clear();
      }
    });
  }
  private async initDB() {
    if (this.apiNodesDB) {
      return;
    }
    if (this.initPromise) {
      return this.initPromise;
    }
    this.initPromise = (async () => {
      try {
        this.apiNodesDB = await this.openApiNodesDB();
      } catch (error) {
        logger.error('初始化节点缓存数据库失败', { error });
        this.apiNodesDB = null;
      } finally {
        this.initPromise = null;
      }
    })();
    return this.initPromise;
  }
  async getDB() {
    if (!this.apiNodesDB) {
      await this.initDB();

    }
    if (!this.apiNodesDB) {
      throw new Error('接口文档数据库初始化失败');
    }
    return this.apiNodesDB;
  }
  private async openApiNodesDB(): Promise<IDBPDatabase> {
    if (this.apiNodesDB) {
      return this.apiNodesDB;
    }
    const database = await getWorkspaceDataDB() as unknown as IDBPDatabase;
    database.addEventListener('versionchange', () => { this.apiNodesDB = null; this.bannerCache.clear(); });
    this.apiNodesDB = database;
    return database;
  }
  // 使项目节点缓存失效
  invalidateProject(projectId: string): void {
    this.bannerCache.delete(projectId);
  }
  // 获取所有节点
  async getAllNodes(includeDeleted = false): Promise<ApiNode[]> {
    try {
      const db = await this.getDB();
      const allDocs = await db.getAll(this.storeName);
      return allDocs.filter((doc) => doc && (includeDeleted || !doc.isDeleted));
    } catch (error) {
      logger.error('获取节点列表失败', { error });
      return [];
    }
  }
  // 获取项目下面所有节点
  async getNodesByProjectId(projectId: string): Promise<ApiNode[]> {
    const cached = this.bannerCache.get(projectId);
    if (cached && Date.now() - cached.timestamp < this.CACHE_TTL) {
      return cached.data;
    }
    try {
      const db = await this.getDB();
      const docs: ApiNode[] = await db.getAllFromIndex(this.storeName, config.cacheConfig.apiNodesCache.projectIdIndex, projectId);
      const filteredDocs = docs.filter((doc) => !doc.isDeleted);
      this.bannerCache.set(projectId, {
        data: filteredDocs,
        timestamp: Date.now(),
      });
      return filteredDocs;
    } catch (error) {
      logger.error('按索引获取节点列表失败', { error });
      return [];
    }
  }
  // 根据节点id获取节点信息
  async getNodeById(nodeId: string, includeDeleted = false): Promise<ApiNode | null> {
    try {
      const db = await this.getDB();
      const doc = await db.get(this.storeName, nodeId);
      if (doc && (includeDeleted || !doc.isDeleted)) {
        return doc;
      }
      return null;
    } catch (error) {
      logger.error('根据ID获取节点失败', { error });
      return null;
    }
  }
  // 添加一个节点
  async addNode(node: ApiNode): Promise<boolean> {
    try {
      const db = await this.getDB();
      await db.put(this.storeName, node, node._id);
      await this.updateProjectNodeNum(node.projectId);
      this.bannerCache.delete(node.projectId);
      return true;
    } catch (error) {
      logger.error('新增节点失败', { error });
      return false;
    }
  }
  // 新增或修改一个节点
  async replaceNode(node: ApiNode): Promise<boolean> {
    try {
      const db = await this.getDB();
      const existingDoc = await db.get(this.storeName, node._id);
      if (!existingDoc) return false;
      await db.put(this.storeName, node, node._id);
      this.bannerCache.delete(node.projectId);
      return true;
    } catch (error) {
      logger.error('更新节点失败', { error });
      return false;
    }
  }
  // 更新节点名称
  async updateNodeName(nodeId: string, name: string): Promise<boolean> {
    try {
      const db = await this.getDB();
      const existingDoc = await db.get(this.storeName, nodeId);
      if (!existingDoc) return false;
      existingDoc.info.name = name;
      await db.put(this.storeName, existingDoc, nodeId);
      this.bannerCache.delete(existingDoc.projectId);
      return true;
    } catch (error) {
      logger.error('更新节点名称失败', { error });
      return false;
    }
  }
  // 根据节点ID更新节点的部分字段
  async updateNodeById(nodeId: string, updates: Partial<ApiNode>): Promise<boolean> {
    try {
      const db = await this.getDB();
      const existingDoc = await db.get(this.storeName, nodeId);
      if (!existingDoc) return false;
      const updatedDoc = {
        ...existingDoc,
        ...updates,
        _id: nodeId,
        updatedAt: new Date().toISOString(),
      };
      await db.put(this.storeName, updatedDoc, nodeId);
      this.bannerCache.delete(existingDoc.projectId);
      return true;
    } catch (error) {
      logger.error('按ID更新节点失败', { error });
      return false;
    }
  }
  // 删除一个节点
  async deleteNode(nodeId: string): Promise<boolean> {
    try {
      const db = await this.getDB();
      const existingDoc = await db.get(this.storeName, nodeId);
      if (!existingDoc) return false;
      const updatedDoc = {
        ...existingDoc,
        isDeleted: true,
        updatedAt: new Date().toISOString(),
      };
      await db.put(this.storeName, updatedDoc, nodeId);
      await this.updateProjectNodeNum(existingDoc.projectId);
      this.bannerCache.delete(existingDoc.projectId);
      return true;
    } catch (error) {
      logger.error('删除节点失败', { error });
      return false;
    }
  }
  // 批量删除节点
  async deleteNodes(nodeIds: string[]): Promise<boolean> {
    if (nodeIds.length === 0) return true;
    const db = await this.getDB();
    const tx = db.transaction(this.storeName, "readwrite");
    const store = tx.objectStore(this.storeName);
    try {
      let projectId: string | null = null;
      const updatedTimestamp = new Date().toISOString();
      const deletedSet = new Set(nodeIds);
      for (const nodeId of nodeIds) {
        const existingDoc = await store.get(nodeId);
        if (existingDoc) {
          if (getNodeMockFolderRole(existingDoc) === 'root') {
            continue;
          }
          projectId = existingDoc.projectId;
          await store.put({
            ...existingDoc,
            isDeleted: true,
            updatedAt: updatedTimestamp,
          }, nodeId);
        }
      }
      await tx.done;
      if (projectId) {
        this.bannerCache.delete(projectId);
        await this.cleanupEmptyLocalMockFolders(projectId, deletedSet);
        await this.updateProjectNodeNum(projectId);
        this.bannerCache.delete(projectId);
      }
      return true;
    } catch (error) {
      logger.error('批量删除节点失败', { error });
      return false;
    }
  }
  // 删除整个项目的节点
  async deleteNodesByProjectId(projectId: string): Promise<boolean> {
    const projectNodes = await this.getNodesByProjectId(projectId);
    if (projectNodes.length === 0) return true;
    return await this.deleteNodes(projectNodes.map((node) => node._id));
  }
  // 获取已删除节点列表
  async getDeletedNodesList(projectId: string) {
    try {
      const db = await this.getDB();
      const allDocs = await db.getAllFromIndex(this.storeName, config.cacheConfig.apiNodesCache.projectIdIndex, projectId);
      return allDocs
        .filter((doc) => doc.isDeleted).sort((a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
        );
    } catch (error) {
      logger.error('获取已删除节点列表失败', { error });
      return [];
    }
  }
  // 恢复已删除的文档
  async restoreNode(nodeId: string): Promise<string[]> {
    try {
      const db = await this.getDB();
      const tx = db.transaction(this.storeName, "readwrite");
      const store = tx.objectStore(this.storeName);

      const existingDoc = await store.get(nodeId);
      if (!existingDoc) return [];

      const updatedTimestamp = new Date().toISOString();
      const restoredIds: string[] = [];
      const restoredSet = new Set<string>();
      const addRestoredId = (id: string) => {
        if (!restoredSet.has(id)) {
          restoredSet.add(id);
          restoredIds.push(id);
        }
      };

      const restoreDocIfNeeded = async (doc: ApiNode, overridePid?: string) => {
        if (!doc.isDeleted && overridePid === undefined) return;
        await store.put({
          ...doc,
          ...(overridePid !== undefined ? { pid: overridePid } : {}),
          isDeleted: false,
          updatedAt: updatedTimestamp,
        }, doc._id);
        addRestoredId(doc._id);
      };

      // 加载项目全量节点，处理 Mock 恢复的去重与兜底挂载
      let projectDocs: ApiNode[];
      try {
        const index = store.index(config.cacheConfig.apiNodesCache.projectIdIndex);
        projectDocs = await index.getAll(existingDoc.projectId);
      } catch (error) {
        logger.error('按索引读取节点失败，使用全量数据', { error });
        const allDocs = await store.getAll();
        projectDocs = allDocs.filter((doc) => doc.projectId === existingDoc.projectId);
      }
      const allById = new Map<string, ApiNode>(projectDocs.map(d => [d._id, d]));

      const isMockNode = existingDoc.info?.type !== 'folder' && isMockDocType(existingDoc.info?.type);
      const isTargetLocalMock = getNodeMockFolderRole(existingDoc) === 'local';

      // 检查祖先链
      const ancestors: ApiNode[] = [];
      const seenAnc = new Set<string>([existingDoc._id]);
      let walkPid = existingDoc.pid || '';
      while (walkPid && !seenAnc.has(walkPid)) {
        seenAnc.add(walkPid);
        const anc = allById.get(walkPid);
        if (!anc) break;
        ancestors.push(anc);
        walkPid = anc.pid || '';
      }

      const localMockAncIdx = ancestors.findIndex(a => getNodeMockFolderRole(a) === 'local');
      const activeLocalMockByParent = new Map<string, ApiNode>();
      let activeRootMock: ApiNode | undefined;
      for (const d of projectDocs) {
        if (d.isDeleted) continue;
        const role = getNodeMockFolderRole(d);
        if (role === 'root' && !d.pid) {
          activeRootMock = d;
        } else if (role === 'local' && d.pid) {
          activeLocalMockByParent.set(d.pid, d);
        }
      }

      const childrenByPid = new Map<string, ApiNode[]>();
      for (const doc of projectDocs) {
        const pid = doc.pid || '';
        const arr = childrenByPid.get(pid);
        if (arr) {
          arr.push(doc);
        } else {
          childrenByPid.set(pid, [doc]);
        }
      }

      const restoreSubtree = async (folderId: string) => {
        const stack: string[] = [folderId];
        const visited = new Set<string>();
        while (stack.length > 0) {
          const currentId = stack.pop();
          if (!currentId || visited.has(currentId)) continue;
          visited.add(currentId);
          for (const child of childrenByPid.get(currentId) || []) {
            stack.push(child._id);
            await restoreDocIfNeeded(child);
          }
        }
      };

      let handledCustomRestore = false;

      if (isMockNode && (!existingDoc.pid || ancestors.length === 0)) {
        // 历史根目录删除的 Mock 恢复到公共根 Mock
        let rootMockId = activeRootMock?._id || '';
        if (!rootMockId) {
          const newRoot = createOfflineFolderNode({
            id: nanoid(),
            projectId: existingDoc.projectId,
            pid: '',
            name: MOCK_FOLDER_NAME,
            sort: MOCK_ROOT_SORT,
            folderRole: 'root',
          });
          await store.put(newRoot, newRoot._id);
          rootMockId = newRoot._id;
        }
        await restoreDocIfNeeded(existingDoc, rootMockId);
        handledCustomRestore = true;
      } else if (isTargetLocalMock && existingDoc.pid) {
        const siblingLocalMock = activeLocalMockByParent.get(existingDoc.pid);
        if (siblingLocalMock && siblingLocalMock._id !== existingDoc._id) {
          await restoreSubtree(existingDoc._id);
          for (const child of childrenByPid.get(existingDoc._id) || []) {
            await store.put({
              ...child,
              pid: siblingLocalMock._id,
              isDeleted: false,
              updatedAt: updatedTimestamp,
            }, child._id);
            addRestoredId(child._id);
          }
          addRestoredId(existingDoc._id);
          handledCustomRestore = true;
        }
      } else if (localMockAncIdx !== -1 && ancestors[localMockAncIdx].isDeleted) {
        const oldLocalMock = ancestors[localMockAncIdx];
        const siblingLocalMock = oldLocalMock.pid ? activeLocalMockByParent.get(oldLocalMock.pid) : undefined;
        if (siblingLocalMock && siblingLocalMock._id !== oldLocalMock._id) {
          const directChildUnderOldLocal = localMockAncIdx === 0 ? existingDoc : ancestors[localMockAncIdx - 1];
          await restoreDocIfNeeded(existingDoc, directChildUnderOldLocal._id === existingDoc._id ? siblingLocalMock._id : undefined);
          for (let i = 0; i < localMockAncIdx; i++) {
            const sub = ancestors[i];
            const nextPid = sub._id === directChildUnderOldLocal._id ? siblingLocalMock._id : undefined;
            await restoreDocIfNeeded(sub, nextPid);
          }
          if (existingDoc.info?.type === 'folder') {
            await restoreSubtree(existingDoc._id);
          }
          handledCustomRestore = true;
        }
      }

      if (!handledCustomRestore) {
        await restoreDocIfNeeded(existingDoc);
        let currentPid = existingDoc.pid;
        while (currentPid) {
          const parentDoc = await store.get(currentPid);
          if (!parentDoc) break;
          await restoreDocIfNeeded(parentDoc);
          currentPid = parentDoc.pid;
        }
        if (existingDoc.info?.type === 'folder') {
          await restoreSubtree(existingDoc._id);
        }
      }

      await tx.done;
      await this.updateProjectNodeNum(existingDoc.projectId);
      this.bannerCache.delete(existingDoc.projectId);
      return restoredIds;
    } catch (error) {
      logger.error('恢复节点失败', { error });
      return [];
    }
  }
  // 按目标目录和导入方式更新项目文档
  async importNodes(nodes: ApiNode[], projectId: string, options: { cover: boolean; targetFolderId: string }): Promise<boolean> {
    const { cover, targetFolderId } = options;
    const processedDocs = this.prepareDocsWithNewIds(nodes, projectId, targetFolderId);
    const db = await this.getDB();
    const tx = db.transaction(this.storeName, "readwrite");
    const store = tx.objectStore(this.storeName);
    try {
      if (targetFolderId) {
        const folder: ApiNode | undefined = await store.get(targetFolderId);
        if (!folder || folder.projectId !== projectId || folder.info.type !== 'folder' || folder.isDeleted) {
          await tx.done;
          return false;
        }
      }
      let replacedDocs: ApiNode[] = [];
      if (cover) {
        const index = store.index(config.cacheConfig.apiNodesCache.projectIdIndex);
        const existingDocs: ApiNode[] = await index.getAll(projectId);
        if (targetFolderId) {
          const childrenByPid = new Map<string, ApiNode[]>();
          for (const doc of existingDocs) {
            const children = childrenByPid.get(doc.pid) ?? [];
            children.push(doc);
            childrenByPid.set(doc.pid, children);
          }
          const subtreeIds = new Set([targetFolderId]);
          for (const parentId of subtreeIds) {
            for (const child of childrenByPid.get(parentId) ?? []) {
              if (subtreeIds.has(child._id)) continue;
              subtreeIds.add(child._id);
              if (!child.isDeleted) replacedDocs.push(child);
            }
          }
        } else {
          replacedDocs = existingDocs.filter(doc => !doc.isDeleted);
        }
      }
      const updatedAt = new Date().toISOString();
      await Promise.all([
        ...replacedDocs.map(doc => store.put({ ...doc, isDeleted: true, updatedAt }, doc._id)),
        ...processedDocs.map(doc => store.put(doc, doc._id)),
        tx.done,
      ]);
    } catch (error) {
      try {
        tx.abort();
      } catch {
        // 事务已经自动中止
      }
      await tx.done.catch(() => {});
      throw error;
    }
    await this.refreshProjectNodeNum(projectId);
    this.migratedProjects.delete(projectId);
    await this.migrateScatteredMockNodes(projectId);
    return true;
  }
  // 确保最外层置顶公共 Mock 根目录存在
  async ensureRootMockFolder(projectId: string): Promise<FolderNode> {
    const projectNodes = await this.getNodesByProjectId(projectId);
    const existing = projectNodes.find(
      node => node.info.type === 'folder' && !node.pid && getNodeMockFolderRole(node) === 'root'
    );
    if (existing) {
      return existing as FolderNode;
    }
    const created = createOfflineFolderNode({
      id: nanoid(),
      projectId,
      pid: '',
      name: MOCK_FOLDER_NAME,
      sort: MOCK_ROOT_SORT,
      folderRole: 'root',
    });
    await this.addNode(created);
    return created;
  }
  // 确保指定业务文件夹下的局部 Mock 子目录存在
  async ensureLocalMockFolder(projectId: string, parentFolderId: string): Promise<FolderNode> {
    const projectNodes = await this.getNodesByProjectId(projectId);
    const existing = projectNodes.find(
      node =>
        node.info.type === 'folder' &&
        node.pid === parentFolderId &&
        getNodeMockFolderRole(node) === 'local'
    );
    if (existing) {
      return existing as FolderNode;
    }
    const created = createOfflineFolderNode({
      id: nanoid(),
      projectId,
      pid: parentFolderId,
      name: MOCK_FOLDER_NAME,
      sort: MOCK_LOCAL_SORT,
      folderRole: 'local',
    });
    await this.addNode(created);
    return created;
  }
  // 在指定基准目录下按名称数组逐级复用或新建普通子目录
  async ensureSubfolderPath(projectId: string, baseFolderId: string, pathSegments: string[]): Promise<string> {
    let currentPid = baseFolderId;
    for (const rawSeg of pathSegments) {
      const segName = (rawSeg || '').trim().slice(0, 100);
      if (!segName) continue;
      const projectNodes = await this.getNodesByProjectId(projectId);
      const existing = projectNodes.find(
        node =>
          node.info.type === 'folder' &&
          node.pid === currentPid &&
          node.info.name === segName &&
          !isMockContainerRole(getNodeMockFolderRole(node))
      );
      if (existing) {
        currentPid = existing._id;
        continue;
      }
      const created = createOfflineFolderNode({
        id: nanoid(),
        projectId,
        pid: currentPid,
        name: segName,
        sort: Date.now(),
      });
      await this.addNode(created);
      currentPid = created._id;
    }
    return currentPid;
  }
  // 解析离线端新建 Mock 时的实际落点 pid
  async resolveTargetPidForNewMock(projectId: string, requestedPid?: string): Promise<string> {
    if (!requestedPid) {
      const rootMock = await this.ensureRootMockFolder(projectId);
      return rootMock._id;
    }
    const projectNodes = await this.getNodesByProjectId(projectId);
    const nodeMap = new Map(projectNodes.map(n => [n._id, n]));
    const parentNode = nodeMap.get(requestedPid);
    if (!parentNode || parentNode.info.type !== 'folder') {
      const rootMock = await this.ensureRootMockFolder(projectId);
      return rootMock._id;
    }
    const scope = getFolderMockScopeOffline(requestedPid, nodeMap);
    if (scope.inMockScope) {
      return requestedPid;
    }
    const localMock = await this.ensureLocalMockFolder(projectId, requestedPid);
    return localMock._id;
  }
  // 离线端从 HTTP 或 WebSocket 接口一键创建预填 Mock 并自动收纳至对应 Mock 目录
  async createMockFromDoc(projectId: string, sourceDocId: string): Promise<HttpMockNode | WebSocketMockNode | null> {
    const projectNodes = await this.getNodesByProjectId(projectId);
    const nodeMap = new Map(projectNodes.map(n => [n._id, n]));
    const sourceNode = nodeMap.get(sourceDocId);
    if (!sourceNode || (sourceNode.info.type !== 'http' && sourceNode.info.type !== 'websocket')) {
      return null;
    }

    let targetPid: string;
    let sourceFolderPath: string[] = [];
    if (sourceNode.pid && nodeMap.get(sourceNode.pid)?.info.type === 'folder') {
      sourceFolderPath = getBusinessFolderPathOffline(sourceNode.pid, nodeMap);
      const localMock = await this.ensureLocalMockFolder(projectId, sourceNode.pid);
      targetPid = localMock._id;
    } else {
      const rootMock = await this.ensureRootMockFolder(projectId);
      targetPid = rootMock._id;
    }

    const now = new Date().toISOString();
    if (sourceNode.info.type === 'websocket') {
      const wsDoc = sourceNode as WebSocketNode;
      const normalizedPath = normalizeOfflineMockPath(wsDoc.item?.url?.path || '', '/ws');
      const baseName = `${wsDoc.info.name || normalizedPath} [Mock]`;
      const existingNames = new Set(
        projectNodes.filter(n => n.info.type === 'websocketMock').map(n => n.info.name)
      );
      let finalName = baseName;
      let suffix = 2;
      while (existingNames.has(finalName)) {
        finalName = `${baseName} (${suffix})`;
        suffix += 1;
      }

      const wsMock = generateEmptyWebSocketMockNode(nanoid());
      wsMock.projectId = projectId;
      wsMock.pid = targetPid;
      wsMock.sort = Date.now();
      wsMock.info.name = finalName.slice(0, 100);
      wsMock.info.description = `基于 WebSocket 接口 ${normalizedPath} 快速创建的 Mock 规则`;
      wsMock.requestCondition.path = normalizedPath;
      wsMock.response.content = extractInitialContentForWsMock(wsDoc);
      wsMock.mockMeta = {
        folderRole: '',
        sourceDocId: wsDoc._id,
        sourceOperationKey: '',
        sourceFolderPath,
      };
      wsMock.createdAt = now;
      wsMock.updatedAt = now;
      wsMock.isDeleted = false;
      await this.addNode(wsMock);
      return wsMock;
    }

    const httpDoc = sourceNode as HttpNode;
    const method = httpDoc.item?.method || 'POST';
    const normalizedPath = normalizeOfflineMockPath(httpDoc.item?.url?.path || '', '/mock/v1');
    const baseName = `${httpDoc.info.name || normalizedPath} [Mock]`;
    const existingNames = new Set(
      projectNodes.filter(n => n.info.type === 'httpMock').map(n => n.info.name)
    );
    let finalName = baseName;
    let suffix = 2;
    while (existingNames.has(finalName)) {
      finalName = `${baseName} (${suffix})`;
      suffix += 1;
    }

    const initialResp = extractInitialResponseForHttpMock(httpDoc);
    const httpMock = generateEmptyHttpMockNode(nanoid());
    httpMock.projectId = projectId;
    httpMock.pid = targetPid;
    httpMock.sort = Date.now();
    httpMock.info.name = finalName.slice(0, 100);
    httpMock.info.description = `基于接口 ${method} ${normalizedPath} 快速创建的 Mock 挡板规则`;
    httpMock.requestCondition.method = [method];
    httpMock.requestCondition.url = normalizedPath;
    if (httpMock.response[0]) {
      httpMock.response[0].statusCode = initialResp.statusCode;
      httpMock.response[0].jsonConfig.mode = 'fixed';
      httpMock.response[0].jsonConfig.fixedData = initialResp.fixedData;
    }
    httpMock.mockMeta = {
      folderRole: '',
      sourceDocId: httpDoc._id,
      sourceOperationKey: httpDoc.syncMeta?.operationKey || '',
      sourceFolderPath,
    };
    httpMock.createdAt = now;
    httpMock.updatedAt = now;
    httpMock.isDeleted = false;
    await this.addNode(httpMock);
    return httpMock;
  }
  // 清理已无任何子节点的局部 Mock 容器目录（绝不清理公共根 Mock）
  async cleanupEmptyLocalMockFolders(projectId: string, skipIds?: Set<string>): Promise<string[]> {
    const projectNodes = await this.getNodesByProjectId(projectId);
    const childrenCountByPid = new Map<string, number>();
    for (const node of projectNodes) {
      if (node.pid) {
        childrenCountByPid.set(node.pid, (childrenCountByPid.get(node.pid) || 0) + 1);
      }
    }
    const emptyLocalMocks = projectNodes.filter(
      node =>
        getNodeMockFolderRole(node) === 'local' &&
        (!skipIds || !skipIds.has(node._id)) &&
        (childrenCountByPid.get(node._id) || 0) === 0
    );
    if (emptyLocalMocks.length === 0) return [];
    const db = await this.getDB();
    const tx = db.transaction(this.storeName, 'readwrite');
    const store = tx.objectStore(this.storeName);
    const now = new Date().toISOString();
    const cleanedIds: string[] = [];
    for (const folder of emptyLocalMocks) {
      await store.put({ ...folder, isDeleted: true, updatedAt: now }, folder._id);
      cleanedIds.push(folder._id);
    }
    await tx.done;
    this.bannerCache.delete(projectId);
    return cleanedIds;
  }
  // 离线端幂等迁移存量散落 Mock 节点：统一归入最外层公共 Mock 目录（保留原业务文件夹层级）
  async migrateScatteredMockNodes(projectId: string): Promise<number> {
    if (this.migratedProjects.has(projectId)) {
      return 0;
    }
    let projectNodes = await this.getNodesByProjectId(projectId);
    const activeMockNodes = projectNodes.filter(
      node => node.info.type !== 'folder' && isMockDocType(node.info.type)
    );
    if (activeMockNodes.length === 0) {
      this.migratedProjects.add(projectId);
      return 0;
    }
    let nodeMap = new Map(projectNodes.map(n => [n._id, n]));
    let scatteredMocks = activeMockNodes.filter(
      node => !getFolderMockScopeOffline(node.pid, nodeMap).inMockScope
    );
    if (scatteredMocks.length === 0) {
      this.migratedProjects.add(projectId);
      return 0;
    }

    let rootMock = projectNodes.find(
      node => node.info.type === 'folder' && !node.pid && getNodeMockFolderRole(node) === 'root'
    ) as FolderNode | undefined;

    if (!rootMock) {
      const childrenByPid = new Map<string, ApiNode[]>();
      for (const n of projectNodes) {
        const arr = childrenByPid.get(n.pid || '') || [];
        arr.push(n);
        childrenByPid.set(n.pid || '', arr);
      }
      const candidateRoot = projectNodes.find(
        node =>
          node.info.type === 'folder' &&
          !node.pid &&
          !getNodeMockFolderRole(node) &&
          (node.info.name || '').trim().toLowerCase() === 'mock'
      ) as FolderNode | undefined;

      if (candidateRoot) {
        let hasNonMockFile = false;
        let hasAnyMock = false;
        const queue = [candidateRoot._id];
        const visited = new Set(queue);
        while (queue.length > 0) {
          const cur = queue.shift()!;
          for (const ch of childrenByPid.get(cur) || []) {
            if (ch.info.type !== 'folder') {
              if (isMockDocType(ch.info.type)) {
                hasAnyMock = true;
              } else {
                hasNonMockFile = true;
                break;
              }
            } else if (!visited.has(ch._id)) {
              visited.add(ch._id);
              queue.push(ch._id);
            }
          }
          if (hasNonMockFile) break;
        }

        if (hasAnyMock && !hasNonMockFile) {
          const upgraded: FolderNode = {
            ...candidateRoot,
            sort: MOCK_ROOT_SORT,
            info: {
              ...candidateRoot.info,
              name: MOCK_FOLDER_NAME,
            },
            mockMeta: {
              folderRole: 'root',
              sourceDocId: '',
              sourceOperationKey: '',
              sourceFolderPath: [],
            },
            updatedAt: new Date().toISOString(),
          };
          await this.replaceNode(upgraded);
          projectNodes = await this.getNodesByProjectId(projectId);
          nodeMap = new Map(projectNodes.map(n => [n._id, n]));
          rootMock = upgraded;
          scatteredMocks = activeMockNodes.filter(
            node => !getFolderMockScopeOffline(node.pid, nodeMap).inMockScope
          );
        }
      }
    }

    if (scatteredMocks.length === 0) {
      this.migratedProjects.add(projectId);
      return 0;
    }

    const ensuredRoot = rootMock || (await this.ensureRootMockFolder(projectId));
    let migratedCount = 0;

    for (const mockDoc of scatteredMocks) {
      const rawPath = mockDoc.pid ? getBusinessFolderPathOffline(mockDoc.pid, nodeMap) : [];
      const normalizedPath =
        rawPath.length > 0 && rawPath[0].trim().toLowerCase() === 'mock'
          ? rawPath.slice(1)
          : rawPath;
      const targetPid =
        normalizedPath.length > 0
          ? await this.ensureSubfolderPath(projectId, ensuredRoot._id, normalizedPath)
          : ensuredRoot._id;
      await this.replaceNode({
        ...mockDoc,
        pid: targetPid,
        updatedAt: new Date().toISOString(),
      });
      migratedCount += 1;
    }

    this.migratedProjects.add(projectId);
    return migratedCount;
  }
  // 更新项目内节点数量(不包含文件夹)
  private async updateProjectNodeNum(projectId: string): Promise<number | null> {
    try {
      const db = await this.getDB();
      const projectDocs = await db.getAllFromIndex(this.storeName, config.cacheConfig.apiNodesCache.projectIdIndex, projectId);
      const docNum = projectDocs.filter(
        (doc) =>
          !doc.isDeleted &&
          doc.info.type !== "folder"
      ).length;
      await projectCache.updateProjectNodeNum(projectId, docNum);
      return docNum;
    } catch (error) {
      logger.error('更新项目文档数量失败', { error });
      return null;
    }
  }
  // 重新计算并同步项目接口数量
  async refreshProjectNodeNum(projectId: string): Promise<number | null> {
    const docNum = await this.updateProjectNodeNum(projectId);
    this.bannerCache.delete(projectId);
    return docNum;
  }
  // 以树形方式获取文件夹（filterType === 'folder' 时排除 Mock 容器及其子目录）
  async getApiNodesAsTree(projectId: string, filterType?: ApidocType) {
    await this.migrateScatteredMockNodes(projectId);
    const projectNodes = await this.getNodesByProjectId(projectId);
    if (!filterType) {
      return convertNodesToBannerNodes(projectNodes);
    }
    const nodeMap = new Map(projectNodes.map(n => [n._id, n]));
    const folderNodes = projectNodes.filter(node => {
      if (node.info.type !== 'folder') return false;
      return !getFolderMockScopeOffline(node._id, nodeMap).inMockScope;
    });
    return convertNodesToBannerNodes(folderNodes);
  }
  // getDocTree是getApiNodesAsTree的别名，用于兼容性
  async getDocTree(projectId: string) {
    return this.getApiNodesAsTree(projectId, 'folder');
  }
  // 创建ID映射并更新文档关系
  private prepareDocsWithNewIds(docs: ApiNode[], projectId: string, targetFolderId: string): ApiNode[] {
    const entries = docs.map(doc => ({ doc, id: nanoid() }));
    const idMapping = new Map(entries.filter(({ doc }) => doc._id).map(({ doc, id }) => [doc._id, id]));
    return entries.map(({ doc, id }) => ({
      ...doc,
      _id: id,
      projectId,
      pid: idMapping.get(doc.pid) ?? targetFolderId,
    }));
  }
}
// 导出单例
export const apiNodesCache = new ApiNodesCache();

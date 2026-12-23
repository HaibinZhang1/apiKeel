import { ReturnModelType } from '@typegoose/typegoose';
import { Types } from 'mongoose';
import { Doc, MockFolderRole } from '../../entity/doc/doc.js';

export const MOCK_FOLDER_NAME = 'Mock';
export const MOCK_ROOT_SORT = -1000000000000;
export const MOCK_LOCAL_SORT = -1000000000;

export interface LightDocNode {
  _id: Types.ObjectId | string;
  pid: string;
  projectId: string;
  isFolder: boolean;
  isEnabled: boolean;
  sort?: number;
  info?: {
    name?: string;
    type?: string;
  };
  syncMeta?: {
    managed?: boolean;
    folderRole?: '' | 'tag' | 'archive';
    tagName?: string;
    operationKey?: string;
    archived?: boolean;
  };
  mockMeta?: {
    folderRole?: MockFolderRole;
    sourceDocId?: string;
    sourceOperationKey?: string;
    sourceFolderPath?: string[];
  };
}

export interface FolderMockScope {
  inMockScope: boolean;
  role: MockFolderRole;
  containerFolder: LightDocNode | null;
  /**
   * 从所属 Mock 容器目录到目标目录之间的自定义子目录名链（不含容器本身）
   */
  relativeSubfolderNames: string[];
}

export const isMockDocType = (type?: string): boolean => {
  return type === 'httpMock' || type === 'websocketMock';
};

export const isMockContainerRole = (role?: string): role is 'root' | 'local' => {
  return role === 'root' || role === 'local';
};

export const loadActiveProjectDocMap = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string
): Promise<Map<string, LightDocNode>> => {
  const docs = await docModel
    .find(
      { projectId, isEnabled: true },
      {
        _id: 1,
        pid: 1,
        projectId: 1,
        isFolder: 1,
        isEnabled: 1,
        sort: 1,
        'info.name': 1,
        'info.type': 1,
        'syncMeta.managed': 1,
        'syncMeta.folderRole': 1,
        'syncMeta.tagName': 1,
        'syncMeta.operationKey': 1,
        'syncMeta.archived': 1,
        mockMeta: 1,
      }
    )
    .lean();

  const map = new Map<string, LightDocNode>();
  for (const doc of docs) {
    map.set(String(doc._id), doc as unknown as LightDocNode);
  }
  return map;
};

/**
 * 向上回溯目录链，判断给定目录是否处于 Mock 容器作用域内（公共根 Mock 或局部 Mock 及其子目录树）
 */
export const getFolderMockScope = (
  folderId: string | undefined | null,
  docMap: Map<string, LightDocNode>
): FolderMockScope => {
  if (!folderId) {
    return {
      inMockScope: false,
      role: '',
      containerFolder: null,
      relativeSubfolderNames: [],
    };
  }
  const visited = new Set<string>();
  const traversedNames: string[] = [];
  let curId = String(folderId);

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const node = docMap.get(curId);
    if (!node) break;
    const role = node.mockMeta?.folderRole || '';
    if (isMockContainerRole(role)) {
      return {
        inMockScope: true,
        role,
        containerFolder: node,
        relativeSubfolderNames: traversedNames.reverse(),
      };
    }
    if (node.isFolder && node.info?.name) {
      traversedNames.push(node.info.name);
    }
    curId = node.pid || '';
  }

  return {
    inMockScope: false,
    role: '',
    containerFolder: null,
    relativeSubfolderNames: [],
  };
};

/**
 * 获取业务文件夹从根到自身的完整目录名链（忽略 Mock 容器目录）
 */
export const getBusinessFolderPath = (
  folderId: string | undefined | null,
  docMap: Map<string, LightDocNode>
): string[] => {
  if (!folderId) return [];
  const visited = new Set<string>();
  const names: string[] = [];
  let curId = String(folderId);

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const node = docMap.get(curId);
    if (!node) break;
    if (node.isFolder && !isMockContainerRole(node.mockMeta?.folderRole)) {
      const name = (node.info?.name || '').trim();
      if (name) {
        names.push(name);
      }
    }
    curId = node.pid || '';
  }
  return names.reverse();
};

/**
 * 判断 targetId 是否为 ancestorId 本身或其子孙节点
 */
export const isDescendantOrSelf = (
  targetId: string,
  ancestorId: string,
  docMap: Map<string, LightDocNode>
): boolean => {
  if (!targetId || !ancestorId) return false;
  if (targetId === ancestorId) return true;
  const visited = new Set<string>();
  let curId = targetId;
  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const node = docMap.get(curId);
    if (!node) break;
    if (node.pid === ancestorId) return true;
    curId = node.pid || '';
  }
  return false;
};

/**
 * 确保最外层置顶公共 Mock 根目录存在
 */
export const ensureRootMockFolder = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  operator = 'system'
): Promise<LightDocNode> => {
  const existing = await docModel
    .findOne({
      projectId,
      isEnabled: true,
      isFolder: true,
      pid: '',
      'mockMeta.folderRole': 'root',
    })
    .lean();

  if (existing) {
    return existing as unknown as LightDocNode;
  }

  const created = await docModel.create({
    pid: '',
    projectId,
    isFolder: true,
    sort: MOCK_ROOT_SORT,
    info: {
      name: MOCK_FOLDER_NAME,
      version: '1.0',
      type: 'folder',
      creator: operator || 'system',
      maintainer: operator || 'system',
      description: '',
    },
    mockMeta: {
      folderRole: 'root',
      sourceDocId: '',
      sourceOperationKey: '',
      sourceFolderPath: [],
    },
    isEnabled: true,
  });

  return created.toObject() as unknown as LightDocNode;
};

/**
 * 确保业务文件夹下的局部 Mock 子目录存在
 */
export const ensureLocalMockFolder = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  parentFolderId: string,
  operator = 'system'
): Promise<LightDocNode> => {
  const existing = await docModel
    .findOne({
      projectId,
      isEnabled: true,
      isFolder: true,
      pid: parentFolderId,
      'mockMeta.folderRole': 'local',
    })
    .lean();

  if (existing) {
    return existing as unknown as LightDocNode;
  }

  const created = await docModel.create({
    pid: parentFolderId,
    projectId,
    isFolder: true,
    sort: MOCK_LOCAL_SORT,
    info: {
      name: MOCK_FOLDER_NAME,
      version: '1.0',
      type: 'folder',
      creator: operator || 'system',
      maintainer: operator || 'system',
      description: '',
    },
    mockMeta: {
      folderRole: 'local',
      sourceDocId: '',
      sourceOperationKey: '',
      sourceFolderPath: [],
    },
    isEnabled: true,
  });

  return created.toObject() as unknown as LightDocNode;
};

/**
 * 在指定基准目录下按名称数组逐级复用或新建普通子目录，返回末端目录 ID
 */
export const ensureSubfolderPath = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  baseFolderId: string,
  pathSegments: string[],
  operator = 'system'
): Promise<string> => {
  let currentPid = baseFolderId;
  for (const rawSegment of pathSegments) {
    const segName = (rawSegment || '').trim().slice(0, 100);
    if (!segName) continue;

    const existing = await docModel
      .findOne({
        projectId,
        isEnabled: true,
        isFolder: true,
        pid: currentPid,
        'info.name': segName,
        'mockMeta.folderRole': { $nin: ['root', 'local'] },
      })
      .lean();

    if (existing) {
      currentPid = String(existing._id);
      continue;
    }

    const created = await docModel.create({
      pid: currentPid,
      projectId,
      isFolder: true,
      sort: Date.now(),
      info: {
        name: segName,
        version: '1.0',
        type: 'folder',
        creator: operator || 'system',
        maintainer: operator || 'system',
        description: '',
      },
      isEnabled: true,
    });
    currentPid = String(created._id);
  }
  return currentPid;
};

/**
 * 解析单独新建 Mock 时的实际落点 pid
 */
export const resolveTargetPidForNewMock = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  requestedPid: string | undefined,
  operator = 'system',
  existingDocMap?: Map<string, LightDocNode>
): Promise<string> => {
  if (!requestedPid) {
    const rootMock = await ensureRootMockFolder(docModel, projectId, operator);
    return String(rootMock._id);
  }

  const docMap = existingDocMap || (await loadActiveProjectDocMap(docModel, projectId));
  const parentDoc = docMap.get(requestedPid);
  if (!parentDoc || !parentDoc.isFolder) {
    const rootMock = await ensureRootMockFolder(docModel, projectId, operator);
    return String(rootMock._id);
  }

  const scope = getFolderMockScope(requestedPid, docMap);
  if (scope.inMockScope) {
    return requestedPid;
  }

  if (parentDoc.syncMeta?.folderRole === 'archive') {
    const rootMock = await ensureRootMockFolder(docModel, projectId, operator);
    return String(rootMock._id);
  }

  const localMock = await ensureLocalMockFolder(docModel, projectId, requestedPid, operator);
  return String(localMock._id);
};

/**
 * 解析从具体接口（HTTP / WebSocket）直接创建 Mock 时的目标目录与来源文件夹路径快照
 */
export const resolveTargetPidForMockFromDoc = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  sourceDoc: {
    pid?: string;
    syncMeta?: { archived?: boolean; tagName?: string };
  },
  operator = 'system'
): Promise<{ targetPid: string; sourceFolderPath: string[] }> => {
  const docMap = await loadActiveProjectDocMap(docModel, projectId);
  const parentPid = sourceDoc.pid || '';
  const parentFolder = parentPid ? docMap.get(parentPid) : undefined;

  const isArchivedSource =
    Boolean(sourceDoc.syncMeta?.archived) ||
    parentFolder?.syncMeta?.folderRole === 'archive';

  if (isArchivedSource) {
    const rootMock = await ensureRootMockFolder(docModel, projectId, operator);
    const origTag = (sourceDoc.syncMeta?.tagName || '').trim();
    const sourceFolderPath = origTag ? [origTag] : [];
    const targetPid =
      sourceFolderPath.length > 0
        ? await ensureSubfolderPath(docModel, projectId, String(rootMock._id), sourceFolderPath, operator)
        : String(rootMock._id);
    return { targetPid, sourceFolderPath };
  }

  if (!parentPid || !parentFolder || !parentFolder.isFolder) {
    const rootMock = await ensureRootMockFolder(docModel, projectId, operator);
    return { targetPid: String(rootMock._id), sourceFolderPath: [] };
  }

  const sourceFolderPath = getBusinessFolderPath(parentPid, docMap);
  const localMock = await ensureLocalMockFolder(docModel, projectId, parentPid, operator);
  return {
    targetPid: String(localMock._id),
    sourceFolderPath,
  };
};

/**
 * 清理指定（或项目内全部）已无任何有效子节点的局部 Mock 容器目录（永不自动删除公共根 Mock）
 */
export const cleanupEmptyLocalMockFolders = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  candidateLocalMockIds?: string[]
): Promise<string[]> => {
  const filter: Record<string, unknown> = {
    projectId,
    isEnabled: true,
    isFolder: true,
    'mockMeta.folderRole': 'local',
  };
  if (Array.isArray(candidateLocalMockIds)) {
    const validIds = candidateLocalMockIds.filter(id => Types.ObjectId.isValid(id));
    if (validIds.length === 0) return [];
    filter._id = { $in: validIds };
  }

  const localMockFolders = await docModel.find(filter, { _id: 1 }).lean();
  const cleanedIds: string[] = [];

  for (const folder of localMockFolders) {
    const fid = String(folder._id);
    const hasChild = await docModel.exists({
      projectId,
      pid: fid,
      isEnabled: true,
    });
    if (!hasChild) {
      await docModel.updateOne(
        { _id: folder._id, projectId },
        { $set: { isEnabled: false } }
      );
      cleanedIds.push(fid);
    }
  }
  return cleanedIds;
};

/**
 * 自底向上清理迁移后变空的自定义子目录（直至 stopContainerId 停止，不包含 stopContainerId 本身）
 */
export const pruneEmptySubfoldersUpToContainer = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  startFolderIds: Iterable<string>,
  stopContainerId: string
): Promise<void> => {
  const visited = new Set<string>();
  for (const startId of startFolderIds) {
    let curId = startId;
    while (curId && curId !== stopContainerId && !visited.has(curId)) {
      visited.add(curId);
      if (!Types.ObjectId.isValid(curId)) break;
      const folder = await docModel
        .findOne(
          { _id: curId, projectId, isEnabled: true, isFolder: true },
          { _id: 1, pid: 1, 'mockMeta.folderRole': 1 }
        )
        .lean();
      if (!folder || isMockContainerRole(folder.mockMeta?.folderRole)) {
        break;
      }
      const hasChild = await docModel.exists({
        projectId,
        pid: curId,
        isEnabled: true,
      });
      if (hasChild) {
        break;
      }
      await docModel.updateOne(
        { _id: folder._id, projectId },
        { $set: { isEnabled: false } }
      );
      curId = folder.pid || '';
    }
  }
};

/**
 * 将 sourceFolderId 下的所有子节点（Mock 节点及子文件夹树）递归合并迁移到 targetFolderId 下，
 * 若目标目录下已有同名普通子目录则合并子项并软删重复源子目录
 */
export const mergeFolderSubtree = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string,
  sourceFolderId: string,
  targetFolderId: string
): Promise<void> => {
  if (!sourceFolderId || !targetFolderId || sourceFolderId === targetFolderId) {
    return;
  }
  const children = await docModel
    .find({
      projectId,
      pid: sourceFolderId,
      isEnabled: true,
    })
    .lean();

  for (const child of children) {
    if (!child.isFolder) {
      await docModel.updateOne(
        { _id: child._id, projectId },
        { $set: { pid: targetFolderId } }
      );
      continue;
    }

    const childName = (child.info?.name || '').trim();
    const existingTargetSub = childName
      ? await docModel
        .findOne(
          {
            projectId,
            pid: targetFolderId,
            isEnabled: true,
            isFolder: true,
            'info.name': childName,
            'mockMeta.folderRole': { $nin: ['root', 'local'] },
          },
          { _id: 1 }
        )
        .lean()
      : null;

    if (existingTargetSub) {
      await mergeFolderSubtree(docModel, projectId, String(child._id), String(existingTargetSub._id));
      await docModel.updateOne(
        { _id: child._id, projectId },
        { $set: { isEnabled: false } }
      );
    } else {
      await docModel.updateOne(
        { _id: child._id, projectId },
        {
          $set: {
            pid: targetFolderId,
            'mockMeta.folderRole': '',
          },
        }
      );
    }
  }
};

/**
 * 幂等迁移单个项目中所有散落在 Mock 容器之外的存量 HTTP Mock / WebSocket Mock 节点：
 * 统一归入最外层公共 Mock 目录（原本在业务文件夹内的按原文件夹层级在公共 Mock 下建/复用子目录收纳）
 */
export const migrateScatteredMockNodesForProject = async (
  docModel: ReturnModelType<typeof Doc>,
  projectId: string
): Promise<number> => {
  let docMap = await loadActiveProjectDocMap(docModel, projectId);
  const allActiveDocs = Array.from(docMap.values());
  const activeMockNodes = allActiveDocs.filter(doc => !doc.isFolder && isMockDocType(doc.info?.type));
  if (activeMockNodes.length === 0) {
    return 0;
  }

  let scatteredMocks = activeMockNodes.filter(doc => !getFolderMockScope(doc.pid, docMap).inMockScope);
  if (scatteredMocks.length === 0) {
    return 0;
  }

  // 若尚无系统公共根 Mock 目录，检查是否存在根目录同名「Mock」文件夹且整棵子树仅含目录和 Mock 节点 -> 原地升级复用，避免套娃 Mock / Mock
  let rootMock = allActiveDocs.find(
    doc => doc.isFolder && !doc.pid && doc.mockMeta?.folderRole === 'root'
  );

  if (!rootMock) {
    const childrenByPid = new Map<string, LightDocNode[]>();
    for (const d of allActiveDocs) {
      const p = d.pid || '';
      const arr = childrenByPid.get(p) || [];
      arr.push(d);
      childrenByPid.set(p, arr);
    }

    const candidateRootMock = allActiveDocs.find(
      doc =>
        doc.isFolder &&
        !doc.pid &&
        !doc.syncMeta?.managed &&
        !doc.mockMeta?.folderRole &&
        (doc.info?.name || '').trim().toLowerCase() === 'mock'
    );

    if (candidateRootMock) {
      let hasNonMockFile = false;
      let hasAnyMock = false;
      const queue = [String(candidateRootMock._id)];
      const visited = new Set(queue);
      while (queue.length > 0) {
        const cur = queue.shift()!;
        for (const ch of childrenByPid.get(cur) || []) {
          if (!ch.isFolder) {
            if (isMockDocType(ch.info?.type)) {
              hasAnyMock = true;
            } else {
              hasNonMockFile = true;
              break;
            }
          } else {
            const cid = String(ch._id);
            if (!visited.has(cid)) {
              visited.add(cid);
              queue.push(cid);
            }
          }
        }
        if (hasNonMockFile) break;
      }

      if (hasAnyMock && !hasNonMockFile) {
        await docModel.updateOne(
          { _id: candidateRootMock._id, projectId },
          {
            $set: {
              'info.name': MOCK_FOLDER_NAME,
              sort: MOCK_ROOT_SORT,
              'mockMeta.folderRole': 'root',
            },
          }
        );
        docMap = await loadActiveProjectDocMap(docModel, projectId);
        rootMock = docMap.get(String(candidateRootMock._id));
        scatteredMocks = activeMockNodes.filter(doc => !getFolderMockScope(doc.pid, docMap).inMockScope);
      }
    }
  }

  if (scatteredMocks.length === 0) {
    return 0;
  }

  const ensuredRoot = rootMock || (await ensureRootMockFolder(docModel, projectId, 'system'));
  const rootMockId = String(ensuredRoot._id);
  let migratedCount = 0;

  for (const mockDoc of scatteredMocks) {
    const rawPath = mockDoc.pid ? getBusinessFolderPath(mockDoc.pid, docMap) : [];
    // 若最外层业务目录名恰好为 Mock（混合了普通接口与 Mock），去掉首层避免出现 Mock / Mock 套娃
    const normalizedPath =
      rawPath.length > 0 && rawPath[0].trim().toLowerCase() === 'mock'
        ? rawPath.slice(1)
        : rawPath;

    const targetPid =
      normalizedPath.length > 0
        ? await ensureSubfolderPath(docModel, projectId, rootMockId, normalizedPath, 'system')
        : rootMockId;

    await docModel.updateOne(
      { _id: mockDoc._id, projectId },
      { $set: { pid: targetPid } }
    );
    migratedCount += 1;
  }

  return migratedCount;
};

/**
 * 启动幂等迁移全量项目中散落的存量 Mock 节点
 */
export const migrateAllProjectsScatteredMockNodes = async (
  docModel: ReturnModelType<typeof Doc>
): Promise<void> => {
  const projectIds = await docModel.distinct('projectId', {
    isEnabled: true,
    isFolder: false,
    'info.type': { $in: ['httpMock', 'websocketMock'] },
  });

  for (const projectId of projectIds) {
    if (typeof projectId === 'string' && projectId) {
      await migrateScatteredMockNodesForProject(docModel, projectId);
    }
  }
};

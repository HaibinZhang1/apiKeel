import type {
  ApiNode,
  FolderNode,
  HttpMockNode,
  HttpNode,
  MockFolderRole,
  WebSocketMockNode,
  WebSocketNode,
} from '@src/types';

export const MOCK_FOLDER_NAME = 'Mock';
export const MOCK_ROOT_SORT = -1000000000000;
export const MOCK_LOCAL_SORT = -1000000000;

export const isMockDocType = (type?: string): boolean => {
  return type === 'httpMock' || type === 'websocketMock';
};

export const isMockContainerRole = (role?: string): role is 'root' | 'local' => {
  return role === 'root' || role === 'local';
};

export const getNodeMockFolderRole = (node?: ApiNode | null): MockFolderRole => {
  if (!node || node.info?.type !== 'folder') return '';
  return (node as FolderNode).mockMeta?.folderRole || '';
};

export type OfflineFolderMockScope = {
  inMockScope: boolean;
  role: MockFolderRole;
  containerFolder: FolderNode | null;
  relativeSubfolderNames: string[];
};

export const getFolderMockScopeOffline = (
  folderId: string | undefined | null,
  nodeMap: Map<string, ApiNode>
): OfflineFolderMockScope => {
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
  let curId = folderId;

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const node = nodeMap.get(curId);
    if (!node) break;
    const role = getNodeMockFolderRole(node);
    if (isMockContainerRole(role)) {
      return {
        inMockScope: true,
        role,
        containerFolder: node as FolderNode,
        relativeSubfolderNames: traversedNames.reverse(),
      };
    }
    if (node.info?.type === 'folder' && node.info?.name) {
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

export const getBusinessFolderPathOffline = (
  folderId: string | undefined | null,
  nodeMap: Map<string, ApiNode>
): string[] => {
  if (!folderId) return [];
  const visited = new Set<string>();
  const names: string[] = [];
  let curId = folderId;

  while (curId && !visited.has(curId)) {
    visited.add(curId);
    const node = nodeMap.get(curId);
    if (!node) break;
    if (node.info?.type === 'folder' && !isMockContainerRole(getNodeMockFolderRole(node))) {
      const name = (node.info?.name || '').trim();
      if (name) names.push(name);
    }
    curId = node.pid || '';
  }
  return names.reverse();
};

export const createOfflineFolderNode = (params: {
  id: string;
  projectId: string;
  pid: string;
  name: string;
  sort: number;
  folderRole?: MockFolderRole;
}): FolderNode => {
  const now = new Date().toISOString();
  const folder: FolderNode = {
    _id: params.id,
    pid: params.pid,
    projectId: params.projectId,
    sort: params.sort,
    info: {
      name: params.name,
      description: '',
      version: '1.0',
      type: 'folder',
      creator: '',
      maintainer: '',
      deletePerson: '',
    },
    commonHeaders: [],
    createdAt: now,
    updatedAt: now,
    isDeleted: false,
  };
  if (params.folderRole) {
    folder.mockMeta = {
      folderRole: params.folderRole,
      sourceDocId: '',
      sourceOperationKey: '',
      sourceFolderPath: [],
    };
  }
  return folder;
};

export const normalizeOfflineMockPath = (rawPath: string, fallback = '/mock/v1'): string => {
  let path = (rawPath || '').trim();
  if (!path) return fallback;
  if (/^https?:\/\//i.test(path) || /^wss?:\/\//i.test(path)) {
    try {
      path = new URL(path).pathname;
    } catch {
      // 保留原值继续归一化
    }
  }
  const qIndex = path.indexOf('?');
  if (qIndex >= 0) path = path.slice(0, qIndex);
  const hashIndex = path.indexOf('#');
  if (hashIndex >= 0) path = path.slice(0, hashIndex);
  path = path.replace(/^\{\{[^}]+\}\}/, '').trim();
  if (!path) return fallback;
  if (!path.startsWith('/')) path = `/${path}`;
  path = path.replace(/\/{2,}/g, '/');
  if (path.length > 1 && path.endsWith('/')) {
    path = path.slice(0, -1);
  }
  return path;
};

export const extractInitialResponseForHttpMock = (doc: HttpNode): { statusCode: number; fixedData: string } => {
  const respParams = Array.isArray(doc.item?.responseParams) ? doc.item.responseParams : [];
  const chosenResp =
    respParams.find(r => Number(r.statusCode) === 200) ||
    respParams.find(r => Number(r.statusCode) >= 200 && Number(r.statusCode) < 300) ||
    respParams[0];
  if (!chosenResp) {
    return { statusCode: 200, fixedData: '{}' };
  }
  const statusCode = Number(chosenResp.statusCode) || 200;
  const rawStrJson = (chosenResp.value?.strJson || '').trim();
  if (!rawStrJson) {
    return { statusCode, fixedData: '{}' };
  }
  try {
    return { statusCode, fixedData: JSON.stringify(JSON.parse(rawStrJson), null, 2) };
  } catch {
    return { statusCode, fixedData: rawStrJson };
  }
};

export const extractInitialContentForWsMock = (doc: WebSocketNode): string => {
  const blocks = Array.isArray(doc.item?.messageBlocks) ? doc.item.messageBlocks : [];
  const first = blocks.find(b => typeof b?.content === 'string' && b.content.trim().length > 0);
  return first?.content || '';
};

export type CreatedMockOfflineResult =
  | { type: 'httpMock'; node: HttpMockNode }
  | { type: 'websocketMock'; node: WebSocketMockNode };

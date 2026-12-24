import { Context, Inject, Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { Doc } from '../../entity/doc/doc.js';
import { DocManualNote } from '../../entity/doc/doc_manual_note.js';
import { formatManualNotePayload } from './doc_manual_note.js';
import { CommonController } from '../../controller/common/common.js';
import { LoginTokenInfo, RequestMethod } from '../../types/types.js';
import { AddEmptyDocDto,
  ChangeDocBaseInfoDto,
  ChangeDocPositionDto,
  CreateDocDto,
  DeleteDocDto,
  GenerateDocCopyDto,
  GetDocDetailDto,
  GetMockDataDto,
  PasteDocsDto,
  UpdateDoc,
  GetDocsAsTreeDto,
  GetDeletedDocListDto,
  GetDocHistoryOperatorsDto,
  RestoreDocDto
} from '../../types/dto/doc/doc.dto.js';
import { throwError } from '../../utils/utils.js';
import { Project } from '../../entity/project/project.js';
import { Types } from 'mongoose';
import lodash from 'lodash';
import { User } from '../../entity/security/user.js';
import {
  cleanupEmptyLocalMockFolders,
  ensureRootMockFolder,
  ensureSubfolderPath,
  getFolderMockScope,
  isDescendantOrSelf,
  isMockContainerRole,
  isMockDocType,
  loadActiveProjectDocMap,
  MOCK_FOLDER_NAME,
  resolveTargetPidForNewMock,
} from '../mock/mock_folder.helper.js';
import { DocDiffService } from './doc_diff.service.js';
import {
  CreateChangeLogEntry,
  DocChangeLogService,
} from './doc_change_log.service.js';

const isTrackableApiDocType = (type?: string): boolean => {
  return type === 'http' || type === 'websocket';
};

const getDocMethodAndPath = (doc: {
  info?: { type?: string };
  item?: { method?: string; url?: { path?: string } };
  websocketItem?: { item?: { protocol?: string; url?: { path?: string } } };
}): { method: string; path: string } => {
  if (doc.info?.type === 'websocket') {
    return {
      method: (doc.websocketItem?.item?.protocol || 'ws').toUpperCase(),
      path: doc.websocketItem?.item?.url?.path || '',
    };
  }
  return {
    method: (doc.item?.method || 'GET').toUpperCase(),
    path: doc.item?.url?.path || '',
  };
};

@Provide()
export class DocService {
  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;
  @InjectEntityModel(DocManualNote)
    docManualNoteModel: ReturnModelType<typeof DocManualNote>;
  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;
  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;
  @Inject()
    commonControl: CommonController
  @Inject()
    docDiffService: DocDiffService;
  @Inject()
    docChangeLogService: DocChangeLogService;
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  private async assertParentNotManagedFolder(projectId: string, pid?: string) {
    if (!pid || !Types.ObjectId.isValid(pid)) {
      return;
    }
    const parentDoc = await this.docModel.findOne({ _id: pid, projectId, isEnabled: true }, { 'syncMeta.managed': 1 }).lean();
    if (parentDoc?.syncMeta?.managed) {
      throwError(4003, '自动同步目录为只读，不支持在其中新建、拖入或粘贴内容');
    }
  }

  private async assertNotManagedNode(projectId: string, docId: string, actionLabel = '修改') {
    if (!docId || !Types.ObjectId.isValid(docId)) {
      return null;
    }
    const targetDoc = await this.docModel.findOne(
      { _id: docId, projectId },
      { info: 1, isFolder: 1, 'syncMeta.managed': 1, 'mockMeta.folderRole': 1 }
    ).lean();
    if (targetDoc?.syncMeta?.managed) {
      const targetKind = targetDoc.isFolder ? '目录' : '接口文档';
      throwError(4003, `自动同步${targetKind}为只读，不允许${actionLabel}`);
    }
    return targetDoc;
  }

  /**
   * 新增空白文档
   */
  async addEmptyDoc(params: AddEmptyDocDto) {
    const { name, type, pid, projectId } = params;
    const userInfo = this.ctx.tokenInfo;
    await this.commonControl.checkDocOperationPermissions(projectId);
    const docMap = await loadActiveProjectDocMap(this.docModel, projectId);
    if (pid) { // 不允许在非 folder 类型文档下面插入文档
      const parentDoc = docMap.get(pid);
      if (!parentDoc || parentDoc.info?.type !== 'folder') {
        throwError(4001, '操作不被允许，文件下面不允许嵌套文件夹')
      }
      if (parentDoc.syncMeta?.managed) {
        throwError(4003, '自动同步目录为只读，不允许在其中新建文档或子目录');
      }
    }
    const parentScope = getFolderMockScope(pid, docMap);
    const isMockNode = isMockDocType(type);
    if (!isMockNode && type !== 'folder' && parentScope.inMockScope) {
      throwError(4001, 'Mock 目录内仅允许创建 Mock 规则或子文件夹');
    }
    const effectivePid = isMockNode
      ? await resolveTargetPidForNewMock(this.docModel, projectId, pid, userInfo.loginName, docMap)
      : (pid || '');

    // 基础文档信息
    const baseDoc = {
      pid: effectivePid,
      projectId,
      isFolder: type === 'folder',
      sort: Date.now(),
      info: {
        name,
        type,
        version: '1.0',
        creator: userInfo.loginName,
      },
    };
    
    // 根据类型初始化不同的数据结构
    const doc: Record<string, any> = { ...baseDoc };
    
    switch (type) {
    case 'folder':
      // 文件夹不需要额外的请求数据
      break;
        
    case 'http':
      // HTTP节点初始化
      doc.item = {
        method: 'GET',
        url: {
          host: '',
          path: ''
        },
        paths: [],
        queryParams: [],
        requestBody: {
          mode: 'json',
          rawJson: '',
          formdata: [],
          urlencoded: [],
          raw: {
            data: '',
            dataType: 'text/plain'
          },
          binary: {
            mode: 'file',
            varValue: '',
            binaryValue: {
              path: '',
              id: '',
              raw: ''
            }
          }
        },
        headers: [],
        contentType: '',
        responseParams: [
          {
            _id: new Types.ObjectId().toString(),
            title: '成功返回',
            statusCode: 200,
            value: {
              dataType: 'application/json',
              strJson: '',
              file: {
                url: '',
                raw: ''
              },
              text: ''
            }
          }
        ]
      };
      doc.preRequest = { raw: '' };
      doc.afterRequest = { raw: '' };
      break;
        
    case 'websocket':
      // WebSocket节点初始化
      doc.websocketItem = {
        item: {
          protocol: 'ws',
          url: {
            path: '',
            prefix: ''
          },
          queryParams: [],
          headers: [],
          messageBlocks: [
            {
              id: new Types.ObjectId().toString(),
              name: '',
              content: '',
              messageType: 'json',
              order: 0
            }
          ]
        },
        config: {
          autoSend: false,
          autoSendInterval: 30000,
          autoSendContent: 'ping',
          autoSendMessageType: 'json',
          autoReconnect: false
        },
        preRequest: { raw: '' },
        afterRequest: { raw: '' }
      };
      break;
        
    case 'httpMock':
      // HttpMock节点初始化
      doc.httpMockItem = {
        requestCondition: {
          method: ['ALL'],
          url: '/mock/v1',
          port: 4000
        },
        config: {
          delay: 0
        },
        response: [
          {
            name: '默认返回',
            isDefault: true,
            conditions: {
              name: '',
              scriptCode: '',
              enabled: false
            },
            statusCode: 200,
            headers: {
              enabled: false,
              defaultHeaders: [
                { _id: new Types.ObjectId().toString(), key: 'Content-Type', value: 'application/json; charset=utf-8', type: 'string', description: '响应内容类型', required: true, select: true }
              ],
              customHeaders: []
            },
            dataType: 'json',
            sseConfig: {
              event: {
                id: { enable: false, valueMode: 'increment' },
                event: { enable: true, value: 'message' },
                data: { mode: 'json', value: '' },
                retry: { enable: false, value: 3000 }
              },
              interval: 100,
              maxNum: 10
            },
            jsonConfig: {
              mode: 'fixed',
              fixedData: '',
              randomSize: 0,
              prompt: ''
            },
            textConfig: {
              mode: 'fixed',
              textType: 'text/plain',
              fixedData: '',
              randomSize: 0,
              prompt: ''
            },
            imageConfig: {
              mode: 'fixed',
              imageConfig: 'png',
              randomSize: 10,
              randomWidth: 100,
              randomHeight: 100,
              fixedFilePath: ''
            },
            fileConfig: {
              fileType: 'doc'
            },
            binaryConfig: {
              filePath: ''
            },
            redirectConfig: {
              statusCode: 302,
              location: ''
            }
          }
        ]
      };
      break;

    case 'websocketMock':
      doc.websocketMockItem = {
        requestCondition: {
          port: 4001,
          path: '/ws',
        },
        config: {
          delay: 0,
          echoMode: false,
        },
        response: {
          content: '',
        },
      };
      break;

    default:
      // 默认情况（包括 markdown 等其他类型），只保留基础信息
      break;
    }
    
    const result = await this.docModel.create(doc);
    const docLen = await this.docModel.find({ projectId, isFolder: false, isEnabled: true }).countDocuments();
    //=====================================添加历史记录====================================//
    if (type !== 'folder') {
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum: docLen }});
    }
    if (isTrackableApiDocType(type)) {
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
      const folderInfo = resolveFolderInfo(effectivePid);
      const { method, path } = getDocMethodAndPath(result);
      await this.docChangeLogService.recordBatchAndNotify({
        projectId,
        source: 'manual',
        operator: userInfo.loginName,
        operatorId: userInfo.id,
        entries: [{
          docId: String(result._id),
          docType: type,
          action: 'added',
          impactLevel: 'structural',
          hasBreakingChange: false,
          method,
          path,
          name: result.info?.name || name,
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: `新建接口「${result.info?.name || name}」`,
          fieldChangeCount: 0,
          fieldChangesTruncated: false,
          fieldChanges: [],
        }],
      });
    }
    //=========================================================================//
    
    // 根据类型返回不同的数据结构
    const baseReturn = {
      _id: result._id,
      pid: result.pid,
      sort: result.sort,
      name: result.info.name,
      type: result.info.type,
      maintainer: result.info.maintainer,
      updatedAt: result.updatedAt,
      isFolder: result.isFolder,
      children: [],
    };
    
    switch (type) {
    case 'folder':
      return {
        ...baseReturn,
        mockFolderRole: '',
        isMockScope: parentScope.inMockScope,
      };
        
    case 'http':
      return {
        ...baseReturn,
        method: result.item?.method || 'GET',
        url: result.item?.url?.path || '',
        customMockUrl: result.mockInfo?.path || '',
      };
        
    case 'websocket':
      return {
        ...baseReturn,
        protocol: result.websocketItem?.item?.protocol || 'ws',
        url: {
          path: result.websocketItem?.item?.url?.path || '',
          prefix: result.websocketItem?.item?.url?.prefix || '',
        },
      };
        
    case 'httpMock':
      return {
        ...baseReturn,
        method: result.httpMockItem?.requestCondition?.method?.[0] || 'ALL',  
        url: result.httpMockItem?.requestCondition?.url || '',
        port: result.httpMockItem?.requestCondition?.port || 4000,
        state: 'stopped',
      };

    case 'websocketMock':
      return {
        ...baseReturn,
        path: result.websocketMockItem?.requestCondition?.path || '',
        port: result.websocketMockItem?.requestCondition?.port || 4001,
        state: 'stopped',
      };

    default:
      return baseReturn;
    }
  }
  /**
   * 生成文档副本（自动同步接口允许复制为手工可编辑接口，并剥离同步元数据后落到根目录）
   */
  async generateDocCopy(params: GenerateDocCopyDto) {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);
    const doc = await this.docModel.findOne({ _id, projectId }).lean();
    if (!doc) {
      throwError(4001, '文档不存在');
    }
    if (doc.isFolder && doc.syncMeta?.managed) {
      throwError(4003, '自动同步目录为只读，不允许复制');
    }
    if (doc.isFolder && isMockContainerRole(doc.mockMeta?.folderRole)) {
      throwError(4003, '系统 Mock 容器目录不允许复制');
    }
    const docMap = await loadActiveProjectDocMap(this.docModel, projectId);
    const isMockNode = isMockDocType(doc.info?.type);
    let targetPid = doc.pid || '';
    if (doc.syncMeta?.managed) {
      targetPid = '';
    } else if (targetPid && Types.ObjectId.isValid(targetPid)) {
      const parent = docMap.get(targetPid);
      if (parent?.syncMeta?.managed) {
        targetPid = '';
      }
    }
    let keepSourceBinding = true;
    if (isMockNode) {
      const targetScope = getFolderMockScope(targetPid, docMap);
      if (!targetScope.inMockScope) {
        const rootMock = await ensureRootMockFolder(
          this.docModel,
          projectId,
          this.ctx.tokenInfo?.loginName || 'user'
        );
        targetPid = String(rootMock._id);
        keepSourceBinding = false;
      }
    } else if (!doc.isFolder && getFolderMockScope(targetPid, docMap).inMockScope) {
      targetPid = '';
    }
    const rawCopyName = `副本-${doc.info.name}`;
    const copyName = rawCopyName.length > 100 ? rawCopyName.slice(0, 100) : rawCopyName;
    const copyDoc: Record<string, any> = {
      ...doc,
      _id: new Types.ObjectId(),
      pid: targetPid,
      sort: doc.syncMeta?.managed ? Date.now() : (doc.sort || Date.now()) + 1,
      info: {
        ...doc.info,
        name: copyName,
      },
    };
    delete copyDoc.syncMeta;
    if (copyDoc.mockMeta) {
      if (isMockNode && keepSourceBinding) {
        copyDoc.mockMeta = {
          ...copyDoc.mockMeta,
          folderRole: '',
        };
      } else {
        delete copyDoc.mockMeta;
      }
    }
    if (copyDoc.info.type === 'http' && copyDoc.item?.method) {
      copyDoc.item.method = copyDoc.item.method.toUpperCase() as RequestMethod;
    }
    const result = await this.docModel.create(copyDoc);
    if (!doc.isFolder) {
      await this.projectModel.findByIdAndUpdate({ _id: doc.projectId }, { $inc: { docNum: 1 }});
    }
    if (!result.isFolder && isTrackableApiDocType(result.info?.type)) {
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
      const folderInfo = resolveFolderInfo(result.pid || '');
      const { method, path } = getDocMethodAndPath(result);
      await this.docChangeLogService.recordBatchAndNotify({
        projectId,
        source: 'manual',
        operator: this.ctx.tokenInfo?.loginName || 'user',
        operatorId: this.ctx.tokenInfo?.id || '',
        entries: [{
          docId: String(result._id),
          docType: result.info.type,
          action: 'added',
          impactLevel: 'structural',
          hasBreakingChange: false,
          method,
          path,
          name: result.info.name,
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: `复制生成接口「${result.info.name}」`,
          fieldChangeCount: 0,
          fieldChangesTruncated: false,
          fieldChanges: [],
        }],
      });
    }
    const baseReturn = {
      _id: result._id,
      pid: result.pid,
      sort: result.sort,
      isFolder: result.isFolder,
      updatedAt: result.updatedAt,
      type: result.info.type,
      name: result.info.name,
      maintainer: result.info.maintainer,
    };
    if (result.info.type === 'websocket') {
      return {
        ...baseReturn,
        protocol: result.websocketItem?.item?.protocol || 'ws',
        url: {
          path: result.websocketItem?.item?.url?.path || '',
          prefix: result.websocketItem?.item?.url?.prefix || '',
        },
      };
    }
    if (result.info.type === 'httpMock') {
      return {
        ...baseReturn,
        method: result.httpMockItem?.requestCondition?.method?.[0] || 'ALL',
        url: result.httpMockItem?.requestCondition?.url || '',
        port: result.httpMockItem?.requestCondition?.port || 3000,
        state: 'stopped',
      };
    }
    if (result.info.type === 'websocketMock') {
      return {
        ...baseReturn,
        path: result.websocketMockItem?.requestCondition?.path || '',
        port: result.websocketMockItem?.requestCondition?.port || 4001,
        state: 'stopped',
      };
    }
    return {
      ...baseReturn,
      method: result.item?.method || 'GET',
      url: result.item?.url?.path || '',
    };
  }
  /**
   * 粘贴文档（禁止粘贴至自动同步目录；遵循 Mock 目录与普通接口目录的严格隔离）
   */
  async pasteDocs(params: PasteDocsDto) {
    const { projectId, docs, mountedId = '', fromProjectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);
    await this.commonControl.checkDocOperationPermissions(fromProjectId, 'readOnly');
    await this.assertParentNotManagedFolder(projectId, mountedId);
    const docIds = docs.map(v => v._id);
    const matchedDocs = await this.docModel.find({ projectId: fromProjectId, _id: { $in: docIds } }).lean();
    if (matchedDocs.length === 0) {
      return [];
    }

    const [targetDocMap, sourceDocMap] = await Promise.all([
      loadActiveProjectDocMap(this.docModel, projectId),
      fromProjectId === projectId
        ? Promise.resolve(null)
        : loadActiveProjectDocMap(this.docModel, fromProjectId),
    ]);
    const fromDocMap = sourceDocMap || targetDocMap;
    const matchedIdSet = new Set(matchedDocs.map(d => d._id.toString()));
    const topLevelDocs = matchedDocs.filter(d => !matchedIdSet.has(d.pid || ''));

    if (topLevelDocs.some(d => d.isFolder && isMockContainerRole(d.mockMeta?.folderRole))) {
      throwError(4003, '系统 Mock 容器目录不允许复制粘贴');
    }

    const targetScope = getFolderMockScope(mountedId, targetDocMap);
    const hasRegularFile = matchedDocs.some(d => !d.isFolder && !isMockDocType(d.info?.type));
    const isTopLevelMockItem = (d: typeof matchedDocs[number]): boolean => {
      if (!d.isFolder) {
        return isMockDocType(d.info?.type);
      }
      return getFolderMockScope(d._id.toString(), fromDocMap).inMockScope;
    };
    const allTopLevelMockItems = topLevelDocs.every(isTopLevelMockItem);
    const anyTopLevelMockItem = topLevelDocs.some(isTopLevelMockItem);

    let effectiveMountedId = mountedId || '';
    if (targetScope.inMockScope) {
      if (hasRegularFile || !allTopLevelMockItems) {
        throwError(4001, 'Mock 目录内仅允许粘贴 Mock 规则或 Mock 子目录');
      }
    } else if (anyTopLevelMockItem) {
      if (!allTopLevelMockItems) {
        throwError(4001, '不支持同时粘贴普通接口与 Mock 规则到同一目录');
      }
      effectiveMountedId = await resolveTargetPidForNewMock(
        this.docModel,
        projectId,
        mountedId,
        this.ctx.tokenInfo?.loginName || 'user',
        targetDocMap
      );
    }

    const idMap: {
      newId: string;
      oldId: string;
      newPid: string;
    }[] = [];
    // 先重新绑定 pid
    matchedDocs.forEach((docInfo) => {
      const newId = new Types.ObjectId().toString();
      const oldId = docInfo._id.toString();
      const oldPid = docInfo.pid;
      docInfo.sort = Date.now();
      const mapInfo = {
        newId,
        newPid: '',
        oldId,
        oldPid,
      };
      matchedDocs.forEach((docInfo2) => {
        const pid2 = docInfo2.pid;
        if (pid2 === oldId) { // 说明这个是子元素
          docInfo2.pid = newId;
          mapInfo.newPid = newId;
        }
      });
      const hasParent = matchedDocs.find((v) => v._id.toString() === docInfo.pid);
      if (!hasParent) {
        docInfo.pid = effectiveMountedId;
        mapInfo.newPid = effectiveMountedId;
      }
      idMap.push(mapInfo);
      docInfo._id = new Types.ObjectId(newId);
      docInfo.projectId = projectId;
      docInfo.sort = Date.now();
      delete docInfo.syncMeta;
      // 若随普通业务文件夹整棵复制，保留其内部局部 Mock 容器标识；否则清理来源绑定
      if (docInfo.isFolder && docInfo.mockMeta?.folderRole === 'local' && !targetScope.inMockScope && !allTopLevelMockItems) {
        docInfo.mockMeta = {
          folderRole: 'local',
          sourceDocId: '',
          sourceOperationKey: '',
          sourceFolderPath: [],
        };
      } else {
        delete docInfo.mockMeta;
      }
    });
    await this.docModel.insertMany(matchedDocs);
    const docLen = await this.docModel.countDocuments({ projectId, isFolder: false, isEnabled: true });
    await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum: docLen } });
    const pastedApiDocs = matchedDocs.filter(
      d => !d.isFolder && isTrackableApiDocType(d.info?.type)
    );
    if (pastedApiDocs.length > 0) {
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
      const entries: CreateChangeLogEntry[] = pastedApiDocs.map(d => {
        const folderInfo = resolveFolderInfo(d.pid || '');
        const { method, path } = getDocMethodAndPath(d);
        return {
          docId: String(d._id),
          docType: d.info?.type || 'http',
          action: 'added',
          impactLevel: 'structural',
          hasBreakingChange: false,
          method,
          path,
          name: d.info?.name || '',
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: `粘贴新增接口「${d.info?.name || ''}」`,
          fieldChangeCount: 0,
          fieldChangesTruncated: false,
          fieldChanges: [],
        };
      });
      await this.docChangeLogService.recordBatchAndNotify({
        projectId,
        source: 'manual',
        operator: this.ctx.tokenInfo?.loginName || 'user',
        operatorId: this.ctx.tokenInfo?.id || '',
        entries,
      });
    }
    return idMap;
  }
  /**
   * 改变文档位置信息
   */
  async changeDocPosition(params: ChangeDocPositionDto) {
    const { _id, pid, sort, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);
    const targetDoc = await this.assertNotManagedNode(projectId, _id, '调整目录位置');
    if (targetDoc?.isFolder && isMockContainerRole(targetDoc.mockMeta?.folderRole)) {
      throwError(4003, '系统 Mock 容器目录不支持拖拽移动');
    }

    const docMap = await loadActiveProjectDocMap(this.docModel, projectId);
    const activeTarget = docMap.get(_id);
    const normalizedPid = pid || '';
    if (normalizedPid) {
      const parentDoc = docMap.get(normalizedPid);
      if (!parentDoc || !parentDoc.isFolder) {
        throwError(4001, '操作不被允许，pid对应的父元素不是文件夹');
      }
      if (parentDoc.syncMeta?.managed) {
        throwError(4003, '自动同步目录为只读，不允许向其中拖入节点');
      }
      if (activeTarget?.isFolder && isDescendantOrSelf(normalizedPid, _id, docMap)) {
        throwError(4001, '不能将目录移动到其自身或子目录下');
      }
    }

    const sourceScope = getFolderMockScope(activeTarget?.pid, docMap);
    const targetScope = getFolderMockScope(normalizedPid, docMap);

    if (activeTarget) {
      if (!activeTarget.isFolder && isMockDocType(activeTarget.info?.type)) {
        if (!targetScope.inMockScope) {
          throwError(4001, 'Mock 规则只能位于 Mock 目录内，不可移出到普通接口列表');
        }
      } else if (!activeTarget.isFolder) {
        if (targetScope.inMockScope) {
          throwError(4001, 'Mock 目录内不允许移入普通接口');
        }
      } else if (activeTarget.isFolder) {
        if (sourceScope.inMockScope && !targetScope.inMockScope) {
          throwError(4001, 'Mock 子目录不可移出到普通接口列表');
        }
        if (!sourceScope.inMockScope && targetScope.inMockScope) {
          throwError(4001, '普通业务目录不可移入 Mock 目录');
        }
      }
    }

    const setFields: Record<string, unknown> = {
      pid: normalizedPid,
      sort,
    };

    const sourceContainerId = sourceScope.containerFolder ? String(sourceScope.containerFolder._id) : '';
    const targetContainerId = targetScope.containerFolder ? String(targetScope.containerFolder._id) : '';

    // 用户手动把 Mock 拖离其原局部 Mock 容器后，解除自动同步来源绑定，尊重手工整理
    if (
      activeTarget &&
      !activeTarget.isFolder &&
      isMockDocType(activeTarget.info?.type) &&
      sourceContainerId &&
      sourceContainerId !== targetContainerId
    ) {
      setFields['mockMeta.sourceDocId'] = '';
      setFields['mockMeta.sourceOperationKey'] = '';
    }

    await this.docModel.findOneAndUpdate({ _id, projectId }, { $set: setFields });

    // 若节点从局部 Mock 目录移出导致原局部 Mock 目录为空，自动清理空局部 Mock 目录
    if (sourceScope.role === 'local' && sourceContainerId && sourceContainerId !== targetContainerId) {
      await cleanupEmptyLocalMockFolders(this.docModel, projectId, [sourceContainerId]);
    }
    return;
  }
  /**
   * 修改文档基础信息
   */
  async changeDocBaseInfo(params: ChangeDocBaseInfoDto) {
    const { _id, name, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);
    const targetDoc = await this.assertNotManagedNode(projectId, _id, '重命名');
    if (targetDoc?.isFolder && isMockContainerRole(targetDoc.mockMeta?.folderRole)) {
      throwError(4003, '系统 Mock 容器目录不支持重命名');
    }
    const prevFullDoc = !targetDoc?.isFolder && isTrackableApiDocType(targetDoc?.info?.type)
      ? await this.docModel
        .findOne(
          { _id, projectId },
          {
            pid: 1,
            info: 1,
            'item.method': 1,
            'item.url.path': 1,
            'websocketItem.item.protocol': 1,
            'websocketItem.item.url.path': 1,
          }
        )
        .lean()
      : null;

    await this.docModel.findOneAndUpdate({ _id, projectId }, { $set: { 'info.name': name }});

    const nextName = String(name ?? '');
    if (prevFullDoc && (prevFullDoc.info?.name || '') !== nextName) {
      const oldName = prevFullDoc.info?.name || '';
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
      const folderInfo = resolveFolderInfo(prevFullDoc.pid || '');
      const { method, path } = getDocMethodAndPath(prevFullDoc);
      const fieldChange = {
        location: 'basic' as const,
        fieldPath: '接口名称',
        changeType: 'description_changed' as const,
        impactLevel: 'doc' as const,
        before: oldName,
        after: nextName,
        detail: `接口名称由「${oldName || '-'}」重命名为「${nextName}」`,
      };
      await this.docChangeLogService.recordBatchAndNotify({
        projectId,
        source: 'manual',
        operator: this.ctx.tokenInfo?.loginName || 'user',
        operatorId: this.ctx.tokenInfo?.id || '',
        entries: [{
          docId: _id,
          docType: prevFullDoc.info?.type || 'http',
          action: 'renamed',
          impactLevel: 'doc',
          hasBreakingChange: false,
          method,
          path,
          name: nextName,
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: fieldChange.detail,
          fieldChangeCount: 1,
          fieldChangesTruncated: false,
          fieldChanges: [fieldChange],
        }],
      });
    }
    return { _id };
  }
  /**
   * 改变文档请求相关数据
   */
  async updateDoc(params: UpdateDoc) {
    const { _id, info, item, preRequest, afterRequest, projectId, mockInfo, websocketItem, httpMockItem, websocketMockItem, envelopeMode } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);
    const { tokenInfo } = this.ctx;
    
    // 先获取文档类型
    const doc = await this.docModel.findOne({ _id, projectId }).lean();
    if (!doc) {
      throwError(4001, '文档不存在');
    }
    if (doc.syncMeta?.managed) {
      throwError(4003, '自动同步接口文档为只读，请前往「调试」页维护调试用例');
    }
    
    const docType = info?.type || doc.info?.type;
    
    // 根据文档类型构建更新数据
    const updateInfo: Record<string, any> = {
      $set: {
        'info.description': info.description,
        'info.maintainer': tokenInfo.loginName,
      },
    };
    
    // HTTP节点更新
    if (docType === 'http') {
      if (item) {
        const normalizedUrl = item.url
          ? {
            host: typeof item.url.prefix === 'string' ? item.url.prefix : (item.url.host ?? ''),
            path: item.url.path ?? '',
          }
          : undefined;
        updateInfo.$set.item = normalizedUrl ? { ...item, url: normalizedUrl } : item;
      }
      if (preRequest) updateInfo.$set.preRequest = preRequest;
      if (afterRequest) updateInfo.$set.afterRequest = afterRequest;
      if (mockInfo) updateInfo.$set.mockInfo = mockInfo;
      if (envelopeMode === 'inherit' || envelopeMode === 'disabled') {
        updateInfo.$set.envelopeMode = envelopeMode;
      }
    }
    
    // WebSocket节点更新
    if (docType === 'websocket' && websocketItem) {
      updateInfo.$set.websocketItem = websocketItem;
    }
    
    // HttpMock节点更新
    if (docType === 'httpMock' && httpMockItem) {
      updateInfo.$set.httpMockItem = httpMockItem;
    }

    // WebSocketMock节点更新
    if (docType === 'websocketMock' && websocketMockItem) {
      updateInfo.$set.websocketMockItem = websocketMockItem;
    }

    await this.docModel.findByIdAndUpdate({ _id }, updateInfo);

    if (docType === 'http' || docType === 'websocket') {
      const diff =
        docType === 'http'
          ? this.docDiffService.diffManualHttpDoc(doc, {
            info: { ...doc.info, description: info?.description ?? doc.info?.description },
            item: updateInfo.$set.item || doc.item,
            envelopeMode: updateInfo.$set.envelopeMode || doc.envelopeMode,
          })
          : this.docDiffService.diffWebsocketDoc(doc, {
            info: { ...doc.info, description: info?.description ?? doc.info?.description },
            websocketItem: updateInfo.$set.websocketItem || doc.websocketItem,
          });

      if (diff.changed) {
        const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
        const folderInfo = resolveFolderInfo(doc.pid || '');
        const nextSnapshotDoc = {
          info: { ...doc.info, type: docType },
          item: updateInfo.$set.item || doc.item,
          websocketItem: updateInfo.$set.websocketItem || doc.websocketItem,
        };
        const { method, path } = getDocMethodAndPath(nextSnapshotDoc);
        await this.docChangeLogService.recordBatchAndNotify({
          projectId,
          source: 'manual',
          operator: tokenInfo.loginName,
          operatorId: tokenInfo.id,
          entries: [{
            docId: _id,
            docType,
            action: 'updated',
            impactLevel: diff.impactLevel,
            hasBreakingChange: diff.hasBreakingChange,
            method,
            path,
            name: doc.info?.name || '',
            folderId: folderInfo.folderId,
            folderName: folderInfo.folderName,
            ancestorFolderIds: folderInfo.ancestorFolderIds,
            isManaged: false,
            summary: diff.summary,
            fieldChangeCount: diff.fieldChangeCount,
            fieldChangesTruncated: diff.fieldChangesTruncated,
            fieldChanges: diff.fieldChanges,
          }],
        });
      }
    }
    return;
  }
  /**
   * 创建文档
   */
  async createDoc(params: CreateDocDto) {
    const { docInfo } = params;
    await this.commonControl.checkDocOperationPermissions(docInfo.projectId);
    await this.assertParentNotManagedFolder(docInfo.projectId, docInfo.pid);
    const docMap = await loadActiveProjectDocMap(this.docModel, docInfo.projectId);
    const docType = docInfo.info?.type;
    const isMockNode = isMockDocType(docType);
    const parentScope = getFolderMockScope(docInfo.pid, docMap);
    if (!isMockNode && !docInfo.isFolder && parentScope.inMockScope) {
      throwError(4001, 'Mock 目录内不允许保存普通接口');
    }
    if (isMockNode) {
      docInfo.pid = await resolveTargetPidForNewMock(
        this.docModel,
        docInfo.projectId,
        docInfo.pid,
        this.ctx.tokenInfo?.loginName || 'user',
        docMap
      );
    }
    const _id = new Types.ObjectId().toString();
    docInfo._id = _id;
    delete (docInfo as Record<string, any>).syncMeta;
    const result = await this.docModel.create(docInfo);
    if (!result.isFolder && isTrackableApiDocType(result.info?.type)) {
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(docInfo.projectId);
      const folderInfo = resolveFolderInfo(result.pid || '');
      const { method, path } = getDocMethodAndPath(result);
      await this.docChangeLogService.recordBatchAndNotify({
        projectId: docInfo.projectId,
        source: 'manual',
        operator: this.ctx.tokenInfo?.loginName || 'user',
        operatorId: this.ctx.tokenInfo?.id || '',
        entries: [{
          docId: String(result._id),
          docType: result.info.type,
          action: 'added',
          impactLevel: 'structural',
          hasBreakingChange: false,
          method,
          path,
          name: result.info.name,
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: `保存新建接口「${result.info.name}」`,
          fieldChangeCount: 0,
          fieldChangesTruncated: false,
          fieldChanges: [],
        }],
      });
    }
    return result._id;
  }
  /**
   * 获取文档详情
   */
  async getDocDetail(params: GetDocDetailDto) {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const result = await this.docModel.findOne({ _id }, { pid: 0, sort: 0, isEnabled: 0 }).lean();
    if (!result) {
      throwError(4001, '暂无文档信息')
    }
    result.preRequest = result.preRequest ? result.preRequest : {
      raw: ''
    }
    result.afterRequest = result.afterRequest ? result.afterRequest : {
      raw: ''
    }
    
    // 根据节点类型处理返回数据
    const nodeType = result.info?.type;
    if (nodeType === 'websocket' && result.websocketItem) {
      // WebSocket节点：将websocketItem的内容提取到根级别
      const wsItem = result.websocketItem.item;
      const websocketData = {
        _id: result._id,
        pid: result.pid || '',
        projectId: result.projectId,
        sort: result.sort || 0,
        isFolder: result.isFolder,
        info: result.info,
        item: {
          protocol: wsItem?.protocol || 'ws',
          url: wsItem?.url || { path: '', prefix: '' },
          queryParams: wsItem?.queryParams || [],
          headers: wsItem?.headers || [],
          messageBlocks: wsItem?.messageBlocks || [],
        },
        config: result.websocketItem.config || {
          autoSend: false,
          autoSendInterval: 30000,
          autoSendContent: 'ping',
          autoSendMessageType: 'json',
          autoReconnect: false,
        },
        preRequest: result.websocketItem.preRequest || result.preRequest,
        afterRequest: result.websocketItem.afterRequest || result.afterRequest,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
        isDeleted: !result.isEnabled,
      };
      return websocketData;
    } else if (nodeType === 'httpMock' && result.httpMockItem) {
      // HttpMock节点：将httpMockItem的内容提取到根级别，并补齐服务端 Mock 扩展字段默认值
      const rawConfig = result.httpMockItem.config || { delay: 0 };
      const normalizedResponses = (result.httpMockItem.response || []).map((resp) => ({
        ...resp,
        conditions: {
          name: resp.conditions?.name || '',
          scriptCode: resp.conditions?.scriptCode || '',
          enabled: Boolean(resp.conditions?.enabled),
          matchType: resp.conditions?.matchType === 'any' ? 'any' : 'all',
          rules: Array.isArray(resp.conditions?.rules) ? resp.conditions.rules : [],
        },
      }));
      const httpMockData = {
        _id: result._id,
        projectId: result.projectId,
        isFolder: result.isFolder,
        info: result.info,
        requestCondition: result.httpMockItem.requestCondition || {
          method: ['ALL'],
          url: '',
          port: 3000,
        },
        config: {
          delay: typeof rawConfig.delay === 'number' ? rawConfig.delay : 0,
          serverEnabled: rawConfig.serverEnabled !== false,
          envelopeMode: rawConfig.envelopeMode === 'disabled' ? 'disabled' : 'inherit',
        },
        response: normalizedResponses,
        preRequest: result.preRequest,
        afterRequest: result.afterRequest,
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
      };
      return httpMockData;
    } else if (nodeType === 'websocketMock' && result.websocketMockItem) {
      const websocketMockData = {
        _id: result._id,
        pid: result.pid || '',
        projectId: result.projectId,
        sort: result.sort || 0,
        isFolder: result.isFolder,
        info: result.info,
        requestCondition: result.websocketMockItem.requestCondition || {
          port: 4001,
          path: '/ws',
        },
        config: result.websocketMockItem.config || {
          delay: 0,
          echoMode: false,
        },
        response: result.websocketMockItem.response || {
          content: '',
        },
        createdAt: result.createdAt,
        updatedAt: result.updatedAt,
        isDeleted: !result.isEnabled,
      };
      return websocketMockData;
    }

    if (result.item?.url) {
      const hostValue = result.item.url.host || '';
      (result.item.url as { host: string; path: string; prefix?: string }).prefix = hostValue;
    }
    if (result.syncMeta) {
      result.syncMeta = {
        managed: Boolean(result.syncMeta.managed),
        folderRole: result.syncMeta.folderRole || '',
        tagName: result.syncMeta.tagName || '',
        operationKey: result.syncMeta.operationKey || '',
        operationId: result.syncMeta.operationId || '',
        deprecated: Boolean(result.syncMeta.deprecated),
        requestBodyRequired: result.syncMeta.requestBodyRequired,
        lastOperationHash: result.syncMeta.lastOperationHash || '',
        lastSyncedSummary: result.syncMeta.lastSyncedSummary || '',
        lastSyncedDescription: '',
        lastSyncedFolderId: '',
        lastSyncedRawJson: '',
        archived: Boolean(result.syncMeta.archived),
        previousPid: '',
        legacyCaseMigrated: Boolean(result.syncMeta.legacyCaseMigrated),
        pathFields: Array.isArray(result.syncMeta.pathFields) ? result.syncMeta.pathFields : [],
        queryFields: Array.isArray(result.syncMeta.queryFields) ? result.syncMeta.queryFields : [],
        headerFields: Array.isArray(result.syncMeta.headerFields) ? result.syncMeta.headerFields : [],
        formFields: Array.isArray(result.syncMeta.formFields) ? result.syncMeta.formFields : [],
        requestFields: Array.isArray(result.syncMeta.requestFields) ? result.syncMeta.requestFields : [],
        responseFields: Array.isArray(result.syncMeta.responseFields) ? result.syncMeta.responseFields : [],
        archivedAt: result.syncMeta.archivedAt,
        lastSyncedAt: result.syncMeta.lastSyncedAt,
      };
      if (result.syncMeta.managed && result.syncMeta.operationKey) {
        const manualNoteRecord = await this.docManualNoteModel.findOne({
          projectId: result.projectId,
          operationKey: result.syncMeta.operationKey,
        }).lean();
        (result as Record<string, unknown>).manualNote = formatManualNotePayload(manualNoteRecord);
      }
    }

    return result;
  }
  /**
   * 删除文档（禁止删除任何自动同步托管接口/目录及其祖先目录）
   */
  async deleteDoc(params: DeleteDocDto) {
    const { ids, projectId } = params;
    const { tokenInfo } = this.ctx;
    await this.commonControl.checkDocOperationPermissions(projectId);

    const idList = Array.isArray(ids) ? ids : (typeof ids === 'string' ? [ids] : []);
    const validIds = idList.filter((id): id is string => typeof id === 'string' && Types.ObjectId.isValid(id));
    const candidateLocalMockIds = new Set<string>();
    if (validIds.length > 0) {
      const directManaged = await this.docModel.exists({
        projectId,
        _id: { $in: validIds },
        'syncMeta.managed': true,
      });
      if (directManaged) {
        throwError(4003, '包含自动同步只读节点，不允许删除');
      }

      const directRootMock = await this.docModel.exists({
        projectId,
        _id: { $in: validIds },
        isFolder: true,
        'mockMeta.folderRole': 'root',
      });
      if (directRootMock) {
        throwError(4003, '公共 Mock 根目录不允许删除');
      }

      const docMap = await loadActiveProjectDocMap(this.docModel, projectId);
      const validIdSet = new Set(validIds);
      for (const vid of validIds) {
        const target = docMap.get(vid);
        if (!target) continue;
        const scope = getFolderMockScope(target.pid, docMap);
        if (scope.role === 'local' && scope.containerFolder) {
          const cid = String(scope.containerFolder._id);
          if (!validIdSet.has(cid)) {
            candidateLocalMockIds.add(cid);
          }
        }
      }

      // 若待删除列表中含目录，检查其子孙节点是否包含托管节点
      const folderTargets = await this.docModel.find(
        { projectId, _id: { $in: validIds }, isFolder: true, isEnabled: true },
        { _id: 1 }
      ).lean();
      if (folderTargets.length > 0) {
        const allProjectDocs = Array.from(docMap.values());
        const childrenByPid = new Map<string, typeof allProjectDocs>();
        for (const item of allProjectDocs) {
          const list = childrenByPid.get(item.pid || '') || [];
          list.push(item);
          childrenByPid.set(item.pid || '', list);
        }
        const queue = folderTargets.map(f => f._id.toString());
        const visited = new Set(queue);
        while (queue.length > 0) {
          const curPid = queue.shift()!;
          for (const child of childrenByPid.get(curPid) || []) {
            if (child.syncMeta?.managed) {
              throwError(4003, '该目录下包含自动同步只读节点，不允许删除');
            }
            const cid = child._id.toString();
            if (!visited.has(cid)) {
              visited.add(cid);
              queue.push(cid);
            }
          }
        }
      }
    }

    const deletingApiDocs = validIds.length > 0
      ? await this.docModel
        .find(
          {
            projectId,
            _id: { $in: validIds },
            isEnabled: true,
            isFolder: false,
            'info.type': { $in: ['http', 'websocket'] },
          },
          {
            _id: 1,
            pid: 1,
            info: 1,
            'item.method': 1,
            'item.url.path': 1,
            'websocketItem.item.protocol': 1,
            'websocketItem.item.url.path': 1,
          }
        )
        .lean()
      : [];

    const result = await this.docModel.updateMany({
      projectId,
      _id: { $in: ids }
    }, {
      $set: {
        isEnabled: false,
        'info.deletePerson': tokenInfo.loginName,
        'info.deletePersonId': tokenInfo.id
      }
    }); // 文档祖先包含删除元素，那么该文档也需要被删除

    // 局部 Mock 容器内子项被删空后自动清理空局部 Mock 目录（公共根 Mock 永不自动清理）
    if (candidateLocalMockIds.size > 0) {
      await cleanupEmptyLocalMockFolders(this.docModel, projectId, Array.from(candidateLocalMockIds));
    }

    const docLen = await this.docModel.find({ projectId, isFolder: false, isEnabled: true }).countDocuments();
    await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum: docLen }});

    if (deletingApiDocs.length > 0) {
      const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
      const entries: CreateChangeLogEntry[] = deletingApiDocs.map(d => {
        const folderInfo = resolveFolderInfo(d.pid || '');
        const { method, path } = getDocMethodAndPath(d);
        return {
          docId: String(d._id),
          docType: d.info?.type || 'http',
          action: 'deleted',
          impactLevel: 'breaking',
          hasBreakingChange: true,
          method,
          path,
          name: d.info?.name || '',
          folderId: folderInfo.folderId,
          folderName: folderInfo.folderName,
          ancestorFolderIds: folderInfo.ancestorFolderIds,
          isManaged: false,
          summary: `删除接口「${d.info?.name || ''}」`,
          fieldChangeCount: 0,
          fieldChangesTruncated: false,
          fieldChanges: [],
        };
      });
      await this.docChangeLogService.recordBatchAndNotify({
        projectId,
        source: 'manual',
        operator: tokenInfo.loginName,
        operatorId: tokenInfo.id,
        entries,
      });
    }
    return result;
  }
  /**
   * 获取mock文档数据
   */
  async getMockData(params: GetMockDataDto) {
    // const { _id } = params;
    // const doc = await this.docModel.findOne({ _id, isEnabled: true }).lean();
    // const result = this.convertPlainParamsToTreeData(doc.item.responseParams);
    return params;
  }
  /**
   * 以树形结构获取文档
   */
  async getDocsAsTree(params: GetDocsAsTreeDto, ignorePermission?: boolean) {   
    const { projectId } = params;
    if (!ignorePermission) {
      await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    }
    const result: Partial<Doc>[] = [];
    const docsInfo = await this.docModel.find({
      projectId: projectId,
      isEnabled: true
    }, {
      pid: 1,
      info: 1,
      'item.method': 1,
      'item.url': 1,
      'mockInfo.path': 1,
      'websocketItem.item.protocol': 1,
      'websocketItem.item.url': 1,
      'httpMockItem.requestCondition': 1,
      'websocketMockItem.requestCondition': 1,
      'syncMeta.managed': 1,
      'syncMeta.archived': 1,
      'syncMeta.folderRole': 1,
      'mockMeta.folderRole': 1,
      isFolder: 1,
      sort: 1,
      updatedAt: 1,
    }).sort({
      isFolder: -1,
      sort: 1
    }).lean();
    const pickedData = docsInfo.map(val => {
      const isManaged = Boolean(val.syncMeta?.managed);
      const mockFolderRole = val.isFolder ? (val.mockMeta?.folderRole || '') : '';
      const baseData = {
        _id: val._id,
        pid: val.pid,
        sort: val.sort,
        name: val.info.name,
        type: val.info.type,
        maintainer: val.info.maintainer,
        updatedAt: val.updatedAt,
        isFolder: val.isFolder,
        readonly: isManaged,
        isManaged,
        children: [] as Record<string, any>[],
      };
      // 文件夹
      if (val.isFolder) {
        return {
          ...baseData,
          isArchiveFolder: val.syncMeta?.folderRole === 'archive',
          mockFolderRole,
          isMockScope: isMockContainerRole(mockFolderRole),
        };
      }
      // WebSocket 节点
      if (val.info.type === 'websocket') {
        return {
          ...baseData,
          protocol: val.websocketItem?.item?.protocol || 'ws',
          url: {
            path: val.websocketItem?.item?.url?.path || '',
            prefix: val.websocketItem?.item?.url?.prefix || '',
          },
        };
      }
      // HttpMock 节点
      if (val.info.type === 'httpMock') {
        return {
          ...baseData,
          method: val.httpMockItem?.requestCondition?.method?.[0] || 'ALL',     
          url: val.httpMockItem?.requestCondition?.url || '',
          port: val.httpMockItem?.requestCondition?.port || 3000,
          state: 'stopped',
        };
      }
      // WebSocketMock 节点
      if (val.info.type === 'websocketMock') {
        return {
          ...baseData,
          path: val.websocketMockItem?.requestCondition?.path || '',
          port: val.websocketMockItem?.requestCondition?.port || 4001,
          state: 'stopped',
        };
      }
      // HTTP 节点（默认）
      return {
        ...baseData,
        method: val.item.method,
        url: val.item.url ? val.item.url.path : '',
        description: (val.info.description || '').slice(0, 120),
        customMockUrl: val.mockInfo?.path || '',
        isManaged: Boolean(val.syncMeta?.managed),
        isArchived: Boolean(val.syncMeta?.archived),
      };
    });
    const nodeById = new Map<string, Record<string, any>>();
    for (const docInfo of pickedData) {
      nodeById.set(docInfo._id.toString(), docInfo);
    }
    for (const docInfo of pickedData) {
      if (!docInfo.pid) {
        result.push(docInfo as unknown as Partial<Doc>);
      } else {
        const parent = nodeById.get(docInfo.pid);
        if (parent) {
          parent.children.push(docInfo);
        }
      }
    }
    // 递归传递 isMockScope 标识，并保证公共根 Mock 与局部 Mock 目录置顶于同级目录最前方
    const finalizeTree = (nodes: Record<string, any>[], parentInMockScope: boolean, isRootLevel: boolean) => {
      nodes.sort((a, b) => {
        if (a.isFolder && !b.isFolder) return -1;
        if (!a.isFolder && b.isFolder) return 1;
        if (a.isFolder && b.isFolder) {
          const pinRole = isRootLevel ? 'root' : 'local';
          const aPinned = a.mockFolderRole === pinRole;
          const bPinned = b.mockFolderRole === pinRole;
          if (aPinned && !bPinned) return -1;
          if (!aPinned && bPinned) return 1;
        }
        return (a.sort || 0) - (b.sort || 0);
      });
      for (const node of nodes) {
        const currentInMockScope = parentInMockScope || isMockContainerRole(node.mockFolderRole);
        if (node.isFolder) {
          node.isMockScope = currentInMockScope;
        }
        if (Array.isArray(node.children) && node.children.length > 0) {
          finalizeTree(node.children, currentInMockScope, false);
        }
      }
    };
    finalizeTree(result as unknown as Record<string, any>[], false, true);
    return result;
  }
  /**
   * 以树形结构获取文件夹信息（排除 Mock 容器及其子目录，供保存/导入普通接口选择目录）
   */
  async getFoldersAsTree(params: GetDocsAsTreeDto) {
    const { projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const result: Partial<Doc>[] = [];
    const docsInfo = await this.docModel.find({
      projectId: projectId,
      isFolder: true,
      isEnabled: true,
    }).sort({
      isFolder: -1,
      sort: 1
    }).lean();
    const folderMap = new Map(docsInfo.map(val => [val._id.toString(), val]));
    const isInMockScope = (folderId: string): boolean => {
      const visited = new Set<string>();
      let curId = folderId;
      while (curId && !visited.has(curId)) {
        visited.add(curId);
        const f = folderMap.get(curId);
        if (!f) break;
        if (isMockContainerRole(f.mockMeta?.folderRole)) {
          return true;
        }
        curId = f.pid || '';
      }
      return false;
    };
    const pickedData = docsInfo
      .filter(val => !isInMockScope(val._id.toString()))
      .map(val => ({
        _id: val._id,
        pid: val.pid,
        sort: val.sort,
        name: val.info.name,
        type: val.info.type,
        maintainer: val.info.maintainer,
        isFolder: val.isFolder,
        children: [] as Record<string, any>[],
      }));
    const pickedMap = new Map(pickedData.map(item => [item._id.toString(), item]));
    for (const docInfo of pickedData) {
      if (!docInfo.pid) {
        result.push(docInfo as unknown as Partial<Doc>);
      } else {
        const parent = pickedMap.get(docInfo.pid);
        if (parent) {
          parent.children.push(docInfo);
        }
      }
    }
    return result;
  }
  /**
   * 获取已删除文档列表
   */
  async getDeletedDocList(params: GetDeletedDocListDto) {
    const {
      projectId,
      pageNum = 1,
      pageSize = 10,
      startTime,
      endTime,
      url = '',
      docName = '',
      operators = []
    } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    let skipNum = 0;
    let limit = 100;
    const filter: Record<string, any> = {
      projectId,
      isEnabled: false
    };
    if (operators.length > 0) {
      filter['info.deletePersonId'] = { $in: operators };
    }
    if (pageSize != null && pageNum != null) {
      skipNum = (pageNum - 1) * pageSize;
      limit = pageSize;
    }
    if (startTime != null && endTime != null) {
      filter.updatedAt = {
        $gte: new Date(startTime),
        $lte: new Date(endTime)
      };
    }
    if (url) {
      const urlReg = new RegExp(lodash.escapeRegExp(url));
      filter.$or = [
        { 'item.url.path': urlReg },
        { 'websocketItem.item.url.path': urlReg },
        { 'httpMockItem.requestCondition.url': urlReg },
        { 'websocketMockItem.requestCondition.path': urlReg },
      ];
    }
    if (docName) {
      filter['info.name'] = new RegExp(lodash.escapeRegExp(docName));
    }
    const [rows, total] = await Promise.all([
      this.docModel.find(filter, {
        'item.url': 1,
        'item.method': 1,
        'websocketItem.item.url': 1,
        'websocketItem.item.protocol': 1,
        'httpMockItem.requestCondition.url': 1,
        'httpMockItem.requestCondition.method': 1,
        'websocketMockItem.requestCondition.path': 1,
        'info.name': 1,
        'info.type': 1,
        'info.deletePerson': 1,
        'updatedAt': 1,
        pid: 1,
        isFolder: 1,
      })
        .skip(skipNum)
        .sort({ updatedAt: -1 })
        .limit(limit)
        .lean(),
      this.docModel.countDocuments(filter)
    ]);
    // 字段兼容处理
    const result = rows.map(data => {
      const base = {
        name: data.info.name,
        type: data.info.type,
        deletePerson: data.info.deletePerson || '',
        isFolder: data.isFolder,
        updatedAt: data.updatedAt,
        _id: data._id,
        pid: data.pid,
      };
      // WebSocket 节点
      if (data.info.type === 'websocket') {
        return {
          ...base,
          host: '',
          path: data.websocketItem?.item?.url?.path || data.item?.url?.path || '',
          method: 'GET',
          protocol: data.websocketItem?.item?.protocol || 'ws',
        };
      }
      // HttpMock 节点
      if (data.info.type === 'httpMock') {
        const mockMethod = data.httpMockItem?.requestCondition?.method?.[0];
        return {
          ...base,
          host: '',
          path: data.httpMockItem?.requestCondition?.url || '',
          method: mockMethod === 'ALL' ? 'GET' : (mockMethod || 'GET'),
        };
      }
      // WebSocketMock 节点
      if (data.info.type === 'websocketMock') {
        return {
          ...base,
          host: '',
          path: data.websocketMockItem?.requestCondition?.path || '',
          method: 'GET',
        };
      }
      // HTTP / folder(兜底)
      return {
        ...base,
        host: data.item?.url?.host || '',
        path: data.item?.url?.path || '',
        method: data.item?.method || 'GET',
      };
    });
    return {
      rows: result,
      total
    };
  }
  /**
   * 获取文档操作人员信息
   */
  async getDocHistoryOperators(params: GetDocHistoryOperatorsDto) {
    const { projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const deletedDocs = await this.docModel.find({
      projectId: projectId,
      isEnabled: false
    }).lean();
    const deletePersonIds = deletedDocs.map(doc => doc.info.deletePersonId);
    const result = await this.userModel.find({
      _id: { $in: deletePersonIds }
    }, { loginName: 1 }).lean();
    return result;
  }
  /**
   * 恢复文档（含 Mock 容器去重与已失效只读同步 Tag 兜底恢复至公共 Mock 目录）
   */
  async restoreDoc(params: RestoreDocDto): Promise<string[]> {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId);

    const targetDoc = await this.docModel.findOne(
      { _id, projectId },
      { _id: 1, pid: 1, isFolder: 1, isEnabled: 1, 'info.name': 1, 'info.type': 1, 'syncMeta.managed': 1, mockMeta: 1 }
    ).lean();
    if (!targetDoc) return [];

    const restoredSet = new Set<string>();
    const restoredIds: string[] = [];
    const addRestoredId = (id: unknown) => {
      const stringId = String(id);
      if (!restoredSet.has(stringId)) {
        restoredSet.add(stringId);
        restoredIds.push(stringId);
      }
    };

    // 加载祖先链（包含已软删节点），用于判断 Mock 恢复兜底与容器去重
    const ancestors: Array<{
      _id: Types.ObjectId;
      pid: string;
      isEnabled: boolean;
      isFolder: boolean;
      info?: { name?: string; type?: string };
      syncMeta?: { managed?: boolean };
      mockMeta?: { folderRole?: '' | 'root' | 'local' };
    }> = [];
    const seenAnc = new Set<string>([String(targetDoc._id)]);
    let walkPid = targetDoc.pid || '';
    while (walkPid && !seenAnc.has(walkPid) && Types.ObjectId.isValid(walkPid)) {
      seenAnc.add(walkPid);
      const anc = await this.docModel.findOne(
        { _id: walkPid, projectId },
        { _id: 1, pid: 1, isEnabled: 1, isFolder: 1, 'info.name': 1, 'info.type': 1, 'syncMeta.managed': 1, 'mockMeta.folderRole': 1 }
      ).lean();
      if (!anc) break;
      ancestors.push(anc as typeof ancestors[number]);
      walkPid = anc.pid || '';
    }

    const isMockNode = !targetDoc.isFolder && isMockDocType(targetDoc.info?.type);
    const isTargetLocalMockFolder = targetDoc.isFolder && targetDoc.mockMeta?.folderRole === 'local';
    const localMockAncestorIndex = ancestors.findIndex(a => a.mockMeta?.folderRole === 'local');
    const rootMockAncestorIndex = ancestors.findIndex(a => a.mockMeta?.folderRole === 'root');
    const isInMockHistory =
      isMockNode ||
      isTargetLocalMockFolder ||
      localMockAncestorIndex !== -1 ||
      rootMockAncestorIndex !== -1;

    const hasDeletedManagedAncestor = ancestors.some(a => !a.isEnabled && a.syncMeta?.managed);
    const hasMissingParent = Boolean(targetDoc.pid && ancestors.length === 0);

    const restoreDescendants = async (folderId: string) => {
      const queue: string[] = [folderId];
      const visitedFolders = new Set<string>(queue);
      while (queue.length > 0) {
        const curPid = queue.shift();
        if (!curPid) continue;
        const children = await this.docModel.find(
          { projectId, pid: curPid },
          { _id: 1, isEnabled: 1, isFolder: 1 }
        ).lean();
        for (const child of children) {
          const childId = String(child._id);
          if (!child.isEnabled) {
            await this.docModel.findByIdAndUpdate(child._id, { $set: { isEnabled: true } });
            addRestoredId(childId);
          }
          if (child.isFolder && !visitedFolders.has(childId)) {
            visitedFolders.add(childId);
            queue.push(childId);
          }
        }
      }
    };

    let handledCustomRestore = false;

    if (isInMockHistory) {
      // 场景 1：祖先链中存在已软删的自动同步只读 Tag 目录，或 Mock 节点原本位于根目录/断链 -> 兜底恢复至公共 Mock 对应层级（绝不复活已回收的只读 Tag 目录）
      if (hasDeletedManagedAncestor || (isMockNode && (!targetDoc.pid || hasMissingParent))) {
        const rootMock = await ensureRootMockFolder(this.docModel, projectId, 'system');
        let businessPath: string[] = [];
        let relativeMockSubPath: string[] = [];

        if (isTargetLocalMockFolder) {
          businessPath = ancestors
            .map(a => (a.info?.name || '').trim())
            .filter(Boolean)
            .reverse();
        } else if (localMockAncestorIndex !== -1) {
          businessPath = ancestors
            .slice(localMockAncestorIndex + 1)
            .map(a => (a.info?.name || '').trim())
            .filter(Boolean)
            .reverse();
          relativeMockSubPath = ancestors
            .slice(0, localMockAncestorIndex)
            .map(a => (a.info?.name || '').trim())
            .filter(Boolean)
            .reverse();
        } else if (Array.isArray(targetDoc.mockMeta?.sourceFolderPath) && targetDoc.mockMeta!.sourceFolderPath!.length > 0) {
          businessPath = targetDoc.mockMeta!.sourceFolderPath!;
        }

        const fullPath = [...businessPath, ...relativeMockSubPath];
        const destPid =
          fullPath.length > 0
            ? await ensureSubfolderPath(this.docModel, projectId, String(rootMock._id), fullPath, 'system')
            : String(rootMock._id);

        if (isTargetLocalMockFolder) {
          // 恢复整个局部 Mock 目录的内容到公共 Mock 对应层级，避免把局部容器本身变成嵌套的 Mock 目录
          await restoreDescendants(String(targetDoc._id));
          await this.docModel.updateMany(
            { projectId, pid: String(targetDoc._id), isEnabled: true },
            { $set: { pid: destPid } }
          );
          addRestoredId(targetDoc._id);
        } else {
          await this.docModel.updateOne(
            { _id: targetDoc._id, projectId },
            {
              $set: {
                isEnabled: true,
                pid: destPid,
                'mockMeta.sourceDocId': '',
                'mockMeta.sourceOperationKey': '',
              },
            }
          );
          addRestoredId(targetDoc._id);
          if (targetDoc.isFolder) {
            await restoreDescendants(String(targetDoc._id));
          }
        }
        handledCustomRestore = true;
      } else if (isTargetLocalMockFolder) {
        // 场景 2：直接恢复一个被删的局部 Mock 目录，检查其父业务目录下是否已存在新的同名活动局部 Mock 容器
        const parentBusinessPid = targetDoc.pid || '';
        const activeSiblingLocalMock = parentBusinessPid
          ? await this.docModel.findOne(
            {
              projectId,
              pid: parentBusinessPid,
              isEnabled: true,
              isFolder: true,
              'mockMeta.folderRole': 'local',
              _id: { $ne: targetDoc._id },
            },
            { _id: 1 }
          ).lean()
          : null;

        if (activeSiblingLocalMock) {
          await restoreDescendants(String(targetDoc._id));
          await this.docModel.updateMany(
            { projectId, pid: String(targetDoc._id), isEnabled: true },
            { $set: { pid: String(activeSiblingLocalMock._id) } }
          );
          addRestoredId(targetDoc._id);
          handledCustomRestore = true;
        }
      } else if (localMockAncestorIndex !== -1 && !ancestors[localMockAncestorIndex].isEnabled) {
        // 场景 3：恢复局部 Mock 内的节点，但原局部 Mock 曾被删空自动清理且同业务目录下后来又建了新局部 Mock -> 挂载到新局部 Mock 下避免重复容器
        const oldLocalMock = ancestors[localMockAncestorIndex];
        const parentBusinessPid = oldLocalMock.pid || '';
        const activeSiblingLocalMock = parentBusinessPid
          ? await this.docModel.findOne(
            {
              projectId,
              pid: parentBusinessPid,
              isEnabled: true,
              isFolder: true,
              'mockMeta.folderRole': 'local',
              _id: { $ne: oldLocalMock._id },
            },
            { _id: 1 }
          ).lean()
          : null;

        if (activeSiblingLocalMock) {
          const directChildOfOldLocalId =
            localMockAncestorIndex === 0
              ? String(targetDoc._id)
              : String(ancestors[localMockAncestorIndex - 1]._id);

          // 恢复目标节点及至 oldLocalMock 之间的自定义子目录
          await this.docModel.updateOne({ _id: targetDoc._id, projectId }, { $set: { isEnabled: true } });
          addRestoredId(targetDoc._id);
          for (let i = 0; i < localMockAncestorIndex; i++) {
            const sub = ancestors[i];
            if (!sub.isEnabled) {
              await this.docModel.updateOne({ _id: sub._id, projectId }, { $set: { isEnabled: true } });
              addRestoredId(sub._id);
            }
          }
          await this.docModel.updateOne(
            { _id: directChildOfOldLocalId, projectId },
            { $set: { pid: String(activeSiblingLocalMock._id) } }
          );
          if (targetDoc.isFolder) {
            await restoreDescendants(String(targetDoc._id));
          }
          handledCustomRestore = true;
        }
      }
    }

    if (!handledCustomRestore) {
      // 1) 恢复父链（确保节点挂载路径存在）
      let currentId = _id;
      while (currentId) {
        const doc = await this.docModel.findById(currentId, { pid: 1, isEnabled: 1, 'mockMeta.folderRole': 1 }).lean();
        if (!doc) break;
        if (doc.isEnabled) break; // 已经恢复，无需再处理
        await this.docModel.findByIdAndUpdate(currentId, { $set: { isEnabled: true } });
        addRestoredId(currentId);
        currentId = doc.pid;
      }

      // 2) 如果恢复的是文件夹，则同时恢复其下所有被删除的子孙节点
      if (targetDoc.isFolder) {
        await restoreDescendants(String(targetDoc._id));
      }
    }

    // 兜底：若恢复的是公共根 Mock 目录名称（极罕见），确保名称规范
    if (targetDoc.isFolder && targetDoc.mockMeta?.folderRole === 'root') {
      await this.docModel.updateOne(
        { _id: targetDoc._id, projectId },
        { $set: { 'info.name': MOCK_FOLDER_NAME } }
      );
    }

    const docLen = await this.docModel.find({ projectId, isFolder: false, isEnabled: true }).countDocuments();
    await this.projectModel.findByIdAndUpdate({ _id: projectId }, { $set: { docNum: docLen }});

    if (restoredIds.length > 0) {
      const restoredApiDocs = await this.docModel
        .find(
          {
            projectId,
            _id: { $in: restoredIds },
            isEnabled: true,
            isFolder: false,
            'info.type': { $in: ['http', 'websocket'] },
          },
          {
            _id: 1,
            pid: 1,
            info: 1,
            'item.method': 1,
            'item.url.path': 1,
            'websocketItem.item.protocol': 1,
            'websocketItem.item.url.path': 1,
          }
        )
        .lean();
      if (restoredApiDocs.length > 0) {
        const { resolveFolderInfo } = await this.docChangeLogService.loadFolderLookup(projectId);
        const entries: CreateChangeLogEntry[] = restoredApiDocs.map(d => {
          const folderInfo = resolveFolderInfo(d.pid || '');
          const { method, path } = getDocMethodAndPath(d);
          return {
            docId: String(d._id),
            docType: d.info?.type || 'http',
            action: 'restored',
            impactLevel: 'structural',
            hasBreakingChange: false,
            method,
            path,
            name: d.info?.name || '',
            folderId: folderInfo.folderId,
            folderName: folderInfo.folderName,
            ancestorFolderIds: folderInfo.ancestorFolderIds,
            isManaged: false,
            summary: `从回收站恢复接口「${d.info?.name || ''}」`,
            fieldChangeCount: 0,
            fieldChangesTruncated: false,
            fieldChanges: [],
          };
        });
        await this.docChangeLogService.recordBatchAndNotify({
          projectId,
          source: 'manual',
          operator: this.ctx.tokenInfo?.loginName || 'user',
          operatorId: this.ctx.tokenInfo?.id || '',
          entries,
        });
      }
    }
    return restoredIds;
  }
}

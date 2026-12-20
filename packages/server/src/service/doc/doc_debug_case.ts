import { Context, Inject, Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { Types } from 'mongoose';
import { nanoid } from 'nanoid';
import { CommonController } from '../../controller/common/common.js';
import { Doc } from '../../entity/doc/doc.js';
import { DocDebugCase } from '../../entity/doc/doc_debug_case.js';
import { LoginTokenInfo } from '../../types/types.js';
import {
  CreateDebugCaseDto,
  DeleteDebugCaseDto,
  IgnoreDebugCaseUpdateDto,
  ListDebugCasesDto,
  SaveDebugCaseResponseDto,
  SetDefaultMockCaseDto,
  SyncDebugCaseFieldsDto,
  UpdateDebugCaseDto,
} from '../../types/dto/doc/doc_debug_case.dto.js';
import { throwError } from '../../utils/utils.js';
import { alignJson5WithDocTemplate } from '../sync/openapi31_parser.js';
import {
  buildDebugCaseItemFromDoc,
  migrateLegacyManagedDocCase,
  normalizeBaseProperties,
} from './legacy_case_migration.js';

const alignParamProperties = (
  docList: ReadonlyArray<Record<string, unknown>> | undefined,
  caseList: ReadonlyArray<Record<string, unknown>> | undefined,
  keepCustomExtras: boolean
) => {
  const normalizedDoc = normalizeBaseProperties(docList);
  const normalizedCase = normalizeBaseProperties(caseList);
  const caseByKey = new Map<string, (typeof normalizedCase)[number]>();
  for (const item of normalizedCase) {
    if (item.key && !caseByKey.has(item.key)) {
      caseByKey.set(item.key, item);
    }
  }
  const docKeys = new Set<string>();
  const merged = normalizedDoc.map(docProp => {
    if (docProp.key) docKeys.add(docProp.key);
    const old = docProp.key ? caseByKey.get(docProp.key) : undefined;
    if (!old) return docProp;
    return {
      ...docProp,
      _id: old._id || docProp._id,
      value: old.value !== '' ? old.value : docProp.value,
      select: old.select,
    };
  });
  if (keepCustomExtras) {
    for (const old of normalizedCase) {
      if (old.key && !docKeys.has(old.key)) {
        merged.push({
          ...old,
          _id: old._id || nanoid(),
        });
      }
    }
  }
  return merged;
};

const normalizeIncomingRequestItem = (
  incoming: Record<string, unknown> | undefined,
  fallback: ReturnType<typeof buildDebugCaseItemFromDoc>
) => {
  if (!incoming) return fallback;
  const rb = (incoming.requestBody && typeof incoming.requestBody === 'object'
    ? incoming.requestBody
    : {}) as Record<string, unknown>;
  const fb = fallback.requestBody;
  const rawObj = (rb.raw && typeof rb.raw === 'object' ? rb.raw : {}) as Record<string, unknown>;
  const binaryObj = (rb.binary && typeof rb.binary === 'object' ? rb.binary : {}) as Record<string, unknown>;
  const binaryVal = (binaryObj.binaryValue && typeof binaryObj.binaryValue === 'object'
    ? binaryObj.binaryValue
    : {}) as Record<string, unknown>;
  return {
    paths: Array.isArray(incoming.paths) ? normalizeBaseProperties(incoming.paths as ReadonlyArray<Record<string, unknown>>) : fallback.paths,
    queryParams: Array.isArray(incoming.queryParams) ? normalizeBaseProperties(incoming.queryParams as ReadonlyArray<Record<string, unknown>>) : fallback.queryParams,
    headers: Array.isArray(incoming.headers) ? normalizeBaseProperties(incoming.headers as ReadonlyArray<Record<string, unknown>>) : fallback.headers,
    contentType: typeof incoming.contentType === 'string' ? incoming.contentType : fallback.contentType,
    requestBody: {
      mode: (typeof rb.mode === 'string' ? rb.mode : (fb.mode || 'json')) as typeof fb.mode,
      rawJson: typeof rb.rawJson === 'string' ? rb.rawJson : fb.rawJson,
      formdata: Array.isArray(rb.formdata) ? normalizeBaseProperties(rb.formdata as ReadonlyArray<Record<string, unknown>>) : fb.formdata,
      urlencoded: Array.isArray(rb.urlencoded) ? normalizeBaseProperties(rb.urlencoded as ReadonlyArray<Record<string, unknown>>) : fb.urlencoded,
      raw: {
        data: typeof rawObj.data === 'string' ? rawObj.data : fb.raw.data,
        dataType: typeof rawObj.dataType === 'string' ? rawObj.dataType : fb.raw.dataType,
      },
      binary: {
        mode: binaryObj.mode === 'var' ? ('var' as const) : ('file' as const),
        varValue: typeof binaryObj.varValue === 'string' ? binaryObj.varValue : fb.binary.varValue,
        binaryValue: {
          path: typeof binaryVal.path === 'string' ? binaryVal.path : fb.binary.binaryValue.path,
          id: typeof binaryVal.id === 'string' ? binaryVal.id : fb.binary.binaryValue.id,
          raw: typeof binaryVal.raw === 'string' ? binaryVal.raw : fb.binary.binaryValue.raw,
        },
      },
    },
  };
};

@Provide()
export class DocDebugCaseService {
  @InjectEntityModel(DocDebugCase)
    debugCaseModel: ReturnModelType<typeof DocDebugCase>;

  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;

  @Inject()
    commonControl: CommonController;

  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  private async ensureDocExists(projectId: string, docId: string) {
    if (!Types.ObjectId.isValid(docId)) {
      throwError(4001, '接口文档不存在');
    }
    const doc = await this.docModel.findOne({ _id: docId, projectId, isEnabled: true }).lean();
    if (!doc || doc.isFolder) {
      throwError(4001, '接口文档不存在');
    }
    return doc;
  }

  private async ensureCaseExists(projectId: string, caseId: string) {
    if (!Types.ObjectId.isValid(caseId)) {
      throwError(4001, '调试用例不存在');
    }
    const found = await this.debugCaseModel.findOne({ _id: caseId, projectId, isEnabled: true }).lean();
    if (!found) {
      throwError(4001, '调试用例不存在');
    }
    return found;
  }

  /**
   * 获取指定接口下的全部调试用例（只读及以上角色可访问；含历史托管接口懒迁移兜底）
   */
  async listCases(params: ListDebugCasesDto) {
    const { projectId, docId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readOnly');
    const doc = await this.ensureDocExists(projectId, docId);

    if (doc.syncMeta?.managed && !doc.syncMeta.legacyCaseMigrated) {
      await migrateLegacyManagedDocCase(
        this.docModel,
        this.debugCaseModel,
        doc,
        this.ctx.tokenInfo?.loginName || 'system'
      );
    }

    const rows = await this.debugCaseModel
      .find({ projectId, docId, isEnabled: true })
      .sort({ sort: 1, createdAt: 1 })
      .lean();

    return {
      rows,
      latestContractHash: doc.syncMeta?.lastOperationHash || '',
      operationKey: doc.syncMeta?.operationKey || '',
    };
  }

  /**
   * 新建调试用例（基于当前接口文档或复制已有用例）
   */
  async createCase(params: CreateDebugCaseDto) {
    const { projectId, docId, name, description = '', fromCaseId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    const doc = await this.ensureDocExists(projectId, docId);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    const defaultItem = buildDebugCaseItemFromDoc(doc);
    let baseContractHash = doc.syncMeta?.lastOperationHash || '';
    let ignoredContractHash = '';
    let envelopeMode: 'inherit' | 'disabled' = params.envelopeMode === 'disabled' ? 'disabled' : 'inherit';
    let item = normalizeIncomingRequestItem(params.item as unknown as Record<string, unknown> | undefined, defaultItem);
    let preRequest = { raw: params.preRequest?.raw || '' };
    let afterRequest = { raw: params.afterRequest?.raw || '' };
    let responseExample = params.responseExample
      ? {
        statusCode: Number(params.responseExample.statusCode) || 200,
        contentType: params.responseExample.contentType || 'application/json',
        body: params.responseExample.body || '',
        savedAt: new Date(),
      }
      : null;

    if (fromCaseId) {
      const sourceCase = await this.ensureCaseExists(projectId, fromCaseId);
      if (sourceCase.docId !== docId) {
        throwError(4001, '源调试用例不属于当前接口');
      }
      baseContractHash = sourceCase.baseContractHash || baseContractHash;
      ignoredContractHash = sourceCase.ignoredContractHash || '';
      envelopeMode = params.envelopeMode || sourceCase.envelopeMode || 'inherit';
      item = params.item
        ? normalizeIncomingRequestItem(
          params.item as unknown as Record<string, unknown>,
          buildDebugCaseItemFromDoc({ item: sourceCase.item })
        )
        : normalizeIncomingRequestItem(
          sourceCase.item as unknown as Record<string, unknown>,
          defaultItem
        );
      preRequest = params.preRequest ?? { raw: sourceCase.preRequest?.raw || '' };
      afterRequest = params.afterRequest ?? { raw: sourceCase.afterRequest?.raw || '' };
      if (params.responseExample === undefined) {
        responseExample = sourceCase.responseExample
          ? {
            statusCode: sourceCase.responseExample.statusCode,
            contentType: sourceCase.responseExample.contentType,
            body: sourceCase.responseExample.body,
            savedAt: sourceCase.responseExample.savedAt || new Date(),
          }
          : null;
      }
    }

    const created = await this.debugCaseModel.create({
      projectId,
      docId,
      operationKey: doc.syncMeta?.operationKey || '',
      name: name.trim(),
      description: description || '',
      sort: Date.now(),
      baseContractHash,
      ignoredContractHash,
      envelopeMode,
      item,
      preRequest,
      afterRequest,
      responseExample,
      creator: operator,
      maintainer: operator,
      isEnabled: true,
    });

    // 确保该接口标记为已完成迁移，避免后续重复生成默认用例
    if (doc.syncMeta?.managed && !doc.syncMeta.legacyCaseMigrated) {
      await this.docModel.updateOne(
        { _id: doc._id, projectId },
        { $set: { 'syncMeta.legacyCaseMigrated': true } }
      );
    }

    return created.toObject();
  }

  /**
   * 更新调试用例（名称、说明、请求参数、报文封装开关、脚本等）
   */
  async updateCase(params: UpdateDebugCaseDto) {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    const existing = await this.ensureCaseExists(projectId, _id);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    const updateSet: Record<string, unknown> = {
      maintainer: operator,
    };
    if (typeof params.name === 'string' && params.name.trim()) {
      updateSet.name = params.name.trim();
    }
    if (typeof params.description === 'string') {
      updateSet.description = params.description;
    }
    if (params.envelopeMode === 'inherit' || params.envelopeMode === 'disabled') {
      updateSet.envelopeMode = params.envelopeMode;
    }
    if (params.item) {
      const fallback = buildDebugCaseItemFromDoc({ item: existing.item });
      updateSet.item = normalizeIncomingRequestItem(params.item as unknown as Record<string, unknown>, fallback);
    }
    if (params.preRequest) {
      updateSet.preRequest = { raw: params.preRequest.raw || '' };
    }
    if (params.afterRequest) {
      updateSet.afterRequest = { raw: params.afterRequest.raw || '' };
    }
    if (params.responseExample === null) {
      updateSet.responseExample = null;
    } else if (params.responseExample) {
      updateSet.responseExample = {
        statusCode: Number(params.responseExample.statusCode) || 200,
        contentType: params.responseExample.contentType || 'application/json',
        body: params.responseExample.body || '',
        savedAt: new Date(),
      };
    }

    const updated = await this.debugCaseModel.findOneAndUpdate(
      { _id, projectId, isEnabled: true },
      { $set: updateSet },
      { new: true }
    ).lean();
    return updated;
  }

  /**
   * 删除调试用例（软删除）
   */
  async deleteCase(params: DeleteDebugCaseDto) {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    await this.ensureCaseExists(projectId, _id);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    await this.debugCaseModel.updateOne(
      { _id, projectId, isEnabled: true },
      { $set: { isEnabled: false, maintainer: operator } }
    );
    return { _id };
  }

  /**
   * 将实时响应保存为当前用例的响应示例（1 对 1 覆盖更新）
   */
  async saveResponseExample(params: SaveDebugCaseResponseDto) {
    const { _id, projectId, statusCode, contentType = 'application/json', body } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    await this.ensureCaseExists(projectId, _id);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    const updated = await this.debugCaseModel.findOneAndUpdate(
      { _id, projectId, isEnabled: true },
      {
        $set: {
          responseExample: {
            statusCode: Number(statusCode) || 200,
            contentType: contentType || 'application/json',
            body: body ?? '',
            savedAt: new Date(),
          },
          maintainer: operator,
        },
      },
      { new: true }
    ).lean();

    return updated;
  }

  /**
   * 主动将当前用例字段同步对齐至最新接口文档（保留已有兼容参数值，不改动响应示例）
   */
  async syncCaseFields(params: SyncDebugCaseFieldsDto) {
    const { _id, projectId, currentItem } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    const existing = await this.ensureCaseExists(projectId, _id);
    const doc = await this.ensureDocExists(projectId, existing.docId);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    const docItem = buildDebugCaseItemFromDoc(doc);
    const sourceCaseItem = normalizeIncomingRequestItem(
      currentItem as unknown as Record<string, unknown> | undefined,
      buildDebugCaseItemFromDoc({ item: existing.item })
    );

    const alignedPaths = alignParamProperties(docItem.paths, sourceCaseItem.paths, false);
    const alignedQuery = alignParamProperties(docItem.queryParams, sourceCaseItem.queryParams, false);
    const alignedHeaders = alignParamProperties(docItem.headers, sourceCaseItem.headers, true);
    const alignedFormdata = alignParamProperties(docItem.requestBody.formdata, sourceCaseItem.requestBody.formdata, false);
    const alignedUrlencoded = alignParamProperties(docItem.requestBody.urlencoded, sourceCaseItem.requestBody.urlencoded, false);

    let alignedRawJson = docItem.requestBody.rawJson;
    if (docItem.requestBody.mode === 'json') {
      try {
        alignedRawJson = alignJson5WithDocTemplate(
          docItem.requestBody.rawJson,
          sourceCaseItem.requestBody.rawJson,
          doc.syncMeta?.requestFields
        );
      } catch (err) {
        throwError(1001, (err as Error).message || '请求体 JSON 格式有误，请修正后再同步字段');
      }
    }

    const alignedItem = {
      paths: alignedPaths,
      queryParams: alignedQuery,
      headers: alignedHeaders,
      contentType: docItem.contentType,
      requestBody: {
        mode: docItem.requestBody.mode,
        rawJson: alignedRawJson,
        formdata: alignedFormdata,
        urlencoded: alignedUrlencoded,
        raw: {
          data: sourceCaseItem.requestBody.raw.data || docItem.requestBody.raw.data,
          dataType: docItem.requestBody.raw.dataType,
        },
        binary: sourceCaseItem.requestBody.binary,
      },
    };

    const latestHash = doc.syncMeta?.lastOperationHash || '';
    const updated = await this.debugCaseModel.findOneAndUpdate(
      { _id, projectId, isEnabled: true },
      {
        $set: {
          item: alignedItem,
          baseContractHash: latestHash,
          ignoredContractHash: '',
          maintainer: operator,
        },
      },
      { new: true }
    ).lean();

    return updated;
  }

  /**
   * 忽略当前文档版本的更新提醒（下次文档再次变更时重新提示）
   */
  async ignoreUpdate(params: IgnoreDebugCaseUpdateDto) {
    const { _id, projectId } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    const existing = await this.ensureCaseExists(projectId, _id);
    const doc = await this.ensureDocExists(projectId, existing.docId);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    const updated = await this.debugCaseModel.findOneAndUpdate(
      { _id, projectId, isEnabled: true },
      {
        $set: {
          ignoredContractHash: doc.syncMeta?.lastOperationHash || '',
          maintainer: operator,
        },
      },
      { new: true }
    ).lean();

    return updated;
  }

  /**
   * 将指定调试用例设为（或取消）该接口服务端 Mock 的默认响应
   */
  async setDefaultMockCase(params: SetDefaultMockCaseDto) {
    const { _id, projectId, isDefaultMock = true } = params;
    await this.commonControl.checkDocOperationPermissions(projectId, 'readAndWrite');
    const existing = await this.ensureCaseExists(projectId, _id);
    const operator = this.ctx.tokenInfo?.loginName || 'user';

    if (isDefaultMock) {
      await this.debugCaseModel.updateMany(
        { projectId, docId: existing.docId, isEnabled: true, _id: { $ne: _id } },
        { $set: { isDefaultMock: false } }
      );
    }

    const updated = await this.debugCaseModel.findOneAndUpdate(
      { _id, projectId, isEnabled: true },
      {
        $set: {
          isDefaultMock: Boolean(isDefaultMock),
          maintainer: operator,
        },
      },
      { new: true }
    ).lean();

    return updated;
  }
}

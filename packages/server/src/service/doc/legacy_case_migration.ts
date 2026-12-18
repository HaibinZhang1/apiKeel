import { ReturnModelType } from '@typegoose/typegoose';
import { nanoid } from 'nanoid';
import { Doc } from '../../entity/doc/doc.js';
import { DocDebugCase } from '../../entity/doc/doc_debug_case.js';

export const normalizeBaseProperties = (list?: ReadonlyArray<Record<string, unknown>>) => {
  if (!Array.isArray(list)) return [];
  return list.map(item => ({
    _id: typeof item?._id === 'string' && item._id ? item._id : nanoid(),
    key: String(item?.key ?? ''),
    type: (typeof item?.type === 'string' && item.type ? item.type : 'string') as 'string' | 'number' | 'boolean' | 'array' | 'object' | 'file',
    description: String(item?.description ?? ''),
    value: String(item?.value ?? ''),
    required: Boolean(item?.required),
    select: item?.select !== false,
    fileValueType: (item?.fileValueType === 'var' ? 'var' : 'file') as 'var' | 'file',
  }));
};

export const buildDebugCaseItemFromDoc = (doc: { item?: Partial<Doc['item']> }) => {
  const item = doc.item;
  const body = item?.requestBody;
  return {
    paths: normalizeBaseProperties(item?.paths as unknown as ReadonlyArray<Record<string, unknown>> | undefined),
    queryParams: normalizeBaseProperties(item?.queryParams as unknown as ReadonlyArray<Record<string, unknown>> | undefined),
    headers: normalizeBaseProperties(item?.headers as unknown as ReadonlyArray<Record<string, unknown>> | undefined),
    contentType: item?.contentType || '',
    requestBody: {
      mode: body?.mode || 'json',
      rawJson: body?.rawJson || '',
      formdata: normalizeBaseProperties(body?.formdata as unknown as ReadonlyArray<Record<string, unknown>> | undefined),
      urlencoded: normalizeBaseProperties(body?.urlencoded as unknown as ReadonlyArray<Record<string, unknown>> | undefined),
      raw: {
        data: body?.raw?.data || '',
        dataType: body?.raw?.dataType || 'text/plain',
      },
      binary: {
        mode: body?.binary?.mode === 'var' ? ('var' as const) : ('file' as const),
        varValue: body?.binary?.varValue || '',
        binaryValue: {
          path: body?.binary?.binaryValue?.path || '',
          id: body?.binary?.binaryValue?.id || '',
          raw: body?.binary?.binaryValue?.raw || '',
        },
      },
    },
  };
};

export const extractInitialResponseExample = (doc: Partial<Doc>) => {
  const responses = doc.item?.responseParams;
  if (!Array.isArray(responses) || responses.length === 0) {
    return null;
  }
  const candidate = responses.find(r => Boolean(r?.value?.strJson?.trim() || r?.value?.text?.trim()));
  if (!candidate) {
    return null;
  }
  const body = candidate.value?.strJson?.trim()
    ? candidate.value.strJson
    : (candidate.value?.text || '');
  if (!body.trim()) {
    return null;
  }
  return {
    statusCode: Number(candidate.statusCode) || 200,
    contentType: candidate.value?.dataType || 'application/json',
    body,
    savedAt: doc.updatedAt ? new Date(doc.updatedAt) : new Date(),
  };
};

/**
 * 幂等地将历史托管接口（未标记 legacyCaseMigrated 的旧版本数据）自动迁移生成 1 条「默认调试用例」。
 * 使用原子条件更新抢占迁移标记，避免并发请求或定时同步产生重复默认用例。
 */
export const migrateLegacyManagedDocCase = async (
  docModel: ReturnModelType<typeof Doc>,
  debugCaseModel: ReturnModelType<typeof DocDebugCase>,
  doc: Partial<Doc> & { _id: unknown; projectId: string },
  operator = 'system'
): Promise<boolean> => {
  if (!doc || doc.isFolder || !doc.syncMeta?.managed || doc.syncMeta.legacyCaseMigrated) {
    return false;
  }

  const docId = String(doc._id);
  const claimed = await docModel.findOneAndUpdate(
    {
      _id: doc._id,
      projectId: doc.projectId,
      'syncMeta.managed': true,
      'syncMeta.legacyCaseMigrated': { $ne: true },
    },
    { $set: { 'syncMeta.legacyCaseMigrated': true } },
    { new: false }
  ).lean();

  if (!claimed) {
    return false;
  }

  const existingCount = await debugCaseModel.countDocuments({
    projectId: doc.projectId,
    docId,
    isEnabled: true,
  });
  if (existingCount > 0) {
    return false;
  }

  await debugCaseModel.create({
    projectId: doc.projectId,
    docId,
    operationKey: claimed.syncMeta?.operationKey || '',
    name: '默认调试用例',
    description: '由历史同步接口参数自动迁移生成',
    sort: Date.now(),
    baseContractHash: claimed.syncMeta?.lastOperationHash || '',
    ignoredContractHash: '',
    envelopeMode: claimed.envelopeMode === 'disabled' ? 'disabled' : 'inherit',
    item: buildDebugCaseItemFromDoc(claimed),
    preRequest: { raw: claimed.preRequest?.raw || '' },
    afterRequest: { raw: claimed.afterRequest?.raw || '' },
    responseExample: extractInitialResponseExample(claimed),
    creator: claimed.info?.maintainer || operator || 'system',
    maintainer: claimed.info?.maintainer || operator || 'system',
    isEnabled: true,
  });

  return true;
};

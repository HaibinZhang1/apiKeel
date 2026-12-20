import { defineStore } from 'pinia';
import { ref } from 'vue';
import { cloneDeep } from 'lodash-es';
import { request } from '@/api/api';
import { generateEmptyProperty } from '@/helper';
import type {
  CommonResponse,
  DocDebugCase,
  DocDebugCaseItem,
  DocDebugCaseResponseExample,
} from '@src/types';

export type DebugCaseListResponse = {
  rows: DocDebugCase[];
  latestContractHash: string;
  operationKey: string;
};

export type DebugCaseDraft = {
  name: string;
  description: string;
  envelopeMode: 'inherit' | 'disabled';
  item: DocDebugCaseItem;
  preRequest: { raw: string };
  afterRequest: { raw: string };
};

const ensureEditableArrays = (item: DocDebugCaseItem): DocDebugCaseItem => {
  const cloned = cloneDeep(item);
  if (!Array.isArray(cloned.paths)) cloned.paths = [];
  if (!Array.isArray(cloned.queryParams) || cloned.queryParams.length === 0) {
    cloned.queryParams = [generateEmptyProperty()];
  }
  if (!Array.isArray(cloned.headers) || cloned.headers.length === 0) {
    cloned.headers = [generateEmptyProperty()];
  }
  if (!cloned.requestBody) {
    cloned.requestBody = {
      mode: 'json',
      rawJson: '',
      formdata: [generateEmptyProperty()],
      urlencoded: [generateEmptyProperty()],
      raw: { data: '', dataType: 'text/plain' },
      binary: { mode: 'file', varValue: '', binaryValue: { path: '', raw: '', id: '' } },
    };
  }
  if (!Array.isArray(cloned.requestBody.formdata) || cloned.requestBody.formdata.length === 0) {
    cloned.requestBody.formdata = [generateEmptyProperty()];
  }
  if (!Array.isArray(cloned.requestBody.urlencoded) || cloned.requestBody.urlencoded.length === 0) {
    cloned.requestBody.urlencoded = [generateEmptyProperty()];
  }
  if (!cloned.requestBody.raw) {
    cloned.requestBody.raw = { data: '', dataType: 'text/plain' };
  }
  if (!cloned.requestBody.binary) {
    cloned.requestBody.binary = { mode: 'file', varValue: '', binaryValue: { path: '', raw: '', id: '' } };
  }
  return cloned;
};

const stripTrailingEmptyRows = (list: DocDebugCaseItem['headers']) => {
  return (list || []).filter(p => Boolean(p?.key?.trim() || p?.value?.trim()));
};

export const buildCleanItemPayload = (item: DocDebugCaseItem): DocDebugCaseItem => {
  const cloned = cloneDeep(item);
  cloned.paths = stripTrailingEmptyRows(cloned.paths);
  cloned.queryParams = stripTrailingEmptyRows(cloned.queryParams);
  cloned.headers = stripTrailingEmptyRows(cloned.headers);
  cloned.requestBody.formdata = stripTrailingEmptyRows(cloned.requestBody.formdata as DocDebugCaseItem['headers']);
  cloned.requestBody.urlencoded = stripTrailingEmptyRows(cloned.requestBody.urlencoded);
  return cloned;
};

const createDraftFromCase = (caseDoc: DocDebugCase): DebugCaseDraft => ({
  name: caseDoc.name,
  description: caseDoc.description || '',
  envelopeMode: caseDoc.envelopeMode === 'disabled' ? 'disabled' : 'inherit',
  item: ensureEditableArrays(caseDoc.item),
  preRequest: { raw: caseDoc.preRequest?.raw || '' },
  afterRequest: { raw: caseDoc.afterRequest?.raw || '' },
});

export const useDocDebugCase = defineStore('docDebugCase', () => {
  const casesByDocId = ref<Record<string, DocDebugCase[]>>({});
  const latestHashByDocId = ref<Record<string, string>>({});
  const activeCaseIdByDocId = ref<Record<string, string>>({});
  const draftByCaseId = ref<Record<string, DebugCaseDraft>>({});
  const dirtyByCaseId = ref<Record<string, boolean>>({});
  const loading = ref(false);
  const saving = ref(false);
  const syncingFields = ref(false);
  const savingResponse = ref(false);

  const getCases = (docId: string): DocDebugCase[] => casesByDocId.value[docId] || [];

  const getActiveCase = (docId: string): DocDebugCase | null => {
    const list = getCases(docId);
    if (list.length === 0) return null;
    const activeId = activeCaseIdByDocId.value[docId];
    return list.find(item => item._id === activeId) || list[0];
  };

  const setActiveCaseId = (docId: string, caseId: string): void => {
    activeCaseIdByDocId.value[docId] = caseId;
    const target = getCases(docId).find(c => c._id === caseId);
    if (target && !draftByCaseId.value[target._id]) {
      draftByCaseId.value[target._id] = createDraftFromCase(target);
      dirtyByCaseId.value[target._id] = false;
    }
  };

  const getOrInitDraft = (caseDoc: DocDebugCase): DebugCaseDraft => {
    if (!draftByCaseId.value[caseDoc._id]) {
      draftByCaseId.value[caseDoc._id] = createDraftFromCase(caseDoc);
      dirtyByCaseId.value[caseDoc._id] = false;
    }
    return draftByCaseId.value[caseDoc._id];
  };

  const markDirty = (caseId: string, dirty = true): void => {
    dirtyByCaseId.value[caseId] = dirty;
  };

  const isDirty = (caseId: string): boolean => Boolean(dirtyByCaseId.value[caseId]);

  const replaceCaseInList = (docId: string, updated: DocDebugCase, resetDraft = true): void => {
    const list = getCases(docId);
    const idx = list.findIndex(item => item._id === updated._id);
    if (idx !== -1) {
      list.splice(idx, 1, updated);
    } else {
      list.push(updated);
    }
    casesByDocId.value[docId] = [...list];
    if (resetDraft) {
      draftByCaseId.value[updated._id] = createDraftFromCase(updated);
      dirtyByCaseId.value[updated._id] = false;
    }
  };

  const loadCases = async (projectId: string, docId: string): Promise<DocDebugCase[]> => {
    loading.value = true;
    try {
      const res = await request.get<CommonResponse<DebugCaseListResponse>, CommonResponse<DebugCaseListResponse>>(
        '/api/project/debug_case/list',
        { params: { projectId, docId } }
      );
      const rows = res.data?.rows || [];
      casesByDocId.value[docId] = rows;
      latestHashByDocId.value[docId] = res.data?.latestContractHash || '';

      const currentActiveId = activeCaseIdByDocId.value[docId];
      const matched = rows.find(c => c._id === currentActiveId) || rows[0] || null;
      activeCaseIdByDocId.value[docId] = matched?._id || '';

      // 仅对未脏的用例刷新草稿，避免打断未保存输入
      for (const row of rows) {
        if (!dirtyByCaseId.value[row._id]) {
          draftByCaseId.value[row._id] = createDraftFromCase(row);
        }
      }
      return rows;
    } finally {
      loading.value = false;
    }
  };

  const createCase = async (payload: {
    projectId: string;
    docId: string;
    name: string;
    description?: string;
    fromCaseId?: string;
    envelopeMode?: 'inherit' | 'disabled';
    item?: DocDebugCaseItem;
  }): Promise<DocDebugCase> => {
    saving.value = true;
    try {
      const bodyPayload = {
        ...payload,
        item: payload.item ? buildCleanItemPayload(payload.item) : undefined,
      };
      const res = await request.post<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
        '/api/project/debug_case',
        bodyPayload
      );
      const created = res.data;
      replaceCaseInList(payload.docId, created, true);
      activeCaseIdByDocId.value[payload.docId] = created._id;
      return created;
    } finally {
      saving.value = false;
    }
  };

  const saveCase = async (projectId: string, docId: string, caseId: string, patch?: {
    name?: string;
    description?: string;
  }): Promise<DocDebugCase | null> => {
    const draft = draftByCaseId.value[caseId];
    const current = getCases(docId).find(c => c._id === caseId);
    if (!current || !draft) return null;

    saving.value = true;
    try {
      const res = await request.put<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
        '/api/project/debug_case',
        {
          _id: caseId,
          projectId,
          name: patch?.name ?? draft.name,
          description: patch?.description ?? draft.description,
          envelopeMode: draft.envelopeMode,
          item: buildCleanItemPayload(draft.item),
          preRequest: draft.preRequest,
          afterRequest: draft.afterRequest,
        }
      );
      replaceCaseInList(docId, res.data, true);
      return res.data;
    } finally {
      saving.value = false;
    }
  };

  const deleteCase = async (projectId: string, docId: string, caseId: string): Promise<void> => {
    saving.value = true;
    try {
      await request.delete('/api/project/debug_case', {
        data: { _id: caseId, projectId },
      });
      const nextList = getCases(docId).filter(item => item._id !== caseId);
      casesByDocId.value[docId] = nextList;
      delete draftByCaseId.value[caseId];
      delete dirtyByCaseId.value[caseId];
      if (activeCaseIdByDocId.value[docId] === caseId) {
        activeCaseIdByDocId.value[docId] = nextList[0]?._id || '';
      }
    } finally {
      saving.value = false;
    }
  };

  const saveResponseExample = async (
    projectId: string,
    docId: string,
    caseId: string,
    example: Pick<DocDebugCaseResponseExample, 'statusCode' | 'contentType' | 'body'>
  ): Promise<DocDebugCase> => {
    savingResponse.value = true;
    try {
      const res = await request.post<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
        '/api/project/debug_case/save_response',
        {
          _id: caseId,
          projectId,
          statusCode: example.statusCode,
          contentType: example.contentType,
          body: example.body,
        }
      );
      // 保存响应示例不重置未保存的请求草稿
      replaceCaseInList(docId, res.data, !dirtyByCaseId.value[caseId]);
      return res.data;
    } finally {
      savingResponse.value = false;
    }
  };

  const syncCaseFields = async (projectId: string, docId: string, caseId: string): Promise<DocDebugCase> => {
    syncingFields.value = true;
    try {
      const draft = draftByCaseId.value[caseId];
      const res = await request.post<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
        '/api/project/debug_case/sync_fields',
        {
          _id: caseId,
          projectId,
          currentItem: draft ? buildCleanItemPayload(draft.item) : undefined,
        }
      );
      replaceCaseInList(docId, res.data, true);
      return res.data;
    } finally {
      syncingFields.value = false;
    }
  };

  const ignoreUpdate = async (projectId: string, docId: string, caseId: string): Promise<DocDebugCase> => {
    const res = await request.post<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
      '/api/project/debug_case/ignore_update',
      {
        _id: caseId,
        projectId,
      }
    );
    replaceCaseInList(docId, res.data, !dirtyByCaseId.value[caseId]);
    return res.data;
  };

  const setDefaultMockCase = async (
    projectId: string,
    docId: string,
    caseId: string,
    isDefaultMock = true
  ): Promise<DocDebugCase> => {
    const res = await request.post<CommonResponse<DocDebugCase>, CommonResponse<DocDebugCase>>(
      '/api/project/debug_case/set_default_mock',
      {
        _id: caseId,
        projectId,
        isDefaultMock,
      }
    );
    const list = casesByDocId.value[docId] || [];
    casesByDocId.value[docId] = list.map((item) => {
      if (item._id === caseId) {
        return { ...item, isDefaultMock: Boolean(res.data.isDefaultMock) };
      }
      return isDefaultMock ? { ...item, isDefaultMock: false } : item;
    });
    return res.data;
  };

  return {
    casesByDocId,
    latestHashByDocId,
    activeCaseIdByDocId,
    draftByCaseId,
    dirtyByCaseId,
    loading,
    saving,
    syncingFields,
    savingResponse,
    getCases,
    getActiveCase,
    setActiveCaseId,
    getOrInitDraft,
    markDirty,
    isDirty,
    loadCases,
    createCase,
    saveCase,
    deleteCase,
    saveResponseExample,
    syncCaseFields,
    ignoreUpdate,
    setDefaultMockCase,
  };
});

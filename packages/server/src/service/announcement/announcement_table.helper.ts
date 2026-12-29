import dayjs from 'dayjs';
import { nanoid } from 'nanoid';
import * as XLSX from 'xlsx';
import type {
  Announcement,
  AnnouncementConfirmMode,
  AnnouncementInteractiveTable,
  AnnouncementReplyMode,
  AnnouncementResponseVisibility,
  FillableFieldType,
  InteractiveTableColumn,
  InteractiveTableRow,
  TableRowResponseMode,
} from '../../entity/announcement/announcement.js';
import type {
  TableFieldValue,
  TableRowResponseStatus,
} from '../../entity/announcement/announcement_table_response.js';
import { throwError } from '../../utils/utils.js';

export const MAX_INTERACTIVE_TABLES = 5;
export const MAX_TABLE_COLUMNS = 25;
export const MAX_TABLE_ROWS = 500;
export const MAX_SELECT_OPTIONS = 50;

const VALID_FIELD_TYPES = new Set<FillableFieldType>([
  'text',
  'textarea',
  'select',
  'multiSelect',
  'date',
  'number',
  'boolean',
]);

const VALID_ROW_MODES = new Set<TableRowResponseMode>([
  'multi_user',
  'single_claim',
]);

export const resolveEffectiveConfirmMode = (
  ann: Pick<Announcement, 'confirmMode' | 'forcePopup'>
): AnnouncementConfirmMode => {
  if (
    ann.confirmMode === 'none' ||
    ann.confirmMode === 'optional' ||
    ann.confirmMode === 'required'
  ) {
    return ann.confirmMode;
  }
  return ann.forcePopup ? 'required' : 'none';
};

export const resolveEffectiveReplyMode = (
  ann: Pick<Announcement, 'replyMode'>
): AnnouncementReplyMode => {
  if (
    ann.replyMode === 'disabled' ||
    ann.replyMode === 'optional' ||
    ann.replyMode === 'required'
  ) {
    return ann.replyMode;
  }
  return 'disabled';
};

export const resolveEffectiveResponseVisibility = (
  ann: Pick<Announcement, 'responseVisibility'>
): AnnouncementResponseVisibility => {
  return ann.responseVisibility === 'admin_only'
    ? 'admin_only'
    : 'all_recipients';
};

export interface ExistingTableResponseUsage {
  tableIdsWithResponses: Set<string>;
  rowKeysWithResponses: Set<string>; // `${tableId}:${rowId}`
  colKeysWithValues: Set<string>; // `${tableId}:${colId}`
}

const shallowEqualCells = (
  a: Record<string, string> | undefined,
  b: Record<string, string> | undefined
): boolean => {
  const objA = a || {};
  const objB = b || {};
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (const key of keysA) {
    if ((objA[key] ?? '') !== (objB[key] ?? '')) {
      return false;
    }
  }
  return true;
};

export const normalizeAndValidateInteractiveTables = (
  rawTables: AnnouncementInteractiveTable[] | undefined,
  options?: {
    requireAtLeastOneRow?: boolean;
    existingTables?: AnnouncementInteractiveTable[];
    usage?: ExistingTableResponseUsage;
  }
): AnnouncementInteractiveTable[] => {
  if (!Array.isArray(rawTables) || rawTables.length === 0) {
    if (options?.usage && options.usage.tableIdsWithResponses.size > 0) {
      throwError(1003, '已有用户提交了表格核对记录，不能直接删除已收集数据的表格');
    }
    return [];
  }
  if (rawTables.length > MAX_INTERACTIVE_TABLES) {
    throwError(1003, `单条公告最多支持配置 ${MAX_INTERACTIVE_TABLES} 张可回填表格`);
  }

  const existingTableMap = new Map<string, AnnouncementInteractiveTable>();
  for (const tbl of options?.existingTables || []) {
    if (tbl?.tableId) {
      existingTableMap.set(tbl.tableId, tbl);
    }
  }

  const usedTableIds = new Set<string>();
  const normalizedTables: AnnouncementInteractiveTable[] = [];

  for (let tIdx = 0; tIdx < rawTables.length; tIdx += 1) {
    const rawTable = rawTables[tIdx];
    if (!rawTable || typeof rawTable !== 'object') {
      throwError(1003, `第 ${tIdx + 1} 张表格配置格式不正确`);
    }
    const rawTableId = String(rawTable.tableId || '').trim();
    const tableId = rawTableId || `tbl_${nanoid(8)}`;
    if (tableId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(tableId)) {
      throwError(1003, `第 ${tIdx + 1} 张表格ID格式不正确`);
    }
    if (usedTableIds.has(tableId)) {
      throwError(1003, `存在重复的表格ID：${tableId}`);
    }
    usedTableIds.add(tableId);

    const title = String(rawTable.title || '').trim() || `数据核对表 ${tIdx + 1}`;
    if (title.length > 100) {
      throwError(1003, `表格「${title.slice(0, 20)}」标题不能超过100字符`);
    }
    const description = String(rawTable.description || '').trim().slice(0, 300);
    const rowResponseMode: TableRowResponseMode = VALID_ROW_MODES.has(
      rawTable.rowResponseMode
    )
      ? rawTable.rowResponseMode
      : 'multi_user';
    const requireReplyOnIssue = rawTable.requireReplyOnIssue !== false;
    const responderTargetType =
      rawTable.responderTargetType === 'users' ? 'users' : 'all';
    const responderUserIds = responderTargetType === 'users'
      ? Array.from(
        new Set(
          (Array.isArray(rawTable.responderUserIds) ? rawTable.responderUserIds : [])
            .map(id => String(id || '').trim())
            .filter(Boolean)
        )
      ).slice(0, 1000)
      : [];
    if (responderTargetType === 'users' && responderUserIds.length === 0) {
      throwError(1003, `表格「${title}」指定答复人时至少选择 1 位成员`);
    }

    const rawColumns = Array.isArray(rawTable.columns) ? rawTable.columns : [];
    if (rawColumns.length === 0) {
      throwError(1003, `表格「${title}」至少需要配置 1 列`);
    }
    if (rawColumns.length > MAX_TABLE_COLUMNS) {
      throwError(1003, `表格「${title}」最多支持 ${MAX_TABLE_COLUMNS} 列`);
    }

    const existingTable = existingTableMap.get(tableId);
    const existingColMap = new Map<string, InteractiveTableColumn>();
    for (const col of existingTable?.columns || []) {
      existingColMap.set(col.colId, col);
    }

    const usedColIds = new Set<string>();
    const normalizedColumns: InteractiveTableColumn[] = [];
    const displayColIds = new Set<string>();

    for (let cIdx = 0; cIdx < rawColumns.length; cIdx += 1) {
      const rawCol = rawColumns[cIdx];
      if (!rawCol || typeof rawCol !== 'object') {
        throwError(1003, `表格「${title}」第 ${cIdx + 1} 列配置格式不正确`);
      }
      const rawColId = String(rawCol.colId || '').trim();
      const colId = rawColId || `col_${nanoid(8)}`;
      if (colId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(colId)) {
        throwError(1003, `表格「${title}」列ID格式不正确`);
      }
      if (usedColIds.has(colId)) {
        throwError(1003, `表格「${title}」存在重复的列ID`);
      }
      usedColIds.add(colId);

      const label = String(rawCol.label || '').trim();
      if (!label || label.length > 60) {
        throwError(1003, `表格「${title}」第 ${cIdx + 1} 列标题不能为空且不超过60字符`);
      }
      const role = rawCol.role === 'fillable' ? 'fillable' : 'display';
      const fieldType: FillableFieldType =
        role === 'fillable' && rawCol.fieldType && VALID_FIELD_TYPES.has(rawCol.fieldType)
          ? rawCol.fieldType
          : 'text';

      const prevCol = existingColMap.get(colId);
      const colHasSubmittedData = Boolean(
        options?.usage?.colKeysWithValues.has(`${tableId}:${colId}`)
      );
      if (prevCol && colHasSubmittedData) {
        if (prevCol.role !== role) {
          throwError(1003, `表格「${title}」的列「${label}」已有用户回填数据，不能切换只读/回填类型`);
        }
        if (role === 'fillable' && (prevCol.fieldType || 'text') !== fieldType) {
          throwError(1003, `表格「${title}」的回填列「${label}」已有用户填报数据，不能修改字段类型`);
        }
      }

      let colOptions: string[] = [];
      if (role === 'fillable' && (fieldType === 'select' || fieldType === 'multiSelect')) {
        const cleaned = Array.from(
          new Set(
            (Array.isArray(rawCol.options) ? rawCol.options : [])
              .map(opt => String(opt || '').trim())
              .filter(Boolean)
          )
        );
        if (cleaned.length === 0) {
          throwError(1003, `表格「${title}」的下拉列「${label}」至少需要配置 1 个选项`);
        }
        if (cleaned.length > MAX_SELECT_OPTIONS) {
          throwError(1003, `表格「${title}」的下拉列「${label}」最多支持 ${MAX_SELECT_OPTIONS} 个选项`);
        }
        colOptions = cleaned;
      }

      const rawWidth = Number(rawCol.width);
      const width =
        Number.isFinite(rawWidth) && rawWidth >= 60 && rawWidth <= 600
          ? Math.round(rawWidth)
          : undefined;

      if (role === 'display') {
        displayColIds.add(colId);
      }

      normalizedColumns.push({
        colId,
        label,
        role,
        fieldType: role === 'fillable' ? fieldType : undefined,
        required: role === 'fillable' ? Boolean(rawCol.required) : false,
        options: colOptions,
        placeholder: String(rawCol.placeholder || '').trim().slice(0, 120),
        width,
      });
    }

    if (displayColIds.size === 0) {
      throwError(1003, `表格「${title}」至少需要包含 1 列只读业务数据列`);
    }

    // 校验已填报的回填列未被删除
    if (existingTable && options?.usage) {
      for (const prevCol of existingTable.columns || []) {
        if (
          prevCol.role === 'fillable' &&
          !usedColIds.has(prevCol.colId) &&
          options.usage.colKeysWithValues.has(`${tableId}:${prevCol.colId}`)
        ) {
          throwError(
            1003,
            `表格「${title}」的回填列「${prevCol.label}」已有用户提交数据，不能删除`
          );
        }
      }
    }

    const rawRows = Array.isArray(rawTable.rows) ? rawTable.rows : [];
    if (rawRows.length > MAX_TABLE_ROWS) {
      throwError(1003, `表格「${title}」最多支持 ${MAX_TABLE_ROWS} 行数据`);
    }

    const existingRowMap = new Map<string, InteractiveTableRow>();
    for (const row of existingTable?.rows || []) {
      existingRowMap.set(row.rowId, row);
    }

    const usedRowIds = new Set<string>();
    const normalizedRows: InteractiveTableRow[] = [];
    const now = new Date();

    for (let rIdx = 0; rIdx < rawRows.length; rIdx += 1) {
      const rawRow = rawRows[rIdx];
      if (!rawRow || typeof rawRow !== 'object') {
        throwError(1003, `表格「${title}」第 ${rIdx + 1} 行格式不正确`);
      }
      const rawRowId = String(rawRow.rowId || '').trim();
      const rowId = rawRowId || `row_${nanoid(8)}`;
      if (rowId.length > 64 || !/^[a-zA-Z0-9_-]+$/.test(rowId)) {
        throwError(1003, `表格「${title}」行ID格式不正确`);
      }
      if (usedRowIds.has(rowId)) {
        throwError(1003, `表格「${title}」存在重复的行ID`);
      }
      usedRowIds.add(rowId);

      const cells: Record<string, string> = {};
      const rawCells = rawRow.cells && typeof rawRow.cells === 'object' ? rawRow.cells : {};
      for (const colId of displayColIds) {
        const rawVal = rawCells[colId];
        cells[colId] = rawVal === undefined || rawVal === null
          ? ''
          : String(rawVal).trim().slice(0, 1000);
      }

      const assigneeUserIds = Array.from(
        new Set(
          (Array.isArray(rawRow.assigneeUserIds) ? rawRow.assigneeUserIds : [])
            .map(id => String(id || '').trim())
            .filter(Boolean)
        )
      ).slice(0, 50);

      const prevRow = existingRowMap.get(rowId);
      const changed = prevRow ? !shallowEqualCells(prevRow.cells, cells) : false;

      normalizedRows.push({
        rowId,
        cells,
        assigneeUserIds,
        assigneeUserSnapshots: Array.isArray(rawRow.assigneeUserSnapshots)
          ? rawRow.assigneeUserSnapshots
          : [],
        isArchived: Boolean(rawRow.isArchived),
        updatedAt: changed ? now : prevRow?.updatedAt,
      });
    }

    // 保护已有用户提交记录的基底行：不允许直接物理删除，建议归档
    if (existingTable && options?.usage) {
      for (const prevRow of existingTable.rows || []) {
        if (
          !usedRowIds.has(prevRow.rowId) &&
          options.usage.rowKeysWithResponses.has(`${tableId}:${prevRow.rowId}`)
        ) {
          throwError(
            1003,
            `表格「${title}」中存在已有用户确认/回复的数据行，禁止物理删除，请改为「归档」该行`
          );
        }
      }
    }

    const activeRowCount = normalizedRows.filter(row => !row.isArchived).length;
    if (options?.requireAtLeastOneRow && activeRowCount === 0) {
      throwError(1003, `表格「${title}」发布前至少需要 1 行有效数据`);
    }

    normalizedTables.push({
      tableId,
      title,
      description,
      rowResponseMode,
      requireReplyOnIssue,
      responderTargetType,
      responderUserIds,
      responderUserSnapshots: Array.isArray(rawTable.responderUserSnapshots)
        ? rawTable.responderUserSnapshots
        : [],
      columns: normalizedColumns,
      rows: normalizedRows,
    });
  }

  // 校验已有提交记录的表格不能被整表移除
  if (options?.usage) {
    for (const prevTableId of options.usage.tableIdsWithResponses) {
      if (!usedTableIds.has(prevTableId)) {
        throwError(1003, '已有用户提交了表格核对记录，禁止删除该表格');
      }
    }
  }

  return normalizedTables;
};

export const validateAndNormalizeRowResponseInput = (
  table: AnnouncementInteractiveTable,
  status: TableRowResponseStatus,
  rawFieldValues: Record<string, TableFieldValue> | undefined,
  rawReplyText: string | undefined
): {
  replyText: string;
  fieldValues: Record<string, TableFieldValue>;
} => {
  const replyText = String(rawReplyText || '').trim();
  if (replyText.length > 1000) {
    throwError(1003, '行回复内容不能超过 1000 字符');
  }
  if (status === 'issue' && table.requireReplyOnIssue !== false && !replyText) {
    throwError(1003, '标记为「有问题/需沟通」时，请填写具体原因或说明');
  }

  const inputMap =
    rawFieldValues && typeof rawFieldValues === 'object' ? rawFieldValues : {};
  const normalizedValues: Record<string, TableFieldValue> = {};

  for (const col of table.columns || []) {
    if (col.role !== 'fillable') continue;
    const fieldType: FillableFieldType = col.fieldType || 'text';
    const rawVal = inputMap[col.colId];
    // 报“有问题”时不强卡自定义回填列的必填，让用户可以直接反馈异常原因
    const mustFill = Boolean(col.required) && status === 'confirmed';

    if (fieldType === 'boolean') {
      if (rawVal === undefined || rawVal === null || rawVal === '') {
        if (mustFill) {
          throwError(1003, `请填写必填项「${col.label}」`);
        }
        continue;
      }
      if (typeof rawVal === 'boolean') {
        normalizedValues[col.colId] = rawVal;
      } else if (rawVal === 'true' || rawVal === 1) {
        normalizedValues[col.colId] = true;
      } else if (rawVal === 'false' || rawVal === 0) {
        normalizedValues[col.colId] = false;
      } else {
        throwError(1003, `「${col.label}」字段格式不正确`);
      }
      continue;
    }

    if (fieldType === 'number') {
      if (rawVal === undefined || rawVal === null || rawVal === '') {
        if (mustFill) {
          throwError(1003, `请填写必填项「${col.label}」`);
        }
        continue;
      }
      const parsed = Number(rawVal);
      if (!Number.isFinite(parsed)) {
        throwError(1003, `「${col.label}」必须为合法数字`);
      }
      normalizedValues[col.colId] = parsed;
      continue;
    }

    if (fieldType === 'multiSelect') {
      const list = Array.isArray(rawVal)
        ? Array.from(new Set(rawVal.map(item => String(item || '').trim()).filter(Boolean)))
        : [];
      if (list.length === 0) {
        if (mustFill) {
          throwError(1003, `请至少选择一项「${col.label}」`);
        }
        continue;
      }
      const allowedSet = new Set(col.options || []);
      for (const item of list) {
        if (!allowedSet.has(item)) {
          throwError(1003, `「${col.label}」包含无效选项：${item}`);
        }
      }
      normalizedValues[col.colId] = list;
      continue;
    }

    const strVal = rawVal === undefined || rawVal === null ? '' : String(rawVal).trim();
    if (!strVal) {
      if (mustFill) {
        throwError(1003, `请填写必填项「${col.label}」`);
      }
      continue;
    }

    if (fieldType === 'select') {
      const allowedSet = new Set(col.options || []);
      if (!allowedSet.has(strVal)) {
        throwError(1003, `「${col.label}」所选值不在可选范围内`);
      }
      normalizedValues[col.colId] = strVal;
    } else if (fieldType === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(strVal) && Number.isNaN(Date.parse(strVal))) {
        throwError(1003, `「${col.label}」日期格式不正确`);
      }
      normalizedValues[col.colId] = strVal.slice(0, 32);
    } else if (fieldType === 'textarea') {
      if (strVal.length > 1000) {
        throwError(1003, `「${col.label}」不能超过 1000 字符`);
      }
      normalizedValues[col.colId] = strVal;
    } else {
      if (strVal.length > 300) {
        throwError(1003, `「${col.label}」不能超过 300 字符`);
      }
      normalizedValues[col.colId] = strVal;
    }
  }

  return {
    replyText,
    fieldValues: normalizedValues,
  };
};

// 防 Excel 公式注入（CSV/XLSX Formula Injection）
export const sanitizeExcelCell = (value: unknown): string | number => {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'boolean') return value ? '是' : '否';
  if (Array.isArray(value)) {
    return sanitizeExcelCell(value.join('、'));
  }
  const str = String(value).split('\0').join('');
  if (/^[\s]*[=+\-@]/.test(str)) {
    return `'${str}`;
  }
  return str;
};

const sanitizeSheetName = (raw: string, usedNames: Set<string>): string => {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '_').trim() || 'Sheet';
  const base = cleaned.slice(0, 28);
  let candidate = base;
  let seq = 2;
  while (usedNames.has(candidate)) {
    const suffix = `_${seq}`;
    candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    seq += 1;
  }
  usedNames.add(candidate);
  return candidate;
};

const formatDateTimeCell = (value?: Date | string | null): string => {
  if (!value) return '';
  const d = dayjs(value);
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm:ss') : '';
};

const formatConfirmStatusLabel = (
  status?: string,
  isConfirmed?: boolean
): string => {
  if (status === 'issue') return '有问题/需沟通';
  if (status === 'not_applicable') return '确认已知晓（无涉及条目）';
  if (status === 'confirmed' || isConfirmed) return '已确认';
  return '未确认';
};

export interface SummaryMemberExportItem {
  userName: string;
  groupNames: string[];
  isReplyTarget: boolean;
  isRead: boolean;
  isConfirmed: boolean;
  confirmStatus: string;
  replyText: string;
  tableRespondedCount: number;
  tableIssueCount: number;
  confirmedAt?: Date | string | null;
  readAt?: Date | string | null;
}

export interface SummaryTableResponseExportItem {
  userName: string;
  groupNames: string[];
  status: TableRowResponseStatus;
  replyText: string;
  fieldValues: Record<string, TableFieldValue>;
  updatedAt?: Date | string | null;
}

export interface SummaryTableExportItem {
  tableId: string;
  title: string;
  responderTargetType?: 'all' | 'users';
  responderUserSnapshots?: Array<{ userId: string; userName: string }>;
  columns: InteractiveTableColumn[];
  rows: Array<{
    rowId: string;
    cells: Record<string, string>;
    assigneeUserSnapshots?: Array<{ userId: string; userName: string }>;
    isArchived?: boolean;
    responses: SummaryTableResponseExportItem[];
  }>;
}

export const buildAnnouncementSummaryExcelBuffer = (params: {
  announcementTitle: string;
  members: SummaryMemberExportItem[];
  tables: SummaryTableExportItem[];
}): Buffer => {
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  // Sheet 1: 人员确认与未确认名单
  const memberRows = params.members.map((member, index) => ({
    序号: index + 1,
    用户名: sanitizeExcelCell(member.userName),
    所属团队: sanitizeExcelCell(member.groupNames.join('、') || '-'),
    答复要求: member.isReplyTarget ? '需确认/答复' : '仅阅览',
    阅读状态: member.isRead ? '已读' : '未读',
    公告确认状态: member.isReplyTarget
      ? formatConfirmStatusLabel(member.confirmStatus, member.isConfirmed)
      : '仅阅览',
    公告答复: sanitizeExcelCell(member.replyText),
    表格核对条数: member.tableRespondedCount,
    标记有问题条数: member.tableIssueCount,
    确认时间: formatDateTimeCell(member.confirmedAt),
    阅读时间: formatDateTimeCell(member.readAt),
  }));
  const memberSheet = XLSX.utils.json_to_sheet(
    memberRows.length > 0
      ? memberRows
      : [{ 序号: '', 用户名: '暂无目标成员', 所属团队: '', 答复要求: '', 阅读状态: '', 公告确认状态: '', 公告答复: '', 表格核对条数: 0, 标记有问题条数: 0, 确认时间: '', 阅读时间: '' }]
  );
  memberSheet['!cols'] = [
    { wch: 8 },
    { wch: 18 },
    { wch: 24 },
    { wch: 14 },
    { wch: 10 },
    { wch: 22 },
    { wch: 36 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
    { wch: 20 },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    memberSheet,
    sanitizeSheetName('人员确认汇总', usedSheetNames)
  );

  // Sheet 2+: 每张可回填表格的平铺核对明细
  params.tables.forEach((table, tableIdx) => {
    const displayCols = table.columns.filter(c => c.role === 'display');
    const fillableCols = table.columns.filter(c => c.role === 'fillable');
    const sheetRows: Record<string, string | number>[] = [];

    table.rows.forEach((row, rowIdx) => {
      const baseFields: Record<string, string | number> = {
        行号: rowIdx + 1,
      };
      for (const col of displayCols) {
        baseFields[col.label] = sanitizeExcelCell(row.cells?.[col.colId] ?? '');
      }
      const rowAssigneeNames = (row.assigneeUserSnapshots || [])
        .map(u => u.userName)
        .filter(Boolean);
      const tableResponderNames = (table.responderUserSnapshots || [])
        .map(u => u.userName)
        .filter(Boolean);
      baseFields['指定答复人'] = sanitizeExcelCell(
        rowAssigneeNames.length > 0
          ? rowAssigneeNames.join('、')
          : table.responderTargetType === 'users' && tableResponderNames.length > 0
            ? `（本表指定）${tableResponderNames.join('、')}`
            : '跟随公告范围'
      );
      baseFields['条目状态'] = row.isArchived ? '已归档' : '生效中';

      if (row.responses.length === 0) {
        const emptyRecord: Record<string, string | number> = {
          ...baseFields,
          反馈人: '（暂无人员确认）',
          所属团队: '',
          确认态度: '未确认',
        };
        for (const col of fillableCols) {
          emptyRecord[col.label] = '';
        }
        emptyRecord['回复说明'] = '';
        emptyRecord['反馈时间'] = '';
        sheetRows.push(emptyRecord);
      } else {
        for (const resp of row.responses) {
          const item: Record<string, string | number> = {
            ...baseFields,
            反馈人: sanitizeExcelCell(resp.userName),
            所属团队: sanitizeExcelCell(resp.groupNames.join('、') || '-'),
            确认态度: resp.status === 'issue' ? '有问题/需沟通' : '已确认',
          };
          for (const col of fillableCols) {
            item[col.label] = sanitizeExcelCell(resp.fieldValues?.[col.colId]);
          }
          item['回复说明'] = sanitizeExcelCell(resp.replyText);
          item['反馈时间'] = formatDateTimeCell(resp.updatedAt);
          sheetRows.push(item);
        }
      }
    });

    const tableSheet = XLSX.utils.json_to_sheet(
      sheetRows.length > 0 ? sheetRows : [{ 提示: '该表格暂无数据行' }]
    );
    const sheetName = sanitizeSheetName(
      `表${tableIdx + 1}_${table.title}`,
      usedSheetNames
    );
    XLSX.utils.book_append_sheet(wb, tableSheet, sheetName);
  });

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
};

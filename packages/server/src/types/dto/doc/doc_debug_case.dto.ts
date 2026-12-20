import { Rule, RuleType, getSchema } from '@midwayjs/validate';

const propertyItemSchema = RuleType.object({
  _id: RuleType.string().allow(''),
  key: RuleType.string().allow(''),
  type: RuleType.string().allow(''),
  description: RuleType.string().allow(''),
  value: RuleType.string().allow(''),
  required: RuleType.boolean(),
  select: RuleType.boolean(),
  fileValueType: RuleType.string().allow(''),
}).unknown(true);

export class DebugCaseResponseExampleDto {
  @Rule(RuleType.number().integer().min(100).max(599).default(200))
    statusCode: number;

  @Rule(RuleType.string().allow('').max(200).default('application/json'))
    contentType: string;

  @Rule(RuleType.string().allow('').max(2 * 1024 * 1024).default(''))
    body: string;
}

export class DebugCaseRequestItemDto {
  @Rule(RuleType.array().items(propertyItemSchema).default([]))
    paths?: Record<string, unknown>[];

  @Rule(RuleType.array().items(propertyItemSchema).default([]))
    queryParams?: Record<string, unknown>[];

  @Rule(RuleType.array().items(propertyItemSchema).default([]))
    headers?: Record<string, unknown>[];

  @Rule(RuleType.string().allow('').max(200).default(''))
    contentType?: string;

  @Rule(RuleType.object().unknown(true))
    requestBody?: Record<string, unknown>;
}

export class ListDebugCasesDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    docId: string;
}

export class CreateDebugCaseDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    docId: string;

  @Rule(RuleType.string().trim().min(1).max(100).required())
    name: string;

  @Rule(RuleType.string().allow('').max(2000).default(''))
    description?: string;

  /**
   * 可选：从已有用例复制创建
   */
  @Rule(RuleType.string().allow(''))
    fromCaseId?: string;

  @Rule(RuleType.string().valid('inherit', 'disabled').default('inherit'))
    envelopeMode?: 'inherit' | 'disabled';

  @Rule(getSchema(DebugCaseRequestItemDto))
    item?: DebugCaseRequestItemDto;

  @Rule(RuleType.object({ raw: RuleType.string().allow('') }).unknown(true))
    preRequest?: { raw: string };

  @Rule(RuleType.object({ raw: RuleType.string().allow('') }).unknown(true))
    afterRequest?: { raw: string };

  @Rule(getSchema(DebugCaseResponseExampleDto).allow(null))
    responseExample?: DebugCaseResponseExampleDto | null;
}

export class UpdateDebugCaseDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().trim().min(1).max(100))
    name?: string;

  @Rule(RuleType.string().allow('').max(2000))
    description?: string;

  @Rule(RuleType.string().valid('inherit', 'disabled'))
    envelopeMode?: 'inherit' | 'disabled';

  @Rule(getSchema(DebugCaseRequestItemDto))
    item?: DebugCaseRequestItemDto;

  @Rule(RuleType.object({ raw: RuleType.string().allow('') }).unknown(true))
    preRequest?: { raw: string };

  @Rule(RuleType.object({ raw: RuleType.string().allow('') }).unknown(true))
    afterRequest?: { raw: string };

  @Rule(getSchema(DebugCaseResponseExampleDto).allow(null))
    responseExample?: DebugCaseResponseExampleDto | null;
}

export class DeleteDebugCaseDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;
}

export class SaveDebugCaseResponseDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.number().integer().min(100).max(599).required())
    statusCode: number;

  @Rule(RuleType.string().allow('').max(200).default('application/json'))
    contentType?: string;

  @Rule(RuleType.string().allow('').max(2 * 1024 * 1024).default(''))
    body: string;
}

export class SyncDebugCaseFieldsDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;

  /**
   * 可选：前端编辑区尚未保存的当前数据，用于同步字段时保留最新输入
   */
  @Rule(getSchema(DebugCaseRequestItemDto))
    currentItem?: DebugCaseRequestItemDto;
}

export class IgnoreDebugCaseUpdateDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;
}

export class SetDefaultMockCaseDto {
  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.boolean().default(true))
    isDefaultMock?: boolean;
}

import { Rule, RuleType, getSchema } from '@midwayjs/validate';

export class MockResponseHeaderItemDto {
  @Rule(RuleType.string().allow('').max(128))
    key: string;

  @Rule(RuleType.string().allow('').max(2048))
    value: string;

  @Rule(RuleType.boolean().default(true))
    enabled?: boolean;
}

export class MockResponseCustomVariableDto {
  @Rule(RuleType.string().allow('').max(64))
    key: string;

  @Rule(RuleType.string().valid('static', 'template').default('template'))
    mode?: 'static' | 'template';

  @Rule(RuleType.string().allow('').max(4000))
    value: string;

  @Rule(RuleType.string().valid('string', 'number', 'boolean', 'json', 'auto').default('string'))
    valueType?: 'string' | 'number' | 'boolean' | 'json' | 'auto';

  @Rule(RuleType.boolean().default(true))
    enabled?: boolean;

  @Rule(RuleType.string().allow('').max(200).default(''))
    description?: string;
}

export class MockResponseEnvelopeConfigDto {
  @Rule(RuleType.boolean().default(false))
    enabled: boolean;

  @Rule(RuleType.string().valid('threeLayer', 'customTemplate').default('threeLayer'))
    mode?: 'threeLayer' | 'customTemplate';

  @Rule(RuleType.string().trim().allow('').max(64).default('Asia/Shanghai'))
    timezone?: string;

  @Rule(RuleType.string().trim().allow('').max(64).default('commonHeader'))
    commonHeaderField?: string;

  @Rule(RuleType.string().trim().allow('').max(64).default('bizHeader'))
    bizHeaderField?: string;

  @Rule(RuleType.string().trim().min(1).max(64).default('bizBody'))
    bodyField: string;

  @Rule(RuleType.string().allow('').max(20000).default('{}'))
    commonHeaderTemplate: string;

  @Rule(RuleType.string().allow('').max(20000).default('{}'))
    bizHeaderTemplate: string;

  @Rule(RuleType.string().allow('').max(40000).default(''))
    customEnvelopeTemplate?: string;

  @Rule(RuleType.array().items(getSchema(MockResponseHeaderItemDto)).max(50).default([]))
    httpHeaders?: MockResponseHeaderItemDto[];

  @Rule(RuleType.array().items(getSchema(MockResponseCustomVariableDto)).max(60).default([]))
    customVariables?: MockResponseCustomVariableDto[];

  @Rule(RuleType.boolean().default(true))
    autoDetectWrapped: boolean;
}

export class GetProjectMockConfigDto {
  @Rule(RuleType.string().required())
    projectId: string;
}

export class SaveProjectMockConfigDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.boolean().default(false))
    enabled: boolean;

  /**
   * 可选 Token：传入 '******' 表示保持原值不变；传空字符串表示清空免 Token
   */
  @Rule(RuleType.string().allow('').max(256).default(''))
    token?: string;

  @Rule(RuleType.boolean().default(true))
    fallbackToDebugCase?: boolean;

  @Rule(RuleType.boolean().default(true))
    fallbackToDocSchema?: boolean;

  @Rule(getSchema(MockResponseEnvelopeConfigDto))
    responseEnvelope?: MockResponseEnvelopeConfigDto;
}

export class GetServerMockLogsDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().allow('').default(''))
    mockNodeId?: string;

  @Rule(RuleType.string().allow('').default(''))
    keyword?: string;

  @Rule(RuleType.string().allow('').default(''))
    method?: string;

  @Rule(RuleType.string().allow('').default(''))
    matchedSource?: string;

  @Rule(RuleType.number().integer().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().integer().min(1).max(100).default(20))
    pageSize?: number;
}

export class ClearServerMockLogsDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().allow('').default(''))
    mockNodeId?: string;
}

export class ToggleHttpMockServerDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    _id: string;

  @Rule(RuleType.boolean().required())
    serverEnabled: boolean;
}

export class CreateHttpMockFromDocDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    docId: string;

  @Rule(RuleType.string().trim().allow('').max(100).default(''))
    name?: string;
}

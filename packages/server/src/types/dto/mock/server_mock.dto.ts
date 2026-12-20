import { Rule, RuleType, getSchema } from '@midwayjs/validate';

export class MockResponseEnvelopeConfigDto {
  @Rule(RuleType.boolean().default(false))
    enabled: boolean;

  @Rule(RuleType.string().trim().min(1).max(64).default('bizBody'))
    bodyField: string;

  @Rule(RuleType.string().allow('').max(20000).default('{}'))
    commonHeaderTemplate: string;

  @Rule(RuleType.string().allow('').max(20000).default('{}'))
    bizHeaderTemplate: string;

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

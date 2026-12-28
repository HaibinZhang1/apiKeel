import { Rule, RuleType, getSchema } from '@midwayjs/validate';

export class SyncHeaderItemDto {
  @Rule(RuleType.string().allow('').max(128))
    key: string;

  @Rule(RuleType.string().allow('').max(2048))
    value: string;

  @Rule(RuleType.boolean().default(true))
    enabled?: boolean;
}

export class EnvelopeHttpHeaderItemDto {
  @Rule(RuleType.string().allow('').max(128))
    key: string;

  @Rule(RuleType.string().allow('').max(2048))
    value: string;

  @Rule(RuleType.boolean().default(true))
    enabled?: boolean;

  @Rule(RuleType.boolean().default(false))
    overrideExisting?: boolean;
}

export class EnvelopeCustomVariableDto {
  @Rule(RuleType.string().allow('').max(64))
    key: string;

  @Rule(RuleType.string().valid('static', 'template', 'script').default('template'))
    mode?: 'static' | 'template' | 'script';

  @Rule(RuleType.string().allow('').max(4000))
    value: string;

  @Rule(RuleType.string().valid('string', 'number', 'boolean', 'json', 'auto').default('string'))
    valueType?: 'string' | 'number' | 'boolean' | 'json' | 'auto';

  @Rule(RuleType.boolean().default(false))
    allowEnvOverride?: boolean;

  @Rule(RuleType.boolean().default(true))
    enabled?: boolean;

  @Rule(RuleType.string().allow('').max(200).default(''))
    description?: string;
}

export class EnvelopeConfigDto {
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

  @Rule(RuleType.array().items(getSchema(EnvelopeHttpHeaderItemDto)).max(50).default([]))
    httpHeaders?: EnvelopeHttpHeaderItemDto[];

  @Rule(RuleType.array().items(getSchema(EnvelopeCustomVariableDto)).max(60).default([]))
    customVariables?: EnvelopeCustomVariableDto[];

  @Rule(RuleType.array().items(RuleType.string().trim().uppercase()).default(['POST']))
    onlyMethods: string[];

  @Rule(RuleType.boolean().default(true))
    autoDetectWrapped: boolean;
}

export class GetSyncConfigDto {
  @Rule(RuleType.string().required())
    projectId: string;
}

export class SaveSyncConfigDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.boolean().default(false))
    enabled: boolean;

  @Rule(RuleType.string().allow('').max(2048))
    sourceUrl: string;

  @Rule(RuleType.string().allow('').max(2048))
    baseUrlOverride?: string;

  @Rule(RuleType.string().allow('').max(100).default('*/30 * * * *'))
    cronExpression?: string;

  @Rule(RuleType.string().allow('').max(64).default('Asia/Shanghai'))
    timezone?: string;

  @Rule(RuleType.number().integer().min(1000).max(60000).default(15000))
    timeoutMs?: number;

  @Rule(RuleType.array().items(getSchema(SyncHeaderItemDto)).max(30).default([]))
    headers?: SyncHeaderItemDto[];

  @Rule(RuleType.array().items(RuleType.string().allow('').max(200)).max(50).default([]))
    excludePathPrefixes?: string[];

  @Rule(RuleType.string().trim().min(1).max(64).default('未分组'))
    defaultFolderName?: string;

  @Rule(RuleType.string().trim().min(1).max(64).default('已下线/待清理'))
    archiveFolderName?: string;

  @Rule(getSchema(EnvelopeConfigDto))
    envelopeConfig?: EnvelopeConfigDto;
}

export class TestSyncConnectionDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().allow('').max(2048))
    sourceUrl?: string;

  @Rule(RuleType.string().allow('').max(2048))
    baseUrlOverride?: string;

  @Rule(RuleType.number().integer().min(1000).max(60000).default(15000))
    timeoutMs?: number;

  @Rule(RuleType.array().items(getSchema(SyncHeaderItemDto)).max(30))
    headers?: SyncHeaderItemDto[];

  @Rule(RuleType.array().items(RuleType.string().allow('').max(200)).max(50))
    excludePathPrefixes?: string[];

  @Rule(RuleType.string().trim().min(1).max(64))
    defaultFolderName?: string;

  @Rule(RuleType.boolean().default(false))
    useSavedConfig?: boolean;
}

export class RunSyncNowDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.boolean().default(false))
    force?: boolean;
}

export class GetSyncLogsDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.number().integer().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().integer().min(1).max(100).default(20))
    pageSize?: number;
}

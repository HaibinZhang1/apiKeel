import { modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export class SyncHeaderItem {
  @prop({ default: '' })
  public key: string;

  @prop({ default: '' })
  public value: string;

  @prop({ default: true })
  public enabled: boolean;
}

export class EnvelopeHttpHeaderItem {
  @prop({ default: '' })
  public key: string;

  @prop({ default: '' })
  public value: string;

  @prop({ default: true })
  public enabled: boolean;

  @prop({ default: false })
  public overrideExisting?: boolean;
}

export type EnvelopeVariableMode = 'static' | 'template' | 'script';
export type EnvelopeVariableValueType = 'string' | 'number' | 'boolean' | 'json' | 'auto';

export class EnvelopeCustomVariable {
  @prop({ default: '' })
  public key: string;

  @prop({ enum: ['static', 'template', 'script'], default: 'template' })
  public mode: EnvelopeVariableMode;

  @prop({ default: '' })
  public value: string;

  @prop({ enum: ['string', 'number', 'boolean', 'json', 'auto'], default: 'string' })
  public valueType: EnvelopeVariableValueType;

  @prop({ default: false })
  public allowEnvOverride?: boolean;

  @prop({ default: true })
  public enabled: boolean;

  @prop({ default: '' })
  public description?: string;
}

export class EnvelopeConfig {
  @prop({ default: false })
  public enabled: boolean;

  @prop({ enum: ['threeLayer', 'customTemplate'], default: 'threeLayer' })
  public mode?: 'threeLayer' | 'customTemplate';

  @prop({ default: 'Asia/Shanghai' })
  public timezone?: string;

  @prop({ default: 'commonHeader' })
  public commonHeaderField?: string;

  @prop({ default: 'bizHeader' })
  public bizHeaderField?: string;

  @prop({ default: 'bizBody' })
  public bodyField: string;

  @prop({ default: '{}' })
  public commonHeaderTemplate: string;

  @prop({ default: '{}' })
  public bizHeaderTemplate: string;

  @prop({ default: '' })
  public customEnvelopeTemplate?: string;

  @prop({ type: () => [EnvelopeHttpHeaderItem], _id: false, default: [] })
  public httpHeaders?: EnvelopeHttpHeaderItem[];

  @prop({ type: () => [EnvelopeCustomVariable], _id: false, default: [] })
  public customVariables?: EnvelopeCustomVariable[];

  @prop({ type: () => [String], default: ['POST'] })
  public onlyMethods: string[];

  @prop({ default: true })
  public autoDetectWrapped: boolean;
}

export class SyncAlertConfig {
  @prop({ default: false })
  public enabled: boolean;

  @prop({ default: '' })
  public webhookUrl: string;

  @prop({ default: 1 })
  public failureThreshold: number;
}

export class MockResponseHeaderItem {
  @prop({ default: '' })
  public key: string;

  @prop({ default: '' })
  public value: string;

  @prop({ default: true })
  public enabled: boolean;
}

export type MockCustomVariableMode = 'static' | 'template';

export class MockResponseCustomVariable {
  @prop({ default: '' })
  public key: string;

  @prop({ enum: ['static', 'template'], default: 'template' })
  public mode: MockCustomVariableMode;

  @prop({ default: '' })
  public value: string;

  @prop({ enum: ['string', 'number', 'boolean', 'json', 'auto'], default: 'string' })
  public valueType: EnvelopeVariableValueType;

  @prop({ default: true })
  public enabled: boolean;

  @prop({ default: '' })
  public description?: string;
}

export class MockResponseEnvelopeConfig {
  @prop({ default: false })
  public enabled: boolean;

  @prop({ enum: ['threeLayer', 'customTemplate'], default: 'threeLayer' })
  public mode?: 'threeLayer' | 'customTemplate';

  @prop({ default: 'Asia/Shanghai' })
  public timezone?: string;

  @prop({ default: 'commonHeader' })
  public commonHeaderField?: string;

  @prop({ default: 'bizHeader' })
  public bizHeaderField?: string;

  @prop({ default: 'bizBody' })
  public bodyField: string;

  @prop({ default: '{}' })
  public commonHeaderTemplate: string;

  @prop({ default: '{}' })
  public bizHeaderTemplate: string;

  @prop({ default: '' })
  public customEnvelopeTemplate?: string;

  @prop({ type: () => [MockResponseHeaderItem], _id: false, default: [] })
  public httpHeaders?: MockResponseHeaderItem[];

  @prop({ type: () => [MockResponseCustomVariable], _id: false, default: [] })
  public customVariables?: MockResponseCustomVariable[];

  @prop({ default: true })
  public autoDetectWrapped: boolean;
}

export class ProjectMockConfig {
  @prop({ default: false })
  public enabled: boolean;

  @prop({ default: '' })
  public token: string;

  @prop({ default: true })
  public fallbackToDebugCase: boolean;

  @prop({ default: true })
  public fallbackToDocSchema: boolean;

  @prop({ type: () => MockResponseEnvelopeConfig, _id: false, default: () => ({}) })
  public responseEnvelope: MockResponseEnvelopeConfig;
}

@modelOptions({
  schemaOptions: { timestamps: true, collection: 'project_sync_config' },
})
export class ProjectSyncConfig extends Timestamps {
  @prop({ required: true, unique: true })
  public projectId: string;

  @prop({ default: false })
  public enabled: boolean;

  @prop({ default: '' })
  public sourceUrl: string;

  @prop({ default: '' })
  public baseUrlOverride: string;

  @prop({ default: '*/30 * * * *' })
  public cronExpression: string;

  @prop({ default: 'Asia/Shanghai' })
  public timezone: string;

  @prop({ default: 15000 })
  public timeoutMs: number;

  @prop({ type: () => [SyncHeaderItem], _id: false, default: [] })
  public headers: SyncHeaderItem[];

  @prop({ type: () => [String], default: [] })
  public excludePathPrefixes: string[];

  @prop({ default: '未分组' })
  public defaultFolderName: string;

  @prop({ default: '已下线/待清理' })
  public archiveFolderName: string;

  @prop({ default: '' })
  public archiveFolderId: string;

  @prop({ default: '' })
  public boundEnvironmentId: string;

  @prop({ default: '' })
  public lastDocHash: string;

  @prop({ enum: ['idle', 'success', 'skipped', 'failed'], default: 'idle' })
  public lastSyncStatus: 'idle' | 'success' | 'skipped' | 'failed';

  @prop()
  public lastSyncAt?: Date;

  @prop()
  public lastSuccessAt?: Date;

  @prop({ default: '' })
  public lastErrorMessage: string;

  @prop({ default: 0 })
  public consecutiveFailures: number;

  @prop()
  public runningLockUntil?: Date;

  @prop({ default: '' })
  public runningOwner?: string;

  @prop({ type: () => EnvelopeConfig, _id: false, default: () => ({}) })
  public envelopeConfig: EnvelopeConfig;

  @prop({ type: () => SyncAlertConfig, _id: false, default: () => ({}) })
  public alertConfig: SyncAlertConfig;

  @prop({ type: () => ProjectMockConfig, _id: false, default: () => ({}) })
  public mockConfig: ProjectMockConfig;
}

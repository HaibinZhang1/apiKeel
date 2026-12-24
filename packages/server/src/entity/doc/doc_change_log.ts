import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type DocChangeSource = 'openapi_sync' | 'manual' | 'import';
export type DocChangeAction =
  | 'added'
  | 'updated'
  | 'deleted'
  | 'archived'
  | 'restored'
  | 'renamed';
export type DocChangeImpactLevel = 'breaking' | 'structural' | 'doc';
export type DocFieldLocation =
  | 'basic'
  | 'path'
  | 'query'
  | 'header'
  | 'form'
  | 'requestBody'
  | 'responseBody';
export type DocFieldChangeType =
  | 'added'
  | 'removed'
  | 'type_changed'
  | 'required_changed'
  | 'constraint_changed'
  | 'description_changed'
  | 'example_changed'
  | 'deprecated_changed'
  | 'modified';

export class DocFieldChangeItem {
  @prop({
    required: true,
    enum: ['basic', 'path', 'query', 'header', 'form', 'requestBody', 'responseBody'],
  })
  public location: DocFieldLocation;

  @prop({ default: 0 })
  public statusCode?: number;

  @prop({ required: true, default: '' })
  public fieldPath: string;

  @prop({
    required: true,
    enum: [
      'added',
      'removed',
      'type_changed',
      'required_changed',
      'constraint_changed',
      'description_changed',
      'example_changed',
      'deprecated_changed',
      'modified',
    ],
  })
  public changeType: DocFieldChangeType;

  @prop({
    required: true,
    enum: ['breaking', 'structural', 'doc'],
    default: 'structural',
  })
  public impactLevel: DocChangeImpactLevel;

  @prop({ default: '' })
  public before?: string;

  @prop({ default: '' })
  public after?: string;

  @prop({ default: '' })
  public detail: string;
}

@index({ projectId: 1, docId: 1, createdAt: -1 })
@index({ projectId: 1, createdAt: -1 })
@index({ projectId: 1, syncLogId: 1 })
@index({ projectId: 1, operationKey: 1, createdAt: -1 })
@index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'doc_change_logs' },
})
export class DocChangeLog extends Timestamps {
  @prop({ required: true })
  public projectId: string;

  @prop({ required: true })
  public docId: string;

  @prop({ default: '' })
  public operationKey: string;

  @prop({ default: 'http' })
  public docType: string;

  @prop({
    required: true,
    enum: ['openapi_sync', 'manual', 'import'],
    default: 'manual',
  })
  public source: DocChangeSource;

  @prop({ default: '' })
  public syncLogId: string;

  @prop({
    required: true,
    enum: ['added', 'updated', 'deleted', 'archived', 'restored', 'renamed'],
  })
  public action: DocChangeAction;

  @prop({
    required: true,
    enum: ['breaking', 'structural', 'doc'],
    default: 'structural',
  })
  public impactLevel: DocChangeImpactLevel;

  @prop({ default: false })
  public hasBreakingChange: boolean;

  @prop({ default: '' })
  public method: string;

  @prop({ default: '' })
  public path: string;

  @prop({ default: '' })
  public name: string;

  @prop({ default: '' })
  public tagName: string;

  @prop({ default: '' })
  public folderId: string;

  @prop({ default: '' })
  public folderName: string;

  @prop({ default: false })
  public isManaged: boolean;

  @prop({ default: '' })
  public summary: string;

  @prop({ default: 0 })
  public fieldChangeCount: number;

  @prop({ default: false })
  public fieldChangesTruncated: boolean;

  @prop({ type: () => [DocFieldChangeItem], _id: false, default: [] })
  public fieldChanges: DocFieldChangeItem[];

  @prop({ default: '' })
  public operator: string;

  @prop({ default: '' })
  public operatorId: string;
}

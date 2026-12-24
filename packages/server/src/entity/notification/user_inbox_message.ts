import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeSource,
} from '../doc/doc_change_log.js';

export type InboxMessageCategory = 'api_change';
export type InboxMessageLevel = 'info' | 'important' | 'urgent';

export class InboxChangeStats {
  @prop({ default: 0 })
  public added: number;

  @prop({ default: 0 })
  public updated: number;

  @prop({ default: 0 })
  public removed: number;

  @prop({ default: 0 })
  public restored: number;

  @prop({ default: 0 })
  public breaking: number;

  @prop({ default: 0 })
  public total: number;
}

export class InboxChangePreviewItem {
  @prop({ default: '' })
  public docId: string;

  @prop({ default: '' })
  public changeLogId: string;

  @prop({
    enum: ['added', 'updated', 'deleted', 'archived', 'restored', 'renamed'],
    default: 'updated',
  })
  public action: DocChangeAction;

  @prop({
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
  public summary: string;
}

@index({ userId: 1, isRead: 1, createdAt: -1 })
@index({ userId: 1, category: 1, createdAt: -1 })
@index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'user_inbox_messages' },
})
export class UserInboxMessage extends Timestamps {
  @prop({ required: true })
  public userId: string;

  @prop({ required: true, enum: ['api_change'], default: 'api_change' })
  public category: InboxMessageCategory;

  @prop({
    required: true,
    enum: ['info', 'important', 'urgent'],
    default: 'info',
  })
  public level: InboxMessageLevel;

  @prop({ required: true, maxlength: 200 })
  public title: string;

  @prop({ default: '', maxlength: 500 })
  public summary: string;

  @prop({ required: true })
  public projectId: string;

  @prop({ default: '' })
  public projectName: string;

  @prop({
    enum: ['openapi_sync', 'manual', 'import'],
    default: 'manual',
  })
  public source: DocChangeSource;

  @prop({ default: '' })
  public syncLogId: string;

  @prop({ default: '' })
  public primaryDocId: string;

  @prop({ default: '' })
  public primaryChangeLogId: string;

  @prop({ default: false })
  public hasBreakingChange: boolean;

  @prop({ type: () => InboxChangeStats, _id: false, default: () => ({}) })
  public stats: InboxChangeStats;

  @prop({ type: () => [InboxChangePreviewItem], _id: false, default: [] })
  public items: InboxChangePreviewItem[];

  @prop({ default: '' })
  public operator: string;

  @prop({ default: false })
  public isRead: boolean;

  @prop()
  public readAt?: Date | null;
}

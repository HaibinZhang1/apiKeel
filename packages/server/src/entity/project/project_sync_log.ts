import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export class SyncChangeItem {
  @prop({ enum: ['added', 'updated', 'archived', 'restored'] })
  public action: 'added' | 'updated' | 'archived' | 'restored';

  @prop({ default: '' })
  public docId: string;

  @prop({ default: '' })
  public method: string;

  @prop({ default: '' })
  public path: string;

  @prop({ default: '' })
  public name: string;

  @prop({ default: '' })
  public summary: string;

  @prop({ default: '' })
  public detail?: string;

  @prop({ default: '' })
  public changeLogId?: string;

  @prop({ default: false })
  public hasBreakingChange?: boolean;
}

@index({ projectId: 1, createdAt: -1 })
@index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'project_sync_log' },
})
export class ProjectSyncLog extends Timestamps {
  @prop({ required: true })
  public projectId: string;

  @prop({ enum: ['manual', 'cron'], default: 'manual' })
  public triggerType: 'manual' | 'cron';

  @prop({ default: 'system' })
  public operator: string;

  @prop({ enum: ['success', 'skipped', 'failed'], required: true })
  public status: 'success' | 'skipped' | 'failed';

  @prop({ default: 0 })
  public durationMs: number;

  @prop({ default: '' })
  public docHash: string;

  @prop({ default: 0 })
  public totalOperations: number;

  @prop({ default: 0 })
  public filteredOperations: number;

  @prop({ default: 0 })
  public addedCount: number;

  @prop({ default: 0 })
  public updatedCount: number;

  @prop({ default: 0 })
  public archivedCount: number;

  @prop({ default: 0 })
  public restoredCount: number;

  @prop({ default: 0 })
  public unchangedCount: number;

  @prop({ default: '' })
  public errorMessage: string;

  @prop({ default: false })
  public changesTruncated: boolean;

  @prop({ type: () => [SyncChangeItem], _id: false, default: [] })
  public changes: SyncChangeItem[];
}

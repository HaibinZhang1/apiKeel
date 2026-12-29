import { index, modelOptions, prop, Severity } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import { Timestamps } from '../common/common.js';

export type TableRowResponseStatus = 'confirmed' | 'issue';
export type TableFieldValue = string | number | boolean | string[];

@index({ announcementId: 1, tableId: 1, rowId: 1, userId: 1 }, { unique: true })
@index({ announcementId: 1, tableId: 1, rowId: 1 })
@index({ announcementId: 1, userId: 1 })
@modelOptions({
  options: { allowMixed: Severity.ALLOW },
  schemaOptions: {
    timestamps: true,
    collection: 'announcement_table_responses',
  },
})
export class AnnouncementTableResponse extends Timestamps {
  /**
   * 公告 ID
   */
  @prop({ required: true })
  public announcementId: string;

  /**
   * 表格稳定 ID
   */
  @prop({ required: true })
  public tableId: string;

  /**
   * 基底数据行稳定 ID
   */
  @prop({ required: true })
  public rowId: string;

  /**
   * 提交人用户 ID
   */
  @prop({ required: true })
  public userId: string;

  /**
   * 提交人用户名快照
   */
  @prop({ required: true, default: '' })
  public userName: string;

  /**
   * 行级确认态度：confirmed 已确认 / issue 有问题·需沟通
   */
  @prop({ enum: ['confirmed', 'issue'], default: 'confirmed' })
  public status: TableRowResponseStatus;

  /**
   * 针对该条数据的回复说明
   */
  @prop({ default: '', maxlength: 1000 })
  public replyText: string;

  /**
   * 管理员自定义回填列的填报值（key 为 colId）
   */
  @prop({ type: () => mongoose.Schema.Types.Mixed, default: {} })
  public fieldValues: Record<string, TableFieldValue>;

  /**
   * 乐观锁版本号（主要用于 single_claim 模式的防并发覆盖）
   */
  @prop({ default: 1 })
  public version: number;

  /**
   * 首次提交时间
   */
  @prop()
  public submittedAt?: Date;
}

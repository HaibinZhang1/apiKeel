import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type AnnouncementConfirmStatus =
  | ''
  | 'confirmed'
  | 'issue'
  | 'not_applicable';

@index({ announcementId: 1, userId: 1 }, { unique: true })
@index({ userId: 1, announcementId: 1 })
@index({ announcementId: 1, confirmedAt: -1 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'announcement_reads' },
})
export class AnnouncementRead extends Timestamps {
  /**
   * 公告 ID
   */
  @prop({ required: true })
  public announcementId: string;

  /**
   * 用户 ID
   */
  @prop({ required: true })
  public userId: string;

  /**
   * 用户名快照（便于汇总与透明互见展示）
   */
  @prop({ default: '' })
  public userName?: string;

  /**
   * 已读时间
   */
  @prop()
  public readAt?: Date;

  /**
   * 顶部横幅关闭时间
   */
  @prop()
  public bannerDismissedAt?: Date;

  /**
   * 强制弹窗确认时间（历史兼容字段）
   */
  @prop()
  public popupConfirmedAt?: Date;

  /**
   * 公告级确认状态：confirmed 已确认 / issue 有问题·需沟通 / not_applicable 无涉及我的条目（仅知晓）
   */
  @prop({ enum: ['', 'confirmed', 'issue', 'not_applicable'], default: '' })
  public confirmStatus?: AnnouncementConfirmStatus;

  /**
   * 公告级确认时间
   */
  @prop()
  public confirmedAt?: Date;

  /**
   * 公告级回复一句话
   */
  @prop({ default: '', maxlength: 500 })
  public replyText?: string;

  /**
   * 公告级回复最近更新时间
   */
  @prop()
  public replyUpdatedAt?: Date;
}

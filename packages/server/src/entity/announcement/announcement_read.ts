import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

@index({ announcementId: 1, userId: 1 }, { unique: true })
@index({ userId: 1, announcementId: 1 })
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
   * 强制弹窗确认时间
   */
  @prop()
  public popupConfirmedAt?: Date;
}

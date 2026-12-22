import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type AnnouncementTargetType = 'all' | 'groups';
export type AnnouncementLevel = 'info' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'revoked';

export class AnnouncementOperator {
  @prop({ required: true })
  public userId: string;

  @prop({ required: true })
  public userName: string;
}

export class AnnouncementGroupSnapshot {
  @prop({ required: true })
  public groupId: string;

  @prop({ required: true })
  public groupName: string;
}

export class AnnouncementAttachmentRef {
  @prop({ required: true })
  public fileId: string;

  @prop({ required: true, maxlength: 255 })
  public fileName: string;

  @prop({ required: true })
  public size: number;

  @prop({ default: 'application/octet-stream' })
  public mimeType: string;

  @prop()
  public uploadedAt?: Date;
}

@index({ isEnabled: 1, status: 1, publishedAt: -1 })
@index({ isEnabled: 1, status: 1, scheduledAt: 1 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'announcements' },
})
export class Announcement extends Timestamps {
  /**
   * 公告标题
   */
  @prop({ required: true, maxlength: 120, trim: true })
  public title: string;

  /**
   * 公告简介（列表与横幅摘要展示）
   */
  @prop({ default: '', maxlength: 300, trim: true })
  public summary: string;

  /**
   * 完整公告内容（Markdown 格式）
   */
  @prop({ required: true, default: '' })
  public contentMd: string;

  /**
   * 公告附件列表
   */
  @prop({ type: () => [AnnouncementAttachmentRef], _id: false, default: [] })
  public attachments: AnnouncementAttachmentRef[];

  /**
   * 推送范围：all 全员 / groups 指定团队
   */
  @prop({ enum: ['all', 'groups'], default: 'all' })
  public targetType: AnnouncementTargetType;

  /**
   * 目标团队 ID 列表（targetType === 'groups' 时生效）
   */
  @prop({ type: () => [String], default: [] })
  public targetGroupIds: string[];

  /**
   * 目标团队名称快照（防止团队改名或删除后历史记录展示缺失）
   */
  @prop({ type: () => [AnnouncementGroupSnapshot], _id: false, default: [] })
  public targetGroupSnapshots: AnnouncementGroupSnapshot[];

  /**
   * 公告级别
   */
  @prop({ enum: ['info', 'important', 'urgent'], default: 'info' })
  public level: AnnouncementLevel;

  /**
   * 是否开启顶部横幅提醒
   */
  @prop({ default: false })
  public showBanner: boolean;

  /**
   * 顶部横幅截止展示时间（可选，空表示长期展示直至用户关闭或公告撤回）
   */
  @prop()
  public bannerExpireAt?: Date | null;

  /**
   * 是否开启强制弹窗确认
   */
  @prop({ default: false })
  public forcePopup: boolean;

  /**
   * 公告状态：draft 草稿 / scheduled 定时待发 / published 已发布 / revoked 已撤回
   */
  @prop({ enum: ['draft', 'scheduled', 'published', 'revoked'], default: 'draft' })
  public status: AnnouncementStatus;

  /**
   * 定时发布时间
   */
  @prop()
  public scheduledAt?: Date | null;

  /**
   * 实际发布时间
   */
  @prop()
  public publishedAt?: Date | null;

  /**
   * 撤回时间
   */
  @prop()
  public revokedAt?: Date | null;

  /**
   * 创建人
   */
  @prop({ required: true, _id: false })
  public creator: AnnouncementOperator;

  /**
   * 最近修改人
   */
  @prop({ required: true, _id: false })
  public updator: AnnouncementOperator;

  /**
   * 发布人
   */
  @prop({ _id: false })
  public publisher?: AnnouncementOperator;

  /**
   * 软删除标记
   */
  @prop({ default: true })
  public isEnabled: boolean;
}

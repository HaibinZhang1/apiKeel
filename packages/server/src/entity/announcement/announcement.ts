import { index, modelOptions, prop, Severity } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import { Timestamps } from '../common/common.js';

export type AnnouncementTargetType = 'all' | 'groups' | 'users';
export type AnnouncementReplyTargetType = 'all' | 'users';
export type AnnouncementLevel = 'info' | 'important' | 'urgent';
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'revoked';
export type AnnouncementConfirmMode = 'none' | 'optional' | 'required';
export type AnnouncementReplyMode = 'disabled' | 'optional' | 'required';
export type AnnouncementResponseVisibility = 'all_recipients' | 'admin_only';
export type InteractiveColumnRole = 'display' | 'fillable';
export type FillableFieldType =
  | 'text'
  | 'textarea'
  | 'select'
  | 'multiSelect'
  | 'date'
  | 'number'
  | 'boolean';
export type TableRowResponseMode = 'multi_user' | 'single_claim';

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

@modelOptions({ options: { allowMixed: Severity.ALLOW } })
export class InteractiveTableColumn {
  @prop({ required: true, maxlength: 64 })
  public colId: string;

  @prop({ required: true, maxlength: 60, trim: true })
  public label: string;

  @prop({ enum: ['display', 'fillable'], default: 'display' })
  public role: InteractiveColumnRole;

  @prop({
    enum: ['text', 'textarea', 'select', 'multiSelect', 'date', 'number', 'boolean'],
    default: 'text',
  })
  public fieldType?: FillableFieldType;

  @prop({ default: false })
  public required?: boolean;

  @prop({ type: () => [String], default: [] })
  public options?: string[];

  @prop({ default: '', maxlength: 120 })
  public placeholder?: string;

  @prop()
  public width?: number;
}

@modelOptions({ options: { allowMixed: Severity.ALLOW } })
export class InteractiveTableRow {
  @prop({ required: true, maxlength: 64 })
  public rowId: string;

  @prop({ type: () => mongoose.Schema.Types.Mixed, default: {} })
  public cells: Record<string, string>;

  @prop({ type: () => [String], default: [] })
  public assigneeUserIds?: string[];

  @prop({ type: () => [AnnouncementOperator], _id: false, default: [] })
  public assigneeUserSnapshots?: AnnouncementOperator[];

  @prop({ default: false })
  public isArchived?: boolean;

  @prop()
  public updatedAt?: Date;
}

@modelOptions({ options: { allowMixed: Severity.ALLOW } })
export class AnnouncementInteractiveTable {
  @prop({ required: true, maxlength: 64 })
  public tableId: string;

  @prop({ required: true, maxlength: 100, trim: true })
  public title: string;

  @prop({ default: '', maxlength: 300, trim: true })
  public description?: string;

  @prop({ enum: ['multi_user', 'single_claim'], default: 'multi_user' })
  public rowResponseMode: TableRowResponseMode;

  @prop({ default: true })
  public requireReplyOnIssue: boolean;

  /**
   * 表格级指定答复人范围：all 跟随公告范围 / users 指定成员（必须为公告推送/答复对象的子集）
   */
  @prop({ enum: ['all', 'users'], default: 'all' })
  public responderTargetType?: AnnouncementReplyTargetType;

  /**
   * 表格级指定答复人 ID 列表
   */
  @prop({ type: () => [String], default: [] })
  public responderUserIds?: string[];

  /**
   * 表格级指定答复人快照
   */
  @prop({ type: () => [AnnouncementOperator], _id: false, default: [] })
  public responderUserSnapshots?: AnnouncementOperator[];

  @prop({ type: () => [InteractiveTableColumn], _id: false, default: [] })
  public columns: InteractiveTableColumn[];

  @prop({ type: () => [InteractiveTableRow], _id: false, default: [] })
  public rows: InteractiveTableRow[];
}

@index({ isEnabled: 1, status: 1, publishedAt: -1 })
@index({ isEnabled: 1, status: 1, scheduledAt: 1 })
@modelOptions({
  options: { allowMixed: Severity.ALLOW },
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
   * 完整公告内容（Markdown 格式，含可回填表格时允许留空）
   */
  @prop({ default: '' })
  public contentMd: string;

  /**
   * 公告附件列表
   */
  @prop({ type: () => [AnnouncementAttachmentRef], _id: false, default: [] })
  public attachments: AnnouncementAttachmentRef[];

  /**
   * 推送范围：all 全员 / groups 指定团队 / users 指定成员
   */
  @prop({ enum: ['all', 'groups', 'users'], default: 'all' })
  public targetType: AnnouncementTargetType;

  /**
   * 目标团队 ID 列表（targetType === 'groups' 时为推送团队；团队公告使用 users 时保留归属团队 ID）
   */
  @prop({ type: () => [String], default: [] })
  public targetGroupIds: string[];

  /**
   * 目标团队名称快照（防止团队改名或删除后历史记录展示缺失）
   */
  @prop({ type: () => [AnnouncementGroupSnapshot], _id: false, default: [] })
  public targetGroupSnapshots: AnnouncementGroupSnapshot[];

  /**
   * 指定推送人员 ID 列表（targetType === 'users' 时生效）
   */
  @prop({ type: () => [String], default: [] })
  public targetUserIds?: string[];

  /**
   * 指定推送人员名称快照
   */
  @prop({ type: () => [AnnouncementOperator], _id: false, default: [] })
  public targetUserSnapshots?: AnnouncementOperator[];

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
   * 是否开启强制弹窗确认（兼容旧字段，与 confirmMode='required' 协同）
   */
  @prop({ default: false })
  public forcePopup: boolean;

  /**
   * 确认要求：none 无需确认 / optional 可选确认 / required 必须强制确认
   */
  @prop({ enum: ['none', 'optional', 'required'], default: 'none' })
  public confirmMode?: AnnouncementConfirmMode;

  /**
   * 公告级答复模式：disabled 不开启 / optional 可选回复 / required 必填回复
   */
  @prop({ enum: ['disabled', 'optional', 'required'], default: 'disabled' })
  public replyMode?: AnnouncementReplyMode;

  /**
   * 答复/确认指定范围：all 全部推送对象 / users 指定成员（必须为推送对象的子集）
   */
  @prop({ enum: ['all', 'users'], default: 'all' })
  public replyTargetType?: AnnouncementReplyTargetType;

  /**
   * 指定答复/确认人员 ID 列表（replyTargetType === 'users' 时生效）
   */
  @prop({ type: () => [String], default: [] })
  public replyTargetUserIds?: string[];

  /**
   * 指定答复/确认人员快照
   */
  @prop({ type: () => [AnnouncementOperator], _id: false, default: [] })
  public replyTargetUserSnapshots?: AnnouncementOperator[];

  /**
   * 确认与回填结果相互可见范围：all_recipients 同公告接收人互见 / admin_only 仅管理员与本人可见
   */
  @prop({ enum: ['all_recipients', 'admin_only'], default: 'all_recipients' })
  public responseVisibility?: AnnouncementResponseVisibility;

  /**
   * 确认/填报截止时间（可选，空表示不限）
   */
  @prop()
  public deadlineAt?: Date | null;

  /**
   * 提交后（截止且未锁定前）是否允许修改确认与回填内容
   */
  @prop({ default: true })
  public allowEditAfterSubmit?: boolean;

  /**
   * 管理员手动结束收集/锁定标记（锁定后不可提交/修改，结果保留只读归档）
   */
  @prop({ default: false })
  public isCollectionLocked?: boolean;

  /**
   * 公告内嵌可回填协作表格定义
   */
  @prop({ type: () => [AnnouncementInteractiveTable], _id: false, default: [] })
  public interactiveTables?: AnnouncementInteractiveTable[];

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

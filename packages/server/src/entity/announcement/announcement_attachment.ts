import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';
import { AnnouncementOperator } from './announcement.js';

export type AnnouncementAttachmentScope = 'admin' | 'group';

@index({ 'uploader.userId': 1, createdAt: -1 })
@index({ scopeGroupId: 1, createdAt: -1 })
@modelOptions({
  schemaOptions: {
    timestamps: true,
    collection: 'announcement_attachments_meta',
  },
})
export class AnnouncementAttachment extends Timestamps {
  /**
   * 存储类型：local 本地磁盘
   */
  @prop({ default: 'local' })
  public storageType: 'local';

  /**
   * 相对上传根目录（uploadConfig.dir）的 POSIX 存储路径，如 announcements/2026/12/xxxx.zip
   */
  @prop({ required: true })
  public storagePath: string;

  /**
   * 原始文件名（清洗后）
   */
  @prop({ required: true, maxlength: 255 })
  public fileName: string;

  /**
   * 文件 MIME 类型
   */
  @prop({ required: true, default: 'application/octet-stream' })
  public mimeType: string;

  /**
   * 文件大小（字节）
   */
  @prop({ required: true })
  public size: number;

  /**
   * SHA-256 哈希
   */
  @prop({ required: true })
  public hash: string;

  /**
   * 上传人
   */
  @prop({ required: true, _id: false })
  public uploader: AnnouncementOperator;

  /**
   * 上传范围：admin 系统公告 / group 团队公告
   */
  @prop({ enum: ['admin', 'group'], default: 'admin' })
  public scopeType: AnnouncementAttachmentScope;

  /**
   * 团队公告上传时的所属团队 ID
   */
  @prop({ default: '' })
  public scopeGroupId?: string;

  /**
   * 是否启用
   */
  @prop({ default: true })
  public isEnabled: boolean;
}

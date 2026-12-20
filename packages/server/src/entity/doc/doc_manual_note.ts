import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type DocManualFieldNoteScope = 'path' | 'query' | 'header' | 'form' | 'request' | 'response';

export class DocManualFieldNoteItem {
  /**
   * 所属参数位置
   */
  @prop({
    required: true,
    enum: ['path', 'query', 'header', 'form', 'request', 'response'],
  })
  public scope: DocManualFieldNoteScope;

  /**
   * 返回状态码（仅 scope === 'response' 时使用，其余固定为 0）
   */
  @prop({ default: 0 })
  public statusCode: number;

  /**
   * 字段路径（如 items[].payeeAcctNo、orderId）
   */
  @prop({ required: true })
  public fieldPath: string;

  /**
   * 管理员手动补充的字段备注
   */
  @prop({ default: '' })
  public note: string;

  /**
   * 最近更新人
   */
  @prop({ default: '' })
  public updatedBy: string;

  /**
   * 最近更新时间
   */
  @prop()
  public updatedAt?: Date;
}

/**
 * 自动同步接口的独立人工补充备注（按 projectId + operationKey 持久化）
 *
 * 与 OpenAPI 自动同步写入的 Doc 集合完全解耦：
 * 1. 自动同步不会覆盖或清空人工补充的接口描述与字段备注；
 * 2. 若接口在某次扫描中被下线归档、后续版本再次扫出，原有接口描述与字段备注自动恢复关联；
 * 3. 若单个字段临时下线后再恢复，字段备注同样保留。
 */
@index({ projectId: 1, operationKey: 1 }, { unique: true })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'doc_manual_note' },
})
export class DocManualNote extends Timestamps {
  @prop({ required: true })
  public projectId: string;

  /**
   * 稳定接口唯一键，格式为 "METHOD /path"（与 Doc.syncMeta.operationKey 一致）
   */
  @prop({ required: true })
  public operationKey: string;

  /**
   * 管理员手动补充的接口描述（独立于自动扫描的 info.description）
   */
  @prop({ default: '' })
  public description: string;

  /**
   * 管理员手动补充的字段备注列表（独立于自动扫描的字段 description）
   */
  @prop({ type: () => [DocManualFieldNoteItem], _id: false, default: [] })
  public fieldNotes: DocManualFieldNoteItem[];

  /**
   * 最近更新人
   */
  @prop({ default: '' })
  public updatedBy: string;
}

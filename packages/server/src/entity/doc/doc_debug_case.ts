import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';
import { BaseProperty, RequestBody, RequestScript } from './doc.js';

export class DebugCaseResponseExample {
  @prop({ default: 200 })
  public statusCode: number;

  @prop({ default: 'application/json' })
  public contentType: string;

  @prop({ default: '' })
  public body: string;

  @prop()
  public savedAt?: Date;
}

export class DebugCaseRequestItem {
  @prop({ type: () => [BaseProperty], default: [] })
  public paths: BaseProperty[];

  @prop({ type: () => [BaseProperty], default: [] })
  public queryParams: BaseProperty[];

  @prop({ type: () => [BaseProperty], default: [] })
  public headers: BaseProperty[];

  @prop({ default: '' })
  public contentType: string;

  @prop({
    type: () => RequestBody,
    _id: false,
    default: () => ({
      mode: 'json',
      rawJson: '',
      formdata: [],
      urlencoded: [],
      raw: { data: '', dataType: 'text/plain' },
      binary: {
        mode: 'file',
        varValue: '',
        binaryValue: { path: '', id: '', raw: '' },
      },
    }),
  })
  public requestBody: RequestBody;
}

@index({ projectId: 1, docId: 1, isEnabled: 1, sort: 1 })
@index({ projectId: 1, operationKey: 1, isEnabled: 1 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'doc_debug_case' },
})
export class DocDebugCase extends Timestamps {
  @prop({ required: true })
  public projectId: string;

  @prop({ required: true })
  public docId: string;

  @prop({ default: '' })
  public operationKey: string;

  @prop({ required: true, maxlength: 100 })
  public name: string;

  @prop({ default: '', maxlength: 2000 })
  public description: string;

  @prop({ default: () => Date.now() })
  public sort: number;

  /**
   * 创建或最近一次同步字段时对应的接口文档哈希
   */
  @prop({ default: '' })
  public baseContractHash: string;

  /**
   * 用户忽略更新提醒时对应的接口文档哈希
   */
  @prop({ default: '' })
  public ignoredContractHash: string;

  /**
   * 单用例报文封装开关（inherit 沿用项目配置 / disabled 本用例跳过封装）
   */
  @prop({ enum: ['inherit', 'disabled'], default: 'inherit' })
  public envelopeMode: 'inherit' | 'disabled';

  @prop({ type: () => DebugCaseRequestItem, _id: false })
  public item: DebugCaseRequestItem;

  @prop({ type: () => RequestScript, _id: false, default: () => ({ raw: '' }) })
  public preRequest: RequestScript;

  @prop({ type: () => RequestScript, _id: false, default: () => ({ raw: '' }) })
  public afterRequest: RequestScript;

  /**
   * 每套用例对应 1 份响应示例
   */
  @prop({ type: () => DebugCaseResponseExample, _id: false, default: null })
  public responseExample?: DebugCaseResponseExample | null;

  /**
   * 是否作为该接口服务端 Mock 的默认响应示例
   */
  @prop({ default: false })
  public isDefaultMock?: boolean;

  @prop({ default: '' })
  public creator: string;

  @prop({ default: '' })
  public maintainer: string;

  @prop({ default: true })
  public isEnabled: boolean;
}

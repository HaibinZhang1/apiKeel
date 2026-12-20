import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type ServerMockMatchedSource = 'mockNode' | 'debugCase' | 'docSchema' | 'miss' | 'authFailed' | 'disabled';

@index({ createdAt: 1 }, { expireAfterSeconds: 7 * 24 * 60 * 60 }) // 7 天 TTL 自动过期
@index({ projectId: 1, createdAt: -1 })
@index({ projectId: 1, mockNodeId: 1, createdAt: -1 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'server_mock_log' },
})
export class ServerMockLog extends Timestamps {
  @prop({ required: true })
  public projectId: string;

  @prop({ default: '' })
  public mockNodeId: string;

  @prop({ default: '' })
  public docId: string;

  @prop({ required: true })
  public method: string;

  @prop({ required: true })
  public requestPath: string;

  @prop({ default: '' })
  public queryString: string;

  @prop({ default: '' })
  public clientIp: string;

  @prop({ default: 200 })
  public statusCode: number;

  @prop({ enum: ['mockNode', 'debugCase', 'docSchema', 'miss', 'authFailed', 'disabled'], default: 'miss' })
  public matchedSource: ServerMockMatchedSource;

  @prop({ default: '' })
  public matchedTargetName: string;

  @prop({ default: '' })
  public matchedBranchName: string;

  @prop({ default: false })
  public envelopeApplied: boolean;

  @prop({ default: 0 })
  public delayMs: number;

  @prop({ default: 0 })
  public durationMs: number;

  @prop({ default: '' })
  public requestHeadersJson: string;

  @prop({ default: '' })
  public requestBodySummary: string;

  @prop({ default: '' })
  public responseBodySummary: string;

  @prop({ default: '' })
  public note: string;
}

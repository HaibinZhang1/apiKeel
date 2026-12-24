import { index, modelOptions, prop } from '@typegoose/typegoose';
import { Timestamps } from '../common/common.js';

export type SubscriptionTargetType = 'project' | 'folder' | 'doc';
export type SubscriptionNotifyLevel = 'all' | 'structural' | 'breaking';

@index({ userId: 1, projectId: 1, targetType: 1, targetId: 1 }, { unique: true })
@index({ projectId: 1, targetType: 1, targetId: 1 })
@index({ projectId: 1, targetType: 1, tagName: 1 })
@index({ projectId: 1, targetType: 1, operationKey: 1 })
@index({ userId: 1, createdAt: -1 })
@modelOptions({
  schemaOptions: { timestamps: true, collection: 'api_subscriptions' },
})
export class ApiSubscription extends Timestamps {
  @prop({ required: true })
  public userId: string;

  @prop({ default: '' })
  public userName: string;

  @prop({ required: true })
  public projectId: string;

  @prop({ default: '' })
  public projectNameSnapshot: string;

  @prop({
    required: true,
    enum: ['project', 'folder', 'doc'],
  })
  public targetType: SubscriptionTargetType;

  @prop({ required: true })
  public targetId: string;

  @prop({ default: '' })
  public targetNameSnapshot: string;

  @prop({ default: '' })
  public methodSnapshot: string;

  @prop({ default: '' })
  public pathSnapshot: string;

  @prop({ default: '' })
  public operationKey: string;

  @prop({ default: '' })
  public tagName: string;

  @prop({
    required: true,
    enum: ['all', 'structural', 'breaking'],
    default: 'all',
  })
  public notifyLevel: SubscriptionNotifyLevel;
}

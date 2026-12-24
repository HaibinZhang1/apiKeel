import { Rule, RuleType } from '@midwayjs/validate';
import type {
  SubscriptionNotifyLevel,
  SubscriptionTargetType,
} from '../../../entity/subscription/api_subscription.js';

export class GetProjectSubscriptionStatusDto {
  @Rule(RuleType.string().trim().required().error(new Error('模块ID不能为空')))
    projectId: string;
}

export class ToggleSubscriptionDto {
  @Rule(RuleType.string().trim().required().error(new Error('模块ID不能为空')))
    projectId: string;

  @Rule(RuleType.string().valid('project', 'folder', 'doc').required().error(new Error('订阅类型不合法')))
    targetType: SubscriptionTargetType;

  @Rule(RuleType.string().trim().required().error(new Error('订阅目标ID不能为空')))
    targetId: string;

  @Rule(RuleType.boolean().required().error(new Error('subscribed 参数不能为空')))
    subscribed: boolean;

  @Rule(RuleType.string().valid('all', 'structural', 'breaking').default('all'))
    notifyLevel?: SubscriptionNotifyLevel;
}

export class UpdateSubscriptionPreferenceDto {
  @Rule(RuleType.string().trim().required().error(new Error('模块ID不能为空')))
    projectId: string;

  @Rule(RuleType.string().valid('project', 'folder', 'doc').required().error(new Error('订阅类型不合法')))
    targetType: SubscriptionTargetType;

  @Rule(RuleType.string().trim().required().error(new Error('订阅目标ID不能为空')))
    targetId: string;

  @Rule(RuleType.string().valid('all', 'structural', 'breaking').required().error(new Error('通知级别不合法')))
    notifyLevel: SubscriptionNotifyLevel;
}

export class GetMySubscriptionsDto {
  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(100).default(20))
    pageSize?: number;

  @Rule(RuleType.string().trim().allow('').optional())
    projectId?: string;

  @Rule(RuleType.string().valid('', 'project', 'folder', 'doc').optional())
    targetType?: '' | SubscriptionTargetType;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;
}

export class RemoveSubscriptionDto {
  @Rule(RuleType.string().trim().required().error(new Error('订阅ID不能为空')))
    _id: string;
}

export class UserInboxListDto {
  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(50).default(20))
    pageSize?: number;

  @Rule(RuleType.boolean().default(false))
    unreadOnly?: boolean;

  @Rule(RuleType.string().valid('', 'all', 'read', 'unread').optional())
    readStatus?: '' | 'all' | 'read' | 'unread';

  @Rule(RuleType.string().valid('', 'info', 'important', 'urgent').optional())
    level?: '' | 'info' | 'important' | 'urgent';

  @Rule(RuleType.boolean().optional())
    breakingOnly?: boolean;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;
}

export class InboxMessageIdDto {
  @Rule(RuleType.string().trim().required().error(new Error('站内信ID不能为空')))
    _id: string;
}

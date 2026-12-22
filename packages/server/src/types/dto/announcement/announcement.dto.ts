import { Rule, RuleType } from '@midwayjs/validate';
import type {
  AnnouncementLevel,
  AnnouncementStatus,
  AnnouncementTargetType,
} from '../../../entity/announcement/announcement.js';

export type AnnouncementPublishMode = 'draft' | 'now' | 'scheduled';

export class CreateAnnouncementDTO {
  @Rule(RuleType.string().trim().min(1).max(120).required().error(new Error('公告标题不能为空且不超过120字符')))
    title: string;

  @Rule(RuleType.string().trim().max(300).allow('').optional().error(new Error('公告简介不超过300字符')))
    summary?: string;

  @Rule(RuleType.string().min(1).max(100000).required().error(new Error('公告正文不能为空且不超过100000字符')))
    contentMd: string;

  @Rule(RuleType.string().valid('all', 'groups').default('all').error(new Error('推送范围不合法')))
    targetType: AnnouncementTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).default([]))
    targetGroupIds?: string[];

  @Rule(RuleType.string().valid('info', 'important', 'urgent').default('info').error(new Error('公告级别不合法')))
    level: AnnouncementLevel;

  @Rule(RuleType.boolean().default(false))
    showBanner?: boolean;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    bannerExpireAt?: Date | string | null;

  @Rule(RuleType.boolean().default(false))
    forcePopup?: boolean;

  @Rule(RuleType.string().valid('draft', 'now', 'scheduled').default('draft').error(new Error('发布方式不合法')))
    publishMode: AnnouncementPublishMode;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    scheduledAt?: Date | string | null;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(10).default([]))
    attachmentIds?: string[];
}

export class UpdateAnnouncementDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.string().trim().min(1).max(120).optional().error(new Error('公告标题不能为空且不超过120字符')))
    title?: string;

  @Rule(RuleType.string().trim().max(300).allow('').optional().error(new Error('公告简介不超过300字符')))
    summary?: string;

  @Rule(RuleType.string().min(1).max(100000).optional().error(new Error('公告正文不能为空且不超过100000字符')))
    contentMd?: string;

  @Rule(RuleType.string().valid('all', 'groups').optional().error(new Error('推送范围不合法')))
    targetType?: AnnouncementTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).optional())
    targetGroupIds?: string[];

  @Rule(RuleType.string().valid('info', 'important', 'urgent').optional().error(new Error('公告级别不合法')))
    level?: AnnouncementLevel;

  @Rule(RuleType.boolean().optional())
    showBanner?: boolean;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    bannerExpireAt?: Date | string | null;

  @Rule(RuleType.boolean().optional())
    forcePopup?: boolean;

  @Rule(RuleType.string().valid('draft', 'now', 'scheduled').optional().error(new Error('发布方式不合法')))
    publishMode?: AnnouncementPublishMode;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    scheduledAt?: Date | string | null;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(10).optional())
    attachmentIds?: string[];
}

export class PublishAnnouncementDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    scheduledAt?: Date | string | null;
}

export class AnnouncementIdDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;
}

export class AdminAnnouncementListDTO {
  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(100).default(20))
    pageSize?: number;

  @Rule(RuleType.string().valid('', 'draft', 'scheduled', 'published', 'revoked').optional())
    status?: '' | AnnouncementStatus;

  @Rule(RuleType.string().valid('', 'all', 'groups').optional())
    targetType?: '' | AnnouncementTargetType;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;
}

export class UserAnnouncementListDTO {
  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(50).default(20))
    pageSize?: number;

  @Rule(RuleType.boolean().default(false))
    unreadOnly?: boolean;

  @Rule(RuleType.string().valid('', 'all', 'read', 'unread').optional())
    readStatus?: '' | 'all' | 'read' | 'unread';

  @Rule(RuleType.string().valid('', 'info', 'important', 'urgent').optional())
    level?: '' | AnnouncementLevel;

  @Rule(RuleType.string().valid('', 'all', 'groups').optional())
    targetType?: '' | AnnouncementTargetType;

  @Rule(RuleType.boolean().optional())
    hasAttachment?: boolean;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;
}

export class DownloadUserAttachmentDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    announcementId: string;

  @Rule(RuleType.string().trim().required().error(new Error('附件ID不能为空')))
    fileId: string;

  @Rule(RuleType.string().valid('', 'stream', 'ticket').optional())
    mode?: '' | 'stream' | 'ticket';
}

export class DownloadAdminAttachmentDTO {
  @Rule(RuleType.string().trim().required().error(new Error('附件ID不能为空')))
    fileId: string;

  @Rule(RuleType.string().valid('', 'stream', 'ticket').optional())
    mode?: '' | 'stream' | 'ticket';
}

export class DownloadTeamAttachmentDTO {
  @Rule(RuleType.string().trim().required().error(new Error('附件ID不能为空')))
    fileId: string;

  @Rule(RuleType.string().trim().allow('').optional())
    announcementId?: string;

  @Rule(RuleType.string().trim().allow('').optional())
    groupId?: string;

  @Rule(RuleType.string().valid('', 'stream', 'ticket').optional())
    mode?: '' | 'stream' | 'ticket';
}

export class DownloadTicketStreamDTO {
  @Rule(RuleType.string().trim().required().error(new Error('下载凭证不能为空')))
    ticket: string;
}

export class TeamAnnouncementListDTO {
  @Rule(RuleType.string().trim().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(100).default(20))
    pageSize?: number;

  @Rule(RuleType.string().valid('', 'draft', 'scheduled', 'published', 'revoked').optional())
    status?: '' | AnnouncementStatus;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;
}

export class TeamAnnouncementDetailDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.string().trim().allow('').optional())
    groupId?: string;
}

import { Rule, RuleType } from '@midwayjs/validate';
import type {
  AnnouncementConfirmMode,
  AnnouncementInteractiveTable,
  AnnouncementLevel,
  AnnouncementReplyMode,
  AnnouncementReplyTargetType,
  AnnouncementResponseVisibility,
  AnnouncementStatus,
  AnnouncementTargetType,
} from '../../../entity/announcement/announcement.js';
import type { AnnouncementConfirmStatus } from '../../../entity/announcement/announcement_read.js';
import type {
  TableFieldValue,
  TableRowResponseStatus,
} from '../../../entity/announcement/announcement_table_response.js';

export type AnnouncementPublishMode = 'draft' | 'now' | 'scheduled';

export class CreateAnnouncementDTO {
  @Rule(RuleType.string().trim().min(1).max(120).required().error(new Error('公告标题不能为空且不超过120字符')))
    title: string;

  @Rule(RuleType.string().trim().max(300).allow('').optional().error(new Error('公告简介不超过300字符')))
    summary?: string;

  @Rule(RuleType.string().max(100000).allow('').default('').error(new Error('公告正文不超过100000字符')))
    contentMd?: string;

  @Rule(RuleType.string().valid('all', 'groups', 'users').default('all').error(new Error('推送范围不合法')))
    targetType: AnnouncementTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).default([]))
    targetGroupIds?: string[];

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(1000).default([]))
    targetUserIds?: string[];

  @Rule(RuleType.string().valid('info', 'important', 'urgent').default('info').error(new Error('公告级别不合法')))
    level: AnnouncementLevel;

  @Rule(RuleType.boolean().default(false))
    showBanner?: boolean;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    bannerExpireAt?: Date | string | null;

  @Rule(RuleType.boolean().default(false))
    forcePopup?: boolean;

  @Rule(RuleType.string().valid('none', 'optional', 'required').optional().error(new Error('确认策略不合法')))
    confirmMode?: AnnouncementConfirmMode;

  @Rule(RuleType.string().valid('disabled', 'optional', 'required').optional().error(new Error('答复策略不合法')))
    replyMode?: AnnouncementReplyMode;

  @Rule(RuleType.string().valid('all', 'users').optional().error(new Error('答复对象范围不合法')))
    replyTargetType?: AnnouncementReplyTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(1000).optional())
    replyTargetUserIds?: string[];

  @Rule(RuleType.string().valid('all_recipients', 'admin_only').optional().error(new Error('可见范围配置不合法')))
    responseVisibility?: AnnouncementResponseVisibility;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    deadlineAt?: Date | string | null;

  @Rule(RuleType.boolean().optional())
    allowEditAfterSubmit?: boolean;

  @Rule(RuleType.array().items(RuleType.object()).max(5).optional().error(new Error('单条公告最多支持5张可回填表格')))
    interactiveTables?: AnnouncementInteractiveTable[];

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

  @Rule(RuleType.string().max(100000).allow('').optional().error(new Error('公告正文不超过100000字符')))
    contentMd?: string;

  @Rule(RuleType.string().valid('all', 'groups', 'users').optional().error(new Error('推送范围不合法')))
    targetType?: AnnouncementTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).optional())
    targetGroupIds?: string[];

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(1000).optional())
    targetUserIds?: string[];

  @Rule(RuleType.string().valid('info', 'important', 'urgent').optional().error(new Error('公告级别不合法')))
    level?: AnnouncementLevel;

  @Rule(RuleType.boolean().optional())
    showBanner?: boolean;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    bannerExpireAt?: Date | string | null;

  @Rule(RuleType.boolean().optional())
    forcePopup?: boolean;

  @Rule(RuleType.string().valid('none', 'optional', 'required').optional().error(new Error('确认策略不合法')))
    confirmMode?: AnnouncementConfirmMode;

  @Rule(RuleType.string().valid('disabled', 'optional', 'required').optional().error(new Error('答复策略不合法')))
    replyMode?: AnnouncementReplyMode;

  @Rule(RuleType.string().valid('all', 'users').optional().error(new Error('答复对象范围不合法')))
    replyTargetType?: AnnouncementReplyTargetType;

  @Rule(RuleType.array().items(RuleType.string().trim().min(1)).max(1000).optional())
    replyTargetUserIds?: string[];

  @Rule(RuleType.string().valid('all_recipients', 'admin_only').optional().error(new Error('可见范围配置不合法')))
    responseVisibility?: AnnouncementResponseVisibility;

  @Rule(RuleType.alternatives().try(RuleType.date(), RuleType.string().isoDate(), RuleType.valid(null, '')).optional())
    deadlineAt?: Date | string | null;

  @Rule(RuleType.boolean().optional())
    allowEditAfterSubmit?: boolean;

  @Rule(RuleType.array().items(RuleType.object()).max(5).optional().error(new Error('单条公告最多支持5张可回填表格')))
    interactiveTables?: AnnouncementInteractiveTable[];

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

  @Rule(RuleType.string().valid('', 'all', 'groups', 'users').optional())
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

  @Rule(RuleType.string().valid('', 'all', 'groups', 'users').optional())
    targetType?: '' | AnnouncementTargetType;

  @Rule(RuleType.boolean().optional())
    hasAttachment?: boolean;

  @Rule(RuleType.string().valid('', 'all', 'pending', 'confirmed').optional())
    confirmFilter?: '' | 'all' | 'pending' | 'confirmed';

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

export class ConfirmAnnouncementDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.string().valid('confirmed', 'issue', 'not_applicable').default('confirmed').error(new Error('确认状态不合法')))
    confirmStatus?: Exclude<AnnouncementConfirmStatus, ''>;

  @Rule(RuleType.string().trim().max(500).allow('').optional().error(new Error('答复内容不超过500字符')))
    replyText?: string;
}

export class RespondTableRowDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    announcementId: string;

  @Rule(RuleType.string().trim().min(1).max(64).required().error(new Error('表格ID不能为空')))
    tableId: string;

  @Rule(RuleType.string().trim().min(1).max(64).required().error(new Error('数据行ID不能为空')))
    rowId: string;

  @Rule(RuleType.string().valid('confirmed', 'issue').default('confirmed').error(new Error('行确认状态不合法')))
    status: TableRowResponseStatus;

  @Rule(RuleType.string().trim().max(1000).allow('').optional().error(new Error('行回复内容不超过1000字符')))
    replyText?: string;

  @Rule(RuleType.object().optional())
    fieldValues?: Record<string, TableFieldValue>;

  @Rule(RuleType.number().integer().min(0).optional())
    expectedVersion?: number;
}

export class RevokeTableRowResponseDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    announcementId: string;

  @Rule(RuleType.string().trim().min(1).max(64).required().error(new Error('表格ID不能为空')))
    tableId: string;

  @Rule(RuleType.string().trim().min(1).max(64).required().error(new Error('数据行ID不能为空')))
    rowId: string;
}

export class LockAnnouncementCollectionDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.boolean().required().error(new Error('锁定状态不能为空')))
    locked: boolean;
}

export class AnnouncementSummaryQueryDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.string().trim().allow('').optional())
    groupId?: string;
}

export class ExportAnnouncementSummaryDTO {
  @Rule(RuleType.string().trim().required().error(new Error('公告ID不能为空')))
    _id: string;

  @Rule(RuleType.string().trim().allow('').optional())
    groupId?: string;

  @Rule(RuleType.string().valid('', 'stream', 'ticket').optional())
    mode?: '' | 'stream' | 'ticket';
}

export class AdminAnnouncementUsersDTO {
  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;

  @Rule(RuleType.string().trim().max(2000).allow('').optional())
    groupIds?: string;

  @Rule(RuleType.number().integer().min(1).max(500).default(200))
    limit?: number;
}

export class TeamAnnouncementUsersDTO {
  @Rule(RuleType.string().trim().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;

  @Rule(RuleType.number().integer().min(1).max(500).default(200))
    limit?: number;
}

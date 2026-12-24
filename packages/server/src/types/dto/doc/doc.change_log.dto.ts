import { Rule, RuleType } from '@midwayjs/validate';
import type {
  DocChangeAction,
  DocChangeImpactLevel,
  DocChangeSource,
} from '../../../entity/doc/doc_change_log.js';

export class GetDocChangeLogListDto {
  @Rule(RuleType.string().trim().required().error(new Error('模块ID不能为空')))
    projectId: string;

  @Rule(RuleType.string().trim().allow('').optional())
    docId?: string;

  @Rule(RuleType.string().trim().allow('').optional())
    syncLogId?: string;

  @Rule(RuleType.string().valid('', 'openapi_sync', 'manual', 'import').optional())
    source?: '' | DocChangeSource;

  @Rule(RuleType.string().valid('', 'added', 'updated', 'deleted', 'archived', 'restored', 'renamed').optional())
    action?: '' | DocChangeAction;

  @Rule(RuleType.string().valid('', 'breaking', 'structural', 'doc').optional())
    impactLevel?: '' | DocChangeImpactLevel;

  @Rule(RuleType.boolean().optional())
    breakingOnly?: boolean;

  @Rule(RuleType.string().trim().max(100).allow('').optional())
    keyword?: string;

  @Rule(RuleType.number().optional())
    startTime?: number;

  @Rule(RuleType.number().optional())
    endTime?: number;

  @Rule(RuleType.number().min(1).default(1))
    pageNum?: number;

  @Rule(RuleType.number().min(1).max(100).default(20))
    pageSize?: number;
}

export class GetDocChangeLogDetailDto {
  @Rule(RuleType.string().trim().required().error(new Error('模块ID不能为空')))
    projectId: string;

  @Rule(RuleType.string().trim().required().error(new Error('变更记录ID不能为空')))
    _id: string;
}

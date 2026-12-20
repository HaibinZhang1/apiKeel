import { Rule, RuleType } from '@midwayjs/validate';
import type { DocManualFieldNoteScope } from '../../../entity/doc/doc_manual_note.js';

export class SaveDocManualDescriptionDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    docId: string;

  @Rule(RuleType.string().allow('').max(20000).default(''))
    description: string;
}

export class SaveDocManualFieldNoteDto {
  @Rule(RuleType.string().required())
    projectId: string;

  @Rule(RuleType.string().required())
    docId: string;

  @Rule(RuleType.string().valid('path', 'query', 'header', 'form', 'request', 'response').required())
    scope: DocManualFieldNoteScope;

  @Rule(RuleType.number().integer().min(0).max(599).default(0))
    statusCode?: number;

  @Rule(RuleType.string().trim().min(1).max(300).required())
    fieldPath: string;

  @Rule(RuleType.string().allow('').max(2000).default(''))
    note: string;
}

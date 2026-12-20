import { Body, Controller, Inject, Put } from '@midwayjs/core';
import { DocManualNoteService } from '../../service/doc/doc_manual_note.js';
import {
  SaveDocManualDescriptionDto,
  SaveDocManualFieldNoteDto,
} from '../../types/dto/doc/doc_manual_note.dto.js';

@Controller('/api')
export class DocManualNoteController {
  @Inject()
    docManualNoteService: DocManualNoteService;

  /**
   * 保存自动同步接口的手动补充描述（仅项目管理员）
   */
  @Put('/project/doc_manual_note/description')
  async saveDescription(@Body() params: SaveDocManualDescriptionDto) {
    return this.docManualNoteService.saveDescription(params);
  }

  /**
   * 保存自动同步接口单个字段的手动补充备注（仅项目管理员）
   */
  @Put('/project/doc_manual_note/field')
  async saveFieldNote(@Body() params: SaveDocManualFieldNoteDto) {
    return this.docManualNoteService.saveFieldNote(params);
  }
}

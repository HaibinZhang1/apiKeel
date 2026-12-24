import { Controller, Get, Inject, Query } from '@midwayjs/core';
import { CommonController } from '../common/common.js';
import { DocChangeLogService } from '../../service/doc/doc_change_log.service.js';
import {
  GetDocChangeLogDetailDto,
  GetDocChangeLogListDto,
} from '../../types/dto/doc/doc.change_log.dto.js';

@Controller('/api')
export class DocChangeLogController {
  @Inject()
    docChangeLogService: DocChangeLogService;

  @Inject()
    commonControl: CommonController;

  @Get('/project/change_log/list')
  async getChangeLogList(@Query() params: GetDocChangeLogListDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.docChangeLogService.getChangeLogList(params);
  }

  @Get('/project/change_log/detail')
  async getChangeLogDetail(@Query() params: GetDocChangeLogDetailDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.docChangeLogService.getChangeLogDetail(params);
  }
}

import { Body, Controller, Del, Get, Inject, Post, Put, Query } from '@midwayjs/core';
import { DocDebugCaseService } from '../../service/doc/doc_debug_case.js';
import {
  CreateDebugCaseDto,
  DeleteDebugCaseDto,
  IgnoreDebugCaseUpdateDto,
  ListDebugCasesDto,
  SaveDebugCaseResponseDto,
  SetDefaultMockCaseDto,
  SyncDebugCaseFieldsDto,
  UpdateDebugCaseDto,
} from '../../types/dto/doc/doc_debug_case.dto.js';

@Controller('/api')
export class DocDebugCaseController {
  @Inject()
    docDebugCaseService: DocDebugCaseService;

  /**
   * 获取指定接口下的全部调试用例
   */
  @Get('/project/debug_case/list')
  async listCases(@Query() params: ListDebugCasesDto) {
    return this.docDebugCaseService.listCases(params);
  }

  /**
   * 新建调试用例
   */
  @Post('/project/debug_case')
  async createCase(@Body() params: CreateDebugCaseDto) {
    return this.docDebugCaseService.createCase(params);
  }

  /**
   * 更新调试用例
   */
  @Put('/project/debug_case')
  async updateCase(@Body() params: UpdateDebugCaseDto) {
    return this.docDebugCaseService.updateCase(params);
  }

  /**
   * 删除调试用例
   */
  @Del('/project/debug_case')
  async deleteCase(@Body() params: DeleteDebugCaseDto) {
    return this.docDebugCaseService.deleteCase(params);
  }

  /**
   * 保存实时响应为当前用例的响应示例
   */
  @Post('/project/debug_case/save_response')
  async saveResponseExample(@Body() params: SaveDebugCaseResponseDto) {
    return this.docDebugCaseService.saveResponseExample(params);
  }

  /**
   * 按最新接口定义同步当前用例字段（保留兼容参数值）
   */
  @Post('/project/debug_case/sync_fields')
  async syncCaseFields(@Body() params: SyncDebugCaseFieldsDto) {
    return this.docDebugCaseService.syncCaseFields(params);
  }

  /**
   * 忽略当前接口版本的更新提醒
   */
  @Post('/project/debug_case/ignore_update')
  async ignoreUpdate(@Body() params: IgnoreDebugCaseUpdateDto) {
    return this.docDebugCaseService.ignoreUpdate(params);
  }

  /**
   * 将当前调试用例设为/取消该接口的服务端 Mock 默认响应
   */
  @Post('/project/debug_case/set_default_mock')
  async setDefaultMockCase(@Body() params: SetDefaultMockCaseDto) {
    return this.docDebugCaseService.setDefaultMockCase(params);
  }
}

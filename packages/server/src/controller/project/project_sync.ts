import { Body, Controller, Get, Inject, Post, Put, Query } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { CommonController } from '../common/common.js';
import { ProjectSyncService } from '../../service/sync/project_sync.service.js';
import { ProjectSyncScheduler } from '../../service/sync/project_sync.scheduler.js';
import {
  GetSyncConfigDto,
  GetSyncLogsDto,
  RunSyncNowDto,
  SaveSyncConfigDto,
  TestSyncConnectionDto,
} from '../../types/dto/project/project.sync.dto.js';
import { LoginTokenInfo } from '../../types/types.js';

@Controller('/api')
export class ProjectSyncController {
  @Inject()
    commonControl: CommonController;

  @Inject()
    projectSyncService: ProjectSyncService;

  @Inject()
    projectSyncScheduler: ProjectSyncScheduler;

  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  /**
   * 获取项目 OpenAPI 同步与三层加壳配置（非 admin 脱敏自定义 Header）
   */
  @Get('/project/sync/config')
  async getSyncConfig(@Query() params: GetSyncConfigDto) {
    const { permission } = await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.projectSyncService.getConfig(params.projectId, permission);
  }

  /**
   * 保存项目 OpenAPI 同步与三层加壳配置（收口为项目 admin 权限）
   */
  @Put('/project/sync/config')
  async saveSyncConfig(@Body() params: SaveSyncConfigDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'admin');
    const operator = this.ctx.tokenInfo?.loginName || 'admin';
    const data = await this.projectSyncService.saveConfig(params, operator);
    await this.projectSyncScheduler.reloadProject(params.projectId);
    return data;
  }

  /**
   * 测试 OpenAPI 连接与假 200 校验（readAndWrite 及以上）
   */
  @Post('/project/sync/test_connection')
  async testSyncConnection(@Body() params: TestSyncConnectionDto) {
    const { permission } = await this.commonControl.checkDocOperationPermissions(params.projectId, 'readAndWrite');
    return this.projectSyncService.testConnection(
      params,
      permission === 'admin' ? 'admin' : 'readAndWrite'
    );
  }

  /**
   * 手动立即同步（readAndWrite 及以上）
   */
  @Post('/project/sync/run')
  async runSyncNow(@Body() params: RunSyncNowDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readAndWrite');
    const operator = this.ctx.tokenInfo?.loginName || 'user';
    return this.projectSyncService.executeSyncForProject(params.projectId, {
      triggerType: 'manual',
      operator,
      force: Boolean(params.force),
    });
  }

  /**
   * 分页查询项目同步历史与变更明细（readOnly 及以上）
   */
  @Get('/project/sync/logs')
  async getSyncLogs(@Query() params: GetSyncLogsDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.projectSyncService.getSyncLogs(params.projectId, params.pageNum || 1, params.pageSize || 20);
  }
}

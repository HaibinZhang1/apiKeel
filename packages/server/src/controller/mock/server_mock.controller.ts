import { All, Body, Controller, Del, Get, Inject, Param, Post, Put, Query } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { CommonController } from '../common/common.js';
import { ServerMockService } from '../../service/mock/server_mock.service.js';
import {
  ClearServerMockLogsDto,
  CreateHttpMockFromDocDto,
  GetProjectMockConfigDto,
  GetServerMockLogsDto,
  SaveProjectMockConfigDto,
  ToggleHttpMockServerDto,
} from '../../types/dto/mock/server_mock.dto.js';
import { LoginTokenInfo } from '../../types/types.js';

@Controller('/api')
export class ServerMockController {
  @Inject()
    ctx: Context & { tokenInfo?: LoginTokenInfo };

  @Inject()
    commonControl: CommonController;

  @Inject()
    serverMockService: ServerMockService;

  /**
   * 获取项目级服务端 Mock 配置与三层响应外框配置（非 admin 脱敏 Token）
   */
  @Get('/project/mock/config')
  async getProjectMockConfig(@Query() params: GetProjectMockConfigDto) {
    const { permission } = await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.serverMockService.getProjectMockConfig(params.projectId, permission);
  }

  /**
   * 保存项目级服务端 Mock 配置（仅项目 admin 可修改）
   */
  @Put('/project/mock/config')
  async saveProjectMockConfig(@Body() params: SaveProjectMockConfigDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'admin');
    return this.serverMockService.saveProjectMockConfig(params);
  }

  /**
   * 快捷切换单个 HTTP Mock 节点的服务端启用状态（readAndWrite 及以上）
   */
  @Put('/project/mock/node_enabled')
  async toggleHttpMockNodeEnabled(@Body() params: ToggleHttpMockServerDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readAndWrite');
    return this.serverMockService.toggleHttpMockNodeEnabled(params);
  }

  /**
   * 从已有 HTTP / WebSocket 接口（含自动同步接口）一键创建预填好的 Mock 节点并自动收纳至对应 Mock 目录（readAndWrite 及以上）
   */
  @Post('/project/mock/create_from_doc')
  async createHttpMockFromDoc(@Body() params: CreateHttpMockFromDocDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readAndWrite');
    const operator = this.ctx.tokenInfo?.loginName || 'user';
    return this.serverMockService.createHttpMockFromDoc(params, operator);
  }

  /**
   * 分页查询服务端 Mock 调用日志（readOnly 及以上）
   */
  @Get('/project/mock/logs')
  async getServerMockLogs(@Query() params: GetServerMockLogsDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readOnly');
    return this.serverMockService.getServerMockLogs(params);
  }

  /**
   * 清空服务端 Mock 调用日志（readAndWrite 及以上）
   */
  @Del('/project/mock/logs')
  async clearServerMockLogs(@Body() params: ClearServerMockLogsDto) {
    await this.commonControl.checkDocOperationPermissions(params.projectId, 'readAndWrite');
    return this.serverMockService.clearServerMockLogs(params);
  }

  /**
   * 对外服务端 Mock 挡板入口（免登录，受项目开关与可选 Token 控制）
   */
  @All('/mock/:projectId')
  async handleRootMockRequest(@Param('projectId') projectId: string) {
    await this.serverMockService.handleIncomingMockRequest(this.ctx, projectId, '/');
  }

  @All('/mock/:projectId/(.*)')
  async handleWildcardMockRequest(@Param('projectId') projectId: string) {
    const prefix = `/api/mock/${projectId}`;
    const rawPathname = this.ctx.path || '';
    const subPath = rawPathname.startsWith(prefix) ? rawPathname.slice(prefix.length) : '/';
    await this.serverMockService.handleIncomingMockRequest(this.ctx, projectId, subPath || '/');
  }
}

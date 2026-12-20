import { Controller, Post, Get, Put, Del, Body, Inject, Query, UseGuard } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';

import {
  CreateGroupDTO,
  UpdateGroupDTO,
  AddMemberDTO,
  RemoveMemberDTO,
  UpdatePermissionDTO,
  RemoveGroupDTO,
  GetGroupProjectsDTO,
} from '../../types/dto/security/group.dto.js';
import { GroupService } from '../../service/security/group.js';
import { LoginTokenInfo } from '../../types/types.js';
import { AdminGuard } from '../../guard/admin.guard.js';

@Controller('/api')
export class GroupController {
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };

  @Inject()
    groupService: GroupService;

  // 创建团队（仅系统管理员）
  @Post('/group/create')
  @UseGuard(AdminGuard)
  async createGroup(@Body() params: CreateGroupDTO) {
    return this.groupService.createGroup(params);
  }

  // 更新团队信息（系统管理员或本团队管理员）
  @Put('/group/update')
  async updateGroup(@Body() params: UpdateGroupDTO) {
    return this.groupService.updateGroup(params);
  }

  // 查询团队管理列表（系统管理员看全部，普通用户看自己所属团队）
  @Get('/group/list')
  async getGroupList() {
    return this.groupService.getGroupList();
  }

  // 获取首页团队导航目录（我的团队 + 其他团队及对外开放模块统计）
  @Get('/group/directory')
  async getGroupDirectory() {
    return this.groupService.getGroupDirectory();
  }

  // 获取某团队下归属的模块列表
  @Get('/group/projects')
  async getGroupProjects(@Query() params: GetGroupProjectsDTO) {
    return this.groupService.getGroupProjects(params.groupId);
  }

  // 添加团队成员
  @Post('/group/member/add')
  async addMember(@Body() params: AddMemberDTO) {
    return this.groupService.addMember(params);
  }

  // 移除团队成员
  @Del('/group/member/remove')
  async removeMember(@Body() params: RemoveMemberDTO) {
    return this.groupService.removeMember(params.groupId, params.userId);
  }

  // 删除团队（仅系统管理员）
  @Del('/group/remove')
  @UseGuard(AdminGuard)
  async removeGroup(@Body() params: RemoveGroupDTO) {
    return this.groupService.removeGroup(params.ids);
  }

  // 更新成员权限
  @Put('/group/member/permission')
  async updateMemberPermission(@Body() params: UpdatePermissionDTO) {
    return this.groupService.updateMemberPermission(
      params.groupId,
      params.userId,
      params.permission
    );
  }
}

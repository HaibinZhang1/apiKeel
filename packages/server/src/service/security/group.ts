import { Config, Context, Inject, Provide, Logger } from '@midwayjs/core';
import { Group } from '../../entity/security/group.js';
import { ReturnModelType } from '@typegoose/typegoose';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { throwError } from '../../utils/utils.js';
import { GlobalConfig, LoginTokenInfo } from '../../types/types.js';
import { AddMemberDTO, CreateGroupDTO, UpdateGroupDTO } from '../../types/dto/security/group.dto.js';
import { Project } from '../../entity/project/project.js';
import { ILogger } from '@midwayjs/logger';

type GroupModuleStats = {
  totalModuleCount: number;
  publicModuleCount: number;
};

@Provide()
export class GroupService {
  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;
  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };
  @Config('apikeel')
    apikeelConfig: GlobalConfig['apikeel'];
  @Logger()
    logger: ILogger;

  private isSystemAdmin(): boolean {
    return this.ctx.tokenInfo?.role === 'admin';
  }

  // 校验用户是否具备团队管理权限（系统管理员兜底放行）
  private async checkGroupAdminPermission(group: Pick<Group, 'members'> | null, userId: string) {
    if (!group) {
      throwError(1003, '团队不存在');
    }
    if (this.isSystemAdmin()) {
      return;
    }
    const member = (group.members || []).find(m => m.userId === userId);
    if (!member) {
      throwError(4001, '用户不在团队中');
    }
    if (member.permission !== 'admin') {
      throwError(4001, '仅团队管理员可执行该操作');
    }
  }

  // 校验团队名唯一性
  private async validateGroupNameUnique(name?: string, excludeId?: string) {
    if (!name) return;
    const matchedGroup = await this.groupModel.findOne({ groupName: name, _id: { $ne: excludeId }, isEnabled: true });
    if (matchedGroup) {
      throwError(1003, '团队名称已存在');
    }
  }

  // 统计各团队下的归属模块数量与对外开放数量
  private async aggregateGroupModuleStats(): Promise<Map<string, GroupModuleStats>> {
    const rows = await this.projectModel.aggregate<{
      _id: string;
      totalModuleCount: number;
      publicModuleCount: number;
    }>([
      {
        $match: {
          isEnabled: true,
          ownerGroupId: { $exists: true, $nin: [null, ''] },
        },
      },
      {
        $group: {
          _id: '$ownerGroupId',
          totalModuleCount: { $sum: 1 },
          publicModuleCount: {
            $sum: {
              $cond: [{ $eq: ['$isPublic', true] }, 1, 0],
            },
          },
        },
      },
    ]);
    const statsMap = new Map<string, GroupModuleStats>();
    rows.forEach(row => {
      statsMap.set(String(row._id), {
        totalModuleCount: row.totalModuleCount || 0,
        publicModuleCount: row.publicModuleCount || 0,
      });
    });
    return statsMap;
  }

  // 创建团队（仅系统管理员可调用，由 Controller AdminGuard 拦截）
  async createGroup(params: CreateGroupDTO) {
    const creator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    const groupName = params.groupName.trim();
    if (!groupName) {
      throwError(1003, '团队名称不能为空');
    }
    if (await this.groupModel.findOne({ groupName, isEnabled: true })) {
      throwError(1003, '团队名称已存在');
    }
    const membersMap = new Map<string, {
      userId: string;
      userName: string;
      permission: 'readOnly' | 'readAndWrite' | 'admin';
      expireAt?: Date;
    }>();
    membersMap.set(creator.userId, {
      userId: creator.userId,
      userName: creator.userName,
      permission: 'admin',
    });
    (params.members || []).forEach(member => {
      if (!member?.userId || member.userId === creator.userId) return;
      membersMap.set(member.userId, {
        userId: member.userId,
        userName: member.userName,
        permission: member.permission,
        expireAt: member.expireAt,
      });
    });
    const newGroup = new Group();
    newGroup.groupName = groupName;
    newGroup.description = params.description || '';
    newGroup.creator = creator;
    newGroup.updator = creator;
    newGroup.isAllowInvite = true;
    newGroup.isEnabled = true;
    newGroup.members = Array.from(membersMap.values());
    const created = await this.groupModel.create(newGroup);
    return { _id: created._id.toString() };
  }

  // 更新团队信息
  async updateGroup(params: UpdateGroupDTO) {
    const { _id, description, isEnabled, isAllowInvite } = params;
    const groupName = params.groupName !== undefined ? params.groupName.trim() : undefined;
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    const group = await this.groupModel.findOne({ _id, isEnabled: true });
    if (!group) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(group, this.ctx.tokenInfo.id);
    if (groupName !== undefined) {
      if (!groupName) {
        throwError(1003, '团队名称不能为空');
      }
      await this.validateGroupNameUnique(groupName, _id);
    }
    const updateObj: Partial<Group> = {};
    if (groupName !== undefined) updateObj.groupName = groupName;
    if (description !== undefined) updateObj.description = description;
    if (isEnabled !== undefined) updateObj.isEnabled = isEnabled;
    if (isAllowInvite !== undefined) updateObj.isAllowInvite = isAllowInvite;
    updateObj.updator = updator;
    const updated = await this.groupModel.findByIdAndUpdate({ _id }, updateObj);
    // 同步更新模块额外授权团队列表中的团队名称
    if (groupName && groupName !== group.groupName) {
      await this.projectModel.updateMany(
        { 'groups.groupId': _id },
        { $set: { 'groups.$[elem].groupName': groupName } },
        { arrayFilters: [{ 'elem.groupId': _id }] }
      );
    }
    return updated;
  }

  // 获取团队详情
  async getGroupById(id: string) {
    const group = await this.groupModel.findOne(
      { _id: id, isEnabled: true },
      { groupName: 1, description: 1, creator: 1, members: 1, isAllowInvite: 1 }
    );
    if (!group) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(group, this.ctx.tokenInfo.id);
    return group;
  }

  // 删除团队（仅系统管理员可调用）
  async removeGroup(ids: string[]) {
    const validIds = Array.from(new Set((ids || []).filter(Boolean)));
    for (const groupId of validIds) {
      const group = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
      if (!group) {
        continue;
      }
      await this.checkGroupAdminPermission(group, this.ctx.tokenInfo.id);
      const moduleCount = await this.projectModel.countDocuments({
        ownerGroupId: groupId,
        isEnabled: true,
      });
      if (moduleCount > 0) {
        throwError(1003, `团队「${group.groupName}」下仍有 ${moduleCount} 个模块，请先迁移或删除模块后再删除团队`);
      }
    }
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    await this.groupModel.updateMany({ _id: { $in: validIds } }, { isEnabled: false, updator });
    // 清理所有模块额外授权列表中的残留团队引用
    if (validIds.length > 0) {
      await this.projectModel.updateMany(
        { 'groups.groupId': { $in: validIds } },
        { $pull: { groups: { groupId: { $in: validIds } } } }
      );
    }
    return;
  }

  // 查询团队列表（团队管理页使用：系统管理员看到全部团队，普通用户看到自己所属团队）
  async getGroupList() {
    const userId = this.ctx.tokenInfo.id;
    const isAdmin = this.isSystemAdmin();
    const filter = isAdmin
      ? { isEnabled: true }
      : {
        isEnabled: true,
        members: { $elemMatch: { userId } },
      };
    const [groups, statsMap] = await Promise.all([
      this.groupModel
        .find(filter, {
          groupName: 1,
          description: 1,
          creator: 1,
          updator: 1,
          members: 1,
          createdAt: 1,
          updatedAt: 1,
          isAllowInvite: 1,
        })
        .sort({ groupName: 1 })
        .lean(),
      this.aggregateGroupModuleStats(),
    ]);
    return groups.map(group => {
      const id = group._id.toString();
      const myMember = (group.members || []).find(m => m.userId === userId);
      const stats = statsMap.get(id) || { totalModuleCount: 0, publicModuleCount: 0 };
      const myPermission = myMember?.permission || null;
      return {
        ...group,
        _id: id,
        myPermission,
        canManage: isAdmin || myPermission === 'admin',
        totalModuleCount: stats.totalModuleCount,
        publicModuleCount: stats.publicModuleCount,
      };
    });
  }

  // 获取首页团队导航目录（所有登录用户可查：我的团队 + 其他团队及对外开放模块数量）
  async getGroupDirectory() {
    const userId = this.ctx.tokenInfo.id;
    const isAdmin = this.isSystemAdmin();
    const [groups, statsMap] = await Promise.all([
      this.groupModel
        .find(
          { isEnabled: true },
          { groupName: 1, description: 1, members: 1 }
        )
        .sort({ groupName: 1 })
        .lean(),
      this.aggregateGroupModuleStats(),
    ]);

    const myGroups: {
      _id: string;
      groupName: string;
      description: string;
      memberCount: number;
      totalModuleCount: number;
      publicModuleCount: number;
      myPermission: 'readOnly' | 'readAndWrite' | 'admin' | null;
      canCreateModule: boolean;
      canManage: boolean;
    }[] = [];
    const otherGroups: typeof myGroups = [];

    groups.forEach(group => {
      const id = group._id.toString();
      const members = group.members || [];
      const myMember = members.find(m => m.userId === userId);
      const stats = statsMap.get(id) || { totalModuleCount: 0, publicModuleCount: 0 };
      const myPermission = myMember?.permission || null;
      const item = {
        _id: id,
        groupName: group.groupName,
        description: group.description || '',
        memberCount: members.length,
        totalModuleCount: stats.totalModuleCount,
        publicModuleCount: stats.publicModuleCount,
        myPermission,
        canCreateModule: isAdmin || myPermission === 'admin' || myPermission === 'readAndWrite',
        canManage: isAdmin || myPermission === 'admin',
      };
      if (myMember) {
        myGroups.push(item);
      } else {
        otherGroups.push(item);
      }
    });

    return {
      isSystemAdmin: isAdmin,
      myGroups,
      otherGroups,
    };
  }

  // 获取团队下归属的模块列表（团队管理页使用）
  async getGroupProjects(groupId: string) {
    const group = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!group) {
      throwError(1003, '团队不存在');
    }
    const userId = this.ctx.tokenInfo.id;
    const isAdmin = this.isSystemAdmin();
    const isTeamMember = (group.members || []).some(m => m.userId === userId);
    const query: Record<string, unknown> = {
      isEnabled: true,
      ownerGroupId: groupId,
    };
    if (!isAdmin && !isTeamMember) {
      query.isPublic = true;
    }
    const projects = await this.projectModel
      .find(query, {
        projectName: 1,
        remark: 1,
        docNum: 1,
        owner: 1,
        isPublic: 1,
        updatedAt: 1,
        createdAt: 1,
      })
      .sort({ updatedAt: -1 })
      .lean();
    return projects.map(item => ({
      ...item,
      _id: item._id.toString(),
      isPublic: Boolean(item.isPublic),
    }));
  }

  // 添加团队成员
  async addMember(params: AddMemberDTO) {
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    const { groupId, userId, userName, permission, expireAt } = params;
    const matchedGroup = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!matchedGroup) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(matchedGroup, this.ctx.tokenInfo.id);
    if ((matchedGroup.members || []).some(m => m.userId === userId)) {
      throwError(1003, '用户已存在团队内');
    }
    const members = [...(matchedGroup.members || []), {
      userId,
      userName,
      permission,
      expireAt,
    }];
    try {
      await this.projectModel.updateMany(
        { 'groups.groupId': groupId },
        {
          $set: {
            'groups.$[elem].groupUsers': members,
          },
        },
        {
          arrayFilters: [{ 'elem.groupId': groupId }],
        }
      );
      await this.groupModel.findByIdAndUpdate({ _id: groupId }, { members, updator });
    } catch (error) {
      this.logger.error('添加团队成员失败:', error);
      throwError(1015, '添加团队成员失败');
    }
    return;
  }

  // 移除团队成员
  async removeMember(groupId: string, userId: string) {
    const group = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    if (!group) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(group, this.ctx.tokenInfo.id);
    const members = [...(group.members || [])];
    const adminCount = members.filter(m => m.permission === 'admin').length;
    const target = members.find(m => m.userId === userId);
    if (!target) {
      throwError(1003, '用户不在团队中');
    }
    if (target.permission === 'admin' && adminCount <= 1) {
      throwError(1003, '至少保留一个管理员');
    }
    const nextMembers = members.filter(m => m.userId !== userId);
    try {
      await this.projectModel.updateMany(
        { 'groups.groupId': groupId },
        {
          $set: {
            'groups.$[elem].groupUsers': nextMembers,
          },
        },
        {
          arrayFilters: [{ 'elem.groupId': groupId }],
        }
      );
      await this.groupModel.findByIdAndUpdate({ _id: groupId }, { members: nextMembers, updator });
    } catch (error) {
      this.logger.error('移除团队成员失败:', error);
      throwError(1015, '移除团队成员失败');
    }
    return;
  }

  // 更新成员权限
  async updateMemberPermission(groupId: string, userId: string, permission: 'readOnly' | 'readAndWrite' | 'admin') {
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    const group = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!group) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(group, this.ctx.tokenInfo.id);
    const members = (group.members || []).map(m => ({ ...m }));
    const targetUser = members.find(m => m.userId === userId);
    if (!targetUser) {
      throwError(1010, '被操作成员不存在');
    }
    const adminCount = members.filter(m => m.permission === 'admin').length;
    if (adminCount <= 1 && targetUser.permission === 'admin' && permission !== 'admin') {
      throwError(1008, '团队内必须至少保留一个管理员');
    }
    targetUser.permission = permission;
    try {
      await this.projectModel.updateMany(
        { 'groups.groupId': groupId },
        {
          $set: {
            'groups.$[elem].groupUsers': members,
          },
        },
        {
          arrayFilters: [{ 'elem.groupId': groupId }],
        }
      );
      await this.groupModel.findByIdAndUpdate({ _id: groupId }, { members, updator });
    } catch (error) {
      this.logger.error('更新团队成员权限失败:', error);
      throwError(1015, '更新团队成员权限失败');
    }
    return;
  }
}

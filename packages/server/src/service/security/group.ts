import { Config, Context, Inject, Provide, Logger } from '@midwayjs/core';
import mongoose from 'mongoose';
import { Group } from '../../entity/security/group.js';
import { User } from '../../entity/security/user.js';
import { ADMIN_ROLE_ID } from '../../entity/security/role.js';
import { ReturnModelType } from '@typegoose/typegoose';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { throwError } from '../../utils/utils.js';
import {
  DEFAULT_USER_PASSWORD_FALLBACK,
  hashPasswordWithSalt,
  validatePasswordDetail,
} from '../../rules/rules.js';
import { GlobalConfig, LoginTokenInfo } from '../../types/types.js';
import {
  AddMemberDTO,
  CreateGroupDTO,
  CreateGroupMemberUserDTO,
  ImportGroupMemberUsersDTO,
  ResetGroupMemberPasswordDTO,
  UpdateGroupDTO,
} from '../../types/dto/security/group.dto.js';
import { Project } from '../../entity/project/project.js';
import { ILogger } from '@midwayjs/logger';

const USER_ROLE_ID = '5ede0ba06f76185204584700';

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
  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };
  @Config('apikeel')
    apikeelConfig: GlobalConfig['apikeel'];
  @Config('security')
    securityConfig: GlobalConfig['security'];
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
    const [allActiveGroups, statsMap] = await Promise.all([
      this.groupModel
        .find(
          { isEnabled: true },
          {
            groupName: 1,
            description: 1,
            creator: 1,
            updator: 1,
            members: 1,
            createdAt: 1,
            updatedAt: 1,
            isAllowInvite: 1,
          }
        )
        .sort({ groupName: 1 })
        .lean(),
      this.aggregateGroupModuleStats(),
    ]);

    // 统计当前操作者管理的团队集合，以及每个成员归属的全部启用团队，用于精准判断团队管理员重置密码边界
    const managedGroupIdSet = new Set<string>();
    const userGroupsMap = new Map<string, { groupId: string; groupName: string }[]>();
    allActiveGroups.forEach(group => {
      const gid = group._id.toString();
      const members = group.members || [];
      if (isAdmin || members.some(m => m.userId === userId && m.permission === 'admin')) {
        managedGroupIdSet.add(gid);
      }
      members.forEach(m => {
        if (!m?.userId) return;
        const list = userGroupsMap.get(m.userId) || [];
        list.push({ groupId: gid, groupName: group.groupName });
        userGroupsMap.set(m.userId, list);
      });
    });

    const visibleGroups = isAdmin
      ? allActiveGroups
      : allActiveGroups.filter(g => (g.members || []).some(m => m.userId === userId));

    const visibleMemberIds = Array.from(
      new Set(
        visibleGroups
          .flatMap(g => (g.members || []).map(m => m.userId))
          .filter(id => id && mongoose.isValidObjectId(id))
      )
    );
    const systemAdminIdSet = new Set<string>();
    if (visibleMemberIds.length > 0) {
      const adminUsers = await this.userModel
        .find({ _id: { $in: visibleMemberIds }, roleIds: ADMIN_ROLE_ID }, { _id: 1 })
        .lean();
      adminUsers.forEach(u => systemAdminIdSet.add(u._id.toString()));
    }

    return visibleGroups.map(group => {
      const id = group._id.toString();
      const myMember = (group.members || []).find(m => m.userId === userId);
      const stats = statsMap.get(id) || { totalModuleCount: 0, publicModuleCount: 0 };
      const myPermission = myMember?.permission || null;
      const canManage = isAdmin || myPermission === 'admin';
      const enrichedMembers = (group.members || []).map(member => {
        const isMemberSystemAdmin = systemAdminIdSet.has(member.userId);
        let canResetPassword = false;
        let resetPasswordDisabledReason = '';
        if (canManage) {
          if (isAdmin) {
            canResetPassword = true;
          } else if (isMemberSystemAdmin) {
            canResetPassword = false;
            resetPasswordDisabledReason = '该成员为系统管理员，需由系统管理员重置密码';
          } else {
            const memberGroups = userGroupsMap.get(member.userId) || [];
            const unmanagedOtherGroups = memberGroups.filter(g => !managedGroupIdSet.has(g.groupId));
            if (unmanagedOtherGroups.length > 0) {
              canResetPassword = false;
              const names = unmanagedOtherGroups.map(g => g.groupName).slice(0, 3).join('、');
              resetPasswordDisabledReason = `该成员同时归属其他团队（${names}），需由系统管理员重置密码`;
            } else {
              canResetPassword = true;
            }
          }
        }
        return {
          ...member,
          isSystemAdmin: isMemberSystemAdmin,
          canResetPassword,
          resetPasswordDisabledReason,
        };
      });
      return {
        ...group,
        _id: id,
        members: enrichedMembers,
        myPermission,
        canManage,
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

  // 创建普通账号辅助逻辑（供团队管理员建号与批量导入复用，强制仅授予普通用户角色）
  private async createNormalUserAccount(loginName: string) {
    const trimmed = loginName.trim();
    if (!trimmed) {
      throwError(1003, '登录名称不能为空');
    }
    if (/guest/i.test(trimmed)) {
      throwError(2010, '用户名不能包含 guest');
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      throwError(2015, '用户名不能使用邮箱格式');
    }
    const existing = await this.userModel.findOne({ loginName: trimmed }).lean();
    if (existing) {
      throwError(1003, '登录名称已存在');
    }
    const defaultPwd = this.securityConfig?.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const { salt, password: hashPassword } = hashPasswordWithSalt(defaultPwd);
    const created = await this.userModel.create({
      loginName: trimmed,
      password: hashPassword,
      salt,
      roleIds: [USER_ROLE_ID],
      roleNames: ['普通用户'],
      isAllowInvite: true,
      isEnabled: true,
      mustChangePassword: true,
    });
    return {
      userId: created._id.toString(),
      userName: created.loginName,
    };
  }

  // 团队管理员新建普通账号并加入当前团队
  async createMemberUser(params: CreateGroupMemberUserDTO) {
    const { groupId, loginName, permission = 'readAndWrite' } = params;
    const matchedGroup = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!matchedGroup) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(matchedGroup, this.ctx.tokenInfo.id);

    const newUser = await this.createNormalUserAccount(loginName);
    const updator = {
      userId: this.ctx.tokenInfo.id,
      userName: this.ctx.tokenInfo.loginName,
    };
    const members = [
      ...(matchedGroup.members || []),
      {
        userId: newUser.userId,
        userName: newUser.userName,
        permission,
      },
    ];
    await this.groupModel.updateOne({ _id: groupId }, { $set: { members, updator } });
    await this.projectModel.updateMany(
      { 'groups.groupId': groupId },
      { $set: { 'groups.$[elem].groupUsers': members } },
      { arrayFilters: [{ 'elem.groupId': groupId }] }
    );
    return {
      userId: newUser.userId,
      userName: newUser.userName,
      permission,
    };
  }

  // 团队管理员 CSV 批量导入本团队成员（不存在则建普通账号，已存在且启用则直接拉入本团队）
  async importMemberUsers(params: ImportGroupMemberUsersDTO) {
    const { groupId, defaultPermission = 'readAndWrite', users = [] } = params;
    const matchedGroup = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!matchedGroup) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(matchedGroup, this.ctx.tokenInfo.id);

    const validPermissions = new Set(['readOnly', 'readAndWrite', 'admin']);
    const members = [...(matchedGroup.members || [])];
    const memberIdSet = new Set(members.map(m => m.userId));

    const result: {
      createdCount: number;
      joinedExistingCount: number;
      successCount: number;
      failCount: number;
      fails: { index: number; loginName: string; reason: string }[];
    } = {
      createdCount: 0,
      joinedExistingCount: 0,
      successCount: 0,
      failCount: 0,
      fails: [],
    };

    let membersChanged = false;
    for (let i = 0; i < users.length; i += 1) {
      const loginName = String(users[i]?.loginName || '').trim();
      const rawPerm = String(users[i]?.permission || '').trim();
      const targetPerm = (rawPerm || defaultPermission) as 'readOnly' | 'readAndWrite' | 'admin';

      if (!loginName) {
        result.failCount += 1;
        result.fails.push({ index: i, loginName: '', reason: '登录名称不能为空' });
        continue;
      }
      if (!validPermissions.has(targetPerm)) {
        result.failCount += 1;
        result.fails.push({
          index: i,
          loginName,
          reason: `团队权限不合法（支持 readOnly / readAndWrite / admin）：${rawPerm}`,
        });
        continue;
      }

      try {
        const existingUser = await this.userModel.findOne({ loginName }).lean();
        if (existingUser) {
          if (existingUser.isEnabled === false) {
            result.failCount += 1;
            result.fails.push({ index: i, loginName, reason: '该账号已被系统管理员禁用' });
            continue;
          }
          const uid = existingUser._id.toString();
          if (memberIdSet.has(uid)) {
            result.failCount += 1;
            result.fails.push({ index: i, loginName, reason: '该用户已在当前团队中' });
            continue;
          }
          members.push({
            userId: uid,
            userName: existingUser.loginName,
            permission: targetPerm,
          });
          memberIdSet.add(uid);
          membersChanged = true;
          result.joinedExistingCount += 1;
          result.successCount += 1;
        } else {
          const created = await this.createNormalUserAccount(loginName);
          members.push({
            userId: created.userId,
            userName: created.userName,
            permission: targetPerm,
          });
          memberIdSet.add(created.userId);
          membersChanged = true;
          result.createdCount += 1;
          result.successCount += 1;
        }
      } catch (err: unknown) {
        const customErr = err as { isCustomError?: boolean; msg?: string; message?: string };
        result.failCount += 1;
        result.fails.push({
          index: i,
          loginName,
          reason: customErr?.isCustomError ? (customErr.msg || '导入失败') : (customErr?.message || '导入失败'),
        });
      }
    }

    if (membersChanged) {
      const updator = {
        userId: this.ctx.tokenInfo.id,
        userName: this.ctx.tokenInfo.loginName,
      };
      await this.groupModel.updateOne({ _id: groupId }, { $set: { members, updator } });
      await this.projectModel.updateMany(
        { 'groups.groupId': groupId },
        { $set: { 'groups.$[elem].groupUsers': members } },
        { arrayFilters: [{ 'elem.groupId': groupId }] }
      );
    }

    return result;
  }

  // 团队管理员受限重置本团队成员密码（仅允许重置非系统管理员、且未归属其未管理其他团队的成员）
  async resetMemberPassword(params: ResetGroupMemberPasswordDTO) {
    const { groupId, userId, password } = params;
    const operatorId = this.ctx.tokenInfo.id;
    const isAdmin = this.isSystemAdmin();

    const matchedGroup = await this.groupModel.findOne({ _id: groupId, isEnabled: true }).lean();
    if (!matchedGroup) {
      throwError(1003, '团队不存在');
    }
    await this.checkGroupAdminPermission(matchedGroup, operatorId);

    const isInGroup = (matchedGroup.members || []).some(m => m.userId === userId);
    if (!isInGroup) {
      throwError(1003, '目标用户不在当前团队中');
    }

    const targetUser = await this.userModel.findById(userId).lean();
    if (!targetUser) {
      throwError(2004, '目标用户不存在');
    }
    if (targetUser.isEnabled === false) {
      throwError(2008, '目标用户已被禁用');
    }

    if (!isAdmin) {
      if ((targetUser.roleIds || []).includes(ADMIN_ROLE_ID)) {
        throwError(4001, '无权重置系统管理员密码');
      }
      const targetGroups = await this.groupModel
        .find({ isEnabled: true, 'members.userId': userId }, { groupName: 1, members: 1 })
        .lean();
      const unmanagedOtherGroups = targetGroups.filter(g => {
        const opMember = (g.members || []).find(m => m.userId === operatorId);
        return !opMember || opMember.permission !== 'admin';
      });
      if (unmanagedOtherGroups.length > 0) {
        const names = unmanagedOtherGroups.map(g => g.groupName).slice(0, 3).join('、');
        throwError(4001, `该成员同时归属其他团队（${names}），请由系统管理员统一重置密码`);
      }
    }

    const validation = validatePasswordDetail(password, {
      loginName: targetUser.loginName,
    });
    if (!validation.valid) {
      throwError(1007, validation.message);
    }

    const { salt, password: hashPassword } = hashPasswordWithSalt(password);
    const mustChangePassword = userId !== operatorId;
    await this.userModel.updateOne(
      { _id: userId },
      { $set: { salt, password: hashPassword, mustChangePassword } }
    );
    return;
  }
}

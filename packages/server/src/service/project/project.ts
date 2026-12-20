import { Config, Context, Inject, Provide, Logger } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import { AddProjectDto, AddMemberToProjectDto, ChangeMemberPermissionInProjectDto, DeleteProjectDto, DeleteMemberFromProjectDto, EditProjectDto, GetDeletedProjectListDto, GetProjectByKeywordDto, GetProjectFullInfoByIdDto, GetProjectInfoByIdDto, GetProjectListDto, GetProjectMembersByIdDto, RestoreProjectDto } from '../../types/dto/project/project.dto.js';
import { GroupItem, Project } from '../../entity/project/project.js';
import { Doc } from '../../entity/doc/doc.js';
import { GlobalConfig, LoginTokenInfo } from '../../types/types.js';
import { User } from '../../entity/security/user.js';
import { throwError } from '../../utils/utils.js';
import { ActiveGroupInfo, CommonController } from '../../controller/common/common.js';
import lodash from 'lodash';
import { DocMindParams } from '../../entity/doc/doc_mind_params.js';
import { DocMindParamsServer } from '../doc/doc_mind_params.js';
import { DocPrefixServer } from '../doc/doc_prefix.js';
import { ProjectVariableService } from './project_variable.js';
import { ProjectRulesService } from './project_rules.js';
import { ProjectSyncService } from '../sync/project_sync.service.js';
import { ProjectSyncScheduler } from '../sync/project_sync.scheduler.js';
import { Group } from '../../entity/security/group.js';
import { DEFAULT_GROUP_NAME } from '../../entity/init_entity.js';
import { ILogger } from '@midwayjs/logger';

@Provide()
export class ProjectService {
  @Config('apikeel')
    config: GlobalConfig['apikeel'];
  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;
  @InjectEntityModel(DocMindParams)
    docMindParamsModel: ReturnModelType<typeof DocMindParams>;
  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;
  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;
  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;
  @Inject()
    docMindParamsService: DocMindParamsServer;
  @Inject()
    projectRulesService: ProjectRulesService;
  @Inject()
    projectSyncService: ProjectSyncService;
  @Inject()
    projectSyncScheduler: ProjectSyncScheduler;
  @Inject()
    projectVariableService: ProjectVariableService;
  @Inject()
    docPrefixService: DocPrefixServer;
  @Inject()
    commonControl: CommonController;
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };
  @Logger()
    logger: ILogger;

  // 加载全量启用团队 Map，用于实时权限计算与归属团队名解析
  private async loadAllActiveGroupsMap(): Promise<Map<string, ActiveGroupInfo>> {
    const groups = await this.groupModel.find(
      { isEnabled: true },
      { groupName: 1, members: 1 }
    ).lean();
    const map = new Map<string, ActiveGroupInfo>();
    groups.forEach(group => {
      const id = group._id.toString();
      map.set(id, {
        _id: id,
        groupName: group.groupName,
        members: (group.members || []).map(m => ({
          userId: m.userId,
          userName: m.userName,
          permission: m.permission,
        })),
      });
    });
    return map;
  }

  // 解析新建模块的归属团队并校验当前用户是否具备新建权限
  private async resolveOwnerGroupForCreate(requestedOwnerGroupId?: string): Promise<{ _id: string; groupName: string; members: { userId: string; userName: string; permission: 'readOnly' | 'readAndWrite' | 'admin' }[] }> {
    const userId = this.ctx.tokenInfo.id;
    const isSystemAdmin = this.ctx.tokenInfo.role === 'admin';
    let targetGroup: { _id: { toString(): string }; groupName: string; members?: { userId: string; userName: string; permission: 'readOnly' | 'readAndWrite' | 'admin' }[] } | null = null;

    if (requestedOwnerGroupId) {
      if (!mongoose.isValidObjectId(requestedOwnerGroupId)) {
        throwError(1003, '归属团队不存在');
      }
      targetGroup = await this.groupModel.findOne({ _id: requestedOwnerGroupId, isEnabled: true }).lean();
      if (!targetGroup) {
        throwError(1003, '归属团队不存在或已禁用');
      }
    } else {
      // 兼容旧调用：自动回退到当前用户可写的第一个团队，或默认团队
      targetGroup = await this.groupModel.findOne({
        isEnabled: true,
        members: { $elemMatch: { userId, permission: { $in: ['admin', 'readAndWrite'] } } },
      }).sort({ groupName: 1 }).lean();
      if (!targetGroup && isSystemAdmin) {
        targetGroup =
          (await this.groupModel.findOne({ isEnabled: true, groupName: DEFAULT_GROUP_NAME }).lean()) ||
          (await this.groupModel.findOne({ isEnabled: true }).sort({ groupName: 1 }).lean());
      }
      if (!targetGroup) {
        throwError(4001, '请先加入有编辑权限的团队后再新建模块');
      }
    }

    if (!isSystemAdmin) {
      const member = (targetGroup.members || []).find(m => m.userId === userId);
      if (!member || member.permission === 'readOnly') {
        throwError(4001, '仅归属团队的管理员或可编辑成员可在该团队下新建模块');
      }
    }

    return {
      _id: targetGroup._id.toString(),
      groupName: targetGroup.groupName,
      members: targetGroup.members || [],
    };
  }

  /**
   * 新增模块
   */
  async addProject(params: AddProjectDto) {
    const { projectName, remark = '', users = [], groups = [], ownerGroupId, isPublic = false } = params;
    const ownerGroup = await this.resolveOwnerGroupForCreate(ownerGroupId);

    // 创建者默认以管理员写入直属成员（去重）
    const uniqueDirectUsers = new Map<string, {
      userId: string;
      userName: string;
      permission: 'readOnly' | 'readAndWrite' | 'admin';
    }>();
    uniqueDirectUsers.set(this.ctx.tokenInfo.id, {
      userName: this.ctx.tokenInfo.loginName,
      userId: this.ctx.tokenInfo.id,
      permission: 'admin',
    });
    users.forEach(user => {
      if (!user?.userId || user.userId === this.ctx.tokenInfo.id) return;
      uniqueDirectUsers.set(user.userId, user);
    });

    const projectInfo: Partial<Project> = {
      projectName,
      remark,
      ownerGroupId: ownerGroup._id,
      isPublic: Boolean(isPublic),
      users: Array.from(uniqueDirectUsers.values()),
      owner: {
        id: this.ctx.tokenInfo.id,
        name: this.ctx.tokenInfo.loginName,
      },
    };

    try {
      const extraGroupIds = Array.from(new Set(
        groups
          .map(v => v?.groupId)
          .filter((id): id is string => Boolean(id) && id !== ownerGroup._id && mongoose.isValidObjectId(id))
      ));
      const matchedGroups = extraGroupIds.length > 0
        ? await this.groupModel.find({ _id: { $in: extraGroupIds }, isEnabled: true }).lean()
        : [];
      const userSet = new Set<string>();
      userSet.add(this.ctx.tokenInfo.id);
      ownerGroup.members.forEach(member => userSet.add(member.userId));
      const fullGroups: GroupItem[] = [];
      matchedGroups.forEach(group => {
        fullGroups.push({
          groupId: group._id.toString(),
          groupName: group.groupName,
          groupUsers: group.members || [],
        });
        (group.members || []).forEach(member => {
          userSet.add(member.userId);
        });
      });
      projectInfo.users.forEach(user => {
        userSet.add(user.userId);
      });
      projectInfo.groups = fullGroups;
      const result = await this.projectModel.create([projectInfo]);
      const userIds = Array.from(userSet);
      if (userIds.length > 0) {
        await this.userModel.updateMany(
          { _id: { $in: userIds } },
          { $addToSet: { couldVisitProjects: result[0]._id.toString() } }
        );
      }
      return result[0]._id;
    } catch (error) {
      if ((error as { isCustomError?: boolean })?.isCustomError) {
        throw error;
      }
      this.logger.error('新增模块失败:', error);
      throwError(1015, '新增模块失败');
    }
  }

  /**
   * 给模块添加额外协作者或协防团队
   */
  async addMemberToProject(params: AddMemberToProjectDto) {
    const { projectId, name, type, permission, id } = params;
    const { projectInfo } = await this.commonControl.checkDocOperationPermissions(projectId, 'admin');
    const existingUsers = projectInfo.users || [];
    const existingGroups = projectInfo.groups || [];
    const memberLength = existingUsers.length + existingGroups.length;
    if (memberLength >= this.config.projectMaxMembers) {
      throwError(1014, '模块成员数量超过限制');
    }

    if (type === 'user') {
      if (existingUsers.some(u => u.userId === id)) {
        throwError(1003, '该用户已是当前模块成员');
      }
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, {
        $push: {
          users: {
            userName: name,
            userId: id,
            permission: permission || 'readAndWrite',
          },
        },
      });
      await this.userModel.updateOne({ _id: id }, { $addToSet: { couldVisitProjects: projectId } });
    } else if (type === 'group') {
      if (projectInfo.ownerGroupId && projectInfo.ownerGroupId === id) {
        throwError(1003, '该团队已是当前模块的归属团队，成员已自动继承权限');
      }
      if (existingGroups.some(g => g.groupId === id)) {
        throwError(1003, '该团队已关联当前模块');
      }
      const groupInfo = await this.groupModel.findOne({ _id: id, isEnabled: true }).lean();
      if (!groupInfo) {
        throwError(1003, '团队不存在或已禁用');
      }
      const groupUsers = (groupInfo.members || []).map(m => ({
        userId: m.userId,
        userName: m.userName,
        permission: m.permission,
      }));
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, {
        $push: {
          groups: {
            groupId: id,
            groupName: groupInfo.groupName || name,
            groupUsers,
          },
        },
      });
      const memberIds = groupUsers.map(v => v.userId);
      if (memberIds.length > 0) {
        await this.userModel.updateMany(
          { _id: { $in: memberIds } },
          { $addToSet: { couldVisitProjects: projectId } }
        );
      }
    }
  }

  /**
   * 从模块中删除额外成员或协防团队
   */
  async deleteMemberFromProject(params: DeleteMemberFromProjectDto) {
    const { projectId, id, memberType } = params;
    const { projectInfo, uniqueUsers } = await this.commonControl.checkDocOperationPermissions(projectId, 'admin');
    const isDeleteSelf = this.ctx.tokenInfo.id === id;
    const isSystemAdmin = this.ctx.tokenInfo.role === 'admin';
    const hasAdminUser = uniqueUsers.filter(v => v.permission === 'admin').length > 1;
    if (!isSystemAdmin && !hasAdminUser && isDeleteSelf) {
      return throwError(1013, '至少保留一个管理员');
    }
    if (memberType === 'user') {
      await this.userModel.updateOne({ _id: id }, { $pull: { couldVisitProjects: projectId } });
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, {
        $pull: {
          users: { userId: id },
        },
      });
    } else if (memberType === 'group') {
      const groupUserIdSet = new Set<string>();
      (projectInfo.groups || []).forEach(group => {
        if (group.groupId === id) {
          (group.groupUsers || []).forEach(user => {
            if (user?.userId) groupUserIdSet.add(user.userId);
          });
        }
      });
      if (mongoose.isValidObjectId(id)) {
        const liveGroup = await this.groupModel.findById(id, { members: 1 }).lean();
        (liveGroup?.members || []).forEach(m => {
          if (m?.userId) groupUserIdSet.add(m.userId);
        });
      }
      const groupUserIds = Array.from(groupUserIdSet);
      if (groupUserIds.length > 0) {
        await this.userModel.updateMany({ _id: { $in: groupUserIds } }, { $pull: { couldVisitProjects: projectId } });
      }
      await this.projectModel.findByIdAndUpdate({ _id: projectId }, {
        $pull: {
          groups: { groupId: id },
        },
      });
    }
    return;
  }

  /**
   * 改变直属成员在模块中的权限
   */
  async changeMemberPermissionInProject(params: ChangeMemberPermissionInProjectDto) {
    const { projectId, id, permission } = params;
    const { uniqueUsers } = await this.commonControl.checkDocOperationPermissions(projectId, 'admin');
    const isChangeSelf = this.ctx.tokenInfo.id === id;
    const isSystemAdmin = this.ctx.tokenInfo.role === 'admin';
    const hasAdminUser = uniqueUsers.filter(v => v.permission === 'admin').length > 1;
    if (!isSystemAdmin && !hasAdminUser && isChangeSelf && permission !== 'admin') {
      return throwError(1013, '至少保留一个管理员');
    }
    await this.projectModel.updateOne({ _id: projectId, 'users.userId': id }, {
      $set: { 'users.$.permission': permission },
    });
  }

  /**
   * 删除模块（软删除）
   */
  async deleteProject(params: DeleteProjectDto) {
    const { ids } = params;
    const deletedProjects: Project[] = [];
    for (let i = 0; i < ids.length; i++) {
      const { projectInfo } = await this.commonControl.checkDocOperationPermissions(ids[i], 'admin');
      deletedProjects.push(projectInfo);
    }

    const deletedAt = Date.now();
    const result = await this.projectModel.updateMany(
      { _id: { $in: ids } },
      { $set: { isEnabled: false, deletedAt } }
    );
    const userIds: Set<string> = new Set();
    deletedProjects.forEach(deletedProject => {
      (deletedProject.users || []).forEach(user => {
        userIds.add(user.userId);
      });
      (deletedProject.groups || []).forEach(group => {
        (group.groupUsers || []).forEach(user => {
          userIds.add(user.userId);
        });
      });
    });
    if (userIds.size > 0) {
      await this.userModel.updateMany(
        { _id: { $in: Array.from(userIds) } },
        { $pull: { couldVisitProjects: { $in: ids } } }
      );
    }
    for (const id of ids) {
      this.projectSyncScheduler.removeProject(id);
    }
    return result;
  }

  /**
   * 获取已删除模块列表
   * - 全局 role=admin：可查看所有已删除模块
   * - 否则：返回当前用户在模块内（含归属团队/额外团队）为 admin 的已删除模块
   */
  async getDeletedProjectList(params: GetDeletedProjectListDto) {
    const { pageNum, pageSize, startTime, endTime, projectName } = params;
    const isGlobalAdmin = this.ctx.tokenInfo.role === 'admin';

    const query = { isEnabled: false } as {
      isEnabled: boolean;
      projectName?: RegExp;
      createdAt?: {
        $gt?: number;
        $lt?: number;
      };
      $or?: Record<string, unknown>[];
    };

    let skipNum = 0;
    let limit = 200;
    if (pageSize != null && pageNum != null) {
      skipNum = (pageNum - 1) * pageSize;
      limit = pageSize;
    }
    if (startTime != null && endTime == null) {
      query.createdAt = { $gt: startTime, $lt: Date.now() };
    } else if (startTime != null && endTime != null) {
      query.createdAt = { $gt: startTime, $lt: endTime };
    }
    if (projectName != null) {
      query.projectName = new RegExp(lodash.escapeRegExp(projectName));
    }

    const activeGroupsMap = await this.loadAllActiveGroupsMap();
    if (!isGlobalAdmin) {
      const userId = this.ctx.tokenInfo.id;
      const adminGroupIds: string[] = [];
      activeGroupsMap.forEach((group, groupId) => {
        if (group.members.some(m => m.userId === userId && m.permission === 'admin')) {
          adminGroupIds.push(groupId);
        }
      });
      query.$or = [
        { users: { $elemMatch: { userId, permission: 'admin' } } },
        ...(adminGroupIds.length > 0
          ? [
            { ownerGroupId: { $in: adminGroupIds } },
            { 'groups.groupId': { $in: adminGroupIds } },
          ]
          : []),
      ];
    }

    const list = await this.projectModel
      .find(query, { createdAt: 0 })
      .skip(skipNum)
      .limit(limit)
      .sort({ deletedAt: -1, updatedAt: -1 })
      .lean();

    return list.map(project => ({
      ...project,
      ownerGroupName: project.ownerGroupId ? (activeGroupsMap.get(project.ownerGroupId)?.groupName || '') : '',
      isPublic: Boolean(project.isPublic),
      isDeleted: true,
    }));
  }

  /**
   * 恢复模块（软删除恢复）
   */
  async restoreProject(params: RestoreProjectDto): Promise<string[]> {
    const ids = lodash.uniq(params.ids || []).filter(Boolean);
    const isGlobalAdmin = this.ctx.tokenInfo.role === 'admin';
    const restoredIds: string[] = [];

    for (let i = 0; i < ids.length; i++) {
      const projectId = ids[i];
      if (!isGlobalAdmin) {
        await this.commonControl.checkDocOperationPermissions(projectId, 'admin');
      }

      const project = await this.projectModel.findById(projectId).lean();
      if (!project) {
        continue;
      }

      await this.projectModel.updateOne(
        { _id: projectId },
        { $set: { isEnabled: true }, $unset: { deletedAt: 1 } }
      );

      const userIds: Set<string> = new Set();
      (project.users || []).forEach(user => userIds.add(user.userId));
      (project.groups || []).forEach(group => {
        (group.groupUsers || []).forEach(user => userIds.add(user.userId));
      });

      if (userIds.size > 0) {
        await this.userModel.updateMany(
          { _id: { $in: Array.from(userIds) } },
          { $addToSet: { couldVisitProjects: projectId } }
        );
      }

      await this.projectSyncScheduler.reloadProject(projectId);
      restoredIds.push(projectId);
    }

    return restoredIds;
  }

  /**
   * 修改模块基本信息（名称、备注、归属团队、是否对外开放）
   */
  async editProject(params: EditProjectDto) {
    const { _id, projectName, remark, ownerGroupId, isPublic } = params;
    const { projectInfo } = await this.commonControl.checkDocOperationPermissions(_id, 'admin');
    const updateDoc: Record<string, unknown> = {};
    if (projectName !== undefined && projectName.trim()) {
      updateDoc.projectName = projectName.trim();
    }
    if (remark !== undefined) {
      updateDoc.remark = remark;
    }
    if (typeof isPublic === 'boolean') {
      updateDoc.isPublic = isPublic;
    }

    let pullExtraGroupId = '';
    if (ownerGroupId && ownerGroupId !== projectInfo.ownerGroupId) {
      if (!mongoose.isValidObjectId(ownerGroupId)) {
        throwError(1003, '目标归属团队不存在');
      }
      const targetGroup = await this.groupModel.findOne({ _id: ownerGroupId, isEnabled: true }).lean();
      if (!targetGroup) {
        throwError(1003, '目标归属团队不存在或已禁用');
      }
      const isSystemAdmin = this.ctx.tokenInfo.role === 'admin';
      const isTargetGroupAdmin = (targetGroup.members || []).some(
        m => m.userId === this.ctx.tokenInfo.id && m.permission === 'admin'
      );
      if (!isSystemAdmin && !isTargetGroupAdmin) {
        throwError(4001, '仅目标团队管理员或系统管理员可将模块迁移至该团队');
      }
      updateDoc.ownerGroupId = ownerGroupId;
      pullExtraGroupId = ownerGroupId;
    }

    if (Object.keys(updateDoc).length > 0 || pullExtraGroupId) {
      const mongoUpdate: Record<string, unknown> = {};
      if (Object.keys(updateDoc).length > 0) {
        mongoUpdate.$set = updateDoc;
      }
      if (pullExtraGroupId) {
        mongoUpdate.$pull = { groups: { groupId: pullExtraGroupId } };
      }
      await this.projectModel.updateOne({ _id }, mongoUpdate);
    }
    return;
  }

  /**
   * 列表形式获取模块（支持按归属团队与可见性筛选，并附带跨团队收藏列表）
   */
  async getProjectList(params: GetProjectListDto) {
    const { pageNum, pageSize, startTime, endTime, projectName, groupId, visibility } = params;
    const tokenInfo = this.ctx.tokenInfo;
    const userId = tokenInfo.id;
    const isSystemAdmin = tokenInfo.role === 'admin';

    const [activeGroupsMap, visitAndStar] = await Promise.all([
      this.loadAllActiveGroupsMap(),
      this.userModel.findOne({ _id: userId }, { recentVisitProjects: 1, starProjects: 1 }).lean(),
    ]);

    const myGroupIds: string[] = [];
    activeGroupsMap.forEach((group, id) => {
      if (group.members.some(m => m.userId === userId)) {
        myGroupIds.push(id);
      }
    });
    const myGroupIdSet = new Set(myGroupIds);

    const query: Record<string, unknown> = { isEnabled: true };
    let skipNum = 0;
    let limit = 500;
    if (pageSize != null && pageNum != null) {
      skipNum = (pageNum - 1) * pageSize;
      limit = pageSize;
    }
    if (startTime != null && endTime == null) {
      query.createdAt = { $gt: startTime, $lt: Date.now() };
    } else if (startTime != null && endTime != null) {
      query.createdAt = { $gt: startTime, $lt: endTime };
    }
    if (projectName != null && projectName.trim() !== '') {
      query.projectName = new RegExp(lodash.escapeRegExp(projectName.trim()), 'i');
    }
    if (visibility === 'public') {
      query.isPublic = true;
    } else if (visibility === 'private') {
      query.isPublic = { $ne: true };
    }

    if (groupId && groupId !== '__my__') {
      // 查看指定团队下的模块
      query.ownerGroupId = groupId;
      const canSeeAllInGroup = isSystemAdmin || myGroupIdSet.has(groupId);
      if (!canSeeAllInGroup) {
        const extraAccessOr: Record<string, unknown>[] = [
          { isPublic: true },
          { 'users.userId': userId },
        ];
        if (myGroupIds.length > 0) {
          extraAccessOr.push({ 'groups.groupId': { $in: myGroupIds } });
        }
        query.$or = extraAccessOr;
      }
    } else {
      // 查看「我的全部模块」（归属我的团队 + 被直接或按组授权的模块）
      const myAccessOr: Record<string, unknown>[] = [{ 'users.userId': userId }];
      if (myGroupIds.length > 0) {
        myAccessOr.push({ ownerGroupId: { $in: myGroupIds } });
        myAccessOr.push({ 'groups.groupId': { $in: myGroupIds } });
      }
      query.$or = myAccessOr;
    }

    const starIds = visitAndStar?.starProjects || [];
    const starIdSet = new Set(starIds);

    const rawList = await this.projectModel
      .find(query, { isEnabled: 0, createdAt: 0 })
      .skip(skipNum)
      .limit(limit)
      .sort({ updatedAt: -1 })
      .lean();

    const enrichProject = (item: (typeof rawList)[number]) => {
      const id = item._id.toString();
      const resolved = this.commonControl.resolveProjectPermission(item, activeGroupsMap, tokenInfo);
      const ownerGroupName = item.ownerGroupId
        ? (activeGroupsMap.get(item.ownerGroupId)?.groupName || '')
        : '';
      return {
        ...item,
        _id: id,
        ownerGroupId: item.ownerGroupId || '',
        ownerGroupName,
        isPublic: Boolean(item.isPublic),
        permission: resolved.permission || 'readOnly',
        isOwnerTeamMember: resolved.isOwnerTeamMember,
        isStared: starIdSet.has(id),
      };
    };

    const list = rawList.map(enrichProject);

    // 额外查出跨团队收藏且当前仍有权访问的模块
    const validStarObjectIds = starIds.filter(id => mongoose.isValidObjectId(id));
    let starList: ReturnType<typeof enrichProject>[] = [];
    if (validStarObjectIds.length > 0) {
      const starredDocs = await this.projectModel
        .find({ _id: { $in: validStarObjectIds }, isEnabled: true }, { isEnabled: 0, createdAt: 0 })
        .lean();
      const starMap = new Map<string, ReturnType<typeof enrichProject>>();
      starredDocs.forEach(doc => {
        const resolved = this.commonControl.resolveProjectPermission(doc, activeGroupsMap, tokenInfo);
        if (!resolved.permission) {
          return;
        }
        const enriched = enrichProject(doc);
        starMap.set(enriched._id, enriched);
      });
      starList = starIds
        .map(id => starMap.get(id))
        .filter((item): item is ReturnType<typeof enrichProject> => Boolean(item));
    }

    return {
      list,
      starList,
      recentVisitProjects: visitAndStar?.recentVisitProjects || [],
      starProjects: starIds,
    };
  }

  /**
   * 根据id获取模块基本信息
   */
  async getProjectInfoById(params: GetProjectInfoByIdDto) {
    const { _id } = params;
    await this.commonControl.checkDocOperationPermissions(_id, 'readOnly');
    const result = await this.projectModel.findById(
      { _id, isEnabled: true },
      { createdAt: 0, updatedAt: 0, apidocs: 0, isEnabled: 0 }
    );
    return result;
  }

  /**
   * 根据id获取模块完整信息
   */
  async getProjectFullInfoById(params: GetProjectFullInfoByIdDto) {
    const { _id } = params;
    const { permission, isOwnerTeamMember } = await this.commonControl.checkDocOperationPermissions(_id, 'readOnly');
    const mindParams = await this.docMindParamsService.geMindParams({ projectId: _id });
    const hosts = await this.docPrefixService.getDocPrefixEnum({ projectId: _id });
    const variables = await this.projectVariableService.getProjectVariableEnum({ projectId: _id });
    const rules = await this.projectRulesService.getProjectRulesById({ projectId: _id });
    const syncSummary = await this.projectSyncService.getProjectWorkbenchSyncSummary(_id);
    const projectInfo = await this.projectModel.findById(
      {
        _id,
        isEnabled: true,
      },
      {
        projectName: 1,
        ownerGroupId: 1,
        isPublic: 1,
      },
    ).lean();
    let ownerGroupName = '';
    if (projectInfo?.ownerGroupId && mongoose.isValidObjectId(projectInfo.ownerGroupId)) {
      const ownerGroup = await this.groupModel.findOne(
        { _id: projectInfo.ownerGroupId, isEnabled: true },
        { groupName: 1 }
      ).lean();
      ownerGroupName = ownerGroup?.groupName || '';
    }
    return {
      mindParams,
      projectName: projectInfo.projectName,
      _id: projectInfo._id,
      ownerGroupId: projectInfo.ownerGroupId || '',
      ownerGroupName,
      isPublic: Boolean(projectInfo.isPublic),
      isOwnerTeamMember,
      permission,
      hosts,
      variables,
      rules,
      envelopeConfig: syncSummary.envelopeConfig,
      syncStatus: syncSummary.syncStatus,
      mockSummary: syncSummary.mockSummary,
    };
  }

  /**
   * 根据id获取模块成员信息（包含归属团队 + 额外直属成员 + 额外协防团队）
   */
  async getProjectMembersById(params: GetProjectMembersByIdDto) {
    const { _id } = params;
    await this.commonControl.checkDocOperationPermissions(_id, 'readOnly');
    const result = await this.projectModel.findById(
      { _id, isEnabled: true },
      { ownerGroupId: 1, users: 1, 'groups.groupId': 1, 'groups.groupName': 1 }
    ).lean();
    const relatedGroupIds: string[] = [];
    if (result?.ownerGroupId) {
      relatedGroupIds.push(result.ownerGroupId);
    }
    (result?.groups || []).forEach(g => {
      if (g?.groupId) relatedGroupIds.push(g.groupId);
    });
    const activeGroupsMap = await this.commonControl.loadActiveGroupsMap(relatedGroupIds);
    const ownerGroupInfo = result?.ownerGroupId ? activeGroupsMap.get(result.ownerGroupId) : undefined;
    const liveExtraGroups = (result?.groups || [])
      .filter(g => g?.groupId && g.groupId !== result?.ownerGroupId && activeGroupsMap.has(g.groupId))
      .map(g => ({
        groupId: g.groupId,
        groupName: activeGroupsMap.get(g.groupId)?.groupName || g.groupName,
      }));
    return {
      ownerGroup: ownerGroupInfo
        ? {
          groupId: ownerGroupInfo._id,
          groupName: ownerGroupInfo.groupName,
          memberCount: ownerGroupInfo.members.length,
        }
        : null,
      users: result?.users || [],
      groups: liveExtraGroups,
    };
  }

  /**
   * 以枚举方式获取当前用户有权查看的模块
   */
  async getProjectEnum() {
    const userId = this.ctx.tokenInfo.id;
    const isSystemAdmin = this.ctx.tokenInfo.role === 'admin';
    if (isSystemAdmin) {
      return await this.projectModel.find({ isEnabled: true }, { projectName: 1 }).limit(500);
    }
    const myGroups = await this.groupModel.find(
      { isEnabled: true, 'members.userId': userId },
      { _id: 1 }
    ).lean();
    const myGroupIds = myGroups.map(g => g._id.toString());
    const query = {
      isEnabled: true,
      $or: [
        { isPublic: true },
        { 'users.userId': userId },
        ...(myGroupIds.length > 0
          ? [
            { ownerGroupId: { $in: myGroupIds } },
            { 'groups.groupId': { $in: myGroupIds } },
          ]
          : []),
      ],
    };
    return await this.projectModel.find(query, { projectName: 1 }).limit(500);
  }

  /**
   * 根据关键字获取模块列表
   */
  async getProjectListByKeyword(params: GetProjectByKeywordDto) {
    const { keyword } = params;
    const userId = this.ctx.tokenInfo.id;
    const myGroups = await this.groupModel.find(
      { isEnabled: true, 'members.userId': userId },
      { _id: 1 }
    ).lean();
    const myGroupIds = myGroups.map(g => g._id.toString());
    const query = {
      isEnabled: true,
      $or: [
        { isPublic: true },
        { 'users.userId': userId },
        ...(myGroupIds.length > 0
          ? [
            { ownerGroupId: { $in: myGroupIds } },
            { 'groups.groupId': { $in: myGroupIds } },
          ]
          : []),
      ],
    };
    const limit = 200;
    const allProjects = await this.projectModel.find(query, { isEnabled: 0, createdAt: 0 }).limit(limit).sort({ updatedAt: -1 }).lean();
    const projectIds = allProjects.map(v => v._id.toString());

    const docs = await this.docModel.find({
      projectId: { $in: projectIds },
      'item.url.path': new RegExp(lodash.escapeRegExp(keyword)),
    }, {
      projectId: 1,
    }).lean();

    const matchedProjectIdSet = new Set(docs.map(docInfo => docInfo.projectId));
    const filteredProjects = allProjects.filter(project => matchedProjectIdSet.has(project._id.toString()));
    const visitAndStar = await this.userModel.findOne({ _id: userId }, { recentVisitProjects: 1, starProjects: 1 }).lean();
    return {
      list: filteredProjects,
      recentVisitProjects: visitAndStar?.recentVisitProjects || [],
      starProjects: visitAndStar?.starProjects || [],
    };
  }
}

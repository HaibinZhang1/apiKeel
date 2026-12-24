import { Inject, Provide } from '@midwayjs/core';
import { Context } from '@midwayjs/koa';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import mongoose from 'mongoose';
import { Project } from '../../entity/project/project.js';
import { Group } from '../../entity/security/group.js';
import { LoginTokenInfo } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';
import lodash from 'lodash';

export type ProjectPermissionLevel = 'readOnly' | 'readAndWrite' | 'admin';

export type ProjectMemberLike = {
  userId: string;
  userName: string;
  permission: ProjectPermissionLevel;
};

export type ActiveGroupInfo = {
  _id: string;
  groupName: string;
  members: ProjectMemberLike[];
};

const PERMISSION_WEIGHT: Record<ProjectPermissionLevel, number> = {
  readOnly: 1,
  readAndWrite: 2,
  admin: 3,
};

export function pickHigherPermission(
  a: ProjectPermissionLevel | null,
  b: ProjectPermissionLevel | null
): ProjectPermissionLevel | null {
  if (!a) return b;
  if (!b) return a;
  return PERMISSION_WEIGHT[a] >= PERMISSION_WEIGHT[b] ? a : b;
}

const ReadOnlyUrl = [
  {
    url: '/api/project/project_list',
    method: 'get',
  },
  {
    url: '/api/project/project_enum',
    method: 'get',
  },
  {
    url: '/api/project/project_full_info',
    method: 'get',
  },
  {
    url: '/api/project/project_members',
    method: 'get',
  },
  {
    url: '/api/project/visited',
    method: 'put',
  },
  {
    url: '/api/project/star',
    method: 'put',
  },
  {
    url: '/api/project/unstar',
    method: 'put',
  },
  {
    url: '/api/project/share_info',
    method: 'get',
  },
  {
    url: '/api/project/share',
    method: 'get',
  },
  {
    url: '/api/project/doc_tree_node',
    method: 'get',
  },
  {
    url: '/api/project/doc_tree_folder_node',
    method: 'get',
  },
  {
    url: '/api/project/doc_detail',
    method: 'get',
  },
  {
    url: '/api/project/export/html',
    method: 'post',
  },
  {
    url: '/api/project/export/json',
    method: 'post',
  },
  {
    url: '/api/project/export/online',
    method: 'post',
  },
  {
    url: '/api/docs/docs_history_operator_enum',
    method: 'get',
  },
  {
    url: '/api/docs/docs_deleted_list',
    method: 'get',
  },
  {
    url: '/api/project/project_variable',
    method: 'get',
  },
  {
    url: '/api/project/project_variable_enum',
    method: 'get',
  },
  {
    url: '/api/project/environment/list',
    method: 'get',
  },
  {
    url: '/api/project/environment/variable/list',
    method: 'get',
  },
  {
    url: '/api/project/sync/config',
    method: 'get',
  },
  {
    url: '/api/project/sync/logs',
    method: 'get',
  },
  {
    url: '/api/project/debug_case/list',
    method: 'get',
  },
  {
    url: '/api/project/mock/config',
    method: 'get',
  },
  {
    url: '/api/project/mock/logs',
    method: 'get',
  },
  {
    url: '/api/project/common_headers',
    method: 'get',
  },
  {
    url: '/api/project/common_header_by_id',
    method: 'get',
  },
  {
    url: '/api/project/global_common_headers',
    method: 'get',
  },
  {
    url: '/api/project/change_log/list',
    method: 'get',
  },
  {
    url: '/api/project/change_log/detail',
    method: 'get',
  },
  {
    url: '/api/project/subscription/status',
    method: 'get',
  },
  {
    url: '/api/project/subscription/toggle',
    method: 'post',
  },
  {
    url: '/api/project/subscription/preference',
    method: 'put',
  },
];

export function resolveProjectPermissionPure(
  project: Pick<Project, 'ownerGroupId' | 'isPublic' | 'users' | 'groups'>,
  activeGroupsMap: Map<string, ActiveGroupInfo>,
  tokenInfo: Pick<LoginTokenInfo, 'id' | 'role'>
): {
  permission: ProjectPermissionLevel | null;
  isOwnerTeamMember: boolean;
  isDirectOrExtraMember: boolean;
  uniqueUsers: ProjectMemberLike[];
} {
  const directUsers: ProjectMemberLike[] = (project.users || []).map(u => ({
    userId: u.userId,
    userName: u.userName,
    permission: u.permission,
  }));
  const ownerGroup = project.ownerGroupId ? activeGroupsMap.get(project.ownerGroupId) : undefined;
  const ownerGroupMembers: ProjectMemberLike[] = ownerGroup?.members || [];

  const extraGroupMembers: ProjectMemberLike[] = [];
  const seenGroupIds = new Set<string>();
  if (project.ownerGroupId) {
    seenGroupIds.add(project.ownerGroupId);
  }
  (project.groups || []).forEach(groupRef => {
    if (!groupRef?.groupId || seenGroupIds.has(groupRef.groupId)) {
      return;
    }
    seenGroupIds.add(groupRef.groupId);
    const liveGroup = activeGroupsMap.get(groupRef.groupId);
    if (liveGroup) {
      extraGroupMembers.push(...liveGroup.members);
    }
  });

  const allUsers = [...directUsers, ...ownerGroupMembers, ...extraGroupMembers];
  const uniqueUsers = lodash.uniqBy(allUsers, item => `${item.userId}-${item.permission}`);

  const userId = tokenInfo.id;
  const isOwnerTeamMember = ownerGroupMembers.some(m => m.userId === userId);
  const isDirectOrExtraMember =
    directUsers.some(u => u.userId === userId) ||
    extraGroupMembers.some(m => m.userId === userId);

  if (tokenInfo.role === 'admin') {
    return {
      permission: 'admin',
      isOwnerTeamMember,
      isDirectOrExtraMember,
      uniqueUsers,
    };
  }

  let resolved: ProjectPermissionLevel | null = null;
  for (const member of allUsers) {
    if (member.userId === userId) {
      resolved = pickHigherPermission(resolved, member.permission);
      if (resolved === 'admin') {
        break;
      }
    }
  }

  if (!resolved && project.isPublic) {
    resolved = 'readOnly';
  }

  return {
    permission: resolved,
    isOwnerTeamMember,
    isDirectOrExtraMember,
    uniqueUsers,
  };
}

@Provide()
export class CommonController {
  @Inject()
  private ctx: Context & { tokenInfo: LoginTokenInfo };

  @InjectEntityModel(Project)
  private projectModel: ReturnModelType<typeof Project>;

  @InjectEntityModel(Group)
  private groupModel: ReturnModelType<typeof Group>;

  // 批量加载启用中的团队实时成员
  async loadActiveGroupsMap(groupIds: string[]): Promise<Map<string, ActiveGroupInfo>> {
    const validIds = Array.from(new Set(groupIds.filter(id => id && mongoose.isValidObjectId(id))));
    const map = new Map<string, ActiveGroupInfo>();
    if (validIds.length === 0) {
      return map;
    }
    const groups = await this.groupModel.find(
      { _id: { $in: validIds }, isEnabled: true },
      { groupName: 1, members: 1 }
    ).lean();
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

  // 根据模块与实时团队信息解析当前用户权限
  resolveProjectPermission(
    project: Pick<Project, 'ownerGroupId' | 'isPublic' | 'users' | 'groups'>,
    activeGroupsMap: Map<string, ActiveGroupInfo>,
    tokenInfo: Pick<LoginTokenInfo, 'id' | 'role'>
  ): {
    permission: ProjectPermissionLevel | null;
    isOwnerTeamMember: boolean;
    isDirectOrExtraMember: boolean;
    uniqueUsers: ProjectMemberLike[];
  } {
    return resolveProjectPermissionPure(project, activeGroupsMap, tokenInfo);
  }

  // 检查权限是否满足
  isValidPermission(userPermission: ProjectPermissionLevel, needPermission: ProjectPermissionLevel = 'admin') {
    if (userPermission === 'admin') {
      return true;
    }
    if (userPermission === 'readAndWrite' && (needPermission === 'readAndWrite' || needPermission === 'readOnly')) {
      return true;
    }
    if (needPermission === 'readOnly') {
      return true;
    }
    return false;
  }

  async checkDocOperationPermissions(projectId: string, needPermission: ProjectPermissionLevel = 'readAndWrite') {
    const method = this.ctx.request.method.toLowerCase();
    const URL = this.ctx.request.URL;
    const matchedProject = await this.projectModel.findById({ _id: projectId }).lean();
    if (!matchedProject) {
      return throwError(4002, '暂无当前模块权限');
    }
    const relatedGroupIds: string[] = [];
    if (matchedProject.ownerGroupId) {
      relatedGroupIds.push(matchedProject.ownerGroupId);
    }
    (matchedProject.groups || []).forEach(group => {
      if (group?.groupId) {
        relatedGroupIds.push(group.groupId);
      }
    });
    const activeGroupsMap = await this.loadActiveGroupsMap(relatedGroupIds);
    const { permission, uniqueUsers, isOwnerTeamMember } = this.resolveProjectPermission(
      matchedProject,
      activeGroupsMap,
      this.ctx.tokenInfo
    );
    if (!permission) {
      throwError(4002, '暂无当前模块权限');
    }
    // 如果用户为只读用户，那么限制用户对于文档操作，只有白名单里面接口允许用户操作
    const accessableReadonlyUrl = ReadOnlyUrl.find(urlInfo => {
      return urlInfo.method === method && URL.pathname.startsWith(urlInfo.url);
    });
    if (permission === 'readOnly' && !accessableReadonlyUrl) {
      return throwError(1012, '只读用户不允许当前操作');
    }
    if (!this.isValidPermission(permission, needPermission)) {
      return throwError(1012, '当前权限无法执行当前操作');
    }
    return {
      projectInfo: matchedProject,
      permission,
      uniqueUsers,
      isOwnerTeamMember,
    };
  }
}

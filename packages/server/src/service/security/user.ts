import { Config, Inject, Provide } from '@midwayjs/core';
import {
  AddLastVisitedDto,
  AddUserDto,
  ChangePasswordByUserDto,
  ChangeUserInfoDto,
  ChangeUserStateDto,
  DisableUserDto,
  GetUserInfoByIdDto,
  GetUserListByNameDto,
  GetUserListDto,
  ImportUsersDto,
  LoginByPasswordDto,
  ResetPasswordByAdminDto,
  StarProjectDto,
  UnStarProjectDto,
} from '../../types/dto/security/user.dto.js';
import { throwError, uniqueByKey } from '../../utils/utils.js';
import { GlobalConfig, LoginTokenInfo } from '../../types/types.js';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { randomBytes } from 'crypto';
import { Context } from '@midwayjs/koa';
import * as jwt from 'jsonwebtoken';
import lodash from 'lodash';
import { createRequire } from 'node:module';
import mongoose from 'mongoose';
import { User } from '../../entity/security/user.js';
import { LoginRecord } from '../../entity/security/login_record.js';
import {
  DEFAULT_USER_PASSWORD_FALLBACK,
  hashPasswordWithSalt,
  validatePasswordDetail,
  verifyPasswordHash,
} from '../../rules/rules.js';
import { TableResponseWrapper } from '../../types/response/common/common.js';   
import { ClientMenu } from '../../entity/security/client_menu.js';
import { ClientRoutes } from '../../entity/security/client_routes.js';
import { ADMIN_ROLE_ID, Role } from '../../entity/security/role.js';
import { Group } from '../../entity/security/group.js';
import { Project } from '../../entity/project/project.js';
import { VerifyCodeService } from './verify_code.js';
import { SystemConfigService } from './system_config.js';
import {
  RegisterByEmailDto,
  LoginByEmailDto,
  BindEmailDto,
  UnbindEmailDto,
  ResetPasswordByEmailDto,
  SendEmailCodeDto,
} from '../../types/dto/security/user.dto.js';

const USER_ROLE_ID = '5ede0ba06f76185204584700';
const require = createRequire(import.meta.url);
const serverPackageJson = require('../../../package.json') as { version?: string };
const appVersion = serverPackageJson.version ?? '0.0.0';


@Provide()
export class UserService {
  @Inject()
    ctx: Context & { tokenInfo: LoginTokenInfo };
  @Config('jwtConfig')
    jwtConfig: GlobalConfig['jwtConfig'];
  @Config('security')
    securityConfig: GlobalConfig['security']
  @Config('pagination')
    paginationConfig: GlobalConfig['pagination']
  @Inject()
    verifyCodeService: VerifyCodeService;
  @Inject()
    systemConfigService: SystemConfigService;

  @InjectEntityModel(Role)
    roleModel: ReturnModelType<typeof Role>;
  @InjectEntityModel(ClientMenu)
    clientMenuModel: ReturnModelType<typeof ClientMenu>;
  @InjectEntityModel(ClientRoutes)
    clientRoutesModel: ReturnModelType<typeof ClientRoutes>;
  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;
  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;
  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;
  @InjectEntityModel(LoginRecord)
    loginRecordModel: ReturnModelType<typeof LoginRecord>;

  // 将用户添加到指定团队（用于新建/导入用户）
  private async addUserToGroups(
    userId: string,
    loginName: string,
    assignments: { groupId: string; permission: 'readOnly' | 'readAndWrite' | 'admin' }[]
  ) {
    if (!assignments.length) return;
    const updator = this.ctx.tokenInfo?.id
      ? { userId: this.ctx.tokenInfo.id, userName: this.ctx.tokenInfo.loginName }
      : { userId, userName: loginName };
    const uniqueAssignments = new Map<string, 'readOnly' | 'readAndWrite' | 'admin'>();
    assignments.forEach(item => {
      if (item.groupId && mongoose.isValidObjectId(item.groupId)) {
        uniqueAssignments.set(item.groupId, item.permission);
      }
    });
    const groupIds = Array.from(uniqueAssignments.keys());
    if (!groupIds.length) return;
    const groups = await this.groupModel.find({ _id: { $in: groupIds }, isEnabled: true }).lean();
    for (const group of groups) {
      const gid = group._id.toString();
      const members = [...(group.members || [])];
      if (members.some(m => m.userId === userId)) {
        continue;
      }
      members.push({
        userId,
        userName: loginName,
        permission: uniqueAssignments.get(gid) || 'readAndWrite',
      });
      await this.groupModel.updateOne({ _id: group._id }, { $set: { members, updator } });
      await this.projectModel.updateMany(
        { 'groups.groupId': gid },
        { $set: { 'groups.$[elem].groupUsers': members } },
        { arrayFilters: [{ 'elem.groupId': gid }] }
      );
    }
  }

  // 按差量同步用户所属团队（用于管理员编辑用户）
  private async syncUserGroups(
    userId: string,
    loginName: string,
    targetGroupIds: string[],
    defaultPermission: 'readOnly' | 'readAndWrite' | 'admin' = 'readAndWrite'
  ) {
    const validTargetIds = new Set(
      (targetGroupIds || []).filter(id => id && mongoose.isValidObjectId(id))
    );
    const updator = this.ctx.tokenInfo?.id
      ? { userId: this.ctx.tokenInfo.id, userName: this.ctx.tokenInfo.loginName }
      : { userId, userName: loginName };

    const currentGroups = await this.groupModel.find(
      { isEnabled: true, 'members.userId': userId }
    ).lean();

    // 先校验待移出团队是否存在“唯一管理员”冲突
    for (const group of currentGroups) {
      const gid = group._id.toString();
      if (validTargetIds.has(gid)) continue;
      const members = group.members || [];
      const selfMember = members.find(m => m.userId === userId);
      const adminCount = members.filter(m => m.permission === 'admin').length;
      if (selfMember?.permission === 'admin' && adminCount <= 1) {
        throwError(1008, `该用户是团队「${group.groupName}」的唯一管理员，请先在团队管理中指定其他管理员后再移出`);
      }
    }

    // 执行移出
    for (const group of currentGroups) {
      const gid = group._id.toString();
      if (validTargetIds.has(gid)) continue;
      const nextMembers = (group.members || []).filter(m => m.userId !== userId);
      await this.groupModel.updateOne({ _id: group._id }, { $set: { members: nextMembers, updator } });
      await this.projectModel.updateMany(
        { 'groups.groupId': gid },
        { $set: { 'groups.$[elem].groupUsers': nextMembers } },
        { arrayFilters: [{ 'elem.groupId': gid }] }
      );
    }

    // 执行新增
    const currentGroupIdSet = new Set(currentGroups.map(g => g._id.toString()));
    const toAddAssignments = Array.from(validTargetIds)
      .filter(gid => !currentGroupIdSet.has(gid))
      .map(groupId => ({ groupId, permission: defaultPermission }));
    await this.addUserToGroups(userId, loginName, toAddAssignments);
  }

  // 批量查询多个用户的所属团队信息
  private async loadUserGroupsMap(userIds: string[]) {
    const map = new Map<string, { groupId: string; groupName: string; permission: 'readOnly' | 'readAndWrite' | 'admin' }[]>();
    if (!userIds.length) return map;
    const groups = await this.groupModel.find(
      { isEnabled: true, 'members.userId': { $in: userIds } },
      { groupName: 1, members: 1 }
    ).sort({ groupName: 1 }).lean();
    const userIdSet = new Set(userIds);
    groups.forEach(group => {
      const gid = group._id.toString();
      (group.members || []).forEach(member => {
        if (!userIdSet.has(member.userId)) return;
        const list = map.get(member.userId) || [];
        list.push({
          groupId: gid,
          groupName: group.groupName,
          permission: member.permission,
        });
        map.set(member.userId, list);
      });
    });
    return map;
  }

  /**
   * 记录登录次数
   */
  async addLoginTimes() {
    const newLoginRecord = await this.loginRecordModel.updateOne(
      { ip: this.ctx.ip },
      {
        $set: { ip: this.ctx.ip, userAgent: this.ctx.get('user-agent') },
        $inc: { loginTimes: 1 },
      },
      { upsert: true }
    );
    return newLoginRecord.modifiedCount;
  }
  /**
   * 使用密码登录
   */
  async loginByPassword(params: LoginByPasswordDto) {
    const { loginName, password } = params;
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginName);
    const userInfo = await this.userModel.findOne({
      $or: [
        { loginName },
        ...(isEmail ? [{ email: loginName }] : [])
      ]
    });
    const env = this.ctx.app.getEnv();
    if (!userInfo) {
      return throwError(2004, env === 'local' ? '用户不存在' : '用户名/邮箱或密码错误')
    }
    if (!userInfo.isEnabled) {
      return throwError(2008, '用户被禁止登录，管理员可以启用当前用户');
    }
    //判断密码
    if (!verifyPasswordHash(password, userInfo.salt, userInfo.password)) {
      await this.addLoginTimes();
      return throwError(2004, '用户名/邮箱或密码错误');
    }
    //登录成功
    await this.loginRecordModel.updateOne(
      { ip: this.ctx.ip },
      {
        $set: { loginTimes: 0 },
      }
    );
    const defaultPwd = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const isUsingInitialOrLegacyPassword = password === '111111' || password === defaultPwd;
    const mustChangePassword = Boolean(userInfo.mustChangePassword) || isUsingInitialOrLegacyPassword;
    const userUpdateSet: Record<string, unknown> = {
      lastLogin: new Date(),
    };
    if (mustChangePassword && !userInfo.mustChangePassword) {
      userUpdateSet.mustChangePassword = true;
    }
    await this.userModel.findByIdAndUpdate(
      { _id: userInfo._id },
      {
        $inc: { loginTimes: 1 },
        $set: userUpdateSet,
      }
    );

    const role: LoginTokenInfo['role'] = userInfo.roleIds?.includes(ADMIN_ROLE_ID) ? 'admin' : 'user';
    const loginInfo: LoginTokenInfo = {
      id: userInfo.id,
      roleIds: userInfo.roleIds,
      loginName: userInfo.loginName,
      role,
      token: '',
      mustChangePassword,
    };
    const token = jwt.default.sign(loginInfo, this.jwtConfig.secretOrPrivateKey, {
      expiresIn: this.jwtConfig.expiresIn,
    });
    loginInfo.token = token;
    return loginInfo;
  }
  /**
   * 验证登录状态
   */
  async verifyLogin() {
    const tokenInfo = this.ctx.tokenInfo;
    if (!tokenInfo || !tokenInfo.id) {
      return throwError(4100, 'Token无效或已过期');
    }
    // 验证用户是否存在
    const userInfo = await this.userModel.findById(tokenInfo.id);
    if (!userInfo) {
      return throwError(2004, '用户不存在');
    }
    
    // 验证用户是否被禁用
    if (!userInfo.isEnabled) {
      return throwError(2008, '用户已被禁用');
    }
    
    // 返回验证结果和用户基本信息
    return {
      isValid: true,
      userInfo: {
        id: userInfo.id,
        loginName: userInfo.loginName,
        mustChangePassword: Boolean(userInfo.mustChangePassword),
      },
    };
  }
  /**
   * 修改密码(用户主动)
   */
  async changePasswordByUser(params: ChangePasswordByUserDto) {
    const { oldPassword, newPassword } = params;
    const { id } = this.ctx.tokenInfo;
    const userInfo = await this.userModel.findOne({ _id: id });
    if (!userInfo) {
      return throwError(2004, '用户不存在');
    }
    if (!verifyPasswordHash(oldPassword, userInfo.salt, userInfo.password)) {
      return throwError(2009, '原密码错误');
    }
    const defaultPwd = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const validation = validatePasswordDetail(newPassword, {
      loginName: userInfo.loginName,
      oldPassword,
      defaultPassword: defaultPwd,
    });
    if (!validation.valid) {
      return throwError(1007, validation.message);
    }

    // 修改密码时强制轮换新盐值，并解除强制修改密码状态
    const { salt, password: newHashPassword } = hashPasswordWithSalt(newPassword);
    await this.userModel.findByIdAndUpdate(
      { _id: id },
      { $set: { password: newHashPassword, salt, mustChangePassword: false } }
    );

    // 签发清除 mustChangePassword 标记后的新 Token，避免客户端继续携带受限 Token
    const role: LoginTokenInfo['role'] = userInfo.roleIds?.includes(ADMIN_ROLE_ID) ? 'admin' : 'user';
    const nextTokenPayload: LoginTokenInfo = {
      id: userInfo.id,
      roleIds: userInfo.roleIds,
      loginName: userInfo.loginName,
      role,
      token: '',
      mustChangePassword: false,
    };
    const token = jwt.default.sign(nextTokenPayload, this.jwtConfig.secretOrPrivateKey, {
      expiresIn: this.jwtConfig.expiresIn,
    });
    return {
      token,
      mustChangePassword: false,
    };
  }

  /**
   * 获取新建/导入用户的默认初始密码（仅系统管理员或团队管理员可访问）
   */
  async getDefaultUserPassword() {
    const tokenInfo = this.ctx.tokenInfo;
    const isSystemAdmin = Boolean(tokenInfo?.roleIds?.includes(ADMIN_ROLE_ID));
    if (!isSystemAdmin) {
      const hasManagedGroup = await this.groupModel.exists({
        isEnabled: true,
        members: {
          $elemMatch: {
            userId: tokenInfo.id,
            permission: 'admin',
          },
        },
      });
      if (!hasManagedGroup) {
        return throwError(4004, '暂无当前接口权限');
      }
    }
    return {
      defaultUserPassword: this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK,
    };
  }

  /**
   * 批量禁用用户
   */
  async disableUser(params: DisableUserDto) {
    const { ids } = params;
    await this.userModel.updateMany({ _id: { $in: ids }}, { $set: { isEnabled: false }});
  }
  /**
   * 管理员重置密码
   */
  async resetPasswordByAdmin(params: ResetPasswordByAdminDto) {
    const defaultPwd = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const { userId, password = defaultPwd } = params;
    const targetUser = await this.userModel.findById(userId).lean();
    if (!targetUser) {
      return throwError(2004, '用户不存在');
    }
    const validation = validatePasswordDetail(password, {
      loginName: targetUser.loginName,
    });
    if (!validation.valid) {
      return throwError(1007, validation.message);
    }
    const { salt, password: hashPassword } = hashPasswordWithSalt(password);
    const mustChangePassword = userId !== this.ctx.tokenInfo?.id;
    await this.userModel.updateOne(
      { _id: userId },
      { $set: { salt, password: hashPassword, mustChangePassword } }
    );
    return;
  }
  /**
   * 手动添加用户
   */
  async addUser(params: AddUserDto) {
    const { loginName, roleIds, roleNames, groupIds = [], groupPermission = 'readAndWrite' } = params;
    const hasUser = await this.userModel.findOne({ loginName });
    if (loginName.match(/guest/)) { //用于统计访客，内部部署可忽略
      return throwError(2010, '用户名不能以包含guest')
    }
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(loginName)) {
      return throwError(2015, '用户名不能使用邮箱格式')
    }
    if (hasUser) {
      return throwError(1003, '登录名称已存在')
    }
    const password = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const doc: Pick<User, 'loginName' | 'password' | 'salt' | 'roleIds' | 'roleNames' | 'isAllowInvite' | 'mustChangePassword'> = {
      loginName: '',
      password: '',
      salt: '',
      roleIds: [],
      roleNames: [],
      isAllowInvite: true,
      mustChangePassword: true,
    };
    const { salt, password: hashPassword } = hashPasswordWithSalt(password);
    doc.loginName = loginName;
    doc.password = hashPassword;
    doc.salt = salt;
    doc.roleIds = roleIds || [];
    doc.roleNames = roleNames || [];
    const createdUser = await this.userModel.create(doc);
    if (groupIds.length > 0) {
      await this.addUserToGroups(
        createdUser._id.toString(),
        loginName,
        groupIds.map(groupId => ({ groupId, permission: groupPermission }))
      );
    }
    return createdUser._id.toString();
  }

  /**
   * 批量导入用户（CSV 解析后提交，支持行内 groups 列或统一默认团队）
   */
  async importUsers(params: ImportUsersDto) {
    const [roleList, allActiveGroups] = await Promise.all([
      this.roleModel.find(
        { isEnabled: true, _id: { $in: [ADMIN_ROLE_ID, USER_ROLE_ID] } },
        { roleName: 1 }
      ).lean(),
      this.groupModel.find({ isEnabled: true }, { groupName: 1 }).lean(),
    ]);
    const roleIdToName = new Map<string, string>();
    roleList.forEach(role => {
      roleIdToName.set(role._id.toString(), role.roleName);
    });
    const groupNameToId = new Map<string, string>();
    allActiveGroups.forEach(group => {
      groupNameToId.set(group.groupName.trim(), group._id.toString());
    });

    const defaultGroupIds = (params.defaultGroupIds || []).filter(id => id && mongoose.isValidObjectId(id));
    const defaultGroupPermission = params.defaultGroupPermission || 'readAndWrite';
    const validPermissions = new Set(['readOnly', 'readAndWrite', 'admin']);

    const users = Array.isArray(params.users) ? params.users : [];
    const result: {
      successCount: number;
      failCount: number;
      fails: { index: number; loginName: string; reason: string }[];
    } = {
      successCount: 0,
      failCount: 0,
      fails: [],
    };

    for (let i = 0; i < users.length; i += 1) {
      const rawLoginName = users[i]?.loginName ?? '';
      const loginName = String(rawLoginName).trim();
      const rawRole = users[i]?.role ?? '';
      const rawGroups = String(users[i]?.groups ?? '').trim();
      const roleItems = String(rawRole)
        .split('|')
        .map(v => v.trim().toLowerCase())
        .filter(Boolean);

      if (!loginName) {
        result.failCount += 1;
        result.fails.push({ index: i, loginName: '', reason: '登录名称不能为空' });
        continue;
      }
      if (roleItems.length === 0) {
        result.failCount += 1;
        result.fails.push({ index: i, loginName, reason: '请选择角色' });
        continue;
      }

      const unknownRoles = roleItems.filter(r => r !== 'user' && r !== 'admin');
      if (unknownRoles.length) {
        result.failCount += 1;
        result.fails.push({ index: i, loginName, reason: `Invalid role: ${unknownRoles.join('|')}` });
        continue;
      }

      // 解析行内团队列（支持 "团队A|团队B" 或 "团队A:admin|团队B:readOnly"）
      let rowGroupAssignments: { groupId: string; permission: 'readOnly' | 'readAndWrite' | 'admin' }[] = [];
      let groupParseError = '';
      if (rawGroups) {
        const groupTokens = rawGroups.split('|').map(t => t.trim()).filter(Boolean);
        for (const token of groupTokens) {
          const [namePart, permPart] = token.split(':').map(s => s.trim());
          const gid = groupNameToId.get(namePart);
          if (!gid) {
            groupParseError = `团队不存在：${namePart}`;
            break;
          }
          const perm = permPart || defaultGroupPermission;
          if (!validPermissions.has(perm)) {
            groupParseError = `团队权限不合法（支持 readOnly / readAndWrite / admin）：${token}`;
            break;
          }
          rowGroupAssignments.push({
            groupId: gid,
            permission: perm as 'readOnly' | 'readAndWrite' | 'admin',
          });
        }
      } else if (defaultGroupIds.length > 0) {
        rowGroupAssignments = defaultGroupIds.map(groupId => ({
          groupId,
          permission: defaultGroupPermission,
        }));
      }

      if (groupParseError) {
        result.failCount += 1;
        result.fails.push({ index: i, loginName, reason: groupParseError });
        continue;
      }

      const roleSet = new Set(roleItems);
      const roleIds: string[] = [];
      const roleNames: string[] = [];
      if (roleSet.has('user')) {
        roleIds.push(USER_ROLE_ID);
        roleNames.push(roleIdToName.get(USER_ROLE_ID) ?? 'user');
      }
      if (roleSet.has('admin')) {
        roleIds.push(ADMIN_ROLE_ID);
        roleNames.push(roleIdToName.get(ADMIN_ROLE_ID) ?? 'admin');
      }
      try {
        const createdUserId = await this.addUser({ loginName, roleIds, roleNames });
        if (createdUserId && rowGroupAssignments.length > 0) {
          await this.addUserToGroups(createdUserId, loginName, rowGroupAssignments);
        }
        result.successCount += 1;
      } catch (err: any) {
        const reason = err?.isCustomError ? (err.msg || '导入失败') : (err?.message || '导入失败');
        result.failCount += 1;
        result.fails.push({ index: i, loginName, reason });
      }
    }

    return result;
  }
  /**
   * 获取用户列表
   */
  async getUserList(params: GetUserListDto) {
    const { pageNum, pageSize, startTime, endTime, loginName } = params;        
    const query = {} as {
      loginName?: RegExp;
      createdAt?: {
        $gt?: number,
        $lt?: number,
      };
    };
    let skipNum = 0;
    let limit = this.paginationConfig.max;
    if (pageSize != null && pageNum != null) {
      skipNum = (pageNum - 1) * pageSize;
      limit = pageSize;
    }
    if (startTime != null && endTime != null) {
      query.createdAt = { $gt: startTime, $lt: endTime };
    }
    if (loginName) {
      query.loginName = new RegExp(lodash.escapeRegExp(loginName));
    }
    const rows = await this.userModel.find(query,
      {
        password: 0,
        salt: 0,
        clientRoutes: 0,
        clinetMenus: 0,
        serverRoutes: 0,
        starProjects: 0
      }
    ).sort({
      loginTimes: -1
    }).skip(skipNum).limit(limit).lean();
    const total = await this.userModel.find(query).countDocuments();
    const userIds = rows.map(row => row._id.toString());
    const userGroupsMap = await this.loadUserGroupsMap(userIds);
    const enrichedRows = rows.map(row => {
      const uid = row._id.toString();
      const groups = userGroupsMap.get(uid) || [];
      return {
        ...row,
        groups,
        groupIds: groups.map(g => g.groupId),
      };
    });
    const result: TableResponseWrapper = {
      rows: enrichedRows,
      total,
    };
    return result;
  }
  /**
   * 禁用启用用户
   */
  async changeUserState(params: ChangeUserStateDto) {
    const { _id, isEnabled } = params;
    //admin用户无法被禁用
    await this.userModel.findOneAndUpdate({ _id, loginName: { $ne: 'admin' } }, { $set: { isEnabled }});
    return;
  }
  /**
   * 根据id获取用户信息
   */
  async getUserInfoById(params: GetUserInfoByIdDto) {
    const { _id } = params;
    const result = await this.userModel.findById({ _id }, {
      accessProjects: 0,
      isEnabled: 0,
      password: 0,
      salt: 0,
      clientRoutes: 0,
      clinetMenus: 0,
      serverRoutes: 0,
      starProjects: 0,
    }).lean();
    if (!result) {
      return null;
    }
    const userGroupsMap = await this.loadUserGroupsMap([_id]);
    const groups = userGroupsMap.get(_id) || [];
    return {
      ...result,
      groups,
      groupIds: groups.map(g => g.groupId),
    };
  }
  /**
   * 获取自身登录用户信息
   */
  async getLoggedInUserInfo() {
    const { id } = this.ctx.tokenInfo
    const result = await this.userModel.findById(
      { _id: id },
      {
        isEnabled: 0,
        roleIds: 0,
        roleNames: 0,
        loginTimes: 0,
        password: 0,
        salt: 0,
        clientRoutes: 0,
        clinetMenus: 0,
        serverRoutes: 0,
        starProjects: 0,
      }
    );
    return result;
  }
  /**
   * 根据用户名称查询用户列表
   */
  async getUserListByName(params: GetUserListByNameDto) {
    const { name } = params;
    const { tokenInfo } = this.ctx;
    if (!name) {
      return [];
    }
    const escapeName = new RegExp(lodash.escapeRegExp(name));
    const userList = await this.userModel.find({
      loginName: { $regex: escapeName },
      _id: { $ne: tokenInfo.id },
      isAllowInvite: true,
    }, { loginName: 1 }).lean();
    const result = userList.map(val => {
      return {
        userName: val.loginName,
        userId: val._id,
      };
    });
    return result;
  }
  /**
   * 根据用户名称查询用户列表
   */
  async getUserOrGroupListByName(params: GetUserListByNameDto) {
    const { name } = params;
    const { tokenInfo } = this.ctx;
    if (!name) {
      return [];
    }
    const escapeName = new RegExp(lodash.escapeRegExp(name));
    const userList = await this.userModel.find({
      loginName: { $regex: escapeName },
      _id: { $ne: tokenInfo.id },
      isAllowInvite: true,
      isEnabled: true,
    }, { loginName: 1 }).lean();
    const isSystemAdmin = tokenInfo.role === 'admin';
    const groupQuery = isSystemAdmin
      ? { groupName: { $regex: escapeName }, isEnabled: true }
      : {
        groupName: { $regex: escapeName },
        isEnabled: true,
        $or: [{ isAllowInvite: true }, { 'members.userId': tokenInfo.id }],
      };
    const groupList = await this.groupModel.find(groupQuery, { groupName: 1 }).lean();
    const validUserList = userList.map(val => {
      return {
        name: val.loginName,
        type: 'user',
        id: val._id,
      };
    });
    const validGroupList = groupList.map(val => {
      return {
        name: val.groupName,
        type: 'group',
        id: val._id,
      };
    })
    return validUserList.concat(validGroupList);
  }
  /**
   * 改变用户权限/登录名称/所属团队
   */
  async changeUserInfo(params: ChangeUserInfoDto) {
    const { _id, roleIds, roleNames, loginName, groupIds, groupPermission } = params;
    const existingUser = await this.userModel.findById(_id, { loginName: 1 }).lean();
    if (!existingUser) {
      throwError(2004, '用户不存在');
    }
    const nextLoginName = loginName || existingUser.loginName;
    if (groupIds !== undefined) {
      await this.syncUserGroups(_id, nextLoginName, groupIds, groupPermission || 'readAndWrite');
    }
    const updateDoc: Partial<User> = {};
    if (roleIds) {
      updateDoc.roleIds = roleIds;
    }
    if (roleNames) {
      updateDoc.roleNames = roleNames;
    }
    if (loginName) {
      updateDoc.loginName = loginName;
    }
    await this.userModel.findByIdAndUpdate({ _id }, updateDoc);
    if (loginName && loginName !== existingUser.loginName) {
      await this.groupModel.updateMany(
        { 'members.userId': _id },
        { $set: { 'members.$[elem].userName': loginName } },
        { arrayFilters: [{ 'elem.userId': _id }] }
      );
      await this.projectModel.updateMany(
        { 'users.userId': _id },
        { $set: { 'users.$[elem].userName': loginName } },
        { arrayFilters: [{ 'elem.userId': _id }] }
      );
    }
    return;
  }
  // 访客登录(默认创建一个固定密码的用户)
  async guestLogin() {
    const systemConfig = await this.systemConfigService.getSystemConfig();
    if (!this.securityConfig.allowGuestLogin || !systemConfig.enableGuest) {
      throwError(4003, '系统已关闭一键创建账号功能');
    }
    const loginName = `guest_${Date.now().toString().slice(-8)}`;
    const password = randomBytes(9).toString('base64url');
    const user: Partial<User> = {};
    const { salt, password: hashPassword } = hashPasswordWithSalt(password);
    user.loginName = loginName;
    user.password = hashPassword;
    user.salt = salt;
    user.mustChangePassword = false;
    user.roleIds = [USER_ROLE_ID];
    user.roleNames = ['普通用户'];
    await this.userModel.create(user);
    const loginTokenInfo = await this.loginByPassword({
      loginName,
      password,
    });
    return { ...loginTokenInfo, password };
  }
  /**
   * 添加最近访问页面
   */
  async addLastVisited(params: AddLastVisitedDto) {
    const { projectId } = params;
    const MAX_RECENT_VISIT = 5;
    const userInfo = this.ctx.tokenInfo;
    const recentVisit = await this.userModel.findOne({ _id: userInfo.id }, { recentVisitProjects: 1 }).lean();
    let recentVisitProjects = recentVisit.recentVisitProjects || [];
    const matchedVisitProjectIndex = recentVisitProjects.findIndex(val => val === projectId);
    if (matchedVisitProjectIndex  !== -1) { //匹配到数据则直接交换
      recentVisitProjects.splice(matchedVisitProjectIndex, 1);
      recentVisitProjects.unshift(projectId);
    } else {
      recentVisitProjects.unshift(projectId);
    }
    recentVisitProjects = recentVisitProjects.slice(0, MAX_RECENT_VISIT);
    const result = await this.userModel.findByIdAndUpdate({ _id: userInfo.id }, {
      $set: {
        recentVisitProjects
      }
    }, { new: true });
    return result.recentVisitProjects;
  }
  /**
   * 收藏项目
   */
  async starProject(params: StarProjectDto) {
    const { projectId } = params;
    const userInfo = this.ctx.tokenInfo;
    await this.userModel.findByIdAndUpdate({ _id: userInfo.id }, {
      $addToSet: {
        starProjects: projectId
      }
    });
    return;
  }
  /**
   * 取消收藏项目
   */
  async unStarProject(params: UnStarProjectDto) {
    const { projectId } = params;
    const userInfo = this.ctx.tokenInfo;
    await this.userModel.findByIdAndUpdate({ _id: userInfo.id }, {
      $pull: {
        starProjects: projectId
      }
    });
    return;
  }
  /**
   * 获取用户基本信息
   */
  async getUserBaseInfo() {
    const { tokenInfo } = this.ctx;
    const roleIds = tokenInfo.roleIds;
    const allClientRoutes = await this.clientRoutesModel.find({isEnabled: true}, { name: 1, path: 1 }); //系统所有前端路由
    const allClientMenu = await this.clientMenuModel.find({isEnabled: true}, { name: 1, path: 1, sort: 1 }); //系统所有前端菜单
    // const globalConfig = await this.ctx.model.Global.Config.findOne({});
    let clientRoutesResult: Partial<ClientRoutes & { id: string }>[] = [];
    let clientMenuResult: Partial<ClientMenu & { id: string }>[] = [];
    for (let i = 0; i < roleIds.length; i++) {
      const roleInfo = await this.roleModel.findById({ _id: roleIds[i] });
      if (roleInfo) {
        //前端路由
        const clientRoutes = roleInfo.clientRoutes.map(val => {
          const matchedData = allClientRoutes.find(val2 => {
            return val2._id.toString() === val;
          });
          return matchedData
        });
        clientRoutesResult = clientRoutesResult.concat(clientRoutes);
        //前端菜单
        const clientBanner = roleInfo.clientBanner.map(val => {
          return allClientMenu.find(val2 => {
            return val2._id.toString() === val;
          });
        }).filter(val => val); //过滤掉被删除的角色
        clientMenuResult = clientMenuResult.concat(clientBanner || []);
      }
    }
    clientRoutesResult = uniqueByKey(clientRoutesResult, 'id');
    clientMenuResult = uniqueByKey(clientMenuResult, 'id');
    return {
      ...tokenInfo,
      role: roleIds.includes(ADMIN_ROLE_ID) ? 'admin' : 'user',
      clientBanner: clientMenuResult.sort((a, b) => {
        return b.sort - a.sort;
      }),
      clientRoutes: clientRoutesResult,
      globalConfig: {
        title: '快乐摸鱼',
        version: appVersion,
        consoleWelcome: true,
        enableDocLink: true,
        autoUpdate: false,
        updateUrl: '',
      }
    };
  }
  //发送邮箱验证码
  async sendEmailCode(params: SendEmailCodeDto) {
    const { email, type } = params;
    await this.verifyCodeService.checkSendFrequency(email, type);
    if (type === 'register') {
      if (!this.securityConfig.allowEmailRegister) {
        throwError(2009, '系统未开放邮箱注册功能');
      }
      const existUser = await this.userModel.findOne({ email });
      if (existUser) {
        throwError(2010, '该邮箱已被注册');
      }
    } else if (type === 'login' || type === 'reset' || type === 'bind') {
      const existUser = await this.userModel.findOne({ email });
      if (type === 'bind') {
        if (existUser) {
          throwError(2011, '该邮箱已被其他用户绑定');
        }
      } else {
        if (!existUser) {
          throwError(2012, '该邮箱尚未注册');
        }
        if (!existUser.isEnabled) {
          throwError(2008, '用户被禁止登录');
        }
      }
    }
    await this.verifyCodeService.sendVerifyCode(email, type, this.ctx.ip);
  }
  //邮箱注册
  async registerByEmail(params: RegisterByEmailDto) {
    const systemConfig = await this.systemConfigService.getSystemConfig();
    if (!systemConfig.enableRegister) {
      throwError(4003, '系统已关闭注册功能');
    }
    if (!this.securityConfig.allowEmailRegister) {
      throwError(2009, '系统未开放邮箱注册功能');
    }
    const { email, code, password, loginName } = params;
    const existUser = await this.userModel.findOne({ email });
    if (existUser) {
      throwError(2010, '该邮箱已被注册');
    }
    await this.verifyCodeService.verifyCode(email, code, 'register');
    const finalLoginName = loginName || email.split('@')[0];
    if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(finalLoginName)) {
      throwError(2015, '用户名不能使用邮箱格式');
    }
    const defaultPwd = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const passwordValidation = validatePasswordDetail(password, {
      loginName: finalLoginName,
      defaultPassword: defaultPwd,
    });
    if (!passwordValidation.valid) {
      throwError(2013, passwordValidation.message);
    }
    const existLoginName = await this.userModel.findOne({ loginName: finalLoginName });
    if (existLoginName) {
      throwError(2014, '登录名已被使用，请指定其他登录名');
    }
    const { salt, password: hashPassword } = hashPasswordWithSalt(password);
    const newUser = await this.userModel.create({
      loginName: finalLoginName,
      email,
      password: hashPassword,
      salt,
      roleIds: [USER_ROLE_ID],
      roleNames: ['普通用户'],
      isEnabled: true,
      mustChangePassword: false,
    });
    const role: LoginTokenInfo['role'] = 'user';
    const loginInfo: LoginTokenInfo = {
      id: newUser.id,
      roleIds: newUser.roleIds,
      loginName: newUser.loginName,
      role,
      token: '',
      mustChangePassword: false,
    };
    const token = jwt.default.sign(loginInfo, this.jwtConfig.secretOrPrivateKey, {
      expiresIn: this.jwtConfig.expiresIn,
    });
    loginInfo.token = token;
    return loginInfo;
  }
  //邮箱登录
  async loginByEmail(params: LoginByEmailDto) {
    const { email, code } = params;
    const userInfo = await this.userModel.findOne({ email });
    if (!userInfo) {
      throwError(2012, '该邮箱尚未注册');
    }
    if (!userInfo.isEnabled) {
      throwError(2008, '用户被禁止登录');
    }
    await this.verifyCodeService.verifyCode(email, code, 'login');
    await this.userModel.findByIdAndUpdate(
      { _id: userInfo._id },
      {
        $inc: { loginTimes: 1 },
        $set: { lastLogin: new Date() },
      }
    );
    const role: LoginTokenInfo['role'] = userInfo.roleIds?.includes(ADMIN_ROLE_ID) ? 'admin' : 'user';
    const loginInfo: LoginTokenInfo = {
      id: userInfo.id,
      roleIds: userInfo.roleIds,
      loginName: userInfo.loginName,
      role,
      token: '',
      mustChangePassword: Boolean(userInfo.mustChangePassword),
    };
    const token = jwt.default.sign(loginInfo, this.jwtConfig.secretOrPrivateKey, {
      expiresIn: this.jwtConfig.expiresIn,
    });
    loginInfo.token = token;
    return loginInfo;
  }
  //绑定邮箱
  async bindEmail(params: BindEmailDto) {
    const { email, code, oldCode } = params;
    const { tokenInfo } = this.ctx;
    if (!tokenInfo || !tokenInfo.id) {
      throwError(4100, '请先登录');
    }
    const currentUser = await this.userModel.findById(tokenInfo.id);
    if (!currentUser) {
      throwError(4100, '用户不存在');
    }
    if (currentUser.email && !oldCode) {
      throwError(2014, '修改邮箱需要验证旧邮箱');
    }
    if (currentUser.email && oldCode) {
      await this.verifyCodeService.verifyCode(currentUser.email, oldCode, 'bind');
    }
    const existEmail = await this.userModel.findOne({ email });
    if (existEmail && existEmail._id.toString() !== tokenInfo.id) {
      throwError(2011, '该邮箱已被其他用户绑定');
    }
    await this.verifyCodeService.verifyCode(email, code, 'bind');
    await this.userModel.findByIdAndUpdate(tokenInfo.id, { email });
  }
  //解绑邮箱
  async unbindEmail(params: UnbindEmailDto) {
    const { code } = params;
    const { tokenInfo } = this.ctx;
    if (!tokenInfo || !tokenInfo.id) {
      throwError(4100, '请先登录');
    }
    const currentUser = await this.userModel.findById(tokenInfo.id);
    if (!currentUser) {
      throwError(4100, '用户不存在');
    }
    if (!currentUser.email) {
      throwError(2015, '您尚未绑定邮箱');
    }
    await this.verifyCodeService.verifyCode(currentUser.email, code, 'bind');
    await this.userModel.findByIdAndUpdate(tokenInfo.id, { $unset: { email: '' } });
  }
  //通过邮箱重置密码
  async resetPasswordByEmail(params: ResetPasswordByEmailDto) {
    const { email, code, newPassword } = params;
    const userInfo = await this.userModel.findOne({ email });
    if (!userInfo) {
      throwError(2012, '该邮箱尚未注册');
    }
    await this.verifyCodeService.verifyCode(email, code, 'reset');
    if (verifyPasswordHash(newPassword, userInfo.salt, userInfo.password)) {
      throwError(2013, '新密码不能与原密码相同');
    }
    const defaultPwd = this.securityConfig.defaultUserPassword || DEFAULT_USER_PASSWORD_FALLBACK;
    const passwordValidation = validatePasswordDetail(newPassword, {
      loginName: userInfo.loginName,
      defaultPassword: defaultPwd,
    });
    if (!passwordValidation.valid) {
      throwError(2013, passwordValidation.message);
    }
    const { salt, password: hashPassword } = hashPasswordWithSalt(newPassword);
    await this.userModel.findByIdAndUpdate(userInfo._id, {
      password: hashPassword,
      salt,
      mustChangePassword: false,
    });
  }
}

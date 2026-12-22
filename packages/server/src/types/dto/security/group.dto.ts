import { getSchema, Rule, RuleType } from '@midwayjs/validate';

class Member {
  @Rule(RuleType.string().required().error(new Error('用户ID不能为空')))
    userId: string;

  @Rule(RuleType.string().required().error(new Error('用户名不能为空')))
    userName: string;

  @Rule(
    RuleType.string()
      .valid('readOnly', 'readAndWrite', 'admin')
      .required()
      .error(new Error('权限类型不合法，只允许readOnly、readAndWrite、admin'))
  )
    permission: 'readOnly' | 'readAndWrite' | 'admin';

  @Rule(RuleType.date().min(new Date()).optional().error(new Error('过期时间需为未来时间')))
    expireAt?: Date;
}

// 创建团队 DTO
export class CreateGroupDTO {
  @Rule(RuleType.string().required().max(50).error(new Error('团队名称不能为空且不超过50字符')))
    groupName: string;

  @Rule(RuleType.string().max(255).allow('').error(new Error('描述不超过255字符')))
    description?: string;

  @Rule(RuleType.array().items(getSchema(Member)))
    members?: Member[];

}

// 更新团队 DTO
export class UpdateGroupDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    _id: string;

  @Rule(RuleType.string().max(50).optional().error(new Error('团队名称不能为空并且不超过50字符')))
    groupName?: string;

  @Rule(RuleType.string().max(255).allow('').optional().error(new Error('描述不超过200字符')))
    description?: string;

  @Rule(RuleType.boolean().optional().error(new Error('启用状态需为布尔值')))
    isEnabled?: boolean;
  
  @Rule(RuleType.boolean().optional())
    isAllowInvite?: boolean;
}
// 删除团队 DTO
export class RemoveGroupDTO {
  @Rule(RuleType.array().items(RuleType.string()).required())
    ids: string[];
}

// 分页查询 DTO
// export class PaginationDTO {
//   @Rule(RuleType.number().min(1).default(1).error(new Error('页码需大于0')))
//   pageNum?: number;

//   @Rule(RuleType.number().min(1).max(100).default(10).error(new Error('每页数量1-100')))
//   pageSize?: number;
// }

// 添加成员 DTO
export class AddMemberDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().required().error(new Error('用户ID不能为空')))
    userId: string;

  @Rule(RuleType.string().required().error(new Error('用户名不能为空')))
    userName: string;

  @Rule(
    RuleType.string()
      .valid('readOnly', 'readAndWrite', 'admin')
      .required()
      .error(new Error('权限类型不合法，只允许readOnly、readAndWrite、admin'))
  )
    permission: 'readOnly' | 'readAndWrite' | 'admin';

  @Rule(RuleType.date().min(new Date()).optional().error(new Error('过期时间需为未来时间')))
    expireAt?: Date;
}

// 移除成员 DTO
export class RemoveMemberDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().required().error(new Error('用户ID不能为空')))
    userId: string;
}

// 更新权限 DTO
export class UpdatePermissionDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().required().error(new Error('用户ID不能为空')))
    userId: string;

  @Rule(
    RuleType.string()
      .valid('readOnly', 'readAndWrite', 'admin')
      .required()
      .error(new Error('权限类型不合法'))
  )
    permission: 'readOnly' | 'readAndWrite' | 'admin';
}

// 团队详情查询 DTO
export class GroupDetailDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    id: string;
}

// 查询团队下归属模块 DTO
export class GetGroupProjectsDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;
}

// 团队管理员新建普通账号并加入本团队 DTO
export class CreateGroupMemberUserDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().trim().min(1).max(60).required().error(new Error('登录名称不能为空')))
    loginName: string;

  @Rule(
    RuleType.string()
      .valid('readOnly', 'readAndWrite', 'admin')
      .default('readAndWrite')
      .error(new Error('权限类型不合法，只允许readOnly、readAndWrite、admin'))
  )
    permission?: 'readOnly' | 'readAndWrite' | 'admin';
}

// 团队管理员批量导入本团队成员 DTO
export class ImportGroupMemberUsersDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(
    RuleType.string()
      .valid('readOnly', 'readAndWrite', 'admin')
      .default('readAndWrite')
      .error(new Error('默认权限不合法'))
  )
    defaultPermission?: 'readOnly' | 'readAndWrite' | 'admin';

  @Rule(
    RuleType.array()
      .items(
        RuleType.object().keys({
          loginName: RuleType.string().required(),
          permission: RuleType.string().allow('').optional(),
        })
      )
      .min(1)
      .required()
      .error(new Error('导入列表不能为空'))
  )
    users: { loginName: string; permission?: string }[];
}

// 团队管理员受限重置本团队成员密码 DTO
export class ResetGroupMemberPasswordDTO {
  @Rule(RuleType.string().required().error(new Error('团队ID不能为空')))
    groupId: string;

  @Rule(RuleType.string().required().error(new Error('用户ID不能为空')))
    userId: string;

  @Rule(RuleType.string().min(6).max(100).required().error(new Error('新密码长度需在 6~100 位之间')))
    password: string;
}

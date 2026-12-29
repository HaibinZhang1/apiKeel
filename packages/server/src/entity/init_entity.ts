import { ReturnModelType } from '@typegoose/typegoose';
import { User } from './security/user.js';
import { ServerRoutes } from './security/server_routes.js';
import { ClientRoutes } from './security/client_routes.js';
import { ADMIN_ROLE_ID, Role } from './security/role.js';
import { ClientMenu } from './security/client_menu.js';
import { Attachment } from './attachment/attachment.js';
import { Group } from './security/group.js';
import { Project } from './project/project.js';
import { Doc } from './doc/doc.js';
import { DEFAULT_USER_PASSWORD_FALLBACK, hashPasswordWithSalt } from '../rules/rules.js';

export const DEFAULT_GROUP_NAME = '默认团队';

/*
|--------------------------------------------------------------------------
| 初始化数据
|--------------------------------------------------------------------------
*/
const buildInitialUsers = (defaultUserPassword: string) => {
  const adminCredential = hashPasswordWithSalt(defaultUserPassword);
  const apikeelCredential = hashPasswordWithSalt(defaultUserPassword);
  const apikeel2Credential = hashPasswordWithSalt(defaultUserPassword);
  return [
    {
      clientRoutes: [] as User['clientRoutes'],
      clinetMenus: [] as User['clinetMenus'],
      isEnabled: true,
      loginName: 'admin',
      password: adminCredential.password,
      lastLogin: new Date(),
      roleIds: [
        ADMIN_ROLE_ID,
        '5ede0ba06f76185204584700',
      ],
      roleNames: ['系统管理员'],
      salt: adminCredential.salt,
      mustChangePassword: true,
      serverRoutes: [] as User['serverRoutes'],
      starProjects: [] as User['starProjects'],
    },
    {
      clientRoutes: [],
      clinetMenus: [],
      isEnabled: true,
      loginName: 'apikeel',
      lastLogin: new Date(),
      password: apikeelCredential.password,
      roleIds: ['5ede0ba06f76185204584700'],
      roleNames: ['普通用户'],
      salt: apikeelCredential.salt,
      mustChangePassword: true,
      serverRoutes: [],
      starProjects: [],
    },
    {
      clientRoutes: [],
      clinetMenus: [],
      isEnabled: true,
      loginName: 'apikeel2',
      lastLogin: new Date(),
      password: apikeel2Credential.password,
      roleIds: ['5ede0ba06f76185204584700'],
      roleNames: ['普通用户'],
      salt: apikeel2Credential.salt,
      mustChangePassword: true,
      serverRoutes: [],
      starProjects: [],
    },
  ];
};
const INITIAL_SERVER_ROUTES = [
  //=========================================================================//
  //全局公共请求头
  {
    _id: '67bd4893d9884f97a42261ff',
    groupName: 'api文档-全局公共请求头',
    method: 'get',
    name: '获取全局公共请求头',
    path: '/api/project/global_common_headers',
  },
  {
    _id: '67bd4893d9884f97a42863fe',
    groupName: 'api文档-全局公共请求头',
    method: 'put',
    name: '替换全局公共请求头',
    path: '/api/project/replace_global_common_headers',
  },
  // OpenAPI 自动同步与三层加壳
  {
    _id: '6f1e85a991093c38a013c501',
    groupName: 'api文档-OpenAPI同步',
    method: 'get',
    name: '获取OpenAPI同步配置',
    path: '/api/project/sync/config',
  },
  {
    _id: '6f1e85a991093c38a013c502',
    groupName: 'api文档-OpenAPI同步',
    method: 'put',
    name: '保存OpenAPI同步配置',
    path: '/api/project/sync/config',
  },
  {
    _id: '6f1e85a991093c38a013c503',
    groupName: 'api文档-OpenAPI同步',
    method: 'post',
    name: '测试OpenAPI同步连接',
    path: '/api/project/sync/test_connection',
  },
  {
    _id: '6f1e85a991093c38a013c504',
    groupName: 'api文档-OpenAPI同步',
    method: 'post',
    name: '立即执行OpenAPI同步',
    path: '/api/project/sync/run',
  },
  {
    _id: '6f1e85a991093c38a013c505',
    groupName: 'api文档-OpenAPI同步',
    method: 'get',
    name: '获取OpenAPI同步日志',
    path: '/api/project/sync/logs',
  },
  // 调试用例与响应示例
  {
    _id: '6f1e85a991093c38a013c601',
    groupName: 'api文档-调试用例',
    method: 'get',
    name: '获取接口调试用例列表',
    path: '/api/project/debug_case/list',
  },
  {
    _id: '6f1e85a991093c38a013c602',
    groupName: 'api文档-调试用例',
    method: 'post',
    name: '新建接口调试用例',
    path: '/api/project/debug_case',
  },
  {
    _id: '6f1e85a991093c38a013c603',
    groupName: 'api文档-调试用例',
    method: 'put',
    name: '更新接口调试用例',
    path: '/api/project/debug_case',
  },
  {
    _id: '6f1e85a991093c38a013c604',
    groupName: 'api文档-调试用例',
    method: 'delete',
    name: '删除接口调试用例',
    path: '/api/project/debug_case',
  },
  {
    _id: '6f1e85a991093c38a013c605',
    groupName: 'api文档-调试用例',
    method: 'post',
    name: '保存调试用例响应示例',
    path: '/api/project/debug_case/save_response',
  },
  {
    _id: '6f1e85a991093c38a013c606',
    groupName: 'api文档-调试用例',
    method: 'post',
    name: '同步调试用例字段',
    path: '/api/project/debug_case/sync_fields',
  },
  {
    _id: '6f1e85a991093c38a013c607',
    groupName: 'api文档-调试用例',
    method: 'post',
    name: '忽略接口更新提醒',
    path: '/api/project/debug_case/ignore_update',
  },
  {
    _id: '6f1e85a991093c38a013c608',
    groupName: 'api文档-调试用例',
    method: 'post',
    name: '设置默认Mock调试用例',
    path: '/api/project/debug_case/set_default_mock',
  },
  // 服务端 Mock 配置与日志
  {
    _id: '6f1e85a991093c38a013c701',
    groupName: 'api文档-服务端Mock',
    method: 'get',
    name: '获取项目Mock服务配置',
    path: '/api/project/mock/config',
  },
  {
    _id: '6f1e85a991093c38a013c702',
    groupName: 'api文档-服务端Mock',
    method: 'put',
    name: '保存项目Mock服务配置',
    path: '/api/project/mock/config',
  },
  {
    _id: '6f1e85a991093c38a013c703',
    groupName: 'api文档-服务端Mock',
    method: 'put',
    name: '切换HTTP Mock节点服务端启用状态',
    path: '/api/project/mock/node_enabled',
  },
  {
    _id: '6f1e85a991093c38a013c704',
    groupName: 'api文档-服务端Mock',
    method: 'get',
    name: '查询服务端Mock调用日志',
    path: '/api/project/mock/logs',
  },
  {
    _id: '6f1e85a991093c38a013c705',
    groupName: 'api文档-服务端Mock',
    method: 'delete',
    name: '清空服务端Mock调用日志',
    path: '/api/project/mock/logs',
  },
  {
    _id: '6f1e85a991093c38a013c706',
    groupName: 'api文档-服务端Mock',
    method: 'post',
    name: '从接口文档快速创建Mock规则',
    path: '/api/project/mock/create_from_doc',
  },
  // 接口手动补充描述与字段备注（独立持久化，仅项目管理员可编辑）
  {
    _id: '6f1e85a991093c38a013c801',
    groupName: 'api文档-补充备注',
    method: 'put',
    name: '保存接口手动补充描述',
    path: '/api/project/doc_manual_note/description',
  },
  {
    _id: '6f1e85a991093c38a013c802',
    groupName: 'api文档-补充备注',
    method: 'put',
    name: '保存接口字段手动补充备注',
    path: '/api/project/doc_manual_note/field',
  },
  // 接口变更历史、多粒度订阅与站内信收件箱
  {
    _id: '6f1e85a991093c38a013cb01',
    groupName: 'api文档-变更历史与订阅',
    method: 'get',
    name: '获取接口变更历史列表',
    path: '/api/project/change_log/list',
  },
  {
    _id: '6f1e85a991093c38a013cb02',
    groupName: 'api文档-变更历史与订阅',
    method: 'get',
    name: '获取接口变更历史详情',
    path: '/api/project/change_log/detail',
  },
  {
    _id: '6f1e85a991093c38a013cb03',
    groupName: 'api文档-变更历史与订阅',
    method: 'get',
    name: '获取模块订阅状态',
    path: '/api/project/subscription/status',
  },
  {
    _id: '6f1e85a991093c38a013cb04',
    groupName: 'api文档-变更历史与订阅',
    method: 'post',
    name: '订阅或取消订阅接口变更',
    path: '/api/project/subscription/toggle',
  },
  {
    _id: '6f1e85a991093c38a013cb05',
    groupName: 'api文档-变更历史与订阅',
    method: 'put',
    name: '更新接口订阅通知偏好',
    path: '/api/project/subscription/preference',
  },
  {
    _id: '6f1e85a991093c38a013cb06',
    groupName: 'api文档-变更历史与订阅',
    method: 'get',
    name: '获取我的全部订阅列表',
    path: '/api/subscription/my',
  },
  {
    _id: '6f1e85a991093c38a013cb07',
    groupName: 'api文档-变更历史与订阅',
    method: 'delete',
    name: '取消我的指定订阅',
    path: '/api/subscription/remove',
  },
  {
    _id: '6f1e85a991093c38a013cb08',
    groupName: '消息中心-站内信',
    method: 'get',
    name: '获取接口变更站内信列表',
    path: '/api/notification/inbox',
  },
  {
    _id: '6f1e85a991093c38a013cb09',
    groupName: '消息中心-站内信',
    method: 'post',
    name: '标记单条站内信已读',
    path: '/api/notification/inbox/read',
  },
  {
    _id: '6f1e85a991093c38a013cb0a',
    groupName: '消息中心-站内信',
    method: 'post',
    name: '标记全部站内信已读',
    path: '/api/notification/inbox/read_all',
  },
  {
    _id: '6f1e85a991093c38a013cb0b',
    groupName: '权限管理-用户',
    method: 'get',
    name: '获取新用户默认初始密码',
    path: '/api/security/default_user_password',
  },
  // 团队目录与团队下模块查询
  {
    _id: '6f1e85a991093c38a013ca01',
    groupName: '团队管理',
    method: 'get',
    name: '获取团队目录与开放模块统计',
    path: '/api/group/directory',
  },
  {
    _id: '6f1e85a991093c38a013ca02',
    groupName: '团队管理',
    method: 'get',
    name: '获取团队归属模块列表',
    path: '/api/group/projects',
  },
  {
    _id: '6f1e85a991093c38a013ca03',
    groupName: '团队管理',
    method: 'post',
    name: '团队管理员新建成员账号',
    path: '/api/group/member/create_user',
  },
  {
    _id: '6f1e85a991093c38a013ca04',
    groupName: '团队管理',
    method: 'post',
    name: '团队管理员批量导入成员',
    path: '/api/group/member/import_users',
  },
  {
    _id: '6f1e85a991093c38a013ca05',
    groupName: '团队管理',
    method: 'put',
    name: '团队管理员受限重置成员密码',
    path: '/api/group/member/reset_password',
  },
  // 团队管理员公告管理
  {
    _id: '6f1e85a991093c38a013ca06',
    groupName: '团队管理-公告',
    method: 'get',
    name: '获取团队公告列表',
    path: '/api/group/announcement/list',
  },
  {
    _id: '6f1e85a991093c38a013ca07',
    groupName: '团队管理-公告',
    method: 'get',
    name: '获取团队公告详情',
    path: '/api/group/announcement/detail',
  },
  {
    _id: '6f1e85a991093c38a013ca08',
    groupName: '团队管理-公告',
    method: 'post',
    name: '团队管理员新建团队公告',
    path: '/api/group/announcement/create',
  },
  {
    _id: '6f1e85a991093c38a013ca09',
    groupName: '团队管理-公告',
    method: 'put',
    name: '团队管理员更新团队公告',
    path: '/api/group/announcement/update',
  },
  {
    _id: '6f1e85a991093c38a013ca10',
    groupName: '团队管理-公告',
    method: 'post',
    name: '团队管理员发布团队公告',
    path: '/api/group/announcement/publish',
  },
  {
    _id: '6f1e85a991093c38a013ca11',
    groupName: '团队管理-公告',
    method: 'post',
    name: '团队管理员撤回团队公告',
    path: '/api/group/announcement/revoke',
  },
  {
    _id: '6f1e85a991093c38a013ca12',
    groupName: '团队管理-公告',
    method: 'delete',
    name: '团队管理员删除团队公告',
    path: '/api/group/announcement/delete',
  },
  {
    _id: '6f1e85a991093c38a013ca13',
    groupName: '团队管理-公告',
    method: 'post',
    name: '团队管理员上传团队公告附件',
    path: '/api/group/announcement/attachment/upload',
  },
  {
    _id: '6f1e85a991093c38a013ca14',
    groupName: '团队管理-公告',
    method: 'get',
    name: '团队管理员下载团队公告附件',
    path: '/api/group/announcement/attachment/download',
  },
  {
    _id: '6f1e85a991093c38a013ca15',
    groupName: '团队管理-公告',
    method: 'post',
    name: '团队管理员锁定或解锁公告收集',
    path: '/api/group/announcement/lock',
  },
  {
    _id: '6f1e85a991093c38a013ca16',
    groupName: '团队管理-公告',
    method: 'get',
    name: '团队管理员查看公告回执与表格汇总',
    path: '/api/group/announcement/summary',
  },
  {
    _id: '6f1e85a991093c38a013ca17',
    groupName: '团队管理-公告',
    method: 'get',
    name: '团队管理员导出公告汇总Excel',
    path: '/api/group/announcement/summary/export',
  },
  {
    _id: '6f1e85a991093c38a013ca18',
    groupName: '团队管理-公告',
    method: 'get',
    name: '团队管理员搜索本团队候选成员',
    path: '/api/group/announcement/users',
  },
  // 系统公告管理（仅管理员）
  {
    _id: '6f1e85a991093c38a013c901',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员获取全量团队选项',
    path: '/api/admin/announcement/groups',
  },
  {
    _id: '6f1e85a991093c38a013c902',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员分页查询公告推送历史',
    path: '/api/admin/announcement/list',
  },
  {
    _id: '6f1e85a991093c38a013c903',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员获取公告详情',
    path: '/api/admin/announcement/detail',
  },
  {
    _id: '6f1e85a991093c38a013c904',
    groupName: '系统公告-管理',
    method: 'post',
    name: '管理员新建公告',
    path: '/api/admin/announcement/create',
  },
  {
    _id: '6f1e85a991093c38a013c905',
    groupName: '系统公告-管理',
    method: 'put',
    name: '管理员更新公告',
    path: '/api/admin/announcement/update',
  },
  {
    _id: '6f1e85a991093c38a013c906',
    groupName: '系统公告-管理',
    method: 'post',
    name: '管理员发布或定时发布公告',
    path: '/api/admin/announcement/publish',
  },
  {
    _id: '6f1e85a991093c38a013c907',
    groupName: '系统公告-管理',
    method: 'post',
    name: '管理员撤回公告',
    path: '/api/admin/announcement/revoke',
  },
  {
    _id: '6f1e85a991093c38a013c908',
    groupName: '系统公告-管理',
    method: 'delete',
    name: '管理员删除公告',
    path: '/api/admin/announcement/delete',
  },
  {
    _id: '6f1e85a991093c38a013c909',
    groupName: '系统公告-管理',
    method: 'post',
    name: '管理员上传公告附件',
    path: '/api/admin/announcement/attachment/upload',
  },
  {
    _id: '6f1e85a991093c38a013c90a',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员下载公告附件',
    path: '/api/admin/announcement/attachment/download',
  },
  {
    _id: '6f1e85a991093c38a013c90b',
    groupName: '系统公告-管理',
    method: 'post',
    name: '管理员锁定或解锁公告收集',
    path: '/api/admin/announcement/lock',
  },
  {
    _id: '6f1e85a991093c38a013c90c',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员查看公告回执与表格汇总',
    path: '/api/admin/announcement/summary',
  },
  {
    _id: '6f1e85a991093c38a013c90d',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员导出公告汇总Excel',
    path: '/api/admin/announcement/summary/export',
  },
  {
    _id: '6f1e85a991093c38a013c90e',
    groupName: '系统公告-管理',
    method: 'get',
    name: '管理员搜索公告候选成员',
    path: '/api/admin/announcement/users',
  },
  // 消息通知与公告接收（所有登录用户）
  {
    _id: '6f1e85a991093c38a013c911',
    groupName: '消息通知中心',
    method: 'get',
    name: '获取未读摘要与待展示横幅/强制弹窗',
    path: '/api/notification/summary',
  },
  {
    _id: '6f1e85a991093c38a013c912',
    groupName: '消息通知中心',
    method: 'get',
    name: '分页获取可见公告列表',
    path: '/api/notification/announcements',
  },
  {
    _id: '6f1e85a991093c38a013c913',
    groupName: '消息通知中心',
    method: 'get',
    name: '获取可见公告详情',
    path: '/api/notification/announcement/detail',
  },
  {
    _id: '6f1e85a991093c38a013c914',
    groupName: '消息通知中心',
    method: 'post',
    name: '标记单条公告已读',
    path: '/api/notification/announcement/read',
  },
  {
    _id: '6f1e85a991093c38a013c915',
    groupName: '消息通知中心',
    method: 'post',
    name: '一键标记全部公告已读',
    path: '/api/notification/announcement/read_all',
  },
  {
    _id: '6f1e85a991093c38a013c916',
    groupName: '消息通知中心',
    method: 'post',
    name: '关闭公告顶部横幅',
    path: '/api/notification/announcement/dismiss_banner',
  },
  {
    _id: '6f1e85a991093c38a013c917',
    groupName: '消息通知中心',
    method: 'post',
    name: '确认强制公告弹窗',
    path: '/api/notification/announcement/confirm_popup',
  },
  {
    _id: '6f1e85a991093c38a013c918',
    groupName: '消息通知中心',
    method: 'get',
    name: '下载可见公告附件',
    path: '/api/notification/announcement/attachment/download',
  },
  {
    _id: '6f1e85a991093c38a013c919',
    groupName: '消息通知中心',
    method: 'get',
    name: '获取公告最新协作确认与表格回填记录',
    path: '/api/notification/announcement/responses',
  },
  {
    _id: '6f1e85a991093c38a013c91a',
    groupName: '消息通知中心',
    method: 'post',
    name: '提交或更新公告级确认与答复',
    path: '/api/notification/announcement/confirm',
  },
  {
    _id: '6f1e85a991093c38a013c91b',
    groupName: '消息通知中心',
    method: 'post',
    name: '提交或更新公告表格行确认与回填',
    path: '/api/notification/announcement/table_row/respond',
  },
  {
    _id: '6f1e85a991093c38a013c91c',
    groupName: '消息通知中心',
    method: 'delete',
    name: '撤销公告表格行确认与回填',
    path: '/api/notification/announcement/table_row/respond',
  },
  //组相关
  {
    _id: '67bd4893d9884f97a42861ff',
    groupName: 'api文档-团队(组)相关',
    method: 'post',
    name: '创建组',
    path: '/api/group/create',
  },
  {
    _id: '67bd4893d9884f97a42869ff',
    groupName: 'api文档-团队(组)相关',
    method: 'delete',
    name: '删除组',
    path: '/api/group/remove',
  },
  {
    _id: '67bd4893d9884f97a42862ff',
    groupName: 'api文档-团队(组)相关',
    method: 'put',
    name: '更新组',
    path: '/api/group/update',
  },
  {
    _id: '67bd4893d9884f97a42864ff',
    groupName: 'api文档-团队(组)相关',
    method: 'get',
    name: '列表形式返回组信息',
    path: '/api/group/list',
  },
  {
    _id: '67bd4893d9884f97a42865ff',
    groupName: 'api文档-团队(组)相关',
    method: 'post',
    name: '添加组成员',
    path: '/api/group/member/add',
  },
  {
    _id: '67bd4893d9884f97a42866ff',
    groupName: 'api文档-团队(组)相关',
    method: 'delete',
    name: '删除组成员',
    path: '/api/group/member/remove',
  },
  {
    _id: '67bd4893d9884f97a42867ff',
    groupName: 'api文档-团队(组)相关',
    method: 'put',
    name: '更新组成员权限',
    path: '/api/group/member/permission',
  },
  //附件
  {
    _id: '64e1d43690009434b395eeef',
    groupName: 'api文档-项目相关',
    method: 'get',
    name: '获取某个请求头',
    path: '/api/project/common_header_by_id',
  },
  {
    _id: '64e1d47d62cd860d73bdebfc',
    groupName: 'api文档-项目相关',
    method: 'get',
    name: '获取所有公共请求头',
    path: '/api/project/common_headers',
  },
  {
    _id: '64e1d530636bd4b5b317cb79',
    groupName: 'api文档-项目相关',
    method: 'put',
    name: '修改公共请求头',
    path: '/api/project/common_header',
  },
  //=========================================================================//
  {
    _id: '5edd91af5fcdf3111671cb15',
    groupName: 'api文档-项目相关',
    method: 'post',
    name: '新增项目',
    path: '/api/project/add_project',
  },
  {
    _id: '5edd91af5fcdf3111671cb17',
    groupName: 'api文档-项目相关',
    method: 'get',
    name: '获取项目列表',
    path: '/api/project/project_list',
  },
  {
    _id: '5edd91af5fcdf3111671cb19',
    groupName: 'api文档-项目相关',
    method: 'get',
    name: '获取项目列表枚举',
    path: '/api/project/project_enum',
  },
  {
    _id: '5edd91af5fcdf3111671cb1b',
    groupName: 'api文档-项目相关',
    method: 'delete',
    name: '删除项目',
    path: '/api/project/delete_project',
  },
  {
    _id: '67f0a9b1c2d3e4f5a6b7c8d9',
    groupName: 'api文档-项目回收站',
    method: 'get',
    name: '获取已删除项目列表',
    path: '/api/project/project_deleted_list',
  },
  {
    _id: '67f0a9b1c2d3e4f5a6b7c8da',
    groupName: 'api文档-项目回收站',
    method: 'put',
    name: '恢复项目',
    path: '/api/project/project_restore',
  },
  {
    _id: '5edd91af5fcdf3111671cb1d',
    groupName: 'api文档-项目相关',
    method: 'put',
    name: '修改项目',
    path: '/api/project/edit_project',
  },
  {
    _id: '64cefefc162e81c50c5b497f',
    groupName: 'api文档-项目相关',
    method: 'get',
    name: '根据id获取项目完整信息',
    path: '/api/project/project_full_info',
  },
  {
    _id: '5edd91af5fcdf3111671cb29',
    groupName: 'api文档-文档操作',
    method: 'post',
    name: '新增空白文档',
    path: '/api/project/new_doc',
  },
  {
    _id: '5edd91af5fcdf3111671cb2b',
    groupName: 'api文档-文档操作',
    method: 'post',
    name: '拷贝文档',
    path: '/api/project/copy_doc',
  },
  {
    _id: '5edd91af5fcdf3111671cb2f',
    groupName: 'api文档-文档操作',
    method: 'put',
    name: '改变文档在位置',
    path: '/api/project/change_doc_pos',
  },
  {
    _id: '5edd91af5fcdf3111671cb31',
    groupName: 'api文档-文档操作',
    method: 'put',
    name: '修改节点信息(名称等)',
    path: '/api/project/change_doc_info',
  },
  {
    _id: '5edd91af5fcdf3111671cb33',
    groupName: 'api文档-文档操作',
    method: 'delete',
    name: '删除文档',
    path: '/api/project/doc',
  },
  {
    _id: '5edd91af5fcdf3111671cb35',
    groupName: 'api文档-文档操作',
    method: 'post',
    name: '更新文档',
    path: '/api/project/fill_doc',
  },
  {
    _id: '64f499d55495280730b3df8f',
    groupName: 'api文档-文档操作',
    method: 'post',
    name: '创建文档',
    path: '/api/project/save_doc',
  },
  {
    _id: '5edd91af5fcdf3111671cb37',
    groupName: 'api文档-文档操作',
    method: 'get',
    name: '获取文档导航',
    path: '/api/project/doc_tree_node',
  },
  {
    _id: '5edd91af5fcdf3111671cb39',
    groupName: 'api文档-文档操作',
    method: 'get',
    name: '获取文档详情',
    path: '/api/project/doc_detail',
  },
  {
    _id: '5edd91b15fcdf3111671cb75',
    groupName: '权限相关-登录注册',
    method: 'post',
    name: '用户名密码登录',
    path: '/api/security/login_password',
  },
  {
    _id: '5edd91b15fcdf3111671cb76',
    groupName: '权限相关-登录注册',
    method: 'get',
    name: '验证登录状态',
    path: '/api/security/verify_login',
  },
  {
    _id: '5edd91b15fcdf3111671cb77',
    groupName: '权限相关-登录注册',
    method: 'get',
    name: '获取验证码',
    path: '/api/security/captcha',
  },
  {
    _id: '5edd91b15fcdf3111671cb79',
    groupName: '权限相关-用户管理',
    method: 'get',
    name: '获取用户列表',
    path: '/api/security/user_list',
  },
  {
    _id: '5edd91b15fcdf3111671cb7b',
    groupName: '权限相关-用户管理',
    method: 'put',
    name: '启用和禁用用户',
    path: '/api/security/user_state',
  },
  {
    _id: '60a35ac840b59032c9225c41',
    groupName: '权限相关-用户管理',
    method: 'put',
    name: '管理员重置密码',
    path: '/api/security/reset_password',
  },
  {
    _id: '5edd91b15fcdf3111671cb7d',
    groupName: '权限相关-用户管理',
    method: 'put',
    name: '修改用户权限相关内容',
    path: '/api/security/user_permission',
  },
  {
    _id: '5edd91b15fcdf3111671cb7f',
    groupName: '权限管理-前端路由',
    method: 'post',
    name: '新增前端路由',
    path: '/api/security/client_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb83',
    groupName: '权限管理-前端路由',
    method: 'delete',
    name: '删除前端路由',
    path: '/api/security/client_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb85',
    groupName: '权限管理-前端路由',
    method: 'put',
    name: '修改前端路由',
    path: '/api/security/client_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb87',
    groupName: '权限管理-前端路由',
    method: 'put',
    name: '批量修改前端路由类型',
    path: '/api/security/client_routes_type',
  },
  {
    _id: '5edd91b15fcdf3111671cb8b',
    groupName: '权限管理-前端路由',
    method: 'get',
    name: '获取前端路由(不分页',
    path: '/api/security/client_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb8f',
    groupName: '权限管理-后端路由',
    method: 'post',
    name: '新增后端路由',
    path: '/api/security/server_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb91',
    groupName: '权限管理-后端路由',
    method: 'delete',
    name: '删除后端路由',
    path: '/api/security/server_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb93',
    groupName: '权限管理-后端路由',
    method: 'put',
    name: '修改后端路由',
    path: '/api/security/server_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb95',
    groupName: '权限管理-后端路由',
    method: 'put',
    name: '批量修改后端路由类型',
    path: '/api/security/server_routes_type',
  },
  {
    _id: '5edd91b15fcdf3111671cb99',
    groupName: '权限管理-后端路由',
    method: 'get',
    name: '获取后端路由(不分页',
    path: '/api/security/server_routes',
  },
  {
    _id: '5edd91b15fcdf3111671cb9b',
    groupName: '权限管理-前端菜单',
    method: 'get',
    name: '获取前端菜单',
    path: '/api/security/client_menu_tree',
  },
  {
    _id: '5edd91b15fcdf3111671cb9d',
    groupName: '权限管理-前端菜单',
    method: 'post',
    name: '新增前端菜单',
    path: '/api/security/client_menu',
  },
  {
    _id: '5edd91b15fcdf3111671cb9f',
    groupName: '权限管理-前端菜单',
    method: 'put',
    name: '修改前端菜单',
    path: '/api/security/client_menu',
  },
  {
    _id: '5edd91b15fcdf3111671cba1',
    groupName: '权限管理-前端菜单',
    method: 'delete',
    name: '删除前端菜单',
    path: '/api/security/client_menu',
  },
  {
    _id: '5edd91b25fcdf3111671cba3',
    groupName: '权限管理-前端菜单',
    method: 'put',
    name: '改变菜单位置',
    path: '/api/security/client_menu_position',
  },
  {
    _id: '5edd91b25fcdf3111671cba5',
    groupName: '权限相关-角色管理',
    method: 'get',
    name: '获取角色列表',
    path: '/api/security/role_list',
  },
  {
    _id: '5edd91b25fcdf3111671cba7',
    groupName: '权限相关-角色管理',
    method: 'get',
    name: '获取角色信息',
    path: '/api/security/role_info',
  },
  {
    _id: '5edd91b25fcdf3111671cba9',
    groupName: '权限相关-角色管理',
    method: 'get',
    name: '获取角色枚举',
    path: '/api/security/role_enum',
  },
  {
    _id: '5edd91b25fcdf3111671cbab',
    groupName: '权限相关-角色管理',
    method: 'post',
    name: '新增角色',
    path: '/api/security/role',
  },
  {
    _id: '5edd91b25fcdf3111671cbad',
    groupName: '权限相关-角色管理',
    method: 'put',
    name: '修改角色',
    path: '/api/security/role',
  },
  {
    _id: '5edd91b25fcdf3111671cbaf',
    groupName: '权限相关-角色管理',
    method: 'delete',
    name: '删除角色',
    path: '/api/security/role',
  },
  {
    _id: '5ee7623c1481a140fc10f67f',
    groupName: '权限相关-用户管理',
    method: 'post',
    name: '新增单个账号',
    path: '/api/security/useradd',
  },
  {
    _id: '5ee9a3ecf4365169e46c0b20',
    groupName: '权限相关-用户管理',
    method: 'get',
    name: '根据id获取用户信息',
    path: '/api/security/user_info_by_id',
  },
  {
    _id: '5ef085889b54825e2c9dc8d0',
    groupName: '权限相关-用户管理',
    method: 'get',
    name: '根据名称查询用户列表',
    path: '/api/security/userListByName',
  },
  {
    _id: '5ef085889b54825e2c9dc8d1',
    groupName: '权限相关-用户管理',
    method: 'get',
    name: '根据名称|手机号|组名查询列表',
    path: '/api/security/userOrGroupListByName',
  },
  {
    _id: '5f1e44d63e2abf46ec9956e3',
    groupName: 'api文档-全局变量',
    method: 'post',
    name: '新增全局变量',
    path: '/api/project/project_variable',
  },
  {
    _id: '5f1e44e93e2abf46ec9956e4',
    groupName: 'api文档-全局变量',
    method: 'get',
    name: '获取全局变量列表',
    path: '/api/project/project_variable',
  },
  {
    _id: '5f1e44e93e2abf46ec9956e3',
    groupName: 'api文档-全局变量',
    method: 'get',
    name: '获取全局变量列表不分页',
    path: '/api/project/project_variable_enum',
  },
  {
    _id: '5f1e44f33e2abf46ec9956e5',
    groupName: 'api文档-全局变量',
    method: 'put',
    name: '修改全局变量',
    path: '/api/project/project_variable',
  },
  {
    _id: '5f1e45053e2abf46ec9956e6',
    groupName: 'api文档-全局变量',
    method: 'delete',
    name: '删除全局变量',
    path: '/api/project/project_variable',
  },
  {
    _id: '5f1e85a991093c38a013c312',
    groupName: 'api文档-全局变量',
    method: 'get',
    name: '获取全局变量枚举',
    path: '/api/project/project_variable_enum',
  },
  {
    _id: '6f1e85a991093c38a013c401',
    groupName: 'api文档-环境管理',
    method: 'post',
    name: '新增环境',
    path: '/api/project/environment',
  },
  {
    _id: '6f1e85a991093c38a013c402',
    groupName: 'api文档-环境管理',
    method: 'put',
    name: '修改环境',
    path: '/api/project/environment',
  },
  {
    _id: '6f1e85a991093c38a013c403',
    groupName: 'api文档-环境管理',
    method: 'delete',
    name: '删除环境',
    path: '/api/project/environment',
  },
  {
    _id: '6f1e85a991093c38a013c404',
    groupName: 'api文档-环境管理',
    method: 'get',
    name: '获取环境列表',
    path: '/api/project/environment/list',
  },
  {
    _id: '6f1e85a991093c38a013c405',
    groupName: 'api文档-环境管理',
    method: 'get',
    name: '获取环境变量列表',
    path: '/api/project/environment/variable/list',
  },
  {
    _id: '6f1e85a991093c38a013c406',
    groupName: 'api文档-环境管理',
    method: 'put',
    name: '批量保存环境变量',
    path: '/api/project/environment/variable/batch',
  },
  {
    _id: '5f29180adff3fd0f6823d633',
    groupName: '权限相关-用户管理',
    method: 'post',
    name: '通过excel批量导入用户',
    path: '/api/security/add_user_by_excel',
  },
  {
    _id: '5f4cf1ddf8a3c9267429c080',
    groupName: '权限相关-用户管理',
    method: 'get',
    name: '获取用户信息',
    path: '/api/security/user_info',
  },
  {
    _id: '5f4dc07a97fc7c39f819f4c0',
    groupName: '权限相关-用户管理',
    method: 'put',
    name: '修改用户密码',
    path: '/api/security/user_password',
  },
  {
    _id: '5fade1e3b229918054fb4f90',
    groupName: 'api文档-导入导出',
    method: 'post',
    name: '导出为离线html',
    path: '/api/project/export/html',
  },
  {
    _id: '64d3a7b9a9647387b308467c',
    groupName: 'api文档-导入导出',
    method: 'post',
    name: '导出为word',
    path: '/api/project/export/word',
  },
  {
    _id: '67bd4893d9884f97a42260aa',
    groupName: 'api文档-导入导出',
    method: 'post',
    name: '导入文档',
    path: '/api/project/import/moyu',
  },
  {
    _id: '5ff166479c0b4737b81ee490',
    groupName: 'api文档-项目相关',
    method: 'put',
    name: '最近访问',
    path: '/api/project/visited',
  },
  {
    _id: '5ff1792c972b5a29804e1ac3',
    groupName: 'api文档-项目相关',
    method: 'put',
    name: '收藏项目',
    path: '/api/project/star',
  },
  {
    _id: '5ff17a0defe2a82db087c9ea',
    groupName: 'api文档-项目相关',
    method: 'put',
    name: '取消收藏',
    path: '/api/project/unstar',
  },
  {
    _id: '601f546054cf18489c4a071a',
    groupName: 'api文档-导入导出',
    method: 'post',
    name: '导出为摸鱼文档',
    path: '/api/project/export/json',
  },
  {
    _id: '603b9a9cc953e62b80e42e12',
    groupName: 'api文档-在线链接',
    method: 'post',
    name: '生成在线链接',
    path: '/api/project/export/online',
  },
  {
    _id: '64e17ccb3131ab254994cba2',
    groupName: 'api文档-在线链接',
    method: 'put',
    name: '修改在线链接',
    path: '/api/project/export/online',
  },
  {
    _id: '64e17d7f969c4db3367cff4f',
    groupName: 'api文档-在线链接',
    method: 'delete',
    name: '删除在线链接',
    path: '/api/project/export/online',
  },
  {
    _id: '64e17dc611d757b112efc1e6',
    groupName: 'api文档-在线链接',
    method: 'get',
    name: '分页获取在线链接',
    path: '/api/project/export/online_list',
  },
  {
    _id: '64e1813e2cdf348b21007947',
    groupName: 'api文档-在线链接',
    method: 'get',
    name: '获取项目基本信息',
    path: '/api/project/share_info',
  },
  {
    _id: '64e1819072bd12f578811ed5',
    groupName: 'api文档-在线链接',
    method: 'get',
    name: '获取分享文档的banner信息',
    path: '/api/project/export/share_banner',
  },
  {
    _id: '64e181d972bd12f578811f01',
    groupName: 'api文档-在线链接',
    method: 'get',
    name: '获取分享项目接口详情',
    path: '/api/project/share_doc_detail',
  },
  {
    _id: '6056ca3ec8731d1cd490e95d',
    groupName: 'api文档-历史记录',
    method: 'get',
    name: '文档操作人员枚举',
    path: '/api/docs/docs_history_operator_enum',
  },
  {
    _id: '605844fa5de62017b64ec29b',
    groupName: 'api文档-文档操作',
    method: 'get',
    name: '获取文档导航(仅文件夹)',
    path: '/api/project/doc_tree_folder_node',
  },
  {
    _id: '60a35a65e7af1332c8669d5f',
    groupName: 'api文档-项目权限',
    method: 'post',
    name: '项目新增用户',
    path: '/api/project/add_user',
  },
  {
    _id: '64a8ee811f0b581286ed8189',
    groupName: 'api文档-项目权限',
    method: 'get',
    name: '获取项目成员信息',
    path: '/api/project/project_members',
  },
  {
    _id: '60a35a7de7af1332c8669d60',
    groupName: 'api文档-项目权限',
    method: 'delete',
    name: '项目删除用户',
    path: '/api/project/delete_user',
  },
  {
    _id: '60a35ac840b59032c9225c40',
    groupName: 'api文档-项目权限',
    method: 'put',
    name: '修改用户角色(权限)',
    path: '/api/project/change_permission',
  },
  {
    _id: '60a5c271e7af1332c866a57e',
    groupName: 'api文档-文档辅助',
    method: 'post',
    name: '粘贴接口',
    path: '/api/project/paste_docs',
  },
  {
    _id: '60a7483b40b59032c9226fc3',
    groupName: 'api文档-回收站',
    method: 'post',
    name: '获取被删除文档列表',
    path: '/api/docs/docs_deleted_list',
  },
  {
    _id: '60ab4dd440b59032c9227302',
    groupName: 'api文档-回收站',
    method: 'put',
    name: '恢复删除节点',
    path: '/api/docs/docs_restore',
  },
];
const INITIAL_CLIENT_ROUTES = [
  {
    _id: '5edd91c05fcdf3111671cbf4',
    groupName: 'api文档',
    name: 'api文档-文档详情',
    path: '/workbench',
  },
  {
    _id: '5edd91c05fcdf3111671cbfa',
    groupName: '权限管理',
    name: '权限管理',
    path: '/admin',
  },
];
const INITIAL_ROLE = [
  {
    _id: '5ede0ba06f76185204584700',
    clientBanner: [],
    clientRoutes: [
      '5edd91c05fcdf3111671cbf4',
    ],
    remark: '拥有完整文档操作权限(无法进入管理后台)',
    roleName: '普通用户',
    serverRoutes: [
      '5edd91b15fcdf3111671cb76',
      '60ab4dd440b59032c9227302',
      '60a7483b40b59032c9226fc3',
      '67bd4893d9884f97a42863fe',
      '67bd4893d9884f97a42261ff',
      '67bd4893d9884f97a42861ff',
      '67bd4893d9884f97a42869ff',
      '67bd4893d9884f97a42862ff',
      '67bd4893d9884f97a42863ff',
      '67bd4893d9884f97a42864ff',
      '67bd4893d9884f97a42865ff',
      '67bd4893d9884f97a42866ff',
      '67bd4893d9884f97a42867ff',
      '5f1e44e93e2abf46ec9956e3',
      '64f499d55495280730b3df8f',
      '603c8d7c1a326e4d089f99b3',
      '6056ca3ec8731d1cd490e95d',
      '605844fa5de62017b64ec29b',
      '60a35a7de7af1332c8669d60',
      '64e1d43690009434b395eecf',
      '64e1d43690009434b395eeef',
      '64e1d47d62cd860d73bdebfc',
      '64e1d530636bd4b5b317cb79',
      '64e1813e2cdf348b21007947',
      '64e1815e4e2b7265936e2f2b',
      '64e1819072bd12f578811ed5',
      '64e181bb72bd12f578811eeb',
      '64e181d972bd12f578811f01',
      '603b9a9cc953e62b80e42e12',
      '64e17ccb3131ab254994cba2',
      '64e17d7f969c4db3367cff4f',
      '64e17dc611d757b112efc1e6',
      '64d3a7b9a9647387b308467c',
      '64cefefc162e81c50c5b497f',
      '64aa7489a9cd132a77e81f5b',
      '64aa74cd0e3aa9f43b7f9675',
      '64aa74f80e3aa9f43b7f9684',
      '64aa751a0e3aa9f43b7f9693',
      '64aa755c935ddf872a6d43e4',
      '64a8f5a40558e0ba613f3cb0',
      '64a8f5a40558e0ba613f3cb1',
      '64a8ee811f0b581286ed8189',
      '60a35ac840b59032c9225c40',
      '60a5c271e7af1332c866a57e',
      '60a35a65e7af1332c8669d5f',
      '5ff17a0defe2a82db087c9ea',
      '5ff1792c972b5a29804e1ac3',
      '5ff166479c0b4737b81ee490',
      '5edd91af5fcdf3111671cb15',
      '5edd91af5fcdf3111671cb17',
      '5edd91af5fcdf3111671cb19',
      '5edd91af5fcdf3111671cb1b',
      '67f0a9b1c2d3e4f5a6b7c8d9',
      '67f0a9b1c2d3e4f5a6b7c8da',
      '5edd91af5fcdf3111671cb1d',
      '5edd91af5fcdf3111671cb1f',
      '5edd91af5fcdf3111671cb21',
      '5edd91af5fcdf3111671cb23',
      '5edd91af5fcdf3111671cb25',
      '5edd91af5fcdf3111671cb27',
      '5edd91af5fcdf3111671cb29',
      '5edd91af5fcdf3111671cb2b',
      '5edd91af5fcdf3111671cb2d',
      '5edd91af5fcdf3111671cb2f',
      '5edd91af5fcdf3111671cb31',
      '5edd91af5fcdf3111671cb33',
      '5edd91af5fcdf3111671cb35',
      '5edd91af5fcdf3111671cb37',
      '5edd91af5fcdf3111671cb39',
      '5edd91b05fcdf3111671cb3d',
      '5edd91b05fcdf3111671cb3f',
      '5edd91b05fcdf3111671cb41',
      '5edd91b05fcdf3111671cb43',
      '5edd91b05fcdf3111671cb45',
      '5edd91b05fcdf3111671cb47',
      '5edd91b05fcdf3111671cb55',
      '5edd91b05fcdf3111671cb57',
      '5edd91b05fcdf3111671cb59',
      '5edd91b05fcdf3111671cb5b',
      '5edd91b05fcdf3111671cb5d',
      '5edd91b05fcdf3111671cb5f',
      '5edd91b05fcdf3111671cb61',
      '5edd91b05fcdf3111671cb63',
      '5edd91b05fcdf3111671cb65',
      '5edd91b05fcdf3111671cb67',
      '5edd91b05fcdf3111671cb69',
      '5edd91b05fcdf3111671cb6b',
      '5edd91b05fcdf3111671cb6d',
      '5ef2fd16e06c4e3120525a53',
      '5f1cf705696cb02244906473',
      '5f1e44d63e2abf46ec9956e3',
      '5f1e44e93e2abf46ec9956e4',
      '5f1e44f33e2abf46ec9956e5',
      '5f1e45053e2abf46ec9956e6',
      '5f1e85a991093c38a013c312',
      '5ef085889b54825e2c9dc8d1',
      '5ef085889b54825e2c9dc8d0',
      '5f3cf70419d6a04bc0f58ccc',
      '5f4e001ba7d77849dc3928af',
      '5fade1e3b229918054fb4f90',
      '5fc6f4314d7b47a1cc2fb8d9',
      '5fc6f43e4d7b47a1cc2fb8da',
      '601f546054cf18489c4a071a',
      '601f546054cf18489c4a071b',
      '601f546054cf18489c4a071c',
      '5edd91b15fcdf3111671cb6f',
      '5edd91b15fcdf3111671cb6a',
      '5edd91b15fcdf3111671cb71',
      '5edd91b15fcdf3111671cb73',
      '5edd91b15fcdf3111671cb75',
      '5edd91b15fcdf3111671cb77',
      '5ee97f0c3c63cd01a49952e3',
      '5f4cf1ddf8a3c9267429c080',
      '5f4dc07a97fc7c39f819f4c0'
    ],
  },
  {
    _id: ADMIN_ROLE_ID,
    clientBanner: ['5eddf6a821a5aa26cc316d28'],
    clientRoutes: ['5edd91c05fcdf3111671cbfa'],
    remark: '拥有整个 ApiKeel 系统的全局管理权限',
    roleName: '系统管理员',
    serverRoutes: [
      '5edd91b15fcdf3111671cb76',
      '67bd4893d9884f97a42863fe',
      '67bd4893d9884f97a42261ff',
      '67bd4893d9884f97a42861ff',
      '67bd4893d9884f97a42869ff',
      '67bd4893d9884f97a42862ff',
      '67bd4893d9884f97a42863ff',
      '67bd4893d9884f97a42864ff',
      '67bd4893d9884f97a42865ff',
      '67bd4893d9884f97a42866ff',
      '67bd4893d9884f97a42867ff',
      '5f1e44e93e2abf46ec9956e3',
      '64f499d55495280730b3df8f',
      '603c8d7c1a326e4d089f99b3',
      '6056ca3ec8731d1cd490e95d',
      '605844fa5de62017b64ec29b',
      '60a35a7de7af1332c8669d60',
      '64e1d43690009434b395eecf',
      '64e1d43690009434b395eeef',
      '64e1d47d62cd860d73bdebfc',
      '64e1d530636bd4b5b317cb79',
      '64e1813e2cdf348b21007947',
      '64e1815e4e2b7265936e2f2b',
      '5edd91b15fcdf3111671cb6a',
      '64e1819072bd12f578811ed5',
      '64e181bb72bd12f578811eeb',
      '64e181d972bd12f578811f01',
      '603b9a9cc953e62b80e42e12',
      '64e17ccb3131ab254994cba2',
      '64e17d7f969c4db3367cff4f',
      '64e17dc611d757b112efc1e6',
      '64d3a7b9a9647387b308467c',
      '64cefefc162e81c50c5b497f',
      '64aa7489a9cd132a77e81f5b',
      '64aa74cd0e3aa9f43b7f9675',
      '64aa74f80e3aa9f43b7f9684',
      '64aa751a0e3aa9f43b7f9693',
      '64aa755c935ddf872a6d43e4',
      '64a8f5a40558e0ba613f3cb0',
      '64a8f5a40558e0ba613f3cb1',
      '64a8ee811f0b581286ed8189',
      '60a35ac840b59032c9225c40',
      '60a5c271e7af1332c866a57e',
      '60a35a65e7af1332c8669d5f',
      '5ff17a0defe2a82db087c9ea',
      '5ff1792c972b5a29804e1ac3',
      '5ff166479c0b4737b81ee490',
      '5edd91af5fcdf3111671cb15',
      '5edd91af5fcdf3111671cb17',
      '5edd91af5fcdf3111671cb19',
      '5edd91af5fcdf3111671cb1b',
      '67f0a9b1c2d3e4f5a6b7c8d9',
      '67f0a9b1c2d3e4f5a6b7c8da',
      '5edd91af5fcdf3111671cb1d',
      '5edd91af5fcdf3111671cb1f',
      '5edd91af5fcdf3111671cb21',
      '5edd91af5fcdf3111671cb23',
      '5edd91af5fcdf3111671cb25',
      '5edd91af5fcdf3111671cb27',
      '5edd91af5fcdf3111671cb29',
      '5edd91af5fcdf3111671cb2b',
      '5edd91af5fcdf3111671cb2d',
      '5edd91af5fcdf3111671cb2f',
      '5edd91af5fcdf3111671cb31',
      '5edd91af5fcdf3111671cb33',
      '5edd91af5fcdf3111671cb35',
      '5edd91af5fcdf3111671cb37',
      '5edd91af5fcdf3111671cb39',
      '5edd91b05fcdf3111671cb3d',
      '5edd91b05fcdf3111671cb3f',
      '5edd91b05fcdf3111671cb41',
      '5edd91b05fcdf3111671cb43',
      '5edd91b05fcdf3111671cb45',
      '5edd91b05fcdf3111671cb47',
      '5edd91b05fcdf3111671cb55',
      '5edd91b05fcdf3111671cb57',
      '5edd91b05fcdf3111671cb59',
      '5edd91b05fcdf3111671cb5b',
      '5edd91b05fcdf3111671cb5d',
      '5edd91b05fcdf3111671cb5f',
      '5edd91b05fcdf3111671cb61',
      '5edd91b05fcdf3111671cb63',
      '5edd91b05fcdf3111671cb65',
      '5edd91b05fcdf3111671cb67',
      '5edd91b05fcdf3111671cb69',
      '5edd91b05fcdf3111671cb6b',
      '5edd91b05fcdf3111671cb6d',
      '5ef2fd16e06c4e3120525a53',
      '5f1cf705696cb02244906473',
      '5f1e44d63e2abf46ec9956e3',
      '5f1e44e93e2abf46ec9956e4',
      '5f1e44f33e2abf46ec9956e5',
      '5f1e45053e2abf46ec9956e6',
      '5f1e85a991093c38a013c312',
      '5ef085889b54825e2c9dc8d1',
      '5ef085889b54825e2c9dc8d0',
      '5f3cf70419d6a04bc0f58ccc',
      '5f4e001ba7d77849dc3928af',
      '5fade1e3b229918054fb4f90',
      '5fc6f4314d7b47a1cc2fb8d9',
      '5fc6f43e4d7b47a1cc2fb8da',
      '601f546054cf18489c4a071a',
      '601f546054cf18489c4a071b',
      '601f546054cf18489c4a071c',
      '5edd91b15fcdf3111671cb6f',
      '5edd91b15fcdf3111671cb71',
      '5edd91b15fcdf3111671cb73',
      '5edd91b15fcdf3111671cb75',
      '5edd91b15fcdf3111671cb77',
      '5ee97f0c3c63cd01a49952e3',
      '5f4cf1ddf8a3c9267429c080',
      '5f4dc07a97fc7c39f819f4c0',
      '5edd91b25fcdf3111671cba5',
      '5edd91b25fcdf3111671cba7',
      '5edd91b25fcdf3111671cba9',
      '5edd91b25fcdf3111671cbab',
      '5edd91b25fcdf3111671cbad',
      '5edd91b25fcdf3111671cbaf',
      '5edd91b15fcdf3111671cb9b',
      '5edd91b15fcdf3111671cb9d',
      '5edd91b15fcdf3111671cb9f',
      '5edd91b15fcdf3111671cba1',
      '5edd91b25fcdf3111671cba3',
      '5edd91b15fcdf3111671cb79',
      '60a35ac840b59032c9225c41',
      '5edd91b15fcdf3111671cb7b',
      '5edd91b15fcdf3111671cb7d',
      '5edd91b15fcdf3111671cb7f',
      '5edd91b15fcdf3111671cb81',
      '5edd91b15fcdf3111671cb83',
      '5edd91b15fcdf3111671cb85',
      '5edd91b15fcdf3111671cb87',
      '5edd91b15fcdf3111671cb89',
      '5edd91b15fcdf3111671cb8b',
      '5edd91b15fcdf3111671cb8f',
      '5edd91b15fcdf3111671cb91',
      '5edd91b15fcdf3111671cb93',
      '5edd91b15fcdf3111671cb95',
      '5edd91b15fcdf3111671cb97',
      '5edd91b15fcdf3111671cb99',
      '5ee7623c1481a140fc10f67f',
      '5ee9a3ecf4365169e46c0b20',
      '5f29180adff3fd0f6823d633',
      '5f2a059ccf1a4a45bcb09282'
    ],
  },
];
const INITIAL_CLIENT_MENUS = [
  {
    _id: '5eddf6a821a5aa26cc316d28',
    name: '权限管理',
    path: '/admin',
    pid: '',
    sort: '1591603491200',
    type: 'inline',
  },
];
/*
|--------------------------------------------------------------------------
| 初始化逻辑
|--------------------------------------------------------------------------
*/
/**
 * 初始化用户信息
 */
export async function initUser(
  userModel: ReturnModelType<typeof User>,
  defaultUserPassword: string = DEFAULT_USER_PASSWORD_FALLBACK
) {
  const userInfo = await userModel.findOne();
  if (!userInfo) {
    await userModel.insertMany(buildInitialUsers(defaultUserPassword));
  } else {
    // 幂等将存量系统管理员用户的 roleNames 标签「管理员」升级为「系统管理员」
    await userModel.updateMany(
      { roleIds: ADMIN_ROLE_ID, roleNames: '管理员' },
      { $set: { 'roleNames.$[elem]': '系统管理员' } },
      { arrayFilters: [{ elem: '管理员' }] }
    );
  }
  return;
}

/**
 * 初始化后端路由信息
 */
export async function initServerRoutes(
  serverRoutesModel: ReturnModelType<typeof ServerRoutes>
) {
  const serverRoutesInfo = await serverRoutesModel.findOne();
  if (!serverRoutesInfo) {
    await serverRoutesModel.insertMany(INITIAL_SERVER_ROUTES);
  } else {
    const existingRoutes = await serverRoutesModel.find({}, { path: 1, method: 1 }).lean();
    const existingKey = new Set(existingRoutes.map(r => `${r.method}:${r.path}`));
    const missingRoutes = INITIAL_SERVER_ROUTES.filter(r => !existingKey.has(`${r.method}:${r.path}`));
    if (missingRoutes.length > 0) {
      await serverRoutesModel.insertMany(missingRoutes);
    }
  }
  return;
}

/**
 * 初始化前端路由信息
 */
export async function initClientRoutes(
  clientRoutesModel: ReturnModelType<typeof ClientRoutes>
) {
  const serverRoutesInfo = await clientRoutesModel.findOne();
  if (!serverRoutesInfo) {
    await clientRoutesModel.insertMany(INITIAL_CLIENT_ROUTES);
  }
  return;
}

/**
 * 初始化角色信息
 */
export async function initRoles(roleModel: ReturnModelType<typeof Role>) {      
  const roleInfo = await roleModel.findOne();
  if (!roleInfo) {
    await roleModel.insertMany(INITIAL_ROLE);
  }
  const roleIds = ['5ede0ba06f76185204584700', ADMIN_ROLE_ID];
  const incrementalRouteIds = [
    '67f0a9b1c2d3e4f5a6b7c8d9',
    '67f0a9b1c2d3e4f5a6b7c8da',
    '6f1e85a991093c38a013c401',
    '6f1e85a991093c38a013c402',
    '6f1e85a991093c38a013c403',
    '6f1e85a991093c38a013c404',
    '6f1e85a991093c38a013c405',
    '6f1e85a991093c38a013c406',
    '6f1e85a991093c38a013c501',
    '6f1e85a991093c38a013c502',
    '6f1e85a991093c38a013c503',
    '6f1e85a991093c38a013c504',
    '6f1e85a991093c38a013c505',
    '6f1e85a991093c38a013c601',
    '6f1e85a991093c38a013c602',
    '6f1e85a991093c38a013c603',
    '6f1e85a991093c38a013c604',
    '6f1e85a991093c38a013c605',
    '6f1e85a991093c38a013c606',
    '6f1e85a991093c38a013c607',
    '6f1e85a991093c38a013c608',
    '6f1e85a991093c38a013c701',
    '6f1e85a991093c38a013c702',
    '6f1e85a991093c38a013c703',
    '6f1e85a991093c38a013c704',
    '6f1e85a991093c38a013c705',
    '6f1e85a991093c38a013c706',
    '6f1e85a991093c38a013c801',
    '6f1e85a991093c38a013c802',
    '6f1e85a991093c38a013ca01',
    '6f1e85a991093c38a013ca02',
    '6f1e85a991093c38a013ca03',
    '6f1e85a991093c38a013ca04',
    '6f1e85a991093c38a013ca05',
    '6f1e85a991093c38a013ca06',
    '6f1e85a991093c38a013ca07',
    '6f1e85a991093c38a013ca08',
    '6f1e85a991093c38a013ca09',
    '6f1e85a991093c38a013ca10',
    '6f1e85a991093c38a013ca11',
    '6f1e85a991093c38a013ca12',
    '6f1e85a991093c38a013ca13',
    '6f1e85a991093c38a013ca14',
    '6f1e85a991093c38a013ca15',
    '6f1e85a991093c38a013ca16',
    '6f1e85a991093c38a013ca17',
    '6f1e85a991093c38a013ca18',
    '6f1e85a991093c38a013c911',
    '6f1e85a991093c38a013c912',
    '6f1e85a991093c38a013c913',
    '6f1e85a991093c38a013c914',
    '6f1e85a991093c38a013c915',
    '6f1e85a991093c38a013c916',
    '6f1e85a991093c38a013c917',
    '6f1e85a991093c38a013c918',
    '6f1e85a991093c38a013c919',
    '6f1e85a991093c38a013c91a',
    '6f1e85a991093c38a013c91b',
    '6f1e85a991093c38a013c91c',
    '6f1e85a991093c38a013cb01',
    '6f1e85a991093c38a013cb02',
    '6f1e85a991093c38a013cb03',
    '6f1e85a991093c38a013cb04',
    '6f1e85a991093c38a013cb05',
    '6f1e85a991093c38a013cb06',
    '6f1e85a991093c38a013cb07',
    '6f1e85a991093c38a013cb08',
    '6f1e85a991093c38a013cb09',
    '6f1e85a991093c38a013cb0a',
    '6f1e85a991093c38a013cb0b',
  ];
  const adminIncrementalRouteIds = [
    '6f1e85a991093c38a013c901',
    '6f1e85a991093c38a013c902',
    '6f1e85a991093c38a013c903',
    '6f1e85a991093c38a013c904',
    '6f1e85a991093c38a013c905',
    '6f1e85a991093c38a013c906',
    '6f1e85a991093c38a013c907',
    '6f1e85a991093c38a013c908',
    '6f1e85a991093c38a013c909',
    '6f1e85a991093c38a013c90a',
    '6f1e85a991093c38a013c90b',
    '6f1e85a991093c38a013c90c',
    '6f1e85a991093c38a013c90d',
    '6f1e85a991093c38a013c90e',
  ];
  await Promise.all([
    ...roleIds.map(roleId => roleModel.updateOne(
      { _id: roleId },
      { $addToSet: { serverRoutes: { $each: incrementalRouteIds } } }
    )),
    roleModel.updateOne(
      { _id: ADMIN_ROLE_ID },
      { $addToSet: { serverRoutes: { $each: adminIncrementalRouteIds } } }
    ),
    // 平滑把内置系统管理员角色名从「管理员」升级为「系统管理员」，便于与团队管理员区分
    roleModel.updateOne(
      { _id: ADMIN_ROLE_ID, roleName: '管理员' },
      { $set: { roleName: '系统管理员', remark: '拥有整个 ApiKeel 系统的全局管理权限' } }
    ),
  ]);
  return;
}

/**
 * 初始化前端菜单
 */
export async function initClientMenus(clientMenuModel: ReturnModelType<typeof ClientMenu>) {
  const clientMenuInfo = await clientMenuModel.findOne();
  if (!clientMenuInfo) {
    await clientMenuModel.insertMany(INITIAL_CLIENT_MENUS);
  }
  return;
}

/**
 * 初始化附件信息
 */
export async function initAttachment(attachmentModel: ReturnModelType<typeof Attachment>) {
  const attachmentInfo = await attachmentModel.findOne();
  if (!attachmentInfo) {
    // await attachmentModel.insertMany([]);
  }
  return;
}

const PERMISSION_ORDER: Record<'readOnly' | 'readAndWrite' | 'admin', number> = {
  readOnly: 1,
  readAndWrite: 2,
  admin: 3,
};

/**
 * 幂等初始化「默认团队」并将无归属团队的存量模块平滑迁移到归属团队
 */
export async function initDefaultGroupAndMigrateProjects(
  userModel: ReturnModelType<typeof User>,
  groupModel: ReturnModelType<typeof Group>,
  projectModel: ReturnModelType<typeof Project>
) {
  const activeGroups = await groupModel.find({ isEnabled: true }).lean();
  const activeGroupMap = new Map<string, (typeof activeGroups)[number]>();
  activeGroups.forEach(group => {
    activeGroupMap.set(group._id.toString(), group);
  });

  const orphanProjects = await projectModel.find({
    isEnabled: true,
    $or: [
      { ownerGroupId: { $exists: false } },
      { ownerGroupId: null },
      { ownerGroupId: '' },
    ],
  }).lean();

  const needsDefaultGroup = activeGroups.length === 0 || orphanProjects.some(project => {
    const firstValidGroup = (project.groups || []).find(g => g?.groupId && activeGroupMap.has(g.groupId));
    return !firstValidGroup;
  });

  let defaultGroup = activeGroups.find(g => g.groupName === DEFAULT_GROUP_NAME);

  if (needsDefaultGroup && !defaultGroup) {
    const adminUser =
      (await userModel.findOne({ loginName: 'admin', isEnabled: true }).lean()) ||
      (await userModel.findOne({ roleIds: ADMIN_ROLE_ID, isEnabled: true }).lean()) ||
      (await userModel.findOne({ isEnabled: true }).lean());
    const creatorInfo = adminUser
      ? { userId: adminUser._id.toString(), userName: adminUser.loginName }
      : { userId: 'system', userName: 'admin' };
    const created = await groupModel.create({
      groupName: DEFAULT_GROUP_NAME,
      description: '系统默认团队，用于归集初始化及存量未归属的微服务模块',
      creator: creatorInfo,
      updator: creatorInfo,
      isAllowInvite: true,
      isEnabled: true,
      members: adminUser
        ? [{
            userId: adminUser._id.toString(),
            userName: adminUser.loginName,
            permission: 'admin',
          }]
        : [],
    });
    defaultGroup = created.toObject();
    activeGroupMap.set(defaultGroup._id.toString(), defaultGroup);
  }

  if (orphanProjects.length === 0) {
    return;
  }

  const defaultGroupId = defaultGroup?._id.toString() || '';
  const defaultGroupMemberMap = new Map<string, {
    userId: string;
    userName: string;
    permission: 'readOnly' | 'readAndWrite' | 'admin';
  }>();
  if (defaultGroup) {
    (defaultGroup.members || []).forEach(member => {
      defaultGroupMemberMap.set(member.userId, {
        userId: member.userId,
        userName: member.userName,
        permission: member.permission,
      });
    });
  }
  let defaultGroupMembersDirty = false;

  for (const project of orphanProjects) {
    const projectGroups = project.groups || [];
    const matchedGroupRef = projectGroups.find(g => g?.groupId && activeGroupMap.has(g.groupId));
    const targetGroupId = matchedGroupRef ? matchedGroupRef.groupId : defaultGroupId;
    if (!targetGroupId) {
      continue;
    }

    if (!matchedGroupRef && defaultGroupId) {
      (project.users || []).forEach(u => {
        if (!u?.userId) return;
        const existing = defaultGroupMemberMap.get(u.userId);
        if (!existing) {
          defaultGroupMemberMap.set(u.userId, {
            userId: u.userId,
            userName: u.userName,
            permission: u.permission || 'readAndWrite',
          });
          defaultGroupMembersDirty = true;
        } else if (PERMISSION_ORDER[u.permission || 'readOnly'] > PERMISSION_ORDER[existing.permission]) {
          existing.permission = u.permission;
          defaultGroupMembersDirty = true;
        }
      });
    }

    const remainingExtraGroups = projectGroups.filter(g => g?.groupId && g.groupId !== targetGroupId);
    const updatePayload: Record<string, unknown> = {
      ownerGroupId: targetGroupId,
      groups: remainingExtraGroups,
    };
    if (project.isPublic === undefined) {
      updatePayload.isPublic = false;
    }
    await projectModel.updateOne({ _id: project._id }, { $set: updatePayload });
  }

  if (defaultGroupId && defaultGroupMembersDirty) {
    await groupModel.updateOne(
      { _id: defaultGroupId },
      { $set: { members: Array.from(defaultGroupMemberMap.values()) } }
    );
  }
}

const HAS_CHINESE_TITLE_REGEX = /[\u4e00-\u9fff]/;

/**
 * 幂等迁移存量自动同步接口：若标题为英文场景码且扫描描述为中文名称，自动互换为主显示中文名称
 */
export async function migrateSyncedDocChineseTitles(
  docModel: ReturnModelType<typeof Doc>
) {
  const managedDocs = await docModel.find(
    {
      isEnabled: true,
      isFolder: false,
      'syncMeta.managed': true,
    },
    {
      'info.name': 1,
      'info.description': 1,
    }
  ).lean();

  for (const doc of managedDocs) {
    const rawName = (doc.info?.name || '').trim();
    const rawDesc = (doc.info?.description || '').trim();
    if (!rawName || !rawDesc) continue;
    if (HAS_CHINESE_TITLE_REGEX.test(rawName) || !HAS_CHINESE_TITLE_REGEX.test(rawDesc)) {
      continue;
    }
    const descLines = rawDesc.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (descLines.length === 0) continue;
    const nextName = descLines[0].length > 100 ? descLines[0].slice(0, 100) : descLines[0];
    const nextDesc = [rawName, ...descLines.slice(1)].filter(Boolean).join('\n');
    await docModel.updateOne(
      { _id: doc._id },
      {
        $set: {
          'info.name': nextName,
          'info.description': nextDesc,
          'syncMeta.lastSyncedSummary': nextName,
          'syncMeta.lastSyncedDescription': nextDesc,
        },
      }
    );
  }
}

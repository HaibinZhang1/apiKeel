import { resolve } from 'node:path';
import { MidwayConfig } from '@midwayjs/core';
import { DEFAULT_USER_PASSWORD_FALLBACK } from '../rules/rules.js';
import { User } from '../entity/security/user.js';
import { JwtSigningKey } from '../entity/security/jwt_signing_key.js';
import { ClientMenu } from '../entity/security/client_menu.js';
import { Role } from '../entity/security/role.js';
import { ClientRoutes } from '../entity/security/client_routes.js';
import { ServerRoutes } from '../entity/security/server_routes.js';
import { LoginRecord } from '../entity/security/login_record.js';
import { UserLimitRecord } from '../entity/security/user_limit_record.js';
import { EmailVerifyCode } from '../entity/security/email_verify_code.js';
import { Project } from '../entity/project/project.js';
import { ProjectVariable } from '../entity/project/project_variable.js';
import { ProjectCode } from '../entity/project/project_code.js';
import { ProjectEnvironment } from '../entity/project/project_environment.js';
import { ProjectEnvironmentVariable } from '../entity/project/project_environment_variable.js';
import { Doc } from '../entity/doc/doc.js';
import { DocDebugCase } from '../entity/doc/doc_debug_case.js';
import { DocManualNote } from '../entity/doc/doc_manual_note.js';
import { DocPrefix } from '../entity/doc/doc_prefix.js';
import { DocMindParams } from '../entity/doc/doc_mind_params.js';
import { ProjectShare } from '../entity/project/project_share.js';
import { ProjectRules } from '../entity/project/project_rules.js';
import * as koa from '@midwayjs/koa';
import { Attachment } from '../entity/attachment/attachment.js';
import { Group } from '../entity/security/group.js';
import { GlobalCommonHeader } from '../entity/project/project_common_headers.js';
import { ProjectSyncConfig } from '../entity/project/project_sync_config.js';
import { ProjectSyncLog } from '../entity/project/project_sync_log.js';
import { ServerMockLog } from '../entity/mock/server_mock_log.js';
import { SystemConfig } from '../entity/security/system_config.js';
import { Announcement } from '../entity/announcement/announcement.js';
import { AnnouncementAttachment } from '../entity/announcement/announcement_attachment.js';
import { AnnouncementRead } from '../entity/announcement/announcement_read.js';
import { AnnouncementTableResponse } from '../entity/announcement/announcement_table_response.js';
import { DocChangeLog } from '../entity/doc/doc_change_log.js';
import { ApiSubscription } from '../entity/subscription/api_subscription.js';
import { UserInboxMessage } from '../entity/notification/user_inbox_message.js';

export default (): MidwayConfig => {
  const mongooseOptions: Record<string, unknown> = {};
  if (process.env.MONGODB_USER) {
    mongooseOptions.user = process.env.MONGODB_USER;
  }
  if (process.env.MONGODB_PASS) {
    mongooseOptions.pass = process.env.MONGODB_PASS;
  }
  if (process.env.MONGODB_AUTH_SOURCE) {
    mongooseOptions.authSource = process.env.MONGODB_AUTH_SOURCE;
  }
  const rawSignTtl = process.env.REQ_SIGN_TTL_MS;
  const parsedSignTtl = rawSignTtl !== undefined && rawSignTtl.trim() !== '' ? Number(rawSignTtl) : NaN;
  // 配置为 0 或负数时取消签名时间差校验（适合内网客户端时钟不同步场景）
  const signTtlMs = Number.isFinite(parsedSignTtl) ? Math.max(0, parsedSignTtl) : 1000 * 60;

  const rawAnnouncementMaxMb = process.env.ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_MB;
  const parsedAnnouncementMaxMb =
    rawAnnouncementMaxMb !== undefined && rawAnnouncementMaxMb.trim() !== ''
      ? Number(rawAnnouncementMaxMb)
      : NaN;
  const announcementMaxSizeMb =
    Number.isFinite(parsedAnnouncementMaxMb) && parsedAnnouncementMaxMb > 0
      ? Math.min(2048, Math.floor(parsedAnnouncementMaxMb))
      : 200;
  const defaultUploadDir =
    process.env.UPLOAD_DIR && process.env.UPLOAD_DIR.trim()
      ? resolve(process.env.UPLOAD_DIR.trim())
      : process.env.NODE_ENV === 'production'
        ? '/data/apikeel_upload'
        : resolve(process.cwd(), 'uploads');

  const rawProxyHops = process.env.TRUST_PROXY_HOPS;
  const parsedProxyHops =
    rawProxyHops !== undefined && rawProxyHops.trim() !== ''
      ? Number(rawProxyHops)
      : NaN;
  const trustProxyHops =
    Number.isFinite(parsedProxyHops) && parsedProxyHops >= 0
      ? Math.floor(parsedProxyHops)
      : 1;

  return {
    keys: 'apikeel',
    koa: {
      port: 7001,
      http2: false,
      // 信任反向代理头（Nginx 转发的 X-Forwarded-For），默认仅采信最右侧 1 跳防伪造
      proxy: process.env.TRUST_PROXY !== 'false',
      maxIpsCount: trustProxyHops,
    },
    webSocket: {
      // 不设置port，复用koa的端口
    },
    i18n: {
      writeCookie: false,
    },
    cacheManager: {
      clients: {
        default: {
          store: 'memory',
          options: {
            max: 10000,
            ttl: 1000,
          },
        },
      },
    },
    midwayLogger: {
      default: {
        dir: process.env.LOG_DIR || 'logs',
        level: 'info',
        consoleLevel: 'info',
      }
    },
    
    logrotator: {
      maxDays: 14,
      maxFileSize: '100m',
      rotateDuration: '1d',
    },
    mongoose: {
      dataSource: {
        default: {
          uri: process.env.MONGODB_URI || 'mongodb://localhost:27017/apikeel',
          options: {
            ...mongooseOptions,
          },
          // 关联实体
          entities: [
            User,
            JwtSigningKey,
            ClientMenu,
            ClientRoutes,
            Role,
            ServerRoutes,
            LoginRecord,
            UserLimitRecord,
            EmailVerifyCode,
            Project,
            ProjectVariable,
            ProjectCode,
            ProjectEnvironment,
            ProjectEnvironmentVariable,
            ProjectShare,
            Doc,
            DocDebugCase,
            DocManualNote,
            DocPrefix,
            DocMindParams,
            ProjectRules,
            Attachment,
            Group,
            GlobalCommonHeader,
            ProjectSyncConfig,
            ProjectSyncLog,
            ServerMockLog,
            SystemConfig,
            Announcement,
            AnnouncementAttachment,
            AnnouncementRead,
            AnnouncementTableResponse,
            DocChangeLog,
            ApiSubscription,
            UserInboxMessage,
          ],
        },
      },
    },
    validate: {
      errorStatus: 200,
    },
    ossConfig: {
      client: {
        endPoint: '',
        region: 'oss-cn-hangzhou',
        accessKeyId: 'access-key',
        accessKeySecret: 'secret',
        bucket: 'bucket'
      }
    },
    uploadConfig: {
      storageService: 'local',
      dir: defaultUploadDir, // 实际磁盘存储根目录（生产默认 /data/apikeel_upload，本地开发默认 packages/server/uploads）
      fileSize: 1024 * 1024 * 5,
      announcementMaxFileSize: announcementMaxSizeMb * 1024 * 1024, // 公告单附件最大字节数（默认 200MB）
      shareRange: ['project'], //用户自行部署时候，项目内上传附件，只要用户拥有项目访问权限，均可共享
    },
    apikeel: {
      projectMaxMembers: 50,
      canManagedGroupNum: 1000, // 放宽团队数量上限以支撑多项目组内网架构
    },
    jwtConfig: {
      secretOrPrivateKey: '', // 未配置私钥时从数据库加载
      expiresIn: `${1000 * 60 * 60 * 24 * 7}`, //过期时间
    },
    permission: {
      isFree: (process.env.DEPLOYMENT_TYPE || 'user') === 'user',
      whiteList: [
        '/api/health',
        '/mock/image',
        '/mock/**',
        '/api/mock/**',
        '/api/project/share',
        '/api/security/login_password',
        '/api/security/login_guest',
        '/api/security/captcha',
        '/api/security/send_email_code',
        '/api/security/register_email',
        '/api/security/login_email',
        '/api/security/reset_password_by_email',
        '/api/project/share_info',
        '/api/project/export/share_banner',
        '/api/project/share_doc_detail',
        '/api/project/verify_share_password',
        '/api/proxy/http',
        '/api/system/config',
        '/api/announcement/attachment/stream',
        '/api/announcement/export/stream',
      ],
    },
    security: {
      strictPassword: true,
      defaultUserPassword: (process.env.DEFAULT_USER_PASSWORD || '').trim() || DEFAULT_USER_PASSWORD_FALLBACK,
      allowEmailRegister: process.env.ALLOW_EMAIL_REGISTER === 'true', // 是否允许邮箱注册，默认false
      allowGuestLogin: process.env.ALLOW_GUEST_LOGIN === 'true', // 是否允许游客一键创建账号，默认false
    },
    emailConfig: {
      accessKeyId: process.env.ALIYUN_ACCESS_KEY_ID || '',
      accessKeySecret: process.env.ALIYUN_ACCESS_KEY_SECRET || '',
      accountName: process.env.ALIYUN_EMAIL_ACCOUNT || '', // 发件人地址
      fromAlias: process.env.ALIYUN_EMAIL_FROM_ALIAS || 'ApiKeel', // 发件人名称
      region: process.env.ALIYUN_EMAIL_REGION || 'cn-hangzhou', // 地域
      verifyCodeExpire: 5 * 60 * 1000, // 验证码有效期 5分钟
      verifyCodeLength: 6, // 验证码长度
    },
    pagination: {
      max: 100,
    },
    upload: {
      fileSize: `${announcementMaxSizeMb + 10}mb`,
      whitelist: [
        '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
        '.wps', '.et', '.dps', '.odt', '.ods', '.odp', '.rtf',
        '.txt', '.md', '.markdown', '.csv', '.json', '.yaml', '.yml',
        '.xml', '.sql', '.log', '.properties', '.conf', '.ini', '.toml',
        '.har', '.proto', '.graphql', '.wsdl',
        '.zip', '.rar', '.7z', '.tar', '.gz', '.tgz', '.bz2', '.xz',
        '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.ico',
        '.mp4', '.mov', '.webm', '.mkv', '.mp3', '.wav',
      ],
    },
    cors: {
      origin(app: koa.Context) {
        const origin = app.headers.origin;
        return origin;
      },
      credentials: true,
      allowMethods: 'GET,PUT,POST,DELETE,PATCH,HEAD,OPTIONS',
      exposeHeaders: ['content-disposition', 'x-client-key', 'x-apikeel-mock-source', 'x-apikeel-mock-target', 'x-apikeel-mock-envelope'],
      allowHeaders: ['Authorization', 'x-sign', 'x-sign-headers', 'x-sign-timestamp', 'x-sign-nonce', 'content-type', 'x-mock-case', 'x-mock-token'],
      maxAge: 60 * 60 * 24
    },
    signConfig: {
      ttl: signTtlMs,
    },
    proxyConfig: {
      requireAuth: process.env.PROXY_REQUIRE_AUTH === 'true',
    },
    rateLimitConfig: {
      globalMaxRequests: 100,
      banDuration: 1000 * 60 * 60 * 24, // 1天
      enableGlobalLimit: true,
    },
  }
};

// 加载环境变量（必须在配置导入之前）
import { config as dotenvConfig } from 'dotenv';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import { randomBytes } from 'node:crypto';
dotenvConfig({ path: resolve(process.cwd(), '.env') });
dotenvConfig({ path: resolve(process.cwd(), '../../.env'), override: false });

import { Configuration, App, Inject, MidwayDecoratorService, JoinPoint, REQUEST_OBJ_CTX_KEY, Config, IMidwayContainer, InjectClient, MidwayConfig } from '@midwayjs/core';
import * as koa from '@midwayjs/koa';
import * as validate from '@midwayjs/validate';
import * as info from '@midwayjs/info';
import * as typegoose from '@midwayjs/typegoose';
import * as upload from '@midwayjs/upload';
import { ReturnModelType } from '@typegoose/typegoose';
import { InjectEntityModel } from '@midwayjs/typegoose';
import {
  AllServerErrorFilter,
  ValidateErrorFilter,
} from './filter/error.filter.js';
import { ResponseWrapperMiddleware } from './middleware/response.middleware.js';
import { PermissionMiddleware } from './middleware/permission.middleware.js';
import { User } from './entity/security/user.js';
import { JwtSigningKey } from './entity/security/jwt_signing_key.js';
import { UserLimitRecord } from './entity/security/user_limit_record.js';
import { initClientMenus, initClientRoutes, initDefaultGroupAndMigrateProjects, initRoles, initServerRoutes, initUser, migrateSyncedDocChineseTitles } from './entity/init_entity.js';
import { migrateAllProjectsScatteredMockNodes } from './service/mock/mock_folder.helper.js';
import { ServerRoutes } from './entity/security/server_routes.js';
import { ClientRoutes } from './entity/security/client_routes.js';
import { Attachment } from './entity/attachment/attachment.js';
import { Role } from './entity/security/role.js';
import { ClientMenu } from './entity/security/client_menu.js';
import { Group } from './entity/security/group.js';
import { Project } from './entity/project/project.js';
import { Doc } from './entity/doc/doc.js';
import * as crossDomain from '@midwayjs/cross-domain';
import DefaultConfig from './config/config.default.js';
import UnittestConfig from './config/config.unittest.js';
import { REQ_LIMIT_KEY } from './decorator/req_limit.decorator.js';
import { GlobalConfig, ReqLimit } from './types/types.js';
import * as cacheManager from '@midwayjs/cache-manager';
import { REQ_SIGN_KEY } from './decorator/req_sign.decorator.js';
import { getHashedContent, getStrHeader, getStrJsonBody, getStrParams, parseUrl, throwError } from './utils/utils.js';
import { validatePasswordDetail } from './rules/rules.js';
import {
  incrementFixedWindow,
  readActiveWindowEntry,
  resolveRateLimitTarget,
} from './utils/rate_limit.js';
import { CachingFactory, MidwayCache } from '@midwayjs/cache-manager';
import * as staticFile from '@midwayjs/static-file';
import * as ws from '@midwayjs/ws';
import { ProjectSyncScheduler } from './service/sync/project_sync.scheduler.js';
import { AnnouncementScheduler } from './service/announcement/announcement.scheduler.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
@Configuration({
  imports: [
    koa,
    ws,
    crossDomain,
    upload,
    validate,
    typegoose,
    staticFile,
    {
      component: info,
      enabledEnvironment: ['local'],
    },
    cacheManager
  ],
  importConfigs: [{
    default: DefaultConfig,
    unittest: UnittestConfig,
  },],
})
export class ContainerLifeCycle {
  @App()
    app: koa.Application;
  @InjectEntityModel(User)
    userModel: ReturnModelType<typeof User>;
  @InjectEntityModel(JwtSigningKey)
    jwtSigningKeyModel: ReturnModelType<typeof JwtSigningKey>;
  @InjectEntityModel(ServerRoutes)
    serverRoutesModel: ReturnModelType<typeof ServerRoutes>;
  @InjectEntityModel(ClientRoutes)
    clientRoutesModel: ReturnModelType<typeof ClientRoutes>;
  @InjectEntityModel(Role)
    roleModel: ReturnModelType<typeof Role>;
  @InjectEntityModel(ClientMenu)
    clientMenuModel: ReturnModelType<typeof ClientMenu>;
  @InjectEntityModel(Attachment)
    attachmentModel: ReturnModelType<typeof Attachment>;
  @InjectEntityModel(UserLimitRecord)
    userLimitRecordModel: ReturnModelType<typeof UserLimitRecord>;
  @InjectEntityModel(Group)
    groupModel: ReturnModelType<typeof Group>;
  @InjectEntityModel(Project)
    projectModel: ReturnModelType<typeof Project>;
  @InjectEntityModel(Doc)
    docModel: ReturnModelType<typeof Doc>;
  @Inject()
    decoratorService: MidwayDecoratorService;
  @Inject()
    projectSyncScheduler: ProjectSyncScheduler;
  @Inject()
    announcementScheduler: AnnouncementScheduler;
  @InjectClient(CachingFactory, 'default')
    cache: MidwayCache;
  @Config('signConfig')
    config: GlobalConfig['signConfig'];
  @Config('jwtConfig')
    jwtConfig: GlobalConfig['jwtConfig'];
  @Config('rateLimitConfig')
    rateLimitConfig: GlobalConfig['rateLimitConfig'];
  @Config('security')
    securityConfig: GlobalConfig['security'];

  //接口限流
  async registerReqLimitDecorator() {
    this.decoratorService.registerMethodHandler(REQ_LIMIT_KEY, (options) => {
      return {
        around: async (joinPoint: JoinPoint) => {
          const {
            ttl,
            max,
            limitBy = 'user',
            limitExtraKey,
            errorMsg,
            enableGlobalLimit,
            countOnlyOnFailure = false,
          } = options.metadata as ReqLimit;
          // 本地(local)环境下把 max 扩大 10000 倍以方便本地调试，仅限 local
          const effectiveMax = process.env.NODE_ENV === 'local' && typeof max === 'number' ? max * 10000 : max;
          const instance = joinPoint.target;
          const ctx = instance[REQUEST_OBJ_CTX_KEY] as koa.Context;
          const now = Date.now();
          const target = resolveRateLimitTarget(
            ctx,
            { limitBy, limitExtraKey },
            String(options.propertyName || 'unknown')
          );

          // 检查是否已被禁用
          const isBanned = await this.cache.get(target.banKey);
          if (isBanned) {
            ctx.logger.warn('[ReqLimit] request blocked by temporary ban', {
              route: target.routeScope,
              limitBy,
              ip: target.ip,
              userId: target.userId,
              extraValue: target.extraValue,
            });
            return throwError(4030, '您的账户已被临时禁用，请稍后再试');
          }

          const rawLimitEntry = await this.cache.get(target.limitKey);
          const activeEntry = readActiveWindowEntry(rawLimitEntry, now);
          const reqCount = activeEntry?.count ?? 0;

          // 检查是否超过单次限制（固定窗口，窗口到期自动重置，不无限续期）
          if (reqCount >= effectiveMax) {
            const rawGlobalEntry = await this.cache.get(target.globalLimitKey);
            const globalResult = incrementFixedWindow(rawGlobalEntry, ttl, now);
            await this.cache.set(
              target.globalLimitKey,
              globalResult.entry,
              globalResult.remainingTtlMs
            );

            const shouldCheckGlobalLimit =
              enableGlobalLimit !== false && this.rateLimitConfig.enableGlobalLimit;
            if (
              shouldCheckGlobalLimit &&
              globalResult.entry.count >= this.rateLimitConfig.globalMaxRequests
            ) {
              const banStartTime = new Date(now);
              const banEndTime = new Date(now + this.rateLimitConfig.banDuration);

              const limitRecord = new this.userLimitRecordModel({
                userId: limitBy === 'user' ? target.userId || undefined : undefined,
                ip: limitBy === 'ip' ? target.ip || undefined : undefined,
                limitType: limitBy,
                reason: `接口 ${target.routeScope} 在${Math.ceil(ttl / 60000)}分钟内超限重试次数达到${this.rateLimitConfig.globalMaxRequests}次`,
                startTime: banStartTime,
                endTime: banEndTime,
                triggerCount: globalResult.entry.count,
                timeWindow: ttl,
                maxRequests: this.rateLimitConfig.globalMaxRequests,
                limitExtraKey,
                limitExtraValue: target.extraValue,
              });

              await limitRecord.save();
              await this.cache.set(target.banKey, true, this.rateLimitConfig.banDuration);
              ctx.logger.warn('[ReqLimit] temporary ban triggered', {
                route: target.routeScope,
                limitBy,
                ip: target.ip,
                userId: target.userId,
                extraValue: target.extraValue,
                triggerCount: globalResult.entry.count,
              });
              return throwError(4030, '您的账户已被临时禁用，请稍后再试');
            }

            const retryAfterSec = Math.max(
              1,
              Math.ceil(((activeEntry?.resetAt ?? now + ttl) - now) / 1000)
            );
            ctx.logger.warn('[ReqLimit] rate limit exceeded', {
              route: target.routeScope,
              limitBy,
              ip: target.ip,
              userId: target.userId,
              extraValue: target.extraValue,
              reqCount,
              max: effectiveMax,
              retryAfterSec,
            });
            return throwError(4029, errorMsg ?? '接口调用过于频繁');
          }

          if (countOnlyOnFailure) {
            try {
              const result = await joinPoint.proceed(...joinPoint.args);
              if (reqCount > 0) {
                await this.cache.del(target.limitKey);
              }
              return result;
            } catch (err) {
              const failNow = Date.now();
              const latestRaw = await this.cache.get(target.limitKey);
              const { entry, remainingTtlMs } = incrementFixedWindow(latestRaw, ttl, failNow);
              await this.cache.set(target.limitKey, entry, remainingTtlMs);
              throw err;
            }
          }

          const { entry, remainingTtlMs } = incrementFixedWindow(rawLimitEntry, ttl, now);
          await this.cache.set(target.limitKey, entry, remainingTtlMs);
          const result = await joinPoint.proceed(...joinPoint.args);
          return result;
        },
      };
    });
  }
  //接口验签
  async registerReqSignDecorator() {
    this.decoratorService.registerMethodHandler(REQ_SIGN_KEY, () => {
      return {
        around: async (joinPoint: JoinPoint) => {
          const target = joinPoint.target;
          const ctx = target[REQUEST_OBJ_CTX_KEY] as koa.Context;
          const requestSign = ctx.headers['x-sign'] as string;
          if (!requestSign) {
            return throwError(4002, '接口签名验证不通过');
          }
          const method = ctx.request.method.toLowerCase();
          const parsedUrlInfo = parseUrl(ctx.url);
          const url = parsedUrlInfo.url;
          const strParams = getStrParams(Object.assign({}, parsedUrlInfo.queryParams, ctx.query as Record<string, string>));
          const body = ctx.request.body;
          const timestamp = ctx.headers['x-sign-timestamp'] as string;
          const nonce = ctx.headers['x-sign-nonce'] as string;
          const signHeaders = ctx.headers['x-sign-headers'] as string;
          const originSignContent = ctx.headers['x-sign'] as string;
          const strBody = await getStrJsonBody(body as Record<string, string>);
          const arrSignHeaders = signHeaders.split(',');
          const objectHeader = arrSignHeaders.map((key: string) => {
            return {
              [key.toLowerCase()]: ctx.headers[key.toLowerCase()] as string
            }
          }).reduce((prev, next) => {
            return {
              ...prev,
              ...next
            }
          }
          , {} as Record<string, string>);
          const { strHeader } = getStrHeader(objectHeader);
          const signContent = `${method}\n${url}\n${strParams}\n${strBody}\n${strHeader}\n${timestamp}\n${nonce}`;
          const hashedContent = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(signContent));
          const strHashedContent = getHashedContent(hashedContent);
          if (strHashedContent !== originSignContent) {
            return throwError(4002, '接口签名验证不通过');
          }
          if (this.config.ttl > 0 && Math.abs(Date.now() - Number(timestamp)) > this.config.ttl) {
            return throwError(4002, '接口调用已过期');
          }
          // nonce去重防止重放攻击
          const nonceKey = `sign:nonce:${nonce}`;
          const nonceExists = await this.cache.get(nonceKey);
          if (nonceExists) {
            return throwError(4002, '重复的请求，请勿重复提交');
          }
          // 将nonce存入缓存，5分钟过期
          await this.cache.set(nonceKey, true, 5 * 60 * 1000);
          
          const result = await joinPoint.proceed(...joinPoint.args);
          return result;
        },
      };
    });
  }
  async onReady() {
    if (!this.jwtConfig.secretOrPrivateKey || this.jwtConfig.secretOrPrivateKey === 'apikeel') {
      const signingKey = await this.jwtSigningKeyModel.findOneAndUpdate(
        { _id: '000000000000000000000001' },
        { $setOnInsert: { secret: randomBytes(32).toString('hex') } },
        { upsert: true, new: true },
      );
      this.jwtConfig.secretOrPrivateKey = signingKey.secret;
    }
    this.app.useMiddleware([ResponseWrapperMiddleware, PermissionMiddleware]);
    this.app.useFilter([ValidateErrorFilter, AllServerErrorFilter]);
    const defaultPwdCheck = validatePasswordDetail(this.securityConfig.defaultUserPassword);
    if (!defaultPwdCheck.valid) {
      console.warn(`[Security Warning] DEFAULT_USER_PASSWORD 强度不足：${defaultPwdCheck.message}`);
    }
    await initUser(this.userModel, this.securityConfig.defaultUserPassword);
    await initServerRoutes(this.serverRoutesModel)
    await initClientRoutes(this.clientRoutesModel)
    await initRoles(this.roleModel)
    await initClientMenus(this.clientMenuModel)
    await initDefaultGroupAndMigrateProjects(this.userModel, this.groupModel, this.projectModel)
    await migrateSyncedDocChineseTitles(this.docModel)
    await migrateAllProjectsScatteredMockNodes(this.docModel)
    await this.registerReqLimitDecorator();
    await this.registerReqSignDecorator();
    await this.projectSyncScheduler.bootstrap();
    await this.announcementScheduler.bootstrap();
    // await initAttachment(this.attachmentModel)
  }
  async onStop() {
    this.projectSyncScheduler.stopAll();
    this.announcementScheduler.stop();
  }
  async onConfigLoad(container: IMidwayContainer) {
    const remoteConfig = {} as MidwayConfig;
    try {
      const filePath = resolve(__dirname, 'config/config.local.js');
      const moduleUrl = new URL(`file:///${filePath.replace(/\\/g, '/')}`).href
      const config = await import(moduleUrl);
      Object.assign(remoteConfig, config.default)
    } catch (error) {
      // config.local.js不存在，使用默认配置
    }
    return remoteConfig;
  }
}

import type * as koa from '@midwayjs/koa';
import type { ReqLimit } from '../types/types.js';

export type RateLimitWindowEntry = {
  count: number;
  resetAt: number;
};

export type ResolvedRateLimitTarget = {
  routeScope: string;
  userId: string;
  ip: string;
  extraValue?: string;
  limitKey: string;
  globalLimitKey: string;
  banKey: string;
};

const normalizeExtraValue = (raw: unknown): string | undefined => {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const str = String(raw).trim();
  if (!str) {
    return undefined;
  }
  return str.toLowerCase();
};

const readExtraValueFromContext = (
  ctx: koa.Context,
  limitExtraKey?: string
): string | undefined => {
  if (!limitExtraKey) {
    return undefined;
  }
  const body = ctx.request.body as Record<string, unknown> | undefined;
  if (body && typeof body === 'object' && body[limitExtraKey] !== undefined) {
    return normalizeExtraValue(body[limitExtraKey]);
  }
  const query = ctx.query as Record<string, unknown> | undefined;
  if (query && typeof query === 'object' && query[limitExtraKey] !== undefined) {
    return normalizeExtraValue(query[limitExtraKey]);
  }
  return undefined;
};

/**
 * 基于「请求方法 + 路径 + 维度(user/ip) + 附加业务键」构造彼此隔离的限流键，
 * 避免不同接口（如文档详情、修改密码、登录、校验登录）共用同一个计数桶互相误杀。
 */
export const resolveRateLimitTarget = (
  ctx: koa.Context,
  options: Pick<ReqLimit, 'limitBy' | 'limitExtraKey'>,
  fallbackHandlerName = 'unknown'
): ResolvedRateLimitTarget => {
  const limitBy = options.limitBy || 'user';
  const method = (ctx.method || 'GET').toUpperCase();
  const cleanPath = (ctx.path || `/${fallbackHandlerName}`).replace(/\/+$/, '') || '/';
  const routeScope = `${method}:${cleanPath}`;
  const extraValue = readExtraValueFromContext(ctx, options.limitExtraKey);
  const extraSegment = extraValue ? `:${extraValue}` : '';

  if (limitBy === 'user') {
    const userId = ctx.tokenInfo?.id || ctx.ip || 'anonymous';
    const baseKey = `${routeScope}:user:${userId}${extraSegment}`;
    return {
      routeScope,
      userId: ctx.tokenInfo?.id || '',
      ip: ctx.ip || '',
      extraValue,
      limitKey: `reqLimit:${baseKey}`,
      globalLimitKey: `globalLimit:${baseKey}`,
      banKey: `ban:${baseKey}`,
    };
  }

  const ip = ctx.ip || 'unknown';
  const baseKey = `${routeScope}:ip:${ip}${extraSegment}`;
  return {
    routeScope,
    userId: '',
    ip,
    extraValue,
    limitKey: `reqLimit:${baseKey}`,
    globalLimitKey: `globalLimit:${baseKey}`,
    banKey: `ban:${baseKey}`,
  };
};

/**
 * 解析固定窗口缓存条目；若已过期或结构不合法则视为新窗口。
 */
export const readActiveWindowEntry = (
  raw: unknown,
  now: number
): RateLimitWindowEntry | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const candidate = raw as Partial<RateLimitWindowEntry>;
  if (
    typeof candidate.count !== 'number' ||
    typeof candidate.resetAt !== 'number' ||
    candidate.resetAt <= now
  ) {
    return null;
  }
  return {
    count: candidate.count,
    resetAt: candidate.resetAt,
  };
};

/**
 * 在固定时间窗口内递增计数，确保窗口到期自然重置，避免滑动续期导致永久锁定。
 */
export const incrementFixedWindow = (
  raw: unknown,
  ttlMs: number,
  now: number
): { entry: RateLimitWindowEntry; remainingTtlMs: number } => {
  const active = readActiveWindowEntry(raw, now);
  if (!active) {
    const safeTtl = Math.max(1000, ttlMs);
    return {
      entry: { count: 1, resetAt: now + safeTtl },
      remainingTtlMs: safeTtl,
    };
  }
  const remainingTtlMs = Math.max(1000, active.resetAt - now);
  return {
    entry: { count: active.count + 1, resetAt: active.resetAt },
    remainingTtlMs,
  };
};

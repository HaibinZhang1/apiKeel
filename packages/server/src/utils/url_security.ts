import { isIP } from 'node:net';

const HARD_FORBIDDEN_HOSTNAMES = new Set([
  'localhost',
  'mongo',
  'apikeel-mongo',
  'mongodb',
]);

// 从 MONGODB_URI 提取数据库主机名，纳入硬编码禁止列表
const extractMongoHosts = (): Set<string> => {
  const hosts = new Set<string>();
  const uri = process.env.MONGODB_URI || '';
  if (!uri) return hosts;
  const cleaned = uri.replace(/^mongodb(\+srv)?:\/\//i, '');
  const withoutPath = cleaned.split('/')[0] || '';
  const hostSection = withoutPath.includes('@')
    ? withoutPath.slice(withoutPath.lastIndexOf('@') + 1)
    : withoutPath;
  for (const rawEntry of hostSection.split(',')) {
    const entry = rawEntry.trim();
    if (!entry) continue;
    let host = entry;
    if (entry.startsWith('[')) {
      const endIdx = entry.indexOf(']');
      host = endIdx > 0 ? entry.slice(1, endIdx) : entry;
    } else {
      const colonIdx = entry.indexOf(':');
      host = colonIdx > 0 ? entry.slice(0, colonIdx) : entry;
    }
    const normalized = host.trim().toLowerCase();
    if (normalized) {
      hosts.add(normalized);
    }
  }
  return hosts;
};

// 规范化主机名（去除 IPv6 方括号与 IPv4 映射前缀）
const normalizeHostname = (rawHost: string): string => {
  let host = rawHost.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  // 处理 IPv4-mapped IPv6 点分形式 ::ffff:127.0.0.1
  const v4MappedDot = host.match(/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (v4MappedDot) {
    return v4MappedDot[1];
  }
  // 处理 IPv4-mapped IPv6 十六进制形式 ::ffff:7f00:1 / ::ffff:7f00:0001
  const v4MappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (v4MappedHex) {
    const high = parseInt(v4MappedHex[1], 16);
    const low = parseInt(v4MappedHex[2], 16);
    if (!Number.isNaN(high) && !Number.isNaN(low)) {
      return `${(high >> 8) & 0xff}.${high & 0xff}.${(low >> 8) & 0xff}.${low & 0xff}`;
    }
  }
  return host;
};

// 将 IPv4 转为 32 位无符号整数（用于 CIDR 匹配）
const ipv4ToInt = (ip: string): number | null => {
  if (isIP(ip) !== 4) return null;
  const parts = ip.split('.').map(part => Number(part));
  if (parts.length !== 4 || parts.some(n => Number.isNaN(n) || n < 0 || n > 255)) {
    return null;
  }
  return (((parts[0] << 24) >>> 0) + ((parts[1] << 16) >>> 0) + ((parts[2] << 8) >>> 0) + parts[3]) >>> 0;
};

// 判断 IPv4 是否命中 CIDR 网段（如 10.10.20.0/24）
const matchIpv4Cidr = (ip: string, cidr: string): boolean => {
  const [network, prefixStr] = cidr.split('/');
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const ipInt = ipv4ToInt(ip);
  const netInt = ipv4ToInt(network);
  if (ipInt === null || netInt === null) return false;
  const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
};

// 硬编码绝对禁止目标（即使配置白名单也不可放行）
const isHardForbiddenHost = (hostname: string): boolean => {
  if (!hostname) return true;
  if (HARD_FORBIDDEN_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
    return true;
  }
  const mongoHosts = extractMongoHosts();
  if (mongoHosts.has(hostname)) {
    return true;
  }
  const hardForbiddenPatterns = [
    /^127\./,          // 127.0.0.0/8 回环地址
    /^0\./,            // 0.0.0.0/8
    /^169\.254\./,     // 169.254.0.0/16（含云元数据 169.254.169.254）
    /^::1$/,           // IPv6 loopback
    /^::$/,            // IPv6 unspecified
    /^fe[89ab][0-9a-f]:/, // IPv6 link-local fe80::/10
  ];
  return hardForbiddenPatterns.some(pattern => pattern.test(hostname));
};

// 判断是否属于普通私网段（需显式配置白名单放行）
const isPrivateNetworkHost = (hostname: string): boolean => {
  const privatePatterns = [
    /^10\./,                       // 10.0.0.0/8
    /^172\.(1[6-9]|2\d|3[01])\./,  // 172.16.0.0/12
    /^192\.168\./,                 // 192.168.0.0/16
    /^f[cd][0-9a-f]{2}:/,          // IPv6 ULA fc00::/7
  ];
  return privatePatterns.some(pattern => pattern.test(hostname));
};

const getAllowedPrivateHosts = (): string[] => {
  const configuredHosts =
    process.env.PROXY_ALLOWED_PRIVATE_HOSTS ||
    process.env.AI_PROXY_ALLOWED_PRIVATE_HOSTS ||
    '';
  return configuredHosts
    .split(',')
    .map(item => item.trim().toLowerCase())
    .filter(Boolean);
};

const isPrivateHostAllowed = (hostname: string): boolean => {
  const allowedHosts = getAllowedPrivateHosts();
  return allowedHosts.some(rule => {
    if (rule === '*') {
      return true;
    }
    if (rule.includes('/')) {
      return matchIpv4Cidr(hostname, rule);
    }
    if (rule.endsWith('*')) {
      return hostname.startsWith(rule.slice(0, -1));
    }
    return rule === hostname;
  });
};

// 统一 SSRF 目标 URL 安全校验（供 HTTP 代理与 OpenAPI 同步共用）
export const validateTargetUrl = (rawUrl: string): { valid: boolean; error?: string; parsedUrl?: URL } => {
  try {
    const parsedUrl = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      return {
        valid: false,
        error: `不支持的协议: ${parsedUrl.protocol}，仅支持 http 和 https`,
      };
    }

    const hostname = normalizeHostname(parsedUrl.hostname);

    if (isHardForbiddenHost(hostname)) {
      return {
        valid: false,
        error: `禁止访问受保护地址: ${hostname}`,
      };
    }

    if (isPrivateNetworkHost(hostname) && !isPrivateHostAllowed(hostname)) {
      return {
        valid: false,
        error: `禁止访问未在白名单中的内网地址: ${hostname}（请在 PROXY_ALLOWED_PRIVATE_HOSTS 中配置放行网段）`,
      };
    }

    return { valid: true, parsedUrl };
  } catch (error) {
    return {
      valid: false,
      error: `无效的 URL 格式: ${(error as Error).message}`,
    };
  }
};

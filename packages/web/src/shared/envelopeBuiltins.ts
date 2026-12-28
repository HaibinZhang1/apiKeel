import { nanoid } from 'nanoid/non-secure';

export interface BuiltInFunctionContext {
  now?: number;
  timezone?: string;
  apiPath?: string;
}

const FUNC_CALL_REGEX = /^(__[a-zA-Z0-9_]+)\((.*)\)$/;

const pad2 = (n: number): string => String(n).padStart(2, '0');
const pad3 = (n: number): string => String(n).padStart(3, '0');

const fillRandomBytes = (size: number): Uint8Array => {
  const bytes = new Uint8Array(size);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < size; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return bytes;
};

export const generateUuid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = fillRandomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}` || nanoid();
};

export const generateUuid32 = (): string => generateUuid().replace(/-/g, '');

export const generateHex = (len = 16): string => {
  const safeLen = Math.min(Math.max(Math.floor(len) || 16, 1), 128);
  const bytes = fillRandomBytes(Math.ceil(safeLen / 2));
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out.slice(0, safeLen);
};

export const generateDigits = (len = 6): string => {
  const safeLen = Math.min(Math.max(Math.floor(len) || 6, 1), 64);
  const bytes = fillRandomBytes(safeLen);
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    out += String(bytes[i] % 10);
  }
  return out;
};

export const generateAlphaNum = (len = 12): string => {
  const chars = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  const safeLen = Math.min(Math.max(Math.floor(len) || 12, 1), 128);
  const bytes = fillRandomBytes(safeLen);
  let out = '';
  for (let i = 0; i < safeLen; i += 1) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
};

const getDatePartsInTimezone = (ms: number, timezone: string) => {
  const safeTz = (timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const date = new Date(ms);
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: safeTz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    const parts = formatter.formatToParts(date);
    const map: Record<string, string> = {};
    for (const part of parts) {
      map[part.type] = part.value;
    }
    const year = map.year || String(date.getFullYear());
    const month = map.month || pad2(date.getMonth() + 1);
    const day = map.day || pad2(date.getDate());
    const hour = map.hour === '24' ? '00' : (map.hour || pad2(date.getHours()));
    const minute = map.minute || pad2(date.getMinutes());
    const second = map.second || pad2(date.getSeconds());
    const millis = pad3(date.getMilliseconds());
    return { year, month, day, hour, minute, second, millis };
  } catch {
    return {
      year: String(date.getFullYear()),
      month: pad2(date.getMonth() + 1),
      day: pad2(date.getDate()),
      hour: pad2(date.getHours()),
      minute: pad2(date.getMinutes()),
      second: pad2(date.getSeconds()),
      millis: pad3(date.getMilliseconds()),
    };
  }
};

export const formatDateInTimezone = (
  ms: number,
  pattern: string,
  timezone = 'Asia/Shanghai'
): string => {
  const { year, month, day, hour, minute, second, millis } = getDatePartsInTimezone(ms, timezone);
  const tokenMap: Record<string, string> = {
    YYYY: year,
    yyyy: year,
    YY: year.slice(-2),
    yy: year.slice(-2),
    MM: month,
    DD: day,
    dd: day,
    HH: hour,
    mm: minute,
    ss: second,
    SSS: millis,
  };
  return pattern.replace(/YYYY|yyyy|YY|yy|MM|DD|dd|HH|mm|ss|SSS/g, token => tokenMap[token] ?? token);
};

export const getPathSegments = (rawPath: string): string[] => {
  return (rawPath || '').split('?')[0].split('/').filter(Boolean);
};

const parseFunctionArgs = (rawArgs: string): string[] => {
  const args: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < rawArgs.length; i += 1) {
    const ch = rawArgs[i];
    if (quote) {
      if (ch === '\\' && i + 1 < rawArgs.length) {
        current += rawArgs[i + 1];
        i += 1;
      } else if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === ',') {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim() !== '' || args.length > 0) {
    args.push(current.trim());
  }
  return args;
};

export const evaluateBuiltInFunction = (
  expr: string,
  ctx?: BuiltInFunctionContext
): { matched: boolean; value: unknown } => {
  const trimmed = expr.trim();
  const fnMatch = trimmed.match(FUNC_CALL_REGEX);
  if (!fnMatch) {
    return { matched: false, value: undefined };
  }
  const fnName = fnMatch[1];
  const args = parseFunctionArgs(fnMatch[2]);
  const now = typeof ctx?.now === 'number' ? ctx.now : Date.now();
  const timezone = (ctx?.timezone || 'Asia/Shanghai').trim() || 'Asia/Shanghai';
  const apiPath = ctx?.apiPath || '';

  if (fnName === '__hex') {
    return { matched: true, value: generateHex(Number(args[0]) || 16) };
  }
  if (fnName === '__randNum') {
    return { matched: true, value: generateDigits(Number(args[0]) || 6) };
  }
  if (fnName === '__randStr') {
    return { matched: true, value: generateAlphaNum(Number(args[0]) || 12) };
  }
  if (fnName === '__formatDate') {
    const pattern = args[0] || 'YYYY-MM-DD HH:mm:ss';
    const offsetDays = args[1] !== undefined && args[1] !== '' ? Number(args[1]) : 0;
    const tz = args[2] || timezone;
    const targetMs = now + (Number.isFinite(offsetDays) ? offsetDays : 0) * 86400 * 1000;
    return { matched: true, value: formatDateInTimezone(targetMs, pattern, tz) };
  }
  if (fnName === '__pathSegment') {
    const segments = getPathSegments(apiPath);
    const idx = Number(args[0]);
    if (!Number.isInteger(idx) || segments.length === 0) {
      return { matched: true, value: '' };
    }
    const realIdx = idx < 0 ? segments.length + idx : idx;
    return { matched: true, value: segments[realIdx] || '' };
  }
  return { matched: false, value: undefined };
};

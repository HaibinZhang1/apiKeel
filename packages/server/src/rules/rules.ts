/*
|--------------------------------------------------------------------------
| 补充参数validate校验逻辑，某些参数校验逻辑复杂，单独处理
|--------------------------------------------------------------------------
*/
import { createHash, timingSafeEqual } from 'node:crypto';
import { getRandomNumber } from '../utils/utils.js';

export const DEFAULT_USER_PASSWORD_FALLBACK = 'ApiKeel@2026';
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const PASSWORD_MIN_CATEGORIES = 3;
export const PASSWORD_POLICY_MESSAGE =
  '密码需为8~64位，且至少包含大写字母、小写字母、数字、特殊字符中的3类，不能包含空白字符';

export type PasswordValidationOptions = {
  loginName?: string;
  oldPassword?: string;
  defaultPassword?: string;
};

export type PasswordValidationResult = {
  valid: boolean;
  message?: string;
};

/**
 * 校验密码复杂度与安全约束：
 * 1. 长度 8~64 位
 * 2. 不允许空白字符
 * 3. 至少包含大写字母、小写字母、数字、特殊字符中的 3 类
 * 4. 不能与用户名相同（忽略大小写）
 * 5. 修改密码时不能与原密码或系统默认初始密码相同
 */
export function validatePasswordDetail(
  password: string,
  options?: PasswordValidationOptions
): PasswordValidationResult {
  if (typeof password !== 'string' || password.length === 0) {
    return { valid: false, message: '密码不能为空' };
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { valid: false, message: `密码长度不能少于${PASSWORD_MIN_LENGTH}位` };
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { valid: false, message: `密码长度不能超过${PASSWORD_MAX_LENGTH}位` };
  }
  if (/\s/.test(password)) {
    return { valid: false, message: '密码不能包含空格或空白字符' };
  }
  let categoryCount = 0;
  if (/[A-Z]/.test(password)) categoryCount += 1;
  if (/[a-z]/.test(password)) categoryCount += 1;
  if (/\d/.test(password)) categoryCount += 1;
  if (/[^A-Za-z0-9\s]/.test(password)) categoryCount += 1;
  if (categoryCount < PASSWORD_MIN_CATEGORIES) {
    return { valid: false, message: PASSWORD_POLICY_MESSAGE };
  }
  const normalizedLoginName = options?.loginName?.trim();
  if (normalizedLoginName && password.toLowerCase() === normalizedLoginName.toLowerCase()) {
    return { valid: false, message: '密码不能与用户名相同' };
  }
  if (options?.oldPassword !== undefined && password === options.oldPassword) {
    return { valid: false, message: '新密码不能与原密码相同' };
  }
  if (options?.defaultPassword && password === options.defaultPassword) {
    return { valid: false, message: '新密码不能与系统默认初始密码相同' };
  }
  return { valid: true };
}

export function validatePassword(
  password: string,
  options?: PasswordValidationOptions
): boolean {
  return validatePasswordDetail(password, options).valid;
}

/**
 * 生成加盐密码哈希（保持与存量数据库哈希算法兼容）
 */
export function hashPasswordWithSalt(
  plainPassword: string,
  existingSalt?: string
): { salt: string; password: string } {
  const salt = existingSalt || getRandomNumber(10000, 9999999).toString();
  const hash = createHash('md5');
  hash.update((plainPassword + salt).slice(2));
  return {
    salt,
    password: hash.digest('hex'),
  };
}

/**
 * 常量时间比对明文密码与已存哈希
 */
export function verifyPasswordHash(
  plainPassword: string,
  salt: string,
  hashedPassword: string
): boolean {
  if (!salt || !hashedPassword) {
    return false;
  }
  const { password: computed } = hashPasswordWithSalt(plainPassword, salt);
  const computedBuf = Buffer.from(computed, 'utf8');
  const storedBuf = Buffer.from(hashedPassword, 'utf8');
  if (computedBuf.length !== storedBuf.length) {
    return false;
  }
  return timingSafeEqual(computedBuf, storedBuf);
}

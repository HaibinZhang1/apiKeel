import { request } from '@/api/api'
import type { CommonResponse } from '@src/types'

export const DEFAULT_USER_PASSWORD_FALLBACK = 'ApiKeel@2026'
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 64
export const PASSWORD_MIN_CATEGORIES = 3

export type PasswordValidationOptions = {
  loginName?: string
  oldPassword?: string
  emptyMessageKey?: string
}

export type PasswordValidationResult = {
  valid: boolean
  errorKey?: string
}

/**
 * 统一强密码校验规则（与服务端 packages/server/src/rules/rules.ts 保持一致）：
 * - 长度 8~64 位
 * - 不包含空格或空白字符
 * - 至少包含大写字母、小写字母、数字、特殊字符中的 3 类
 * - 不能与用户名相同（忽略大小写）
 * - 修改密码时不能与原密码相同
 */
export const validatePasswordStrength = (
  password: string,
  options?: PasswordValidationOptions
): PasswordValidationResult => {
  if (!password) {
    return { valid: false, errorKey: options?.emptyMessageKey || '请输入新密码' }
  }
  if (/\s/.test(password)) {
    return { valid: false, errorKey: '密码不能包含空格或空白字符' }
  }
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { valid: false, errorKey: '密码至少8位' }
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    return { valid: false, errorKey: '密码长度不能超过64位' }
  }
  let categoryCount = 0
  if (/[A-Z]/.test(password)) categoryCount += 1
  if (/[a-z]/.test(password)) categoryCount += 1
  if (/\d/.test(password)) categoryCount += 1
  if (/[^A-Za-z0-9\s]/.test(password)) categoryCount += 1
  if (categoryCount < PASSWORD_MIN_CATEGORIES) {
    return {
      valid: false,
      errorKey: '密码需包含大写字母、小写字母、数字、特殊字符中的至少3类',
    }
  }
  const normalizedLoginName = options?.loginName?.trim()
  if (normalizedLoginName && password.toLowerCase() === normalizedLoginName.toLowerCase()) {
    return { valid: false, errorKey: '密码不能与用户名相同' }
  }
  if (options?.oldPassword !== undefined && password === options.oldPassword) {
    return { valid: false, errorKey: '新密码不能与原密码相同' }
  }
  return { valid: true }
}

/**
 * 获取服务端当前生效的新建/导入用户默认初始密码（仅系统管理员或团队管理员接口可成功返回）
 */
export const fetchDefaultUserPasswordHint = async (): Promise<string> => {
  try {
    const res = await request.get<
      CommonResponse<{ defaultUserPassword?: string }>,
      CommonResponse<{ defaultUserPassword?: string }>
    >('/api/security/default_user_password')
    const pwd = res?.data?.defaultUserPassword?.trim()
    return pwd || DEFAULT_USER_PASSWORD_FALLBACK
  } catch {
    return DEFAULT_USER_PASSWORD_FALLBACK
  }
}

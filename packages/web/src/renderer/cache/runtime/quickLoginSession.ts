import type { QuickLoginCredential } from '@src/types/security/quickLogin'

const credentialKey = 'runtime/quickLoginCredential'
const dismissedKey = 'runtime/quickLoginDismissed'

export const getQuickLoginCredential = (): QuickLoginCredential | null => {
  try {
    const raw = sessionStorage.getItem(credentialKey)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { loginName?: string; password?: string }
    if (!parsed.loginName || !parsed.password) return null
    return { loginName: parsed.loginName, password: parsed.password }
  } catch {
    try { sessionStorage.removeItem(credentialKey) } catch { }
    return null
  }
}
export const setQuickLoginCredential = (credential: QuickLoginCredential) => {
  try { sessionStorage.setItem(credentialKey, JSON.stringify(credential)) } catch { }
}
export const clearQuickLoginCredential = () => {
  try { sessionStorage.removeItem(credentialKey) } catch { }
}
export const getQuickLoginTipDismissed = (): boolean => {
  try {
    return sessionStorage.getItem(dismissedKey) === '1'
  } catch {
    return false
  }
}
export const setQuickLoginTipDismissed = (dismissed: boolean) => {
  try {
    if (dismissed) {
      sessionStorage.setItem(dismissedKey, '1')
      return
    }
    sessionStorage.removeItem(dismissedKey)
  } catch { }
}
export const clearQuickLoginTipDismissed = () => {
  try { sessionStorage.removeItem(dismissedKey) } catch { }
}

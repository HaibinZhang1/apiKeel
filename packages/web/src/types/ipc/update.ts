/**
 * 更新功能 IPC 事件名称定义
 *
 * 命名规则: apikeel:update:{action}
 */

export const UPDATE_IPC_EVENTS = {
  // 渲染进程 -> 主进程
  checkForUpdates: 'apikeel:update:check-for-updates',
  downloadUpdate: 'apikeel:update:download-update',
  quitAndInstall: 'apikeel:update:quit-and-install',
  cancelDownload: 'apikeel:update:cancel-download',
  pauseDownload: 'apikeel:update:pause-download',
  resumeDownload: 'apikeel:update:resume-download',
  getDownloadState: 'apikeel:update:get-download-state',
  setAutoCheck: 'apikeel:update:set-auto-check',
  setUpdateSource: 'apikeel:update:set-update-source',
  syncSettings: 'apikeel:update:sync-settings',
  testConnection: 'apikeel:update:test-connection',
  isAppStore: 'apikeel:update:is-app-store',

  // 主进程 -> 渲染进程
  checkingForUpdate: 'apikeel:update:checking-for-update',
  updateAvailable: 'apikeel:update:update-available',
  updateNotAvailable: 'apikeel:update:update-not-available',
  downloadProgress: 'apikeel:update:download-progress',
  updateDownloaded: 'apikeel:update:update-downloaded',
  downloadStateChanged: 'apikeel:update:download-state-changed',
  error: 'apikeel:update:error',
} as const

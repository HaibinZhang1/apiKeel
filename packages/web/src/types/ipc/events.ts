/**
 * IPC 事件名称常量定义
 *
 * 命名规则: {domain}:{sender}:to:{receiver}:{action}-{object}
 *
 * 发送方/接收方标识:
 * - main: 主进程
 * - topbar: 顶栏渲染进程
 * - content: 内容渲染进程
 * - renderer: 通用渲染进程(不区分具体窗口)
 */

export const IPC_EVENTS = {
  ai: {
    rendererToMain: {
      run: 'ai:renderer:to:main:run',
      abort: 'ai:renderer:to:main:abort',
      approval: 'ai:renderer:to:main:approval',
      clientToolResult: 'ai:renderer:to:main:client-tool-result',
      updateConfig: 'ai:renderer:to:main:update-config',
      chat: 'ai:renderer:to:main:chat',
      chatStreamStart: 'ai:renderer:to:main:chat-stream-start',
      chatStreamAbort: 'ai:renderer:to:main:chat-stream-abort',
    },
    mainToRenderer: {
      event: 'ai:main:to:renderer:event',
      clientToolCommand: 'ai:main:to:renderer:client-tool-command',
      chatStreamChunk: 'ai:main:to:renderer:chat-stream-chunk',
      chatStreamEnd: 'ai:main:to:renderer:chat-stream-end',
      chatStreamError: 'ai:main:to:renderer:chat-stream-error',
    },
  },
  /**
   * 应用核心功能事件
   */
  apikeel: {
    /** 顶栏 -> 内容窗口 */
    topBarToContent: {
      /** 顶栏已准备就绪 */
      topBarReady: 'apikeel:topbar:to:content:topbar-ready',
      /** 初始化标签页数据 */
      initTabsData: 'apikeel:topbar:to:content:init-tabs-data',
      /** 项目已创建 */
      projectCreated: 'apikeel:topbar:to:content:project-created',
      /** 项目已切换 */
      projectChanged: 'apikeel:topbar:to:content:project-changed',
      /** 项目已删除 */
      projectDeleted: 'apikeel:topbar:to:content:project-deleted',
      /** 项目已重命名 */
      projectRenamed: 'apikeel:topbar:to:content:project-renamed',
      /** 导航到指定路由 */
      navigate: 'apikeel:topbar:to:content:navigate',
      /** 语言已变更 */
      languageChanged: 'apikeel:topbar:to:content:language-changed',
      /** 网络模式已变更 */
      networkModeChanged: 'apikeel:topbar:to:content:network-mode-changed',
      /** 网络模式切换后重新加载页面 */
      reloadAfterNetworkModeChange: 'apikeel:topbar:to:content:reload-after-network-mode-change',
      /** 显示语言菜单 */
      showLanguageMenu: 'apikeel:topbar:to:content:show-language-menu',
      /** 隐藏语言菜单 */
      hideLanguageMenu: 'apikeel:topbar:to:content:hide-language-menu',
      /** 显示用户菜单 */
      showUserMenu: 'apikeel:topbar:to:content:show-user-menu',
      /** 隐藏用户菜单 */
      hideUserMenu: 'apikeel:topbar:to:content:hide-user-menu',
      /** 显示 Header Tab 右键菜单 */
      showHeaderTabContextmenu: 'apikeel:topbar:to:content:show-header-tab-contextmenu',
      /** 隐藏 Header Tab 右键菜单 */
      hideHeaderTabContextmenu: 'apikeel:topbar:to:content:hide-header-tab-contextmenu',
      /** Header Tabs 列表已更新 */
      tabsUpdated: 'apikeel:topbar:to:content:tabs-updated',
      /** Header 激活的 Tab 已变化 */
      activeTabUpdated: 'apikeel:topbar:to:content:active-tab-updated',
      /** 打开设置标签 */
      openSettingsTab: 'apikeel:topbar:to:content:open-settings-tab',
      /** 应用设置已变更 */
      appSettingsChanged: 'apikeel:topbar:to:content:app-settings-changed',
      /** 切换消息通知中心面板 */
      toggleNotificationPanel: 'apikeel:topbar:to:content:toggle-notification-panel',
      /** 关闭消息通知中心面板 */
      hideNotificationPanel: 'apikeel:topbar:to:content:hide-notification-panel',
    },

    /** 内容窗口 -> 顶栏 */
    contentToTopBar: {
      /** 内容窗口已准备就绪 */
      contentReady: 'apikeel:content:to:topbar:content-ready',
      /** 初始化标签页 */
      initTabs: 'apikeel:content:to:topbar:init-tabs',
      /** 创建项目 */
      createProject: 'apikeel:content:to:topbar:create-project',
      /** 显示AI对话框 */
      showAiDialog: 'apikeel:content:to:topbar:show-ai-dialog',
      /** 项目已创建 */
      projectCreated: 'apikeel:content:to:topbar:project-created',
      /** 切换项目 */
      switchProject: 'apikeel:content:to:topbar:switch-project',
      /** 项目已切换 */
      projectChanged: 'apikeel:content:to:topbar:project-changed',
      /** 项目已删除 */
      projectDeleted: 'apikeel:content:to:topbar:project-deleted',
      /** 项目已重命名 */
      projectRenamed: 'apikeel:content:to:topbar:project-renamed',
      /** 语言已变更 */
      languageChanged: 'apikeel:content:to:topbar:language-changed',
      /** 用户信息已变更 */
      userInfoChanged: 'apikeel:content:to:topbar:user-info-changed',
      /** 快速登录凭证已变更 */
      quickLoginCredentialChanged: 'apikeel:content:to:topbar:quick-login-credential-changed',
      /** 显示语言菜单 */
      showLanguageMenu: 'apikeel:content:to:topbar:show-language-menu',
      /** 隐藏语言菜单 */
      hideLanguageMenu: 'apikeel:content:to:topbar:hide-language-menu',
      /** 导航到首页 */
      navigateToHome: 'apikeel:content:to:topbar:navigate-to-home',
      /** 导航到登录页 */
      navigateToLogin: 'apikeel:content:to:topbar:navigate-to-login',
      /** 打开设置标签 */
      openSettingsTab: 'apikeel:content:to:topbar:open-settings-tab',
      /** 打开 MCP 服务页 */
      openMcpService: 'apikeel:content:to:topbar:open-mcp-service',
      activeTabUpdated: 'apikeel:content:to:topbar:active-tab-updated',
      /** 应用设置已变更 */
      appSettingsChanged: 'apikeel:content:to:topbar:app-settings-changed',
      /** Header Tab 右键菜单操作 */
      headerTabContextAction: 'apikeel:content:to:topbar:header-tab-context-action',
      /** 消息通知未读数已变更 */
      notificationUnreadChanged: 'apikeel:content:to:topbar:notification-unread-changed',
    },

    /** 渲染进程 -> 主进程 (请求-响应) */
    rendererToMain: {
      /** 检查顶栏是否就绪 */
      topBarIsReady: 'apikeel:renderer:to:main:topbar-is-ready',
      /** 检查内容窗口是否就绪 */
      contentIsReady: 'apikeel:renderer:to:main:content-is-ready',
      /** 创建项目 */
      createProject: 'apikeel:renderer:to:main:create-project',
      /** 显示AI对话框 */
      showAiDialog: 'apikeel:renderer:to:main:show-ai-dialog',
      /** 打开 MCP 服务页 */
      openMcpService: 'apikeel:renderer:to:main:open-mcp-service',
      /** 切换项目 */
      changeProject: 'apikeel:renderer:to:main:change-project',
      /** 删除项目 */
      deleteProject: 'apikeel:renderer:to:main:delete-project',
      /** 重命名项目 */
      changeProjectName: 'apikeel:renderer:to:main:change-project-name',
      /** 改变路由 */
      changeRoute: 'apikeel:renderer:to:main:change-route',
      /** 后退 */
      goBack: 'apikeel:renderer:to:main:go-back',
      /** 前进 */
      goForward: 'apikeel:renderer:to:main:go-forward',
      /** 刷新应用 */
      refreshApp: 'apikeel:renderer:to:main:refresh-app',
      /** 刷新内容视图 */
      refreshContentView: 'apikeel:renderer:to:main:refresh-content-view',
      /** 以Blob格式读取文件 */
      readFileAsBlob: 'apikeel:renderer:to:main:read-file-as-blob',
      /** 设置窗口图标 */
      setWindowIcon: 'apikeel:renderer:to:main:set-window-icon',
      /** 设置在线URL并刷新 */
      setOnlineUrl: 'apikeel:renderer:to:main:set-online-url',
      /** 获取当前在线URL配置 */
      getOnlineUrl: 'apikeel:renderer:to:main:get-online-url',
      /** 清空桌面设置存储缓存 */
      clearDesktopStore: 'apikeel:renderer:to:main:clear-desktop-store',
    },
  },

  /**
   * 窗口控制事件
   */
  window: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 最小化窗口 */
      minimize: 'window:renderer:to:main:minimize',
      /** 最大化窗口 */
      maximize: 'window:renderer:to:main:maximize',
      /** 取消最大化窗口 */
      unmaximize: 'window:renderer:to:main:unmaximize',
      /** 关闭窗口 */
      close: 'window:renderer:to:main:close',
      /** 获取窗口状态 */
      getState: 'window:renderer:to:main:get-state',
      /** 调整窗口大小 */
      resize: 'window:renderer:to:main:resize',
      /** 打开开发者工具 */
      openDevTools: 'window:renderer:to:main:open-dev-tools',
    },
  },

  /**
   * WebSocket 连接管理事件
   */
  websocket: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 连接WebSocket */
      connect: 'websocket:renderer:to:main:connect',
      /** 断开连接 */
      disconnect: 'websocket:renderer:to:main:disconnect',
      /** 根据节点断开连接 */
      disconnectByNode: 'websocket:renderer:to:main:disconnect-by-node',
      /** 发送消息 */
      send: 'websocket:renderer:to:main:send',
      /** 获取连接状态 */
      getState: 'websocket:renderer:to:main:get-state',
      /** 获取所有连接 */
      getAllConnections: 'websocket:renderer:to:main:get-all-connections',
      /** 获取连接ID列表 */
      getConnectionIds: 'websocket:renderer:to:main:get-connection-ids',
      /** 检查节点连接状态 */
      checkNodeConnection: 'websocket:renderer:to:main:check-node-connection',
      /** 清空所有连接 */
      clearAllConnections: 'websocket:renderer:to:main:clear-all-connections',
    },

    /** 主进程 -> 渲染进程 (事件通知) */
    mainToRenderer: {
      /** WebSocket已打开 */
      opened: 'websocket:main:to:renderer:opened',
      /** 收到消息 */
      message: 'websocket:main:to:renderer:message',
      /** 连接已关闭 */
      closed: 'websocket:main:to:renderer:closed',
      /** 发生错误 */
      error: 'websocket:main:to:renderer:error',
    },
  },

  /**
   * Mock 服务器事件
   */
  mock: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 根据节点ID获取Mock配置 */
      getByNodeId: 'mock:renderer:to:main:get-by-node-id',
      /** 启动mock */
      startServer: 'mock:renderer:to:main:start-server',
      /** 停止mock */
      stopServer: 'mock:renderer:to:main:stop-server',
      /** 根据ID替换Mock配置 */
      replaceById: 'mock:renderer:to:main:replace-by-id',
      /** 获取所有Mock状态 */
      getAllStates: 'mock:renderer:to:main:get-all-states',
      /** 同步项目变量 */
      syncProjectVariables: 'mock:renderer:to:main:sync-project-variables',
      /** 根据节点ID获取日志 */
      getLogsByNodeId: 'mock:renderer:to:main:get-logs-by-node-id',
    },

    /** 主进程 -> 渲染进程 (事件通知) */
    mainToRenderer: {
      /** 批量推送Mock日志 */
      logsBatch: 'mock:main:to:renderer:logs-batch',
      /** Mock状态变更通知 */
      statusChanged: 'mock:main:to:renderer:status-changed',
    },
  },

  /**
   * WebSocket Mock 服务器事件
   */
  websocketMock: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 根据节点ID获取WebSocket Mock配置 */
      getByNodeId: 'websocket-mock:renderer:to:main:get-by-node-id',
      /** 启动WebSocket Mock服务器 */
      startServer: 'websocket-mock:renderer:to:main:start-server',
      /** 停止WebSocket Mock服务器 */
      stopServer: 'websocket-mock:renderer:to:main:stop-server',
      /** 根据ID替换WebSocket Mock配置 */
      replaceById: 'websocket-mock:renderer:to:main:replace-by-id',
      /** 获取所有WebSocket Mock状态 */
      getAllStates: 'websocket-mock:renderer:to:main:get-all-states',
      /** 根据节点ID获取日志 */
      getLogsByNodeId: 'websocket-mock:renderer:to:main:get-logs-by-node-id',
    },

    /** 主进程 -> 渲染进程 (事件通知) */
    mainToRenderer: {
      /** 批量推送WebSocket Mock日志 */
      logsBatch: 'websocket-mock:main:to:renderer:logs-batch',
      /** WebSocket Mock状态变更通知 */
      statusChanged: 'websocket-mock:main:to:renderer:status-changed',
    },
  },

  /**
   * ContentView 生命周期事件
   */
  contentViewLifecycle: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 手动重试加载 */
      retry: 'content-view-lifecycle:renderer:to:main:retry',
      /** 降级到本地版本 */
      fallback: 'content-view-lifecycle:renderer:to:main:fallback',
      /** 获取加载状态 */
      getLoadState: 'content-view-lifecycle:renderer:to:main:get-load-state',
    },
  },

  /**
   * 数据导出事件
   */
  export: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 选择导出路径 */
      selectPath: 'export:renderer:to:main:select-path',
      /** 获取导出状态 */
      getStatus: 'export:renderer:to:main:get-status',
    },

    /** 主进程 -> 渲染进程 */
    mainToRenderer: {
      /** 准备接收数据 */
      readyToReceive: 'export:main:to:renderer:ready-to-receive',
      /** 导出完成 */
      finish: 'export:main:to:renderer:finish',
      /** 导出错误 */
      error: 'export:main:to:renderer:error',
      /** 重置完成 */
      resetComplete: 'export:main:to:renderer:reset-complete',
    },

    /** 渲染进程 -> 主进程 (单向通知) */
    rendererNotifyMain: {
      /** 开始导出 */
      start: 'export:renderer:notify:main:start',
      /** 发送渲染数据 */
      rendererData: 'export:renderer:notify:main:renderer-data',
      /** 渲染数据发送完成 */
      rendererDataFinish: 'export:renderer:notify:main:renderer-data-finish',
      /** 重置导出 */
      reset: 'export:renderer:notify:main:reset',
    },
  },

  /**
   * 数据导入事件
   */
  import: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 选择导入文件 */
      selectFile: 'import:renderer:to:main:select-file',
    },

    /** 主进程 -> 渲染进程 */
    mainToRenderer: {
      /** 文件已分析 */
      fileAnalyzed: 'import:main:to:renderer:file-analyzed',
      /** 导入进度 */
      progress: 'import:main:to:renderer:progress',
      /** 数据项 */
      dataItem: 'import:main:to:renderer:data-item',
      /** ZIP读取完成 */
      zipReadComplete: 'import:main:to:renderer:zip-read-complete',
      /** 导入错误 */
      error: 'import:main:to:renderer:error',
    },

    /** 渲染进程 -> 主进程 (单向通知) */
    rendererNotifyMain: {
      /** 分析文件 */
      analyzeFile: 'import:renderer:notify:main:analyze-file',
      /** 开始导入 */
      start: 'import:renderer:notify:main:start',
      /** 重置导入 */
      reset: 'import:renderer:notify:main:reset',
    },
  },

  /**
   * 工具类事件
   */
  util: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 执行JavaScript代码 */
      execCode: 'util:renderer:to:main:exec-code',
    },
  },

  /**
   * 临时文件管理事件
   */
  tempFile: {
    /** 渲染进程 -> 主进程 */
    rendererToMain: {
      /** 创建临时文件 */
      create: 'temp-file:renderer:to:main:create',
      /** 删除临时文件 */
      delete: 'temp-file:renderer:to:main:delete',
      /** 读取临时文件内容 */
      read: 'temp-file:renderer:to:main:read',
    },
  },

} as const;

/**
 * 从嵌套的事件对象中提取所有事件名称的联合类型
 */
type ExtractEventNames<T> = T extends string
  ? T
  : T extends object
    ? { [K in keyof T]: ExtractEventNames<T[K]> }[keyof T]
    : never;

/**
 * 所有IPC事件名称的联合类型
 */
export type IPCEventName = ExtractEventNames<typeof IPC_EVENTS>;

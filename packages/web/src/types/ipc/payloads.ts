/**
 * IPC 事件的 Payload 类型定义
 *
 * 每个事件定义包含:
 * - request: 发送方传递的参数
 * - response: 接收方返回的数据 (invoke/handle 模式)
 */

import type { AnchorRect } from '@src/types/common';
import type { PermissionUserInfo, CommonResponse } from '@src/types/project';
import type { AppWorkbenchHeaderTabContextActionPayload, AppWorkbenchHeaderTabContextmenuData } from '@src/types/appWorkbench/appWorkbenchType';
import type { QuickLoginCredential } from '@src/types/security/quickLogin';
import type { NotificationUnreadPayload } from '@src/types/announcement/announcement';
import type { IPC_EVENTS } from './events';

/**
 * IPC 事件映射接口
 * 定义每个事件名对应的请求和响应类型
 */
export interface IPCEventMap {
  // ==================== APIKEEL ====================

  // 顶栏 -> 内容窗口
  [IPC_EVENTS.apikeel.topBarToContent.topBarReady]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.initTabsData]: {
    request: { tabs: any[] };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.projectCreated]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.projectChanged]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.projectDeleted]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.projectRenamed]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.navigate]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.languageChanged]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.networkModeChanged]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.reloadAfterNetworkModeChange]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.showLanguageMenu]: {
    request: { position: any; currentLanguage: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.hideLanguageMenu]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.showUserMenu]: {
    request: { position: AnchorRect };
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.hideUserMenu]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.showHeaderTabContextmenu]: {
    request: AppWorkbenchHeaderTabContextmenuData;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.hideHeaderTabContextmenu]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.tabsUpdated]: {
    request: any[];
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.activeTabUpdated]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.topBarToContent.openSettingsTab]: {
    request: { targetTab?: string } | void;
    response: void;
  };
  [IPC_EVENTS.apikeel.topBarToContent.appSettingsChanged]: {
    request: {
      appTitle: string;
      appLogo: string;
      appTheme: string;
      serverUrl?: string;
    } | undefined;
    response: void;
  };
  [IPC_EVENTS.apikeel.topBarToContent.toggleNotificationPanel]: {
    request: void;
    response: void;
  };
  [IPC_EVENTS.apikeel.topBarToContent.hideNotificationPanel]: {
    request: void;
    response: void;
  };

  // 内容窗口 -> 顶栏
  [IPC_EVENTS.apikeel.contentToTopBar.contentReady]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.initTabs]: {
    request: { tabs: any[]; activeTabId: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.headerTabContextAction]: {
    request: AppWorkbenchHeaderTabContextActionPayload;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.createProject]: {
    request: { name: string; path?: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.showAiDialog]: {
    request: { position?: AnchorRect };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.projectCreated]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.switchProject]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.projectChanged]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.projectDeleted]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.projectRenamed]: {
    request: { projectId: string; projectName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.languageChanged]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.userInfoChanged]: {
    request: Partial<PermissionUserInfo>;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.quickLoginCredentialChanged]: {
    request: QuickLoginCredential;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.showLanguageMenu]: {
    request: { position: AnchorRect; currentLanguage: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.hideLanguageMenu]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.navigateToHome]: {
    request: void;
    response: void;
  };
  [IPC_EVENTS.apikeel.contentToTopBar.navigateToLogin]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.contentToTopBar.openSettingsTab]: {
    request: void;
    response: void;
  };
  [IPC_EVENTS.apikeel.contentToTopBar.openMcpService]: {
    request: { projectId: string };
    response: void;
  };
  [IPC_EVENTS.apikeel.contentToTopBar.activeTabUpdated]: {
    request: string;
    response: void;
  };
  [IPC_EVENTS.apikeel.contentToTopBar.appSettingsChanged]: {
    request: {
      appTitle: string;
      appLogo: string;
      appTheme: string;
      serverUrl?: string;
    } | undefined;
    response: void;
  };
  [IPC_EVENTS.apikeel.contentToTopBar.notificationUnreadChanged]: {
    request: NotificationUnreadPayload;
    response: void;
  };

  // 渲染进程 -> 主进程 (请求-响应)
  [IPC_EVENTS.apikeel.rendererToMain.topBarIsReady]: {
    request: void;
    response: boolean;
  };

  [IPC_EVENTS.apikeel.rendererToMain.contentIsReady]: {
    request: void;
    response: boolean;
  };

  [IPC_EVENTS.apikeel.rendererToMain.createProject]: {
    request: { name: string; path?: string };
    response: CommonResponse<{ projectId?: string }>;
  };

  [IPC_EVENTS.apikeel.rendererToMain.showAiDialog]: {
    request: { position?: AnchorRect };
    response: void;
  };
  [IPC_EVENTS.apikeel.rendererToMain.openMcpService]: {
    request: { projectId: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.changeProject]: {
    request: { projectId: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.deleteProject]: {
    request: { projectId: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.changeProjectName]: {
    request: { projectId: string; newName: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.changeRoute]: {
    request: { route: string };
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.goBack]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.goForward]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.refreshApp]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.refreshContentView]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.readFileAsBlob]: {
    request: { filePath: string };
    response: Blob | null;
  };
  [IPC_EVENTS.apikeel.rendererToMain.setWindowIcon]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.setOnlineUrl]: {
    request: string;
    response: void;
  };

  [IPC_EVENTS.apikeel.rendererToMain.getOnlineUrl]: {
    request: void;
    response: string;
  };

  [IPC_EVENTS.apikeel.rendererToMain.clearDesktopStore]: {
    request: void;
    response: boolean;
  };

  // ==================== WINDOW ====================

  [IPC_EVENTS.window.rendererToMain.minimize]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.window.rendererToMain.maximize]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.window.rendererToMain.unmaximize]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.window.rendererToMain.close]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.window.rendererToMain.getState]: {
    request: void;
    response: { isMaximized: boolean };
  };

  [IPC_EVENTS.window.rendererToMain.resize]: {
    request: { width: number; height: number };
    response: void;
  };

  [IPC_EVENTS.window.rendererToMain.openDevTools]: {
    request: void;
    response: void;
  };

  // ==================== WEBSOCKET ====================

  [IPC_EVENTS.websocket.rendererToMain.connect]: {
    request: {
      url: string;
      nodeId: string;
      protocols?: string | string[];
      headers?: Record<string, string>;
    };
    response: CommonResponse<{ connectionId?: string }>;
  };

  [IPC_EVENTS.websocket.rendererToMain.disconnect]: {
    request: { connectionId: string };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocket.rendererToMain.disconnectByNode]: {
    request: { nodeId: string };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocket.rendererToMain.send]: {
    request: { connectionId: string; data: any };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocket.rendererToMain.getState]: {
    request: { connectionId: string };
    response: {
      state: 'connecting' | 'open' | 'closing' | 'closed';
      url?: string;
      nodeId?: string;
    } | null;
  };

  [IPC_EVENTS.websocket.rendererToMain.getAllConnections]: {
    request: void;
    response: Array<{
      connectionId: string;
      url: string;
      nodeId: string;
      state: string;
    }>;
  };

  [IPC_EVENTS.websocket.rendererToMain.getConnectionIds]: {
    request: { nodeId: string };
    response: string[];
  };

  [IPC_EVENTS.websocket.rendererToMain.checkNodeConnection]: {
    request: { nodeId: string };
    response: { connected: boolean; connectionIds: string[] };
  };

  [IPC_EVENTS.websocket.rendererToMain.clearAllConnections]: {
    request: void;
    response: CommonResponse;
  };

  // WebSocket 事件通知
  [IPC_EVENTS.websocket.mainToRenderer.opened]: {
    request: { connectionId: string; nodeId: string; url: string };
    response: void;
  };

  [IPC_EVENTS.websocket.mainToRenderer.message]: {
    request: { connectionId: string; nodeId: string; data: any };
    response: void;
  };

  [IPC_EVENTS.websocket.mainToRenderer.closed]: {
    request: {
      connectionId: string;
      nodeId: string;
      code: number;
      reason: string;
    };
    response: void;
  };

  [IPC_EVENTS.websocket.mainToRenderer.error]: {
    request: { connectionId: string; nodeId: string; error: string };
    response: void;
  };

  // ==================== MOCK ====================

  [IPC_EVENTS.mock.rendererToMain.getByNodeId]: {
    request: { nodeId: string };
    response: any;
  };

  [IPC_EVENTS.mock.rendererToMain.startServer]: {
    request: {
      nodeId: string;
      port: number;
      config: any;
    };
    response: CommonResponse;
  };

  [IPC_EVENTS.mock.rendererToMain.stopServer]: {
    request: { nodeId: string };
    response: CommonResponse;
  };

  [IPC_EVENTS.mock.rendererToMain.replaceById]: {
    request: { nodeId: string; config: any };
    response: CommonResponse;
  };

  [IPC_EVENTS.mock.rendererToMain.getAllStates]: {
    request: void;
    response: Record<string, any>;
  };

  [IPC_EVENTS.mock.rendererToMain.syncProjectVariables]: {
    request: { variables: any };
    response: void;
  };

  [IPC_EVENTS.mock.rendererToMain.getLogsByNodeId]: {
    request: { nodeId: string };
    response: any[];
  };

  [IPC_EVENTS.mock.mainToRenderer.logsBatch]: {
    request: any[];
    response: void;
  };

  [IPC_EVENTS.mock.mainToRenderer.statusChanged]: {
    request: any;
    response: void;
  };

  // ==================== WEBSOCKET MOCK ====================

  [IPC_EVENTS.websocketMock.rendererToMain.getByNodeId]: {
    request: { nodeId: string };
    response: any;
  };

  [IPC_EVENTS.websocketMock.rendererToMain.startServer]: {
    request: {
      nodeId: string;
      port: number;
      config: any;
    };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocketMock.rendererToMain.stopServer]: {
    request: { nodeId: string };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocketMock.rendererToMain.replaceById]: {
    request: { nodeId: string; config: any };
    response: CommonResponse;
  };

  [IPC_EVENTS.websocketMock.rendererToMain.getAllStates]: {
    request: void;
    response: Record<string, any>;
  };

  [IPC_EVENTS.websocketMock.rendererToMain.getLogsByNodeId]: {
    request: { nodeId: string };
    response: any[];
  };

  [IPC_EVENTS.websocketMock.mainToRenderer.logsBatch]: {
    request: any[];
    response: void;
  };

  [IPC_EVENTS.websocketMock.mainToRenderer.statusChanged]: {
    request: any;
    response: void;
  };

  // ==================== EXPORT ====================

  [IPC_EVENTS.export.rendererToMain.selectPath]: {
    request: void;
    response: CommonResponse<{ filePath?: string }>;
  };

  [IPC_EVENTS.export.rendererToMain.getStatus]: {
    request: void;
    response: { status: 'idle' | 'exporting' | 'completed' | 'error' };
  };

  [IPC_EVENTS.export.mainToRenderer.readyToReceive]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.export.mainToRenderer.finish]: {
    request: { success: boolean };
    response: void;
  };

  [IPC_EVENTS.export.mainToRenderer.error]: {
    request: { error: string };
    response: void;
  };

  [IPC_EVENTS.export.mainToRenderer.resetComplete]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.export.rendererNotifyMain.start]: {
    request: { totalItems: number };
    response: void;
  };

  [IPC_EVENTS.export.rendererNotifyMain.rendererData]: {
    request: { data: any };
    response: void;
  };

  [IPC_EVENTS.export.rendererNotifyMain.rendererDataFinish]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.export.rendererNotifyMain.reset]: {
    request: void;
    response: void;
  };

  // ==================== IMPORT ====================

  [IPC_EVENTS.import.rendererToMain.selectFile]: {
    request: void;
    response: CommonResponse<{ filePath?: string }>;
  };

  [IPC_EVENTS.import.mainToRenderer.fileAnalyzed]: {
    request: { totalItems: number; metadata: any };
    response: void;
  };

  [IPC_EVENTS.import.mainToRenderer.progress]: {
    request: { current: number; total: number; percentage: number };
    response: void;
  };

  [IPC_EVENTS.import.mainToRenderer.dataItem]: {
    request: { item: any };
    response: void;
  };

  [IPC_EVENTS.import.mainToRenderer.zipReadComplete]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.import.mainToRenderer.error]: {
    request: { error: string };
    response: void;
  };

  [IPC_EVENTS.import.rendererNotifyMain.analyzeFile]: {
    request: { filePath: string };
    response: void;
  };

  [IPC_EVENTS.import.rendererNotifyMain.start]: {
    request: void;
    response: void;
  };

  [IPC_EVENTS.import.rendererNotifyMain.reset]: {
    request: void;
    response: void;
  };
  // ==================== CONTENT VIEW LIFECYCLE ====================
  [IPC_EVENTS.contentViewLifecycle.rendererToMain.retry]: {
    request: void;
    response: void;
  };
  [IPC_EVENTS.contentViewLifecycle.rendererToMain.fallback]: {
    request: void;
    response: void;
  };
  [IPC_EVENTS.contentViewLifecycle.rendererToMain.getLoadState]: {
    request: void;
    response: {
      state: string;
      failureInfo: unknown;
      currentUrl: string;
    };
  };
  // ==================== TEMP FILE ====================
  [IPC_EVENTS.tempFile.rendererToMain.create]: {
    request: string;
    response: {
      code: number;
      msg: string;
      data: {
        path: string;
        size: number;
      } | null;
    };
  };
  [IPC_EVENTS.tempFile.rendererToMain.delete]: {
    request: string;
    response: {
      code: number;
      msg: string;
      data: null;
    };
  };
  [IPC_EVENTS.tempFile.rendererToMain.read]: {
    request: string;
    response: {
      code: number;
      msg: string;
      data: {
        content: string;
      } | null;
    };
  };

  // ==================== UTIL ====================

  [IPC_EVENTS.util.rendererToMain.execCode]: {
    request: { code: string; context?: Record<string, any> };
    response: { result: any; error?: string };
  };
}

/**
 * 获取指定事件的请求类型
 */
export type IPCRequest<T extends keyof IPCEventMap> = IPCEventMap[T]['request'];

/**
 * 获取指定事件的响应类型
 */
export type IPCResponse<T extends keyof IPCEventMap> = IPCEventMap[T]['response'];

import type { HttpNodeConfig } from '@src/types/httpNode/httpNode';
import { logger } from '@/helper/logger'
import { generateDefaultHttpNodeConfig } from '@/helper';
import { cacheKey } from '../cacheKey';
class HttpNodeConfigCache {
  constructor() {
    try {
      if (!localStorage.getItem(cacheKey.httpNodeCache.config)) {
        localStorage.setItem(cacheKey.httpNodeCache.config, '{}');
      }
    } catch (error) {
      logger.error('初始化HTTP节点配置缓存失败', { error });
    }
  }
  // 获取HTTP节点配置
  getHttpNodeConfig(projectId: string): HttpNodeConfig | null {
    try {
      const localData: Record<string, HttpNodeConfig> = JSON.parse(localStorage.getItem(cacheKey.httpNodeCache.config) || '{}');
      if (!localData[projectId]) {
        return null;
      }
      return { ...generateDefaultHttpNodeConfig(), ...localData[projectId] };
    } catch (error) {
      logger.error('获取HTTP节点配置失败', { error });
      try { localStorage.setItem(cacheKey.httpNodeCache.config, '{}'); } catch { }
      return null;
    }
  }
  // 设置HTTP节点配置(覆盖/合并)
  setHttpNodeConfig(projectId: string, config: Partial<HttpNodeConfig>) {
    try {
      const localData = JSON.parse(localStorage.getItem(cacheKey.httpNodeCache.config) || '{}');
      const merged = { ...generateDefaultHttpNodeConfig(), ...(localData[projectId] || {}), ...config };
      localData[projectId] = merged;
      localStorage.setItem(cacheKey.httpNodeCache.config, JSON.stringify(localData));
    } catch (error) {
      logger.error('设置HTTP节点配置失败', { error });
      try {
        const data: Record<string, HttpNodeConfig> = {};
        data[projectId] = { ...generateDefaultHttpNodeConfig(), ...config } as HttpNodeConfig;
        localStorage.setItem(cacheKey.httpNodeCache.config, JSON.stringify(data));
      } catch { }
    }
  }
}
export const httpNodeConfigCache = new HttpNodeConfigCache();
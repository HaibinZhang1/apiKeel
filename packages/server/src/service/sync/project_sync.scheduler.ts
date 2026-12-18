import { Inject, Logger, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { ILogger } from '@midwayjs/logger';
import { Cron } from 'croner';
import { ProjectSyncService, validateCronExpression } from './project_sync.service.js';

const MAX_STAGGER_MS = 15000;

const parseMaxConcurrency = (): number => {
  const raw = Number(process.env.OPENAPI_SYNC_MAX_CONCURRENCY || 3);
  if (!Number.isFinite(raw) || raw < 1) return 3;
  return Math.min(Math.floor(raw), 5);
};

// 根据 projectId 生成确定性错峰延迟（0 ~ 15s），避免多项目同 Cron 整点踩踏
const computeStaggerDelayMs = (projectId: string): number => {
  let hash = 0;
  for (let i = 0; i < projectId.length; i++) {
    hash = (hash * 31 + projectId.charCodeAt(i)) >>> 0;
  }
  return hash % MAX_STAGGER_MS;
};

@Provide()
@Scope(ScopeEnum.Singleton)
export class ProjectSyncScheduler {
  @Inject()
    projectSyncService: ProjectSyncService;

  @Logger()
    logger: ILogger;

  private jobs = new Map<string, Cron>();
  private staggerTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private pendingQueue: string[] = [];
  private queuedSet = new Set<string>();
  private activeCount = 0;
  private readonly maxConcurrency = parseMaxConcurrency();
  private stopped = false;

  // 应用启动时加载全部启用定时同步的项目
  async bootstrap() {
    this.stopped = false;
    const enabledConfigs = await this.projectSyncService.listEnabledConfigs();
    for (const cfg of enabledConfigs) {
      this.registerJob(cfg.projectId, cfg.cronExpression, cfg.timezone || 'Asia/Shanghai');
    }
    this.logger.info(
      `[OpenApiSyncScheduler] 已加载 ${this.jobs.size} 个定时同步任务（全局最大并发=${this.maxConcurrency}）`
    );
  }

  // 配置变更时热更新单个项目定时任务
  async reloadProject(projectId: string) {
    this.removeProject(projectId);
    if (this.stopped) return;
    const cfg = await this.projectSyncService.findConfigByProjectId(projectId);
    if (!cfg || !cfg.enabled || !cfg.sourceUrl?.trim()) {
      return;
    }
    this.registerJob(projectId, cfg.cronExpression, cfg.timezone || 'Asia/Shanghai');
  }

  // 移除单个项目定时任务与待执行错峰定时器
  removeProject(projectId: string) {
    const existingJob = this.jobs.get(projectId);
    if (existingJob) {
      existingJob.stop();
      this.jobs.delete(projectId);
    }
    const timer = this.staggerTimers.get(projectId);
    if (timer) {
      clearTimeout(timer);
      this.staggerTimers.delete(projectId);
    }
    if (this.queuedSet.has(projectId)) {
      this.queuedSet.delete(projectId);
      this.pendingQueue = this.pendingQueue.filter(id => id !== projectId);
    }
  }

  // 应用关闭时停止全部任务
  stopAll() {
    this.stopped = true;
    for (const job of this.jobs.values()) {
      job.stop();
    }
    this.jobs.clear();
    for (const timer of this.staggerTimers.values()) {
      clearTimeout(timer);
    }
    this.staggerTimers.clear();
    this.pendingQueue = [];
    this.queuedSet.clear();
    this.logger.info('[OpenApiSyncScheduler] 已停止所有定时同步任务');
  }

  private registerJob(projectId: string, cronExpression: string, timezone: string) {
    const check = validateCronExpression(cronExpression, timezone);
    if (!check.valid) {
      this.logger.warn(`[OpenApiSyncScheduler] 项目 ${projectId} Cron 无效，跳过注册: ${check.error}`);
      return;
    }
    const job = new Cron(
      cronExpression.trim(),
      { timezone: timezone || 'Asia/Shanghai' },
      () => {
        if (this.stopped) return;
        const delayMs = computeStaggerDelayMs(projectId);
        const prevTimer = this.staggerTimers.get(projectId);
        if (prevTimer) clearTimeout(prevTimer);
        const timer = setTimeout(() => {
          this.staggerTimers.delete(projectId);
          this.enqueueScheduledSync(projectId);
        }, delayMs);
        this.staggerTimers.set(projectId, timer);
      }
    );
    this.jobs.set(projectId, job);
  }

  private enqueueScheduledSync(projectId: string) {
    if (this.stopped || this.queuedSet.has(projectId)) {
      return;
    }
    this.queuedSet.add(projectId);
    this.pendingQueue.push(projectId);
    this.drainQueue();
  }

  private drainQueue() {
    while (!this.stopped && this.activeCount < this.maxConcurrency && this.pendingQueue.length > 0) {
      const projectId = this.pendingQueue.shift()!;
      this.queuedSet.delete(projectId);
      this.activeCount += 1;
      void this.projectSyncService
        .executeSyncForProject(projectId, {
          triggerType: 'cron',
          operator: 'system',
          force: false,
        })
        .catch(err => {
          this.logger.error(`[OpenApiSyncScheduler] 定时同步异常 (${projectId}): ${(err as Error).message}`);
        })
        .finally(() => {
          this.activeCount -= 1;
          this.drainQueue();
        });
    }
  }
}

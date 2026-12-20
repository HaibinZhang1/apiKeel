import { Logger, Provide, Scope, ScopeEnum } from '@midwayjs/core';
import { ILogger } from '@midwayjs/logger';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { Announcement } from '../../entity/announcement/announcement.js';

const SCAN_INTERVAL_MS = 10_000;

@Provide()
@Scope(ScopeEnum.Singleton)
export class AnnouncementScheduler {
  @InjectEntityModel(Announcement)
  announcementModel: ReturnModelType<typeof Announcement>;

  @Logger()
  logger: ILogger;

  private timer: ReturnType<typeof setInterval> | null = null;
  private scanning = false;
  private stopped = false;

  async bootstrap() {
    this.stopped = false;
    await this.scanAndPublishDue();
    this.timer = setInterval(() => {
      void this.scanAndPublishDue();
    }, SCAN_INTERVAL_MS);
    this.logger.info(
      `[AnnouncementScheduler] 定时公告调度器已启动（扫描周期=${SCAN_INTERVAL_MS}ms）`
    );
  }

  stop() {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.logger.info('[AnnouncementScheduler] 定时公告调度器已停止');
  }

  async scanAndPublishDue() {
    if (this.stopped || this.scanning) return;
    this.scanning = true;
    try {
      const now = new Date();
      const result = await this.announcementModel.updateMany(
        {
          isEnabled: true,
          status: 'scheduled',
          scheduledAt: { $lte: now },
        },
        {
          $set: {
            status: 'published',
            publishedAt: now,
            revokedAt: null,
          },
        }
      );
      if (result.modifiedCount && result.modifiedCount > 0) {
        this.logger.info(
          `[AnnouncementScheduler] 已自动发布 ${result.modifiedCount} 条到期定时公告`
        );
      }
    } catch (error) {
      this.logger.error(
        `[AnnouncementScheduler] 扫描定时公告失败: ${(error as Error).message}`
      );
    } finally {
      this.scanning = false;
    }
  }
}

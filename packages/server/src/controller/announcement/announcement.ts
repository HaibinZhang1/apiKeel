import {
  Body,
  Controller,
  Del,
  Get,
  Inject,
  Post,
  Put,
  Query,
  UseGuard,
} from '@midwayjs/core';
import { AdminGuard } from '../../guard/admin.guard.js';
import { AnnouncementService } from '../../service/announcement/announcement.service.js';
import {
  AdminAnnouncementListDTO,
  AnnouncementIdDTO,
  CreateAnnouncementDTO,
  PublishAnnouncementDTO,
  UpdateAnnouncementDTO,
  UserAnnouncementListDTO,
} from '../../types/dto/announcement/announcement.dto.js';

@Controller('/api')
export class AnnouncementController {
  @Inject()
  announcementService: AnnouncementService;

  // ==================== 管理员接口 ====================

  @Get('/admin/announcement/groups')
  @UseGuard(AdminGuard)
  async getAdminGroups() {
    return this.announcementService.getAllAdminGroups();
  }

  @Get('/admin/announcement/list')
  @UseGuard(AdminGuard)
  async getAdminAnnouncementList(@Query() params: AdminAnnouncementListDTO) {
    return this.announcementService.getAdminAnnouncementList(params);
  }

  @Get('/admin/announcement/detail')
  @UseGuard(AdminGuard)
  async getAdminAnnouncementDetail(@Query() params: AnnouncementIdDTO) {
    return this.announcementService.getAdminAnnouncementDetail(params._id);
  }

  @Post('/admin/announcement/create')
  @UseGuard(AdminGuard)
  async createAnnouncement(@Body() params: CreateAnnouncementDTO) {
    return this.announcementService.createAnnouncement(params);
  }

  @Put('/admin/announcement/update')
  @UseGuard(AdminGuard)
  async updateAnnouncement(@Body() params: UpdateAnnouncementDTO) {
    return this.announcementService.updateAnnouncement(params);
  }

  @Post('/admin/announcement/publish')
  @UseGuard(AdminGuard)
  async publishAnnouncement(@Body() params: PublishAnnouncementDTO) {
    return this.announcementService.publishAnnouncement(params);
  }

  @Post('/admin/announcement/revoke')
  @UseGuard(AdminGuard)
  async revokeAnnouncement(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.revokeAnnouncement(params._id);
  }

  @Del('/admin/announcement/delete')
  @UseGuard(AdminGuard)
  async deleteAnnouncement(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.deleteAnnouncement(params._id);
  }

  // ==================== 用户通知/公告接收接口 ====================

  @Get('/notification/summary')
  async getUserNotificationSummary() {
    return this.announcementService.getUserNotificationSummary();
  }

  @Get('/notification/announcements')
  async getUserAnnouncements(@Query() params: UserAnnouncementListDTO) {
    return this.announcementService.getUserAnnouncements(params);
  }

  @Get('/notification/announcement/detail')
  async getUserAnnouncementDetail(@Query() params: AnnouncementIdDTO) {
    return this.announcementService.getUserAnnouncementDetail(params._id);
  }

  @Post('/notification/announcement/read')
  async markAnnouncementRead(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.markAnnouncementRead(params._id);
  }

  @Post('/notification/announcement/read_all')
  async markAllAnnouncementsRead() {
    return this.announcementService.markAllAnnouncementsRead();
  }

  @Post('/notification/announcement/dismiss_banner')
  async dismissBanner(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.dismissBanner(params._id);
  }

  @Post('/notification/announcement/confirm_popup')
  async confirmForcePopup(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.confirmForcePopup(params._id);
  }
}

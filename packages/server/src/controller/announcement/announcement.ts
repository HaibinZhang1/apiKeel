import {
  Body,
  Controller,
  Del,
  Fields,
  Files,
  Get,
  Inject,
  Post,
  Put,
  Query,
  UseGuard,
} from '@midwayjs/core';
import type { UploadFileInfo } from '@midwayjs/upload';
import { AdminGuard } from '../../guard/admin.guard.js';
import { AnnouncementService } from '../../service/announcement/announcement.service.js';
import {
  AdminAnnouncementListDTO,
  AdminAnnouncementUsersDTO,
  AnnouncementIdDTO,
  AnnouncementSummaryQueryDTO,
  ConfirmAnnouncementDTO,
  CreateAnnouncementDTO,
  DownloadAdminAttachmentDTO,
  DownloadTeamAttachmentDTO,
  DownloadTicketStreamDTO,
  DownloadUserAttachmentDTO,
  ExportAnnouncementSummaryDTO,
  LockAnnouncementCollectionDTO,
  PublishAnnouncementDTO,
  RespondTableRowDTO,
  RevokeTableRowResponseDTO,
  TeamAnnouncementDetailDTO,
  TeamAnnouncementListDTO,
  TeamAnnouncementUsersDTO,
  UpdateAnnouncementDTO,
  UserAnnouncementListDTO,
} from '../../types/dto/announcement/announcement.dto.js';
import {
  InboxMessageIdDto,
  UserInboxListDto,
} from '../../types/dto/subscription/subscription.dto.js';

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

  @Get('/admin/announcement/users')
  @UseGuard(AdminGuard)
  async getAdminCandidateUsers(@Query() params: AdminAnnouncementUsersDTO) {
    return this.announcementService.getAdminCandidateUsers(params);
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

  @Post('/admin/announcement/attachment/upload')
  @UseGuard(AdminGuard)
  async uploadAdminAttachment(
    @Files() files?: UploadFileInfo<string>[],
    @Fields() fields?: Record<string, string>,
    @Query('fileName') queryFileName?: string
  ) {
    return this.announcementService.uploadAdminAttachment(files, fields, queryFileName);
  }

  @Get('/admin/announcement/attachment/download')
  @UseGuard(AdminGuard)
  async downloadAdminAttachment(@Query() params: DownloadAdminAttachmentDTO) {
    return this.announcementService.downloadAdminAttachment(params.fileId, params.mode);
  }

  @Post('/admin/announcement/lock')
  @UseGuard(AdminGuard)
  async setAdminAnnouncementLock(@Body() params: LockAnnouncementCollectionDTO) {
    return this.announcementService.setAdminAnnouncementLock(params._id, params.locked);
  }

  @Get('/admin/announcement/summary')
  @UseGuard(AdminGuard)
  async getAdminAnnouncementSummary(@Query() params: AnnouncementSummaryQueryDTO) {
    return this.announcementService.getAdminAnnouncementSummary(params._id);
  }

  @Get('/admin/announcement/summary/export')
  @UseGuard(AdminGuard)
  async exportAdminAnnouncementSummary(@Query() params: ExportAnnouncementSummaryDTO) {
    return this.announcementService.exportAdminAnnouncementSummary(params._id, params.mode);
  }

  // ==================== 团队管理员公告接口（按所管团队严格隔离） ====================

  @Get('/group/announcement/users')
  async getTeamCandidateUsers(@Query() params: TeamAnnouncementUsersDTO) {
    return this.announcementService.getTeamCandidateUsers(params);
  }

  @Get('/group/announcement/list')
  async getTeamAnnouncementList(@Query() params: TeamAnnouncementListDTO) {
    return this.announcementService.getTeamAnnouncementList(params);
  }

  @Get('/group/announcement/detail')
  async getTeamAnnouncementDetail(@Query() params: TeamAnnouncementDetailDTO) {
    return this.announcementService.getTeamAnnouncementDetail(params._id, params.groupId);
  }

  @Post('/group/announcement/create')
  async createTeamAnnouncement(@Body() params: CreateAnnouncementDTO) {
    return this.announcementService.createTeamAnnouncement(params);
  }

  @Put('/group/announcement/update')
  async updateTeamAnnouncement(@Body() params: UpdateAnnouncementDTO) {
    return this.announcementService.updateTeamAnnouncement(params);
  }

  @Post('/group/announcement/publish')
  async publishTeamAnnouncement(@Body() params: PublishAnnouncementDTO) {
    return this.announcementService.publishTeamAnnouncement(params);
  }

  @Post('/group/announcement/revoke')
  async revokeTeamAnnouncement(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.revokeTeamAnnouncement(params._id);
  }

  @Del('/group/announcement/delete')
  async deleteTeamAnnouncement(@Body() params: AnnouncementIdDTO) {
    return this.announcementService.deleteTeamAnnouncement(params._id);
  }

  @Post('/group/announcement/attachment/upload')
  async uploadTeamAttachment(
    @Files() files?: UploadFileInfo<string>[],
    @Fields() fields?: Record<string, string>,
    @Query('groupId') queryGroupId?: string,
    @Query('fileName') queryFileName?: string
  ) {
    return this.announcementService.uploadTeamAttachment(
      files,
      fields,
      queryGroupId,
      queryFileName
    );
  }

  @Get('/group/announcement/attachment/download')
  async downloadTeamAttachment(@Query() params: DownloadTeamAttachmentDTO) {
    return this.announcementService.downloadTeamAttachment(
      params.fileId,
      params.announcementId,
      params.groupId,
      params.mode
    );
  }

  @Post('/group/announcement/lock')
  async setTeamAnnouncementLock(@Body() params: LockAnnouncementCollectionDTO) {
    return this.announcementService.setTeamAnnouncementLock(params._id, params.locked);
  }

  @Get('/group/announcement/summary')
  async getTeamAnnouncementSummary(@Query() params: AnnouncementSummaryQueryDTO) {
    return this.announcementService.getTeamAnnouncementSummary(params._id, params.groupId);
  }

  @Get('/group/announcement/summary/export')
  async exportTeamAnnouncementSummary(@Query() params: ExportAnnouncementSummaryDTO) {
    return this.announcementService.exportTeamAnnouncementSummary(
      params._id,
      params.groupId,
      params.mode
    );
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

  @Get('/notification/announcement/responses')
  async getUserAnnouncementResponses(@Query() params: AnnouncementIdDTO) {
    return this.announcementService.getUserAnnouncementResponses(params._id);
  }

  @Post('/notification/announcement/confirm')
  async confirmAnnouncement(@Body() params: ConfirmAnnouncementDTO) {
    return this.announcementService.confirmAnnouncement(params);
  }

  @Post('/notification/announcement/table_row/respond')
  async respondTableRow(@Body() params: RespondTableRowDTO) {
    return this.announcementService.respondTableRow(params);
  }

  @Del('/notification/announcement/table_row/respond')
  async revokeTableRowResponse(@Body() params: RevokeTableRowResponseDTO) {
    return this.announcementService.revokeTableRowResponse(params);
  }

  @Get('/notification/inbox')
  async getUserInboxList(@Query() params: UserInboxListDto) {
    return this.announcementService.getUserInboxList(params);
  }

  @Post('/notification/inbox/read')
  async markInboxRead(@Body() params: InboxMessageIdDto) {
    return this.announcementService.markInboxRead(params._id);
  }

  @Post('/notification/inbox/read_all')
  async markAllInboxRead() {
    return this.announcementService.markAllInboxRead();
  }

  @Get('/notification/announcement/attachment/download')
  async downloadUserAttachment(@Query() params: DownloadUserAttachmentDTO) {
    return this.announcementService.downloadUserAttachment(
      params.announcementId,
      params.fileId,
      params.mode
    );
  }

  // 通过单次短期凭证原生流式下载大文件（已在鉴权接口校验权限并签发 60s 凭证）
  @Get('/announcement/attachment/stream')
  async downloadAttachmentByTicket(@Query() params: DownloadTicketStreamDTO) {
    await this.announcementService.downloadAttachmentByTicket(params.ticket);
  }

  // 通过单次短期凭证原生下载公告汇总 Excel
  @Get('/announcement/export/stream')
  async downloadExportByTicket(@Query() params: DownloadTicketStreamDTO) {
    await this.announcementService.downloadExportByTicket(params.ticket);
  }
}

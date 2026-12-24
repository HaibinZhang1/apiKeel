import { Body, Controller, Del, Get, Inject, Post, Put, Query } from '@midwayjs/core';
import { ApiSubscriptionService } from '../../service/subscription/api_subscription.service.js';
import {
  GetMySubscriptionsDto,
  GetProjectSubscriptionStatusDto,
  RemoveSubscriptionDto,
  ToggleSubscriptionDto,
  UpdateSubscriptionPreferenceDto,
} from '../../types/dto/subscription/subscription.dto.js';

@Controller('/api')
export class ApiSubscriptionController {
  @Inject()
    apiSubscriptionService: ApiSubscriptionService;

  @Get('/project/subscription/status')
  async getProjectSubscriptionStatus(@Query() params: GetProjectSubscriptionStatusDto) {
    return this.apiSubscriptionService.getProjectSubscriptionStatus(params);
  }

  @Post('/project/subscription/toggle')
  async toggleSubscription(@Body() params: ToggleSubscriptionDto) {
    return this.apiSubscriptionService.toggleSubscription(params);
  }

  @Put('/project/subscription/preference')
  async updateSubscriptionPreference(@Body() params: UpdateSubscriptionPreferenceDto) {
    return this.apiSubscriptionService.updateSubscriptionPreference(params);
  }

  @Get('/subscription/my')
  async getMySubscriptions(@Query() params: GetMySubscriptionsDto) {
    return this.apiSubscriptionService.getMySubscriptions(params);
  }

  @Del('/subscription/remove')
  async removeSubscription(@Body() params: RemoveSubscriptionDto) {
    return this.apiSubscriptionService.removeSubscription(params);
  }
}

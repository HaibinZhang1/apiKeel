import { Config, Provide } from '@midwayjs/core';
import { InjectEntityModel } from '@midwayjs/typegoose';
import { ReturnModelType } from '@typegoose/typegoose';
import { SystemConfig } from '../../entity/security/system_config.js';
import { GlobalConfig } from '../../types/types.js';
import { throwError } from '../../utils/utils.js';

@Provide()
export class SystemConfigService {
  @InjectEntityModel(SystemConfig) systemConfigModel: ReturnModelType<typeof SystemConfig>;
  @Config('permission') permissionConfig: GlobalConfig['permission'];
  @Config('security') securityConfig: GlobalConfig['security'];
  // 获取系统配置（单例，不存在则自动创建默认值）
  async getSystemConfig() {
    const isOfficial = !this.permissionConfig.isFree;
    const allowGuestByEnv = Boolean(this.securityConfig?.allowGuestLogin);
    if (!isOfficial) {
      return {
        enableGuest: false,
        enableRegister: false,
        enableForgotPassword: false,
        enableExternalLinks: false,
        isOfficial: false,
      };
    }
    let config = await this.systemConfigModel.findOne({}, { enableGuest: 1, enableRegister: 1, enableForgotPassword: 1 }).lean();
    if (!config) {
      config = await this.systemConfigModel.create({
        enableGuest: allowGuestByEnv,
        enableRegister: true,
        enableForgotPassword: true,
      });
    }
    return {
      enableGuest: allowGuestByEnv && Boolean(config.enableGuest),
      enableRegister: Boolean(config.enableRegister),
      enableForgotPassword: Boolean(config.enableForgotPassword ?? false),
      enableExternalLinks: true,
      isOfficial: true,
    };
  }
  // 更新系统配置（仅 DEPLOYMENT_TYPE=official 时允许）
  async updateSystemConfig(params: { enableGuest?: boolean; enableRegister?: boolean; enableForgotPassword?: boolean }) {
    if (this.permissionConfig.isFree) {
      throwError(4003, '当前部署模式不支持此操作');
    }
    const existing = await this.systemConfigModel.findOne({});
    if (existing) {
      await this.systemConfigModel.findByIdAndUpdate(existing._id, { $set: params });
    } else {
      await this.systemConfigModel.create({ enableGuest: false, enableRegister: false, enableForgotPassword: false, ...params });
    }
    return this.getSystemConfig();
  }
}

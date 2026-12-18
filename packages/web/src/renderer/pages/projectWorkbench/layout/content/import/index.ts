// 导出所有解析器类和相关类型
export * from './baseTranslator'
export * from './translatorFactory'
export * from './apikeelTranslator'
export * from './openApiTranslator'
export * from './postmanTranslator'
export * from './aiTranslator'

// 自动注册所有解析器
import { translatorFactory } from './translatorFactory'
import { ApiKeelTranslator } from './apikeelTranslator'
import { OpenApiTranslator } from './openApiTranslator'
import { PostmanTranslator } from './postmanTranslator'

// 注册标准解析器（AI 解析器不注册，作为兜底方案）
translatorFactory.register('apikeel', ApiKeelTranslator)
translatorFactory.register('openapi', OpenApiTranslator)
translatorFactory.register('swagger', OpenApiTranslator)
translatorFactory.register('postman', PostmanTranslator)

<template>
  <div v-loading="loading" class="openapi-sync-page">
    <!-- 顶部状态与快捷操作 -->
    <div class="sync-header">
      <div class="sync-title-wrap">
        <div class="sync-title-row">
          <h3 class="sync-title">{{ t('OpenAPI 同步与报文封装') }}</h3>
          <el-tag :type="statusTagType" size="small">{{ statusLabel }}</el-tag>
          <el-tag v-if="form.enabled" type="success" effect="plain" size="small">
            {{ t('定时已开启') }} · {{ form.cronExpression }}
          </el-tag>
          <el-tag v-else type="info" effect="plain" size="small">
            {{ t('定时未开启') }}
          </el-tag>
        </div>
        <div class="sync-meta-row">
          <span>{{ t('上次同步') }}：{{ formatTime(syncMeta.lastSyncAt) }}</span>
          <span v-if="syncMeta.nextRunAt">{{ t('下次定时') }}：{{ formatTime(syncMeta.nextRunAt) }}</span>
          <span v-if="syncMeta.consecutiveFailures > 0" class="failure-count">
            {{ t('连续失败 {n} 次', { n: syncMeta.consecutiveFailures }) }}
          </span>
        </div>
      </div>
      <div class="sync-actions">
        <el-button
          v-if="permissions.canTriggerSync"
          :loading="testing"
          @click="handleTestConnection"
        >
          {{ t('测试连接') }}
        </el-button>
        <el-button
          v-if="permissions.canTriggerSync"
          type="success"
          :loading="syncing"
          @click="handleRunSync(false)"
        >
          {{ t('立即同步') }}
        </el-button>
        <el-button
          v-if="permissions.canTriggerSync"
          plain
          :loading="syncing"
          @click="handleRunSync(true)"
        >
          {{ t('强制全量同步') }}
        </el-button>
        <el-button
          v-if="permissions.canEditConfig"
          type="primary"
          :loading="saving"
          @click="handleSaveConfig"
        >
          {{ t('保存配置') }}
        </el-button>
      </div>
    </div>

    <el-alert
      v-if="syncMeta.lastSyncStatus === 'failed' && syncMeta.lastErrorMessage"
      type="error"
      show-icon
      :closable="false"
      class="mb-3"
      :title="t('最近一次同步失败')"
      :description="syncMeta.lastErrorMessage"
    />

    <el-alert
      v-if="!permissions.canEditConfig"
      type="info"
      show-icon
      :closable="false"
      class="mb-3"
      :title="permissions.canTriggerSync
        ? t('当前为读写权限：可测试连接与触发同步，修改同步或封装配置需项目管理员权限（自定义 Header 已脱敏）')
        : t('当前为只读权限：仅可查看配置与同步历史（自定义 Header 已脱敏）')"
    />

    <el-tabs v-model="activeTab" class="sync-tabs" @tab-change="handleTabChange">
      <!-- Tab 1: 自动同步配置 -->
      <el-tab-pane :label="t('自动同步配置')" name="sync">
        <el-alert
          v-if="testResult"
          :type="testResult.ok ? 'success' : 'error'"
          show-icon
          class="mb-3"
          :title="testResult.ok
            ? t('连接成功（OpenAPI {ver}，耗时 {ms}ms）', { ver: testResult.openApiVersion, ms: testResult.durationMs })
            : t('连接失败（耗时 {ms}ms）', { ms: testResult.durationMs })"
          :description="testResult.ok
            ? t('共发现 {total} 个接口，过滤 {filtered} 个，将同步 {active} 个，分组：{tags}，项目 BaseURL：{baseUrl}', {
              total: testResult.totalOperations,
              filtered: testResult.filteredOperations,
              active: testResult.activeOperations,
              tags: (testResult.tags || []).join('、') || '-',
              baseUrl: testResult.effectiveBaseUrl,
            })
            : testResult.errorMessage"
          @close="testResult = null"
        />

        <el-form
          label-width="150px"
          class="sync-form"
          :disabled="!permissions.canEditConfig"
        >
          <el-form-item :label="t('启用定时同步')">
            <el-switch v-model="form.enabled" />
            <span class="form-hint ml-3">
              {{ t('自动同步生成的接口文档为只读；调试参数与响应示例独立保存，不会被同步覆盖') }}
            </span>
          </el-form-item>

          <el-form-item :label="t('OpenAPI 文档地址')" required>
            <el-input
              v-model="form.sourceUrl"
              :placeholder="t('例如 http://10.10.20.15:8081/v3/api-docs')"
              clearable
            />
          </el-form-item>

          <el-form-item :label="t('BaseURL 覆盖')">
            <el-input
              v-model="form.baseUrlOverride"
              :placeholder="t('留空则自动取文档地址的协议+主机+端口，并同步改写默认测试环境')"
              clearable
            />
          </el-form-item>

          <el-form-item :label="t('Cron 定时规则')">
            <div class="cron-row">
              <el-input
                v-model="form.cronExpression"
                class="cron-input"
                placeholder="*/30 * * * *"
              />
              <div class="cron-presets">
                <el-button size="small" @click="form.cronExpression = '*/10 * * * *'">{{ t('每 10 分钟') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '*/30 * * * *'">{{ t('每 30 分钟') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '0 * * * *'">{{ t('每小时') }}</el-button>
                <el-button size="small" @click="form.cronExpression = '0 2 * * *'">{{ t('每天 02:00') }}</el-button>
              </div>
            </div>
            <div class="form-hint">
              {{ t('仅支持标准 5 位 Cron（分 时 日 月 周），最小触发间隔 ≥ 5 分钟，时区默认 Asia/Shanghai') }}
            </div>
          </el-form-item>

          <el-form-item :label="t('排除路径前缀')">
            <div class="prefix-wrap">
              <div class="prefix-tags">
                <el-tag
                  v-for="(prefix, idx) in form.excludePathPrefixes"
                  :key="prefix"
                  :closable="permissions.canEditConfig"
                  class="mr-2 mb-1"
                  @close="removePrefix(idx)"
                >
                  {{ prefix }}
                </el-tag>
                <el-input
                  v-if="permissions.canEditConfig"
                  v-model="newPrefixInput"
                  size="small"
                  class="prefix-input"
                  :placeholder="t('输入前缀后回车，如 /acmp')"
                  @keyup.enter="addPrefix"
                />
                <el-button
                  v-if="permissions.canEditConfig"
                  size="small"
                  @click="addPrefix"
                >
                  {{ t('添加') }}
                </el-button>
                <el-button
                  v-if="permissions.canEditConfig && !form.excludePathPrefixes.includes('/acmp')"
                  size="small"
                  link
                  type="primary"
                  @click="quickAddPrefix('/acmp')"
                >
                  + /acmp
                </el-button>
              </div>
              <div class="form-hint">
                {{ t('用于过滤双路径重复暴露的接口（如同时暴露 /api/... 与 /acmp/...）') }}
              </div>
            </div>
          </el-form-item>

          <el-form-item :label="t('默认分组目录')">
            <el-input v-model="form.defaultFolderName" class="short-input" />
            <span class="form-hint ml-3">{{ t('接口缺少 operation.tags 时归入该目录') }}</span>
          </el-form-item>

          <el-form-item :label="t('下线归档目录')">
            <el-input v-model="form.archiveFolderName" class="short-input" />
            <span class="form-hint ml-3">{{ t('代码已删除的托管接口不硬删，统一移入该目录') }}</span>
          </el-form-item>

          <el-form-item :label="t('请求超时 (ms)')">
            <el-input-number v-model="form.timeoutMs" :min="1000" :max="60000" :step="1000" />
          </el-form-item>

          <el-form-item :label="t('自定义请求头')">
            <div class="headers-table-wrap">
              <el-table :data="form.headers" border size="small" :empty-text="t('暂无自定义 Header（免鉴权服务可留空）')">
                <el-table-column :label="t('启用')" width="65" align="center">
                  <template #default="{ row }">
                    <el-checkbox v-model="row.enabled" />
                  </template>
                </el-table-column>
                <el-table-column label="Key" min-width="180">
                  <template #default="{ row }">
                    <el-input v-model="row.key" size="small" placeholder="Authorization" />
                  </template>
                </el-table-column>
                <el-table-column label="Value" min-width="260">
                  <template #default="{ row }">
                    <el-input
                      v-model="row.value"
                      size="small"
                      :type="headersMasked ? 'password' : 'text'"
                      :placeholder="headersMasked ? '******' : 'Bearer ...'"
                    />
                  </template>
                </el-table-column>
                <el-table-column v-if="permissions.canEditConfig" :label="t('操作')" width="75" align="center">
                  <template #default="{ $index }">
                    <el-button link type="danger" size="small" @click="removeHeader($index)">
                      {{ t('删除') }}
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>
              <el-button
                v-if="permissions.canEditConfig"
                size="small"
                class="mt-2"
                @click="addHeader"
              >
                + {{ t('新增 Header') }}
              </el-button>
            </div>
          </el-form-item>
        </el-form>
      </el-tab-pane>

      <!-- Tab 2: 公共报文封装 -->
      <el-tab-pane :label="t('公共报文封装')" name="envelope">
        <el-form
          label-width="150px"
          class="sync-form envelope-form"
          :disabled="!permissions.canEditConfig"
        >
          <el-form-item :label="t('启用报文封装')">
            <el-switch v-model="form.envelopeConfig.enabled" />
            <span class="form-hint ml-3">
              {{ t('调试发送时自动按项目模板封装业务体并附加联动请求头，不影响接口文档内容') }}
            </span>
          </el-form-item>

          <el-form-item v-if="permissions.canEditConfig" :label="t('常用规范预设')">
            <div class="preset-row">
              <el-tooltip
                v-for="preset in ENVELOPE_PRESETS"
                :key="preset.id"
                :content="t(preset.descKey)"
                placement="top"
              >
                <el-button size="small" plain @click="handleApplyPreset(preset.id)">
                  {{ t(preset.labelKey) }}
                </el-button>
              </el-tooltip>
            </div>
          </el-form-item>

          <el-form-item :label="t('外框结构模式')">
            <el-radio-group v-model="form.envelopeConfig.mode">
              <el-radio-button value="threeLayer">{{ t('经典多层（可改字段名 / 留空省略）') }}</el-radio-button>
              <el-radio-button value="customTemplate">{{ t('自由外壳模板（任意嵌套结构）') }}</el-radio-button>
            </el-radio-group>
          </el-form-item>

          <el-form-item :label="t('默认时区')">
            <el-select
              v-model="form.envelopeConfig.timezone"
              filterable
              allow-create
              default-first-option
              class="short-input"
              placeholder="Asia/Shanghai"
            >
              <el-option v-for="tz in TIMEZONE_OPTIONS" :key="tz" :label="tz" :value="tz" />
            </el-select>
            <span class="form-hint ml-3">
              {{ t('用于 __date / __datetime / __dateCompact / __formatDate 等日期时间占位符') }}
            </span>
          </el-form-item>

          <el-form-item :label="t('生效请求方法')">
            <el-checkbox-group v-model="form.envelopeConfig.onlyMethods">
              <el-checkbox value="POST">POST</el-checkbox>
              <el-checkbox value="PUT">PUT</el-checkbox>
              <el-checkbox value="PATCH">PATCH</el-checkbox>
              <el-checkbox value="DELETE">DELETE</el-checkbox>
            </el-checkbox-group>
          </el-form-item>

          <el-form-item :label="t('跳过已封装报文')">
            <el-switch v-model="form.envelopeConfig.autoDetectWrapped" />
            <span class="form-hint ml-3">
              {{ t('若编辑区顶层已包含外框与业务体字段，自动跳过二次封装') }}
            </span>
          </el-form-item>

          <!-- 内置占位符与函数速查（点击一键复制） -->
          <el-form-item :label="t('内置占位符与函数')">
            <div class="placeholder-hint-box">
              <div class="placeholder-group">
                <span class="group-label">{{ t('接口上下文') }}：</span>
                <button
                  v-for="item in BUILTIN_CONTEXT_TOKENS"
                  :key="item.token"
                  type="button"
                  class="token-chip"
                  :title="t(item.desc)"
                  @click="handleCopyPlaceholder(item.token)"
                >
                  <code>{{ item.token }}</code>
                  <span>{{ t(item.desc) }}</span>
                </button>
              </div>
              <div class="placeholder-group">
                <span class="group-label">{{ t('时间与日期') }}：</span>
                <button
                  v-for="item in BUILTIN_TIME_TOKENS"
                  :key="item.token"
                  type="button"
                  class="token-chip"
                  :title="t(item.desc)"
                  @click="handleCopyPlaceholder(item.token)"
                >
                  <code>{{ item.token }}</code>
                  <span>{{ t(item.desc) }}</span>
                </button>
              </div>
              <div class="placeholder-group">
                <span class="group-label">{{ t('随机与标识') }}：</span>
                <button
                  v-for="item in BUILTIN_RANDOM_TOKENS"
                  :key="item.token"
                  type="button"
                  class="token-chip"
                  :title="t(item.desc)"
                  @click="handleCopyPlaceholder(item.token)"
                >
                  <code>{{ item.token }}</code>
                  <span>{{ t(item.desc) }}</span>
                </button>
              </div>
              <div class="placeholder-tip">
                {{ t('点击任意标签即可复制；同时可直接引用项目/环境变量（如') }}
                <code v-pre>{{token}}</code>{{ t('）与下方自定义变量。') }}
              </div>
            </div>
          </el-form-item>

          <!-- 自定义变量表 -->
          <el-form-item :label="t('自定义变量')">
            <div class="sub-table-wrap">
              <div class="sub-table-hint">
                {{ t('按自上而下顺序在单次请求前求值一次并冻结快照，后续变量可引用前面定义的变量；HTTP 联动请求头、报文头与业务体共享同一份值，确保全链路一致。') }}
              </div>
              <el-table
                :data="form.envelopeConfig.customVariables"
                border
                size="small"
                :empty-text="t('暂未配置自定义变量，点击下方按钮添加')"
              >
                <el-table-column :label="t('启用')" width="56" align="center">
                  <template #default="{ row }">
                    <el-switch v-model="row.enabled" size="small" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('排序')" width="70" align="center">
                  <template #default="{ $index }">
                    <el-button
                      link
                      size="small"
                      :disabled="$index === 0"
                      @click="moveCustomVariable($index, -1)"
                    >↑</el-button>
                    <el-button
                      link
                      size="small"
                      :disabled="$index === form.envelopeConfig.customVariables.length - 1"
                      @click="moveCustomVariable($index, 1)"
                    >↓</el-button>
                  </template>
                </el-table-column>
                <el-table-column :label="t('变量名')" width="145">
                  <template #default="{ row }">
                    <el-input v-model="row.key" size="small" placeholder="traceId" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('生成模式')" width="115">
                  <template #default="{ row }">
                    <el-select v-model="row.mode" size="small">
                      <el-option value="template" :label="t('模板组合')" />
                      <el-option value="static" :label="t('固定值')" />
                      <el-option value="script" :label="t('脚本表达式')" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column :label="t('表达式 / 值')" min-width="220">
                  <template #default="{ row }">
                    <el-input
                      v-model="row.value"
                      size="small"
                      :placeholder="getCustomVarPlaceholder(row.mode)"
                    />
                  </template>
                </el-table-column>
                <el-table-column :label="t('输出类型')" width="102">
                  <template #default="{ row }">
                    <el-select v-model="row.valueType" size="small">
                      <el-option value="string" label="string" />
                      <el-option value="number" label="number" />
                      <el-option value="boolean" label="boolean" />
                      <el-option value="json" label="json" />
                      <el-option value="auto" label="auto" />
                    </el-select>
                  </template>
                </el-table-column>
                <el-table-column :label="t('环境覆盖')" width="76" align="center">
                  <template #default="{ row }">
                    <el-tooltip
                      :content="t('开启后若当前激活环境存在同名非空变量，则优先使用环境变量值')"
                      placement="top"
                    >
                      <el-checkbox v-model="row.allowEnvOverride" size="small" />
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column :label="t('说明')" width="130">
                  <template #default="{ row }">
                    <el-input v-model="row.description" size="small" :placeholder="t('可选备注')" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('操作')" width="62" align="center">
                  <template #default="{ $index }">
                    <el-button link type="danger" size="small" @click="removeCustomVariable($index)">
                      {{ t('删除') }}
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>
              <el-button
                v-if="permissions.canEditConfig"
                size="small"
                class="mt-2"
                @click="addCustomVariable"
              >
                + {{ t('添加自定义变量') }}
              </el-button>
            </div>
          </el-form-item>

          <!-- 联动 HTTP 请求头 -->
          <el-form-item :label="t('联动 HTTP 请求头')">
            <div class="sub-table-wrap">
              <div class="sub-table-hint">
                {{ t('发送命中封装规则的请求时自动附加这些 HTTP Headers，可直接引用上方自定义变量，例如') }}
                <code v-pre>x-trace-id: {{traceId}}</code>{{ t('。') }}
              </div>
              <el-table
                :data="form.envelopeConfig.httpHeaders"
                border
                size="small"
                :empty-text="t('暂未配置联动 HTTP 请求头')"
              >
                <el-table-column :label="t('启用')" width="56" align="center">
                  <template #default="{ row }">
                    <el-switch v-model="row.enabled" size="small" />
                  </template>
                </el-table-column>
                <el-table-column label="Header Key" width="200">
                  <template #default="{ row }">
                    <el-input v-model="row.key" size="small" placeholder="x-trace-id" />
                  </template>
                </el-table-column>
                <el-table-column label="Header Value" min-width="240">
                  <template #default="{ row }">
                    <el-input v-model="row.value" size="small" placeholder="{{traceId}}" />
                  </template>
                </el-table-column>
                <el-table-column :label="t('覆盖已有')" width="84" align="center">
                  <template #default="{ row }">
                    <el-tooltip
                      :content="t('默认不覆盖接口手写的同名请求头；勾选后将强制覆盖')"
                      placement="top"
                    >
                      <el-checkbox v-model="row.overrideExisting" size="small" />
                    </el-tooltip>
                  </template>
                </el-table-column>
                <el-table-column :label="t('操作')" width="68" align="center">
                  <template #default="{ $index }">
                    <el-button link type="danger" size="small" @click="removeEnvelopeHeader($index)">
                      {{ t('删除') }}
                    </el-button>
                  </template>
                </el-table-column>
              </el-table>
              <el-button
                v-if="permissions.canEditConfig"
                size="small"
                class="mt-2"
                @click="addEnvelopeHeader"
              >
                + {{ t('添加联动请求头') }}
              </el-button>
            </div>
          </el-form-item>

          <!-- 经典多层模式字段名与模板 -->
          <template v-if="form.envelopeConfig.mode !== 'customTemplate'">
            <el-form-item :label="t('外层字段名')">
              <div class="field-names-grid">
                <div class="field-name-item">
                  <span class="field-name-label">{{ t('公共头字段名') }}</span>
                  <el-input
                    v-model="form.envelopeConfig.commonHeaderField"
                    size="small"
                    :placeholder="t('留空则不输出该节点')"
                    clearable
                  />
                </div>
                <div class="field-name-item">
                  <span class="field-name-label">{{ t('业务头字段名') }}</span>
                  <el-input
                    v-model="form.envelopeConfig.bizHeaderField"
                    size="small"
                    :placeholder="t('留空则不输出该节点')"
                    clearable
                  />
                </div>
                <div class="field-name-item">
                  <span class="field-name-label">{{ t('业务体字段名') }} *</span>
                  <el-input
                    v-model="form.envelopeConfig.bodyField"
                    size="small"
                    placeholder="bizBody"
                  />
                </div>
              </div>
              <div class="form-hint mt-1">
                {{ t('适配不同内网规范：如 SYS_HEAD / APP_HEAD / BODY，或将业务头留空以仅输出 head + body 两层。') }}
              </div>
            </el-form-item>

            <el-form-item
              v-if="form.envelopeConfig.commonHeaderField.trim()"
              :label="form.envelopeConfig.commonHeaderField.trim()"
            >
              <div class="template-editor-wrap">
                <SJsonEditor
                  v-model="form.envelopeConfig.commonHeaderTemplate"
                  :read-only="!permissions.canEditConfig"
                  :config="{ fontSize: 13, language: 'json' }"
                />
              </div>
            </el-form-item>

            <el-form-item
              v-if="form.envelopeConfig.bizHeaderField.trim()"
              :label="form.envelopeConfig.bizHeaderField.trim()"
            >
              <div class="template-editor-wrap">
                <SJsonEditor
                  v-model="form.envelopeConfig.bizHeaderTemplate"
                  :read-only="!permissions.canEditConfig"
                  :config="{ fontSize: 13, language: 'json' }"
                />
              </div>
            </el-form-item>
          </template>

          <!-- 自由外壳模板模式 -->
          <template v-else>
            <el-form-item :label="t('自由外壳模板')">
              <div class="sub-table-wrap">
                <div class="sub-table-hint">
                  {{ t('编写完整 JSON5 外壳结构，并在业务体挂载位置写') }}
                  <code v-pre>"{{$bizBody}}"</code>
                  {{ t('（或') }}
                  <code v-pre>"{{__bizBody}}"</code>{{ t('），发送时将自动替换为接口业务体对象。') }}
                </div>
                <div class="template-editor-wrap template-editor-tall">
                  <SJsonEditor
                    v-model="form.envelopeConfig.customEnvelopeTemplate"
                    :read-only="!permissions.canEditConfig"
                    :config="{ fontSize: 13, language: 'json' }"
                  />
                </div>
              </div>
            </el-form-item>
          </template>
        </el-form>

        <div class="preview-section">
          <div class="preview-bar">
            <el-select
              v-model="previewSampleDocId"
              size="small"
              filterable
              clearable
              class="preview-doc-select"
              :placeholder="t('使用内置示例接口 (/acmp/base_common_holidayQry)')"
            >
              <el-option
                v-for="item in projectHttpDocs"
                :key="item._id"
                :label="`${item.method.toUpperCase()} ${item.path} · ${item.name}`"
                :value="item._id"
              />
            </el-select>
            <el-button
              size="small"
              type="primary"
              plain
              :loading="envelopePreviewLoading"
              @click="handlePreviewEnvelope"
            >
              {{ t('预览最终发送报文') }}
            </el-button>
            <span class="form-hint">{{ t('实时渲染自定义变量、联动请求头与完整报文体') }}</span>
          </div>
          <el-alert
            v-if="envelopePreviewError"
            type="error"
            show-icon
            :closable="false"
            class="mt-2"
            :title="envelopePreviewError"
          />
          <div v-if="envelopePreviewResult" class="preview-result-box">
            <div class="preview-meta-strip">
              <span><strong>{{ t('示例路径') }}：</strong><code>{{ envelopePreviewResult.samplePath }}</code></span>
              <span><strong>{{ t('解析场景码') }} (__sceneCode)：</strong><code>{{ envelopePreviewResult.resolvedSceneCode }}</code></span>
            </div>

            <div v-if="envelopePreviewResult.variableSnapshots.length > 0" class="preview-block">
              <div class="preview-block-title">{{ t('自定义变量求值明细') }} ({{ envelopePreviewResult.variableSnapshots.length }})</div>
              <el-table :data="envelopePreviewResult.variableSnapshots" border size="small">
                <el-table-column prop="key" :label="t('变量名')" width="160" />
                <el-table-column prop="source" :label="t('来源')" width="95" align="center">
                  <template #default="{ row }">
                    <el-tag size="small" :type="row.source === 'env' ? 'success' : 'info'">{{ row.source }}</el-tag>
                  </template>
                </el-table-column>
                <el-table-column prop="valueType" :label="t('类型')" width="85" align="center" />
                <el-table-column prop="value" :label="t('求值结果')" min-width="240" show-overflow-tooltip />
              </el-table>
            </div>

            <div v-if="envelopePreviewResult.headers.length > 0" class="preview-block">
              <div class="preview-block-title">{{ t('最终联动 HTTP 请求头') }} ({{ envelopePreviewResult.headers.length }})</div>
              <div class="preview-headers-list">
                <div v-for="h in envelopePreviewResult.headers" :key="h.key" class="preview-header-row">
                  <span class="preview-header-key">{{ h.key }}:</span>
                  <span class="preview-header-val">{{ h.value }}</span>
                  <el-tag v-if="h.overrideExisting" size="small" type="warning">{{ t('强制覆盖') }}</el-tag>
                </div>
              </div>
            </div>

            <div class="preview-block">
              <div class="preview-block-head">
                <span class="preview-block-title">{{ t('最终封装 JSON Body') }}</span>
                <el-button link type="primary" size="small" @click="handleCopyText(envelopePreviewResult.bodyText)">
                  {{ t('复制报文') }}
                </el-button>
              </div>
              <pre class="envelope-preview-code">{{ envelopePreviewResult.bodyText }}</pre>
            </div>
          </div>
        </div>
      </el-tab-pane>

      <!-- Tab 3: 同步历史与变更明细 -->
      <el-tab-pane :label="t('同步历史')" name="logs">
        <div class="logs-toolbar">
          <el-button size="small" :loading="logsLoading" @click="fetchLogs">
            {{ t('刷新记录') }}
          </el-button>
          <span class="form-hint ml-3">{{ t('日志保留最近 90 天，单次变更明细最多展示 500 条') }}</span>
        </div>

        <el-table
          v-loading="logsLoading"
          :data="logs"
          border
          size="small"
          row-key="_id"
          :empty-text="t('暂无同步记录')"
        >
          <el-table-column type="expand">
            <template #default="{ row }">
              <div class="log-expand">
                <el-alert
                  v-if="row.status === 'failed' && row.errorMessage"
                  type="error"
                  show-icon
                  :closable="false"
                  :title="row.errorMessage"
                  class="mb-2"
                />
                <el-alert
                  v-if="row.changesTruncated"
                  type="warning"
                  show-icon
                  :closable="false"
                  :title="t('本次变更数量超过 500 条，仅展示前 500 条明细')"
                  class="mb-2"
                />
                <el-table
                  v-if="row.changes && row.changes.length > 0"
                  :data="row.changes"
                  size="small"
                  border
                >
                  <el-table-column :label="t('动作')" width="90" align="center">
                    <template #default="{ row: ch }">
                      <el-tag :type="changeTagType(ch.action)" size="small">
                        {{ changeActionLabel(ch.action) }}
                      </el-tag>
                    </template>
                  </el-table-column>
                  <el-table-column label="Method" width="85" prop="method" />
                  <el-table-column label="Path" min-width="200" prop="path" show-overflow-tooltip />
                  <el-table-column :label="t('接口名称')" min-width="160">
                    <template #default="{ row: ch }">
                      <el-button link type="primary" size="small" @click="handleOpenDoc(ch)">
                        {{ ch.name || ch.summary }}
                      </el-button>
                    </template>
                  </el-table-column>
                  <el-table-column :label="t('说明')" min-width="200">
                    <template #default="{ row: ch }">
                      <div class="sync-detail-cell">
                        <el-tag v-if="ch.hasBreakingChange" type="danger" size="small" effect="dark" class="mr-1">
                          {{ t('破坏性') }}
                        </el-tag>
                        <span>{{ ch.detail || '-' }}</span>
                      </div>
                    </template>
                  </el-table-column>
                  <el-table-column :label="t('字段变动')" width="105" align="center">
                    <template #default="{ row: ch }">
                      <el-button
                        v-if="ch.changeLogId"
                        link
                        type="primary"
                        size="small"
                        @click="handleOpenChangeDetail(ch)"
                      >
                        {{ t('查看明细') }}
                      </el-button>
                      <span v-else class="text-muted">-</span>
                    </template>
                  </el-table-column>
                </el-table>
                <div v-else-if="row.status !== 'failed'" class="empty-changes">
                  {{ t('本次同步无接口增删改明细') }}
                </div>
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="t('时间')" width="170">
            <template #default="{ row }">{{ formatTime(row.createdAt) }}</template>
          </el-table-column>
          <el-table-column :label="t('触发方式')" width="95" align="center">
            <template #default="{ row }">
              <el-tag size="small" effect="plain" :type="row.triggerType === 'cron' ? 'info' : 'primary'">
                {{ row.triggerType === 'cron' ? t('定时') : t('手动') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('操作人')" width="110" prop="operator" show-overflow-tooltip />
          <el-table-column :label="t('状态')" width="105" align="center">
            <template #default="{ row }">
              <el-tag size="small" :type="logStatusTagType(row.status)">
                {{ logStatusLabel(row.status) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="t('变更统计')" min-width="260">
            <template #default="{ row }">
              <span v-if="row.status === 'failed'" class="error-summary">{{ row.errorMessage }}</span>
              <span v-else class="stat-summary">
                <span class="stat-add">+{{ row.addedCount }}</span>
                <span class="stat-upd">~{{ row.updatedCount }}</span>
                <span class="stat-res">↺{{ row.restoredCount }}</span>
                <span class="stat-arc">↘{{ row.archivedCount }}</span>
                <span class="stat-same">={{ row.unchangedCount }}</span>
                <span v-if="row.filteredOperations > 0" class="stat-flt">
                  ({{ t('过滤 {n}', { n: row.filteredOperations }) }})
                </span>
              </span>
            </template>
          </el-table-column>
          <el-table-column :label="t('耗时')" width="90" align="right">
            <template #default="{ row }">{{ row.durationMs }} ms</template>
          </el-table-column>
        </el-table>

        <div v-if="logsTotal > logsPageSize" class="logs-pagination">
          <el-pagination
            v-model:current-page="logsPageNum"
            :page-size="logsPageSize"
            :total="logsTotal"
            layout="total, prev, pager, next"
            small
            @current-change="fetchLogs"
          />
        </div>
      </el-tab-pane>
      <!-- Tab 3: 同步历史与变更明细 -->
    </el-tabs>

    <el-dialog
      v-model="changeDetailDialogVisible"
      :title="changeDetailTitle"
      width="780px"
      append-to-body
      destroy-on-close
    >
      <div v-loading="changeDetailLoading" class="change-detail-dialog-body">
        <template v-if="currentChangeDetail">
          <div class="detail-meta-bar">
            <el-tag v-if="currentChangeDetail.hasBreakingChange" type="danger" size="small" effect="dark">
              {{ t('破坏性变更') }}
            </el-tag>
            <span class="detail-summary">{{ currentChangeDetail.summary }}</span>
          </div>
          <FieldChangeTable
            :changes="currentChangeDetail.fieldChanges || []"
            :truncated="currentChangeDetail.fieldChangesTruncated"
          />
        </template>
      </div>
    </el-dialog>
  </div>
</template>

<script lang="ts" setup>
import { computed, defineAsyncComponent, onMounted, reactive, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { ElMessage } from 'element-plus';
import { ClConfirm } from '@/components/ui/cleanDesign/clConfirm/ClConfirm2';
import { request } from '@/api/api';
import { copyTextToClipboard, forEachForest } from '@/helper';
import { fetchDocChangeLogDetail } from '@/api/changeLog';
import FieldChangeTable from '@/components/common/changeLog/FieldChangeTable.vue';
import type { DocChangeLogItem } from '@src/types/changeLog/changeLog';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useBanner } from '@/store/projectWorkbench/bannerStore';
import { useEnvironment } from '@/store/projectWorkbench/environmentStore';
import { useVariable } from '@/store/projectWorkbench/variablesStore';
import { useProjectNav } from '@/store/projectWorkbench/projectNavStore';
import {
  DEFAULT_PROJECT_ENVELOPE_CONFIG,
  ENVELOPE_PRESETS,
  normalizeProjectEnvelopeConfig,
  previewProjectEnvelope,
  type PreviewEnvelopeResult,
} from '@/server/request/envelope';
import type {
  ApidocBannerOfHttpNode,
  CommonResponse,
  EnvelopeCustomVariable,
  EnvelopeHttpHeaderItem,
  EnvelopeVariableMode,
  HttpNode,
  ProjectSyncChangeItem,
  ProjectSyncConfigData,
  ProjectSyncHeaderItem,
  ProjectSyncLogItem,
} from '@src/types';

const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'));

const { t } = useI18n();
const route = useRoute();
const projectWorkbenchStore = useProjectWorkbench();
const bannerStore = useBanner();
const environmentStore = useEnvironment();
const variableStore = useVariable();
const projectNavStore = useProjectNav();

const projectId = computed(() => (route.query.id as string) || projectWorkbenchStore.projectId);
const activeTab = ref<'sync' | 'envelope' | 'logs'>('sync');
const loading = ref(false);
const saving = ref(false);
const testing = ref(false);
const syncing = ref(false);
const logsLoading = ref(false);
const newPrefixInput = ref('');
const headersMasked = ref(false);

const permissions = reactive({
  canEditConfig: false,
  canTriggerSync: false,
});

const syncMeta = reactive({
  lastSyncStatus: 'idle' as 'idle' | 'success' | 'skipped' | 'failed',
  lastSyncAt: null as string | null,
  lastSuccessAt: null as string | null,
  lastErrorMessage: '',
  consecutiveFailures: 0,
  nextRunAt: null as string | null,
});

const TIMEZONE_OPTIONS = [
  'Asia/Shanghai',
  'UTC',
  'Asia/Tokyo',
  'Asia/Singapore',
  'America/New_York',
  'Europe/London',
];

const BUILTIN_CONTEXT_TOKENS = [
  { token: '{{__sceneCode}}', desc: '英文场景码' },
  { token: '{{__pathLastSegment}}', desc: '路径末段' },
  { token: '{{__pathSegment(-1)}}', desc: '按索引取路径段' },
  { token: '{{__operationId}}', desc: 'OpenAPI operationId' },
  { token: '{{__apiPath}}', desc: '请求路径' },
  { token: '{{__apiName}}', desc: '接口名称' },
  { token: '{{__method}}', desc: '请求方法' },
];

const BUILTIN_TIME_TOKENS = [
  { token: '{{__timestampSec}}', desc: '10位秒级时间戳' },
  { token: '{{__timestampMs}}', desc: '13位毫秒时间戳' },
  { token: '{{__date}}', desc: 'YYYY-MM-DD' },
  { token: '{{__datetime}}', desc: 'YYYY-MM-DD HH:mm:ss' },
  { token: '{{__time}}', desc: 'HH:mm:ss' },
  { token: '{{__dateCompact}}', desc: 'YYYYMMDD' },
  { token: '{{__dateShort}}', desc: 'yyMMdd' },
  { token: '{{__formatDate("YYYY-MM-DD", 30)}}', desc: '自定义格式/偏移天数' },
  { token: '{{__isoTime}}', desc: 'ISO UTC 时间' },
];

const BUILTIN_RANDOM_TOKENS = [
  { token: '{{__hex(32)}}', desc: '32位小写Hex' },
  { token: '{{__hex(16)}}', desc: '16位小写Hex' },
  { token: '{{__uuid32}}', desc: '32位无横杠UUID' },
  { token: '{{__uuid}}', desc: '标准36位UUID' },
  { token: '{{__randNum(10)}}', desc: '10位随机数字' },
  { token: '{{__randStr(12)}}', desc: '12位随机字母数字' },
  { token: '{{@guid}}', desc: 'MockJS GUID' },
];

const form = reactive({
  enabled: false,
  sourceUrl: '',
  baseUrlOverride: '',
  cronExpression: '*/30 * * * *',
  timezone: 'Asia/Shanghai',
  timeoutMs: 15000,
  headers: [] as ProjectSyncHeaderItem[],
  excludePathPrefixes: [] as string[],
  defaultFolderName: '未分组',
  archiveFolderName: '已下线/待清理',
  envelopeConfig: {
    ...DEFAULT_PROJECT_ENVELOPE_CONFIG,
    httpHeaders: [] as EnvelopeHttpHeaderItem[],
    customVariables: [] as EnvelopeCustomVariable[],
    onlyMethods: ['POST'] as string[],
  },
});

type TestConnectionResult = {
  ok: boolean;
  durationMs: number;
  openApiVersion?: string;
  title?: string;
  effectiveBaseUrl?: string;
  totalOperations?: number;
  filteredOperations?: number;
  activeOperations?: number;
  tags?: string[];
  errorMessage?: string;
};

const testResult = ref<TestConnectionResult | null>(null);

const previewSampleDocId = ref('');
const envelopePreviewLoading = ref(false);
const envelopePreviewResult = ref<PreviewEnvelopeResult | null>(null);
const envelopePreviewError = ref('');

const projectHttpDocs = computed(() => {
  const list: Array<{ _id: string; name: string; method: string; path: string }> = [];
  forEachForest(bannerStore.banner, (node) => {
    if (node.type === 'http') {
      const httpNode = node as ApidocBannerOfHttpNode;
      list.push({
        _id: httpNode._id,
        name: httpNode.name || '',
        method: httpNode.method || 'GET',
        path: httpNode.url || '',
      });
    }
  });
  return list;
});

const logs = ref<ProjectSyncLogItem[]>([]);
const logsTotal = ref(0);
const logsPageNum = ref(1);
const logsPageSize = 20;

const changeDetailDialogVisible = ref(false);
const changeDetailLoading = ref(false);
const currentChangeDetail = ref<DocChangeLogItem | null>(null);
const changeDetailTitle = computed(() => {
  if (!currentChangeDetail.value) return t('字段变动明细');
  return `${currentChangeDetail.value.method || ''} ${currentChangeDetail.value.path || ''} · ${currentChangeDetail.value.name || ''}`.trim();
});

const handleOpenChangeDetail = async (change: ProjectSyncChangeItem) => {
  if (!change.changeLogId || !projectId.value) return;
  changeDetailDialogVisible.value = true;
  changeDetailLoading.value = true;
  currentChangeDetail.value = null;
  try {
    const res = await fetchDocChangeLogDetail(projectId.value, change.changeLogId);
    currentChangeDetail.value = res.data || null;
  } catch {
    changeDetailDialogVisible.value = false;
  } finally {
    changeDetailLoading.value = false;
  }
};

const statusTagType = computed<'info' | 'success' | 'warning' | 'danger'>(() => {
  if (syncMeta.lastSyncStatus === 'success') return 'success';
  if (syncMeta.lastSyncStatus === 'skipped') return 'info';
  if (syncMeta.lastSyncStatus === 'failed') return 'danger';
  return 'info';
});

const statusLabel = computed(() => {
  if (syncMeta.lastSyncStatus === 'success') return t('最近同步成功');
  if (syncMeta.lastSyncStatus === 'skipped') return t('文档无变化（已跳过）');
  if (syncMeta.lastSyncStatus === 'failed') return t('最近同步失败');
  return t('尚未同步');
});

const formatTime = (value: string | null | undefined): string => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString();
};

const applyServerConfig = (data: ProjectSyncConfigData) => {
  form.enabled = Boolean(data.enabled);
  form.sourceUrl = data.sourceUrl || '';
  form.baseUrlOverride = data.baseUrlOverride || '';
  form.cronExpression = data.cronExpression || '*/30 * * * *';
  form.timezone = data.timezone || 'Asia/Shanghai';
  form.timeoutMs = data.timeoutMs || 15000;
  form.headers = (data.headers || []).map(item => ({
    key: item.key || '',
    value: item.value || '',
    enabled: item.enabled !== false,
  }));
  form.excludePathPrefixes = [...(data.excludePathPrefixes || [])];
  form.defaultFolderName = data.defaultFolderName || '未分组';
  form.archiveFolderName = data.archiveFolderName || '已下线/待清理';
  if (data.envelopeConfig) {
    const normalized = normalizeProjectEnvelopeConfig(data.envelopeConfig);
    form.envelopeConfig.enabled = normalized.enabled;
    form.envelopeConfig.mode = normalized.mode;
    form.envelopeConfig.timezone = normalized.timezone;
    form.envelopeConfig.commonHeaderField = normalized.commonHeaderField;
    form.envelopeConfig.bizHeaderField = normalized.bizHeaderField;
    form.envelopeConfig.bodyField = normalized.bodyField;
    form.envelopeConfig.commonHeaderTemplate = normalized.commonHeaderTemplate;
    form.envelopeConfig.bizHeaderTemplate = normalized.bizHeaderTemplate;
    form.envelopeConfig.customEnvelopeTemplate = normalized.customEnvelopeTemplate;
    form.envelopeConfig.httpHeaders = normalized.httpHeaders.map(h => ({ ...h }));
    form.envelopeConfig.customVariables = normalized.customVariables.map(v => ({ ...v }));
    form.envelopeConfig.onlyMethods = [...normalized.onlyMethods];
    form.envelopeConfig.autoDetectWrapped = normalized.autoDetectWrapped;
  }

  headersMasked.value = Boolean(data.headersMasked);
  permissions.canEditConfig = Boolean(data.canEditConfig);
  permissions.canTriggerSync = Boolean(data.canTriggerSync);

  syncMeta.lastSyncStatus = data.lastSyncStatus || 'idle';
  syncMeta.lastSyncAt = data.lastSyncAt || null;
  syncMeta.lastSuccessAt = data.lastSuccessAt || null;
  syncMeta.lastErrorMessage = data.lastErrorMessage || '';
  syncMeta.consecutiveFailures = data.consecutiveFailures || 0;
  syncMeta.nextRunAt = data.nextRunAt || null;

  projectWorkbenchStore.setEnvelopeConfig(data.envelopeConfig);
  projectWorkbenchStore.setSyncStatus({
    enabled: data.enabled,
    lastSyncStatus: data.lastSyncStatus,
    lastSyncAt: data.lastSyncAt,
    lastErrorMessage: data.lastErrorMessage,
    consecutiveFailures: data.consecutiveFailures,
  });
};

const fetchConfig = async () => {
  if (!projectId.value) return;
  loading.value = true;
  try {
    const res = await request.get<CommonResponse<ProjectSyncConfigData>, CommonResponse<ProjectSyncConfigData>>(
      '/api/project/sync/config',
      { params: { projectId: projectId.value } }
    );
    if (res.data) {
      applyServerConfig(res.data);
    }
  } finally {
    loading.value = false;
  }
};

const fetchLogs = async () => {
  if (!projectId.value) return;
  logsLoading.value = true;
  try {
    const res = await request.get<
      CommonResponse<{ rows: ProjectSyncLogItem[]; total: number }>,
      CommonResponse<{ rows: ProjectSyncLogItem[]; total: number }>
    >('/api/project/sync/logs', {
      params: {
        projectId: projectId.value,
        pageNum: logsPageNum.value,
        pageSize: logsPageSize,
      },
    });
    logs.value = res.data?.rows || [];
    logsTotal.value = res.data?.total || 0;
  } finally {
    logsLoading.value = false;
  }
};

const handleSaveConfig = async () => {
  if (!projectId.value || !permissions.canEditConfig) return;
  saving.value = true;
  try {
    const res = await request.put<CommonResponse<ProjectSyncConfigData>, CommonResponse<ProjectSyncConfigData>>(
      '/api/project/sync/config',
      {
        projectId: projectId.value,
        enabled: form.enabled,
        sourceUrl: form.sourceUrl,
        baseUrlOverride: form.baseUrlOverride,
        cronExpression: form.cronExpression,
        timezone: form.timezone,
        timeoutMs: form.timeoutMs,
        headers: form.headers,
        excludePathPrefixes: form.excludePathPrefixes,
        defaultFolderName: form.defaultFolderName,
        archiveFolderName: form.archiveFolderName,
        envelopeConfig: {
          ...form.envelopeConfig,
          httpHeaders: form.envelopeConfig.httpHeaders.map(h => ({ ...h })),
          customVariables: form.envelopeConfig.customVariables.map(v => ({ ...v })),
          onlyMethods: [...form.envelopeConfig.onlyMethods],
        },
      }
    );
    if (res.data) {
      applyServerConfig(res.data);
      await environmentStore.ensureProjectLoaded(projectId.value, { force: true });
      ElMessage.success(t('同步与封装配置已保存'));
    }
  } finally {
    saving.value = false;
  }
};

const handleTestConnection = async () => {
  if (!projectId.value || !permissions.canTriggerSync) return;
  testing.value = true;
  testResult.value = null;
  try {
    const payload = permissions.canEditConfig
      ? {
        projectId: projectId.value,
        sourceUrl: form.sourceUrl,
        baseUrlOverride: form.baseUrlOverride,
        timeoutMs: form.timeoutMs,
        headers: form.headers,
        excludePathPrefixes: form.excludePathPrefixes,
        defaultFolderName: form.defaultFolderName,
        useSavedConfig: false,
      }
      : {
        projectId: projectId.value,
        useSavedConfig: true,
      };
    const res = await request.post<CommonResponse<TestConnectionResult>, CommonResponse<TestConnectionResult>>(
      '/api/project/sync/test_connection',
      payload,
      { timeout: 120000 }
    );
    testResult.value = res.data || null;
    if (res.data?.ok) {
      ElMessage.success(t('连接测试通过'));
    } else if (res.data?.errorMessage) {
      ElMessage.error(res.data.errorMessage);
    }
  } finally {
    testing.value = false;
  }
};

const handleRunSync = async (force: boolean) => {
  if (!projectId.value || !permissions.canTriggerSync) return;
  syncing.value = true;
  try {
    const res = await request.post<CommonResponse<ProjectSyncLogItem>, CommonResponse<ProjectSyncLogItem>>(
      '/api/project/sync/run',
      {
        projectId: projectId.value,
        force,
      },
      { timeout: 120000 }
    );
    const log = res.data;
    await Promise.all([
      fetchConfig(),
      fetchLogs(),
      bannerStore.getDocBanner({ projectId: projectId.value }).catch(() => {}),
      environmentStore.ensureProjectLoaded(projectId.value, { force: true }).catch(() => {}),
    ]);
    if (log?.status === 'success') {
      ElMessage.success(
        t('同步完成：新增 {add}、更新 {upd}、恢复 {res}、归档 {arc}', {
          add: log.addedCount,
          upd: log.updatedCount,
          res: log.restoredCount,
          arc: log.archivedCount,
        })
      );
    } else if (log?.status === 'skipped') {
      ElMessage.info(t('OpenAPI 文档无变化，已跳过写库'));
    } else if (log?.status === 'failed') {
      ElMessage.error(log.errorMessage || t('同步失败'));
    }
  } finally {
    syncing.value = false;
  }
};

const addPrefix = () => {
  const raw = newPrefixInput.value.trim();
  if (!raw) return;
  const normalized = raw.startsWith('/') ? raw : `/${raw}`;
  if (!form.excludePathPrefixes.includes(normalized)) {
    form.excludePathPrefixes.push(normalized);
  }
  newPrefixInput.value = '';
};

const quickAddPrefix = (prefix: string) => {
  if (!form.excludePathPrefixes.includes(prefix)) {
    form.excludePathPrefixes.push(prefix);
  }
};

const removePrefix = (idx: number) => {
  form.excludePathPrefixes.splice(idx, 1);
};

const addHeader = () => {
  form.headers.push({ key: '', value: '', enabled: true });
};

const removeHeader = (idx: number) => {
  form.headers.splice(idx, 1);
};

const getCustomVarPlaceholder = (mode: EnvelopeVariableMode): string => {
  if (mode === 'static') return t('固定默认值，如 ADIB');
  if (mode === 'script') return `${t('JS 表达式，例如')} senderId + "_" + hex(8)`;
  return `${t('模板组合，例如')} {{__dateShort}}{{__randNum(10)}}`;
};

const addCustomVariable = () => {
  form.envelopeConfig.customVariables.push({
    key: '',
    mode: 'template',
    value: '',
    valueType: 'string',
    allowEnvOverride: false,
    enabled: true,
    description: '',
  });
};

const removeCustomVariable = (idx: number) => {
  form.envelopeConfig.customVariables.splice(idx, 1);
};

const moveCustomVariable = (idx: number, delta: number) => {
  const target = idx + delta;
  const list = form.envelopeConfig.customVariables;
  if (target < 0 || target >= list.length) return;
  const [item] = list.splice(idx, 1);
  list.splice(target, 0, item);
};

const addEnvelopeHeader = () => {
  form.envelopeConfig.httpHeaders.push({
    key: '',
    value: '',
    enabled: true,
    overrideExisting: false,
  });
};

const removeEnvelopeHeader = (idx: number) => {
  form.envelopeConfig.httpHeaders.splice(idx, 1);
};

const handleCopyPlaceholder = async (token: string) => {
  const ok = await copyTextToClipboard(token);
  if (ok) {
    ElMessage.success(t('已复制 {token}', { token }));
  }
};

const handleCopyText = async (text: string) => {
  const ok = await copyTextToClipboard(text);
  if (ok) {
    ElMessage.success(t('复制成功'));
  }
};

const handleApplyPreset = async (presetId: string) => {
  const preset = ENVELOPE_PRESETS.find(item => item.id === presetId);
  if (!preset) return;
  try {
    await ClConfirm({
      title: t('应用规范预设'),
      content: t('应用「{name}」将覆盖当前自定义变量、联动请求头与报文模板（保存前不会写入服务端），是否继续？', {
        name: t(preset.labelKey),
      }),
      type: 'warning',
      confirmButtonText: t('确认应用'),
      cancelButtonText: t('取消'),
    });
  } catch {
    return;
  }
  const normalized = normalizeProjectEnvelopeConfig({
    ...preset.config,
    enabled: true,
  });
  form.envelopeConfig.enabled = true;
  form.envelopeConfig.mode = normalized.mode;
  form.envelopeConfig.timezone = normalized.timezone;
  form.envelopeConfig.commonHeaderField = normalized.commonHeaderField;
  form.envelopeConfig.bizHeaderField = normalized.bizHeaderField;
  form.envelopeConfig.bodyField = normalized.bodyField;
  form.envelopeConfig.commonHeaderTemplate = normalized.commonHeaderTemplate;
  form.envelopeConfig.bizHeaderTemplate = normalized.bizHeaderTemplate;
  form.envelopeConfig.customEnvelopeTemplate = normalized.customEnvelopeTemplate;
  form.envelopeConfig.httpHeaders = normalized.httpHeaders.map(h => ({ ...h }));
  form.envelopeConfig.customVariables = normalized.customVariables.map(v => ({ ...v }));
  form.envelopeConfig.onlyMethods = [...normalized.onlyMethods];
  form.envelopeConfig.autoDetectWrapped = normalized.autoDetectWrapped;
  ElMessage.success(t('已套用预设，点击右上角「保存配置」生效'));
  void handlePreviewEnvelope();
};

const handlePreviewEnvelope = async () => {
  envelopePreviewError.value = '';
  envelopePreviewResult.value = null;
  envelopePreviewLoading.value = true;
  try {
    let sampleNode: HttpNode | null = null;
    if (previewSampleDocId.value && projectId.value) {
      const detailRes = await request.get<CommonResponse<HttpNode>, CommonResponse<HttpNode>>(
        '/api/project/doc_detail',
        { params: { _id: previewSampleDocId.value, projectId: projectId.value } }
      );
      if (detailRes.data) {
        sampleNode = detailRes.data;
      }
    }
    const envVars = environmentStore.buildCurrentEnvironmentApidocVariables();
    const mergedVars = variableStore.variables.concat(envVars);
    envelopePreviewResult.value = await previewProjectEnvelope({
      envelopeConfig: {
        ...form.envelopeConfig,
        httpHeaders: form.envelopeConfig.httpHeaders.map(h => ({ ...h })),
        customVariables: form.envelopeConfig.customVariables.map(v => ({ ...v })),
        onlyMethods: [...form.envelopeConfig.onlyMethods],
      },
      variables: mergedVars,
      envVariableMap: environmentStore.buildCurrentEnvironmentVariableObject(),
      sampleNode,
    });
  } catch (error) {
    envelopePreviewError.value = (error as Error).message || t('模板预览失败');
  } finally {
    envelopePreviewLoading.value = false;
  }
};

const handleTabChange = (tabName: string | number) => {
  if (tabName === 'logs') {
    void fetchLogs();
  }
};

const logStatusTagType = (status: string): 'success' | 'info' | 'danger' => {
  if (status === 'success') return 'success';
  if (status === 'failed') return 'danger';
  return 'info';
};

const logStatusLabel = (status: string): string => {
  if (status === 'success') return t('成功');
  if (status === 'skipped') return t('无变化');
  return t('失败');
};

const changeTagType = (action: ProjectSyncChangeItem['action']): 'success' | 'warning' | 'info' | 'primary' => {
  if (action === 'added') return 'success';
  if (action === 'updated') return 'primary';
  if (action === 'restored') return 'warning';
  return 'info';
};

const changeActionLabel = (action: ProjectSyncChangeItem['action']): string => {
  if (action === 'added') return t('新增');
  if (action === 'updated') return t('更新');
  if (action === 'restored') return t('恢复');
  return t('归档');
};

const handleOpenDoc = (change: ProjectSyncChangeItem) => {
  if (!change.docId || !projectId.value) return;
  projectNavStore.addNav({
    _id: change.docId,
    projectId: projectId.value,
    tabType: 'http',
    label: change.name || change.summary || change.path,
    head: {
      icon: change.method || 'POST',
      color: '',
    },
    saved: true,
    fixed: true,
    selected: true,
  });
};

onMounted(() => {
  void fetchConfig();
  void fetchLogs();
});

watch(projectId, (nextId, prevId) => {
  if (nextId && nextId !== prevId) {
    testResult.value = null;
    previewSampleDocId.value = '';
    envelopePreviewResult.value = null;
    envelopePreviewError.value = '';
    void fetchConfig();
    void fetchLogs();
  }
});
</script>

<style lang="scss" scoped>
.openapi-sync-page {
  height: calc(100vh - var(--apikeel-doc-nav-height));
  overflow-y: auto;
  padding: 20px 28px 40px;
  max-width: 1120px;
  margin: 0 auto;
}

.sync-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 16px;
  margin-bottom: 16px;
  border-bottom: 1px solid var(--gray-200);
}

.sync-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.sync-title {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  color: var(--gray-800);
}

.sync-meta-row {
  margin-top: 8px;
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  font-size: 12px;
  color: var(--gray-500);
}

.failure-count {
  color: var(--el-color-danger);
  font-weight: 500;
}

.sync-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  flex-shrink: 0;
}

.sync-form {
  max-width: 880px;
  padding-top: 8px;

  &.envelope-form {
    max-width: 1060px;
  }
}

.preset-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.sub-table-wrap {
  width: 100%;
}

.sub-table-hint {
  font-size: 12px;
  color: var(--gray-500);
  margin-bottom: 8px;
  line-height: 1.5;

  code {
    background: var(--gray-100);
    border: 1px solid var(--gray-200);
    border-radius: 3px;
    padding: 0 4px;
    font-family: monospace;
    color: var(--el-color-primary);
  }
}

.field-names-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  width: 100%;
}

.field-name-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.field-name-label {
  font-size: 12px;
  color: var(--gray-600);
}

.form-hint {
  font-size: 12px;
  color: var(--gray-500);
  line-height: 1.5;
}

.cron-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  width: 100%;
}

.cron-input {
  width: 220px;
}

.cron-presets {
  display: flex;
  gap: 6px;
  flex-wrap: wrap;
}

.short-input {
  width: 260px;
}

.prefix-wrap {
  width: 100%;
}

.prefix-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.prefix-input {
  width: 220px;
}

.headers-table-wrap {
  width: 100%;
}

.placeholder-hint-box {
  font-size: 12px;
  color: var(--gray-600);
  line-height: 1.7;
  background: var(--gray-100);
  padding: 10px 12px;
  border-radius: 6px;
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 6px;

  code {
    background: var(--white);
    border: 1px solid var(--gray-200);
    border-radius: 3px;
    padding: 1px 5px;
    font-family: monospace;
    color: var(--el-color-primary);
  }
}

.placeholder-group {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.group-label {
  font-weight: 600;
  color: var(--gray-700);
  flex-shrink: 0;
}

.token-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  border: 1px solid var(--gray-200);
  background: var(--white);
  border-radius: 4px;
  padding: 2px 6px;
  font-size: 11px;
  color: var(--gray-600);
  cursor: pointer;
  transition: border-color 0.15s ease;

  &:hover {
    border-color: var(--el-color-primary);
  }

  code {
    border: none;
    padding: 0;
    background: transparent;
  }
}

.placeholder-tip {
  color: var(--gray-500);
  font-size: 11px;
}

.template-editor-wrap {
  width: 100%;
  height: 185px;
  border: 1px solid var(--gray-300);
  border-radius: 4px;
  overflow: hidden;

  &.template-editor-tall {
    height: 260px;
  }
}

.preview-section {
  max-width: 1060px;
  margin-top: 12px;
  padding-left: 150px;
}

.preview-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.preview-doc-select {
  width: 320px;
}

.preview-result-box {
  margin-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.preview-meta-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--gray-100);
  font-size: 12px;
  color: var(--gray-700);

  code {
    color: var(--el-color-primary);
    font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  }
}

.preview-block {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.preview-block-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--gray-700);
}

.preview-headers-list {
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.preview-header-row {
  display: flex;
  align-items: center;
  gap: 8px;
  word-break: break-all;
}

.preview-header-key {
  font-weight: 600;
  color: var(--gray-700);
  flex-shrink: 0;
}

.preview-header-val {
  color: var(--gray-800);
}

.envelope-preview-code {
  margin: 0;
  padding: 12px 14px;
  border-radius: 6px;
  background: var(--gray-100);
  border: 1px solid var(--gray-200);
  font-size: 12px;
  font-family: SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  overflow-x: auto;
  line-height: 1.5;
  color: var(--gray-800);
}

.logs-toolbar {
  display: flex;
  align-items: center;
  margin-bottom: 12px;
}

.log-expand {
  padding: 10px 16px;
}

.empty-changes {
  font-size: 12px;
  color: var(--gray-500);
}

.stat-summary {
  display: inline-flex;
  gap: 10px;
  font-family: monospace;
  font-size: 12px;
}

.stat-add {
  color: var(--el-color-success);
  font-weight: 600;
}

.stat-upd {
  color: var(--el-color-primary);
  font-weight: 600;
}

.stat-res {
  color: var(--el-color-warning);
  font-weight: 600;
}

.stat-arc {
  color: var(--gray-600);
  font-weight: 600;
}

.stat-same {
  color: var(--gray-500);
}

.stat-flt {
  color: var(--gray-500);
}

.error-summary {
  color: var(--el-color-danger);
  font-size: 12px;
}

.logs-pagination {
  display: flex;
  justify-content: flex-end;
  margin-top: 14px;
}

.sync-detail-cell {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
}

.text-muted {
  color: var(--gray-400);
}

.change-detail-dialog-body {
  min-height: 120px;
  max-height: 65vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-meta-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.detail-summary {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
}
</style>

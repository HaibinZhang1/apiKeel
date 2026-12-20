<template>
  <div ref="guideContainerRef" class="mock-guide">
    <!-- 顶部导览与快捷锚点 -->
    <div class="guide-hero">
      <div class="hero-text">
        <h3 class="hero-title">{{ t('Mock 使用说明') }}</h3>
        <p class="hero-desc">
          面向开发与测试人员：前端并行联调、给下游提供挡板、构造异常返回场景时，只需将请求根地址改为本项目的 Mock 根地址即可直接使用。
        </p>
      </div>
      <div v-if="!hideBaseUrlBar" class="hero-url-box">
        <span class="hero-url-label">{{ t('Mock 根地址') }}</span>
        <code class="hero-url-value">{{ resolvedMockBaseUrl }}</code>
        <el-button size="small" @click="handleCopy(resolvedMockBaseUrl)">
          <Copy :size="13" class="mr-1" />
          {{ t('复制地址') }}
        </el-button>
      </div>
      <div class="anchor-nav">
        <button
          v-for="item in anchorSections"
          :key="item.id"
          type="button"
          class="anchor-chip"
          @click="scrollToSection(item.id)"
        >
          {{ item.label }}
        </button>
      </div>
    </div>

    <!-- 一、三步上手 -->
    <section id="mock-guide-quickstart" class="guide-section">
      <h4 class="section-title">1. 三步快速上手</h4>
      <div class="steps-grid">
        <div class="step-card">
          <div class="step-num">1</div>
          <div class="step-body">
            <div class="step-title">开启项目 Mock 开关</div>
            <p class="step-desc">
              项目管理员在左侧工具栏点击 <strong>Mock 服务</strong> → <strong>服务配置</strong>，打开
              <strong>启用服务端 Mock</strong> 并保存。若接口统一为三层结构（<code>commonHeader / bizHeader / bizBody</code>），顺手打开下方的
              <strong>自动封装业务响应体</strong>。
            </p>
          </div>
        </div>
        <div class="step-card">
          <div class="step-num">2</div>
          <div class="step-body">
            <div class="step-title">替换请求的根地址</div>
            <p class="step-desc">
              将前端代理、Postman、测试脚本或下游服务的 BaseURL 改为本项目的 <strong>Mock 根地址</strong>，接口原有路径不变（如
              <code>/api/transfer/submit</code>）。
            </p>
          </div>
        </div>
        <div class="step-card">
          <div class="step-num">3</div>
          <div class="step-body">
            <div class="step-title">直接发起请求</div>
            <p class="step-desc">
              直接调用即可返回数据，无需登录；如果管理员填写了 <strong>访问校验 Token</strong>，请求头加上
              <code>x-mock-token: 你的Token</code>（或在 URL 末尾拼 <code>?_mockToken=你的Token</code>）。
            </p>
          </div>
        </div>
      </div>

      <div class="shot-card">
        <el-image
          :src="mockServiceConfigImg"
          :preview-src-list="previewImageList"
          :initial-index="0"
          fit="contain"
          preview-teleported
          class="shot-image"
        />
        <div class="shot-caption">
          <span>图 1：在「Mock 服务 → 服务配置」中开启服务端 Mock、复制根地址并按需配置三层响应外框</span>
          <span class="shot-zoom-tip">{{ t('点击图片可放大查看') }}</span>
        </div>
      </div>
    </section>

    <!-- 二、两种用法怎么选 -->
    <section id="mock-guide-modes" class="guide-section">
      <h4 class="section-title">2. 两种用法怎么选</h4>
      <p class="section-lead">
        平台提供两种 Mock 方式，日常联调零配置就能用，复杂挡板再建规则节点：
      </p>

      <el-table :data="modeCompareRows" border size="small" class="guide-table">
        <el-table-column prop="scene" label="你的需求" min-width="210" />
        <el-table-column prop="way" label="推荐方式" width="180">
          <template #default="{ row }">
            <el-tag :type="row.tagType" size="small" effect="light">{{ row.way }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="detail" label="怎么用" min-width="320" />
      </el-table>

      <div class="info-callout">
        <strong>命中优先级（按顺序查找，先命中先返回）：</strong>
        <span>已启用的 HTTP Mock 节点</span>
        <span class="callout-arrow">→</span>
        <span>接口「调试」页保存的响应示例</span>
        <span class="callout-arrow">→</span>
        <span>接口文档字段结构自动生成的 JSON</span>
      </div>

      <div class="shot-card">
        <el-image
          :src="syncedApiDocMockImg"
          :preview-src-list="previewImageList"
          :initial-index="1"
          fit="contain"
          preview-teleported
          class="shot-image"
        />
        <div class="shot-caption">
          <span>图 2：在接口「文档」页可直接复制该接口的 Mock 地址，或点击右上角「创建 Mock 规则」一键生成 HTTP Mock 节点</span>
          <span class="shot-zoom-tip">{{ t('点击图片可放大查看') }}</span>
        </div>
      </div>
    </section>

    <!-- 三、测试怎么切换正常/异常场景 -->
    <section id="mock-guide-scenarios" class="guide-section">
      <h4 class="section-title">3. 测试人员怎么切换正常 / 异常场景</h4>
      <div class="scenario-list">
        <div class="scenario-item">
          <div class="scenario-badge">方式 A</div>
          <div class="scenario-content">
            <div class="scenario-title">设为「默认 Mock」（全员共用）</div>
            <p class="scenario-desc">
              进入接口的 <strong>调试</strong> 页签，切换到目标测试用例（如「正常转账」或「余额不足」），在右侧
              <strong>响应示例</strong> 栏点击 <strong>设为默认 Mock</strong>。之后所有人调用该接口都会默认返回这份报文。
            </p>
          </div>
        </div>
        <div class="scenario-item">
          <div class="scenario-badge">方式 B</div>
          <div class="scenario-content">
            <div class="scenario-title">请求头指定场景（个人独享，不影响他人）</div>
            <p class="scenario-desc">
              发请求时带上请求头 <code>x-mock-case: 用例名</code>（例如 <code>x-mock-case: 收款账户冻结异常</code>），仅对本次请求生效。
              既可指定接口「调试」里的用例名，也可指定 HTTP Mock 节点里的响应分支名。
            </p>
          </div>
        </div>
        <div class="scenario-item">
          <div class="scenario-badge">方式 C</div>
          <div class="scenario-content">
            <div class="scenario-title">按入参字段自动返回不同报文（最接近真实后端）</div>
            <p class="scenario-desc">
              在接口「文档」页点 <strong>创建 Mock 规则</strong>（或右键接口 → 创建 HTTP Mock 规则），在响应配置区点
              <code>+</code> 新增异常分支，点击 <strong>添加触发条件</strong>，选择字段来源（请求体 Body / Query / Header / Path）、
              字段路径（如 <code>bizBody.payeeAcctNo</code>）、比较方式（等于 / 不等于 / 包含 / 存在 / 大于 / 小于 / 正则）与匹配值（如
              <code>ERR_FROZEN</code>）。保存后测试只需传入该参数即可自动命中异常报文，无需修改请求头。
            </p>
          </div>
        </div>
      </div>

      <div class="shots-two-col">
        <div class="shot-card">
          <el-image
            :src="syncedApiDebugMockImg"
            :preview-src-list="previewImageList"
            :initial-index="2"
            fit="contain"
            preview-teleported
            class="shot-image"
          />
          <div class="shot-caption">
            <span>图 3：在接口「调试 → 响应示例」中标记「默认 Mock」</span>
            <span class="shot-zoom-tip">{{ t('点击图片可放大查看') }}</span>
          </div>
        </div>
        <div class="shot-card">
          <el-image
            :src="mockNodeConditionImg"
            :preview-src-list="previewImageList"
            :initial-index="3"
            fit="contain"
            preview-teleported
            class="shot-image"
          />
          <div class="shot-caption">
            <span>图 4：在 HTTP Mock 节点中按入参字段配置多套返回报文</span>
            <span class="shot-zoom-tip">{{ t('点击图片可放大查看') }}</span>
          </div>
        </div>
      </div>
    </section>

    <!-- 四、返回值动态回填入参和随机值 -->
    <section id="mock-guide-variables" class="guide-section">
      <h4 class="section-title">4. 在返回报文里动态带入入参和随机值</h4>
      <p class="section-lead">
        在 HTTP Mock 节点的「固定 JSON 返回」和项目级「三层外框模板」中，均支持使用 <code>&#123;&#123;...&#125;&#125;</code> 占位符，系统会在返回时自动替换为本次请求的值或随机数据：
      </p>

      <el-table :data="variableRows" border size="small" class="guide-table">
        <el-table-column prop="expr" label="写法" min-width="230">
          <template #default="{ row }">
            <code class="mono-code">{{ row.expr }}</code>
          </template>
        </el-table-column>
        <el-table-column prop="meaning" label="说明" min-width="240" />
        <el-table-column prop="example" label="示例" min-width="230">
          <template #default="{ row }">
            <code class="mono-code">{{ row.example }}</code>
          </template>
        </el-table-column>
      </el-table>

      <div class="code-two-col">
        <div class="code-card">
          <div class="code-header">
            <span>HTTP Mock 固定 JSON 写法示例</span>
            <el-button link type="primary" size="small" @click="handleCopy(jsonExampleSnippet)">
              <Copy :size="12" class="mr-1" />
              {{ t('复制示例') }}
            </el-button>
          </div>
          <pre class="code-pre">{{ jsonExampleSnippet }}</pre>
        </div>

        <div class="code-card">
          <div class="code-header">
            <span>curl 调用示例（按入参触发异常分支）</span>
            <el-button link type="primary" size="small" @click="handleCopy(curlExampleSnippet)">
              <Copy :size="12" class="mr-1" />
              {{ t('复制示例') }}
            </el-button>
          </div>
          <pre class="code-pre">{{ curlExampleSnippet }}</pre>
        </div>
      </div>
    </section>

    <!-- 五、三层响应外框说明 -->
    <section id="mock-guide-envelope" class="guide-section">
      <h4 class="section-title">5. 三层响应外框说明（自动防重复封装）</h4>
      <ul class="plain-list">
        <li>
          <strong>自动补齐外框：</strong>如果后端文档只写了 <code>bizBody</code> 业务字段，在「Mock 服务 → 服务配置」打开
          <strong>自动封装业务响应体</strong> 后，Mock 返回 JSON 时会自动套上 <code>commonHeader</code> 和 <code>bizHeader</code>。
        </li>
        <li>
          <strong>不会套两层：</strong>默认勾选了 <strong>防重复封装</strong>。如果调试用例保存的响应示例或 Mock 节点里的 JSON 本身已经带了完整的
          <code>commonHeader</code> 与 <code>bizBody</code>，系统会自动识别并原样返回。
        </li>
        <li>
          <strong>个别接口跳过外框：</strong>某个 HTTP Mock 节点若要返回第三方格式或纯业务 JSON，在该节点响应配置中取消勾选
          <strong>按项目配置包入外框</strong> 即可。
        </li>
      </ul>
    </section>

    <!-- 六、常见问题排查 -->
    <section id="mock-guide-faq" class="guide-section">
      <h4 class="section-title">6. 常见问题排查</h4>
      <div class="faq-list">
        <div v-for="(item, idx) in faqItems" :key="idx" class="faq-item">
          <div class="faq-q">Q{{ idx + 1 }}：{{ item.q }}</div>
          <div class="faq-a">{{ item.a }}</div>
        </div>
      </div>
    </section>
  </div>
</template>

<script lang="ts" setup>
import { computed, ref } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { Copy } from 'lucide-vue-next';
import { ElMessage } from 'element-plus';
import { copyTextToClipboard } from '@/helper';
import { appSettingsCache } from '@/cache/settings/appSettingsCache';
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import mockServiceConfigImg from '@/assets/imgs/mock-guide/mock-service-config.png';
import syncedApiDocMockImg from '@/assets/imgs/mock-guide/synced-api-doc-mock.png';
import syncedApiDebugMockImg from '@/assets/imgs/mock-guide/synced-api-debug-default-mock.png';
import mockNodeConditionImg from '@/assets/imgs/mock-guide/mock-node-condition.png';

const props = defineProps<{
  mockBaseUrl?: string;
  hideBaseUrlBar?: boolean;
}>();

const { t } = useI18n();
const route = useRoute();
const projectWorkbenchStore = useProjectWorkbench();
const guideContainerRef = ref<HTMLElement | null>(null);

const previewImageList = [
  mockServiceConfigImg,
  syncedApiDocMockImg,
  syncedApiDebugMockImg,
  mockNodeConditionImg,
];

const anchorSections = [
  { id: 'mock-guide-quickstart', label: '1. 快速上手' },
  { id: 'mock-guide-modes', label: '2. 两种用法' },
  { id: 'mock-guide-scenarios', label: '3. 场景切换' },
  { id: 'mock-guide-variables', label: '4. 动态变量' },
  { id: 'mock-guide-envelope', label: '5. 三层外框' },
  { id: 'mock-guide-faq', label: '6. 常见问题' },
];

const resolvedMockBaseUrl = computed(() => {
  if (props.mockBaseUrl) return props.mockBaseUrl;
  const serverUrl = appSettingsCache.getServerUrl().replace(/\/+$/, '');
  const origin = serverUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  const projectId = (route.query.id as string) || projectWorkbenchStore.projectId || '<项目ID>';
  return `${origin}/api/mock/${projectId}`;
});

const modeCompareRows = [
  {
    scene: '前端快速联调、只需要返回一份样例数据',
    way: '接口默认 Mock',
    tagType: 'primary' as const,
    detail: '无需新建任何节点，直接请求 Mock 地址。优先返回接口「调试」页保存的响应示例，没有示例时按接口文档字段自动生成 JSON。',
  },
  {
    scene: '根据入参不同返回不同报文、把入参值回填到返回值、改 HTTP 状态码或模拟超时延时',
    way: 'HTTP Mock 节点',
    tagType: 'success' as const,
    detail: '在接口「文档」页点「创建 Mock 规则」一键生成节点，自动带出路径、方法和示例 JSON，再添加条件分支和动态变量即可。',
  },
];

const variableRows = [
  {
    expr: '{{$body.字段路径}}',
    meaning: '读取 JSON 请求体字段（支持多层嵌套与数组下标）',
    example: '{{$body.bizBody.payerAcctNo}} / {{$body.items[0].id}}',
  },
  {
    expr: '{{$query.参数名}}',
    meaning: '读取 URL 查询参数（如 ?page=2）',
    example: '{{$query.page}}',
  },
  {
    expr: '{{$header.请求头名}}',
    meaning: '读取请求头（大小写不敏感）',
    example: '{{$header.x-trace-id}}',
  },
  {
    expr: '{{$path.参数名}}',
    meaning: '读取路径通配参数（URL 配置了 :id 时可用）',
    example: '{{$path.id}}',
  },
  {
    expr: '{{$reqSeqNo}} / {{$sceneCode}}',
    meaning: '自动回显三层请求里的流水号和场景码',
    example: '"reqSeqNo": "{{$reqSeqNo}}"',
  },
  {
    expr: '{{$timestamp}} / {{$datetime}} / {{$isoTime}} / {{$date}}',
    meaning: '当前毫秒时间戳 / 日期时间 / ISO 时间 / 日期',
    example: '"respTime": "{{$isoTime}}"',
  },
  {
    expr: '{{$uuid}} / {{$randomInt}}',
    meaning: '随机唯一 ID / 随机 6 位整数',
    example: '"orderNo": "EBK{{$randomInt}}"',
  },
  {
    expr: '{{变量 | 默认值}}',
    meaning: '入参未传该字段时自动使用竖线后面的默认值',
    example: '{{$body.bizBody.currency | CNY}}',
  },
];

const jsonExampleSnippet = `{
  "orderNo": "EBK{{$randomInt}}",
  "tradeStatus": "ACCEPTED",
  "payerAcctNo": "{{$body.bizBody.payerAcctNo | 622200000000}}",
  "payeeAcctNo": "{{$body.bizBody.payeeAcctNo}}",
  "amount": "{{$body.bizBody.amount | 0}}",
  "respTime": "{{$isoTime}}"
}`;

const curlExampleSnippet = computed(() => {
  return `curl -X POST "${resolvedMockBaseUrl.value}/api/transfer/submit" \\
  -H "Content-Type: application/json" \\
  -d '{
    "commonHeader": { "reqSeqNo": "REQ20261220001" },
    "bizHeader": { "sceneCode": "EBANK_TRANSFER_SUBMIT" },
    "bizBody": {
      "payerAcctNo": "6222021001000088881",
      "payeeAcctNo": "ERR_FROZEN",
      "amount": 100
    }
  }'`;
});

const faqItems = [
  {
    q: '调用 Mock 返回 403「服务端 Mock 未开启」？',
    a: '需要项目管理员进入「Mock 服务 → 服务配置」，打开「启用服务端 Mock」并点击保存。',
  },
  {
    q: '调用 Mock 返回 401「Mock Token 校验失败」？',
    a: '该项目开启了访问校验 Token，请在请求头加上 x-mock-token: <Token>，或在 URL 后拼接 ?_mockToken=<Token>。',
  },
  {
    q: '调用 Mock 返回 404「未匹配到对应的 Mock 规则或接口」？',
    a: '检查三点：① 请求方法（GET / POST）是否一致；② 路径是否拼对（紧跟在 /api/mock/<项目ID> 后面）；③ 若建了 HTTP Mock 节点，确认该节点右上角「启用 Mock API」开关处于开启状态。',
  },
  {
    q: '怎么确认刚才那次请求到底命中了哪条规则或用例？',
    a: '可直接查看接口响应头里的 X-Mock-Source 和 X-Mock-Rule，或者打开「Mock 服务 → 调用日志」查看最近 7 天内每次请求的完整入参、返回报文和命中来源。',
  },
  {
    q: '我改了响应示例或 Mock 规则，为什么前端页面看到的数据没变？',
    a: '先确认前端请求的根地址确实指向 /api/mock/<项目ID>（不是真实测试环境），并确认你点击了页面里的「保存」或「保存配置」按钮。',
  },
];

const scrollToSection = (sectionId: string) => {
  const container = guideContainerRef.value;
  const target = container?.querySelector(`#${sectionId}`) || document.getElementById(sectionId);
  if (target) {
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
};

const handleCopy = async (text: string) => {
  const ok = await copyTextToClipboard(text);
  if (ok) {
    ElMessage.success(t('复制成功'));
  } else {
    ElMessage.error(t('复制失败'));
  }
};
</script>

<style lang="scss" scoped>
.mock-guide {
  max-width: 980px;
  padding: 6px 4px 36px;
  color: var(--gray-800);
  line-height: 1.65;
  font-size: 13.5px;
}

.guide-hero {
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  padding: 16px 18px;
  background: var(--gray-50, #fafafa);
  margin-bottom: 22px;
}

.hero-title {
  margin: 0 0 6px;
  font-size: 16px;
  font-weight: 600;
  color: var(--gray-900);
}

.hero-desc {
  margin: 0 0 12px;
  font-size: 13px;
  color: var(--gray-600);
}

.hero-url-box {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
  padding: 8px 12px;
  border-radius: 6px;
  background: var(--white);
  border: 1px solid var(--gray-200);
  margin-bottom: 12px;
}

.hero-url-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--gray-600);
  white-space: nowrap;
}

.hero-url-value {
  flex: 1;
  min-width: 220px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12.5px;
  color: var(--theme-color, #409eff);
  word-break: break-all;
}

.anchor-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.anchor-chip {
  appearance: none;
  border: 1px solid var(--gray-200);
  background: var(--white);
  color: var(--gray-700);
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s ease;

  &:hover {
    border-color: var(--theme-color, #409eff);
    color: var(--theme-color, #409eff);
  }
}

.guide-section {
  margin-bottom: 28px;
  scroll-margin-top: 12px;
}

.section-title {
  margin: 0 0 12px;
  font-size: 15px;
  font-weight: 600;
  color: var(--gray-900);
  padding-bottom: 6px;
  border-bottom: 1px solid var(--gray-200);
}

.section-lead {
  margin: 0 0 12px;
  color: var(--gray-700);
}

.steps-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin-bottom: 14px;
}

.step-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 12px 14px;
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  background: var(--white);
}

.step-num {
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: var(--theme-color, #409eff);
  color: #fff;
  font-size: 12px;
  font-weight: 600;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  margin-top: 1px;
}

.step-body {
  min-width: 0;
}

.step-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--gray-900);
  margin-bottom: 4px;
}

.step-desc {
  margin: 0;
  font-size: 12.5px;
  color: var(--gray-600);
  line-height: 1.6;
}

.guide-table {
  width: 100%;
  margin-bottom: 12px;
}

.info-callout {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 14px;
  border-radius: 6px;
  background: #f0f7ff;
  border: 1px solid #cce3ff;
  color: var(--gray-800);
  font-size: 13px;
  margin-bottom: 14px;
}

.callout-arrow {
  color: var(--theme-color, #409eff);
  font-weight: 600;
}

.scenario-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 14px;
}

.scenario-item {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  background: var(--white);
}

.scenario-badge {
  padding: 2px 8px;
  border-radius: 4px;
  background: var(--gray-100);
  color: var(--gray-700);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  flex-shrink: 0;
  margin-top: 2px;
}

.scenario-content {
  min-width: 0;
}

.scenario-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--gray-900);
  margin-bottom: 4px;
}

.scenario-desc {
  margin: 0;
  font-size: 13px;
  color: var(--gray-600);
}

.shots-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;
}

.shot-card {
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  overflow: hidden;
  background: var(--white);
}

.shot-image {
  display: block;
  width: 100%;
  max-height: 440px;
  background: var(--gray-50, #f7f8fa);
  cursor: zoom-in;
}

.shot-caption {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 12px;
  border-top: 1px solid var(--gray-200);
  background: var(--gray-50, #fafafa);
  font-size: 12px;
  color: var(--gray-600);
}

.shot-zoom-tip {
  color: var(--theme-color, #409eff);
  white-space: nowrap;
  flex-shrink: 0;
}

.code-two-col {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 12px;
}

.code-card {
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  overflow: hidden;
  background: var(--white);
  display: flex;
  flex-direction: column;
}

.code-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 7px 12px;
  background: var(--gray-50, #fafafa);
  border-bottom: 1px solid var(--gray-200);
  font-size: 12.5px;
  font-weight: 500;
  color: var(--gray-700);
}

.code-pre {
  margin: 0;
  padding: 10px 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--gray-800);
  overflow-x: auto;
  white-space: pre;
  flex: 1;
}

.plain-list {
  margin: 0;
  padding-left: 20px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  color: var(--gray-700);
}

.faq-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.faq-item {
  padding: 10px 14px;
  border: 1px solid var(--gray-200);
  border-radius: 8px;
  background: var(--white);
}

.faq-q {
  font-weight: 600;
  color: var(--gray-900);
  margin-bottom: 4px;
}

.faq-a {
  font-size: 13px;
  color: var(--gray-600);
}

code {
  padding: 1px 5px;
  border-radius: 3px;
  background: var(--gray-100);
  color: var(--gray-800);
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
}

.mono-code {
  word-break: break-all;
}

@media (max-width: 900px) {
  .steps-grid,
  .shots-two-col,
  .code-two-col {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>

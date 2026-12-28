<template>
  <div v-if="responseInfo.requestData.url" class="request-info" :class="{ vertical: layout === 'vertical' }">
    <div class="collapse-section">
      <div class="collapse-header" @click="collapseStates.basicInfo = !collapseStates.basicInfo">
        <span class="gray-700 icon-wrapper">
          <ChevronDown v-if="collapseStates.basicInfo" :size="16" />
          <ChevronRight v-else :size="16" />
        </span>
        <span class="ml-1">{{ t('基本信息') }}</span>
      </div>
      <div v-show="collapseStates.basicInfo" class="collapse-content">
        <div class="pl-1 d-flex a-top">
          <span class="flex0 text-bold mr-1">URL:</span>
          <span class="f-sm">{{ responseInfo.requestData.url }}</span>
        </div>
        <div class="mt-1 pl-1 d-flex a-top">
          <span class="flex0 text-bold mr-1">Method:</span>
          <span class="f-sm">{{ responseInfo.requestData.method }}</span>
          <el-tag
            v-if="responseInfo.requestData.envelopeApplied"
            type="success"
            size="small"
            class="ml-2"
          >
            {{
              responseInfo.requestData.envelopeMode === 'customTemplate'
                ? t('已应用公共报文封装（自由模板）')
                : t('已应用公共报文封装')
            }}
          </el-tag>
        </div>
      </div>
    </div>
    <div v-if="envelopeVariables.length > 0" class="collapse-section">
      <div class="collapse-header" @click="collapseStates.envelopeVars = !collapseStates.envelopeVars">
        <span class="gray-700 icon-wrapper">
          <ChevronDown v-if="collapseStates.envelopeVars" :size="16" />
          <ChevronRight v-else :size="16" />
        </span>
        <span class="ml-1">{{ t('封装变量快照') }} ({{ envelopeVariables.length }})</span>
      </div>
      <div v-show="collapseStates.envelopeVars" class="collapse-content">
        <div v-for="item in envelopeVariables" :key="item.key" class="pl-1 mt-1 d-flex a-top">
          <div class="flex0 mr-1 text-bold">{{ item.key }}:</div>
          <div class="mr-2">{{ item.value }}</div>
          <el-tag size="small" type="info">{{ item.source }}</el-tag>
        </div>
      </div>
    </div>
    <div class="collapse-section">
      <div class="collapse-header" @click="collapseStates.headers = !collapseStates.headers">
        <span class="gray-700 icon-wrapper">
          <ChevronDown v-if="collapseStates.headers" :size="16" />
          <ChevronRight v-else :size="16" />
        </span>
        <span class="ml-1">{{ t('请求头') }}</span>
      </div>
      <div v-show="collapseStates.headers" class="collapse-content">
        <div v-for="(value, key) in headers" :key="key" class="pl-1 mt-1 d-flex a-top">
          <div class="flex0 mr-1 text-bold">{{ key }}:</div>
          <div>{{ value }}</div>
        </div>
      </div>
    </div>
    <div class="collapse-section">
      <div class="collapse-header" @click="collapseStates.body = !collapseStates.body">
        <span class="gray-700 icon-wrapper">
          <ChevronDown v-if="collapseStates.body" :size="16" />
          <ChevronRight v-else :size="16" />
        </span>
        <span class="ml-1">
          <span>{{ t('请求body') }}</span>
          <span v-if="contentType">({{ contentType }})</span>
        </span>
      </div>
      <div v-show="collapseStates.body" class="collapse-content no-padding-x">
        <div v-if="effectiveContentType === 'application/json'" class="body-wrap">
          <SJsonEditor
            :modelValue="formatJsonStr(responseInfo.requestData.body as string)"
            read-only
            :config="{ fontSize: 13, language: 'json', lineNumbers: 'off' }"
          >
          </SJsonEditor>
        </div>
        <div v-else-if="effectiveContentType === 'application/x-www-form-urlencoded'" class="body-wrap">
          <SJsonEditor
            :modelValue="formatJsonStr(responseInfo.requestData.body as string)"
            read-only
            :config="{ fontSize: 13, language: 'text/plain', lineNumbers: 'off', wordWrap: 'on' }"
          >
          </SJsonEditor>
        </div>
        <pre v-else-if="effectiveContentType?.includes('multipart/')" class="pl-1 pre pre-body">
          <div
            class="theme-color cursor-pointer d-flex j-end mb-2 download"
            @click="() => downloadStringAsText(responseInfo.requestData.body as string, 'multiPartBody.txt')"
          >
            <span>{{t('下载完整数据')}}</span>
            <span>({{ formatUnit((responseInfo.requestData.body as string).length, 'bytes') }})</span>
          </div>{{ safedMultipart((responseInfo.requestData.body as string)) }}
        </pre>
        <pre v-else-if="effectiveContentType === 'text/html'" class="pre pre-body">{{ responseInfo.requestData.body }}</pre>
        <pre v-else-if="effectiveContentType === 'text/javascript'" class="pre pre-body">{{ responseInfo.requestData.body }}</pre>
        <pre v-else-if="effectiveContentType === 'text/plain'" class="pre pre-body">{{ responseInfo.requestData.body }}</pre>
        <pre v-else-if="effectiveContentType === 'application/xml'" class="pre pre-body">{{ responseInfo.requestData.body }}</pre>
        <pre v-else-if="responseInfo.requestData.body" class="pre pre-body">{{ responseInfo.requestData.body }}</pre>
      </div>
    </div>
  </div>
  <div v-else class="d-flex a-center j-center">{{ t('等待发送请求') }}</div>
</template>

<script lang="ts" setup>
import { useI18n } from 'vue-i18n'
import { computed, reactive, defineAsyncComponent } from 'vue'
import beautify from 'js-beautify'
import { useHttpNode } from '@/store/httpNode/httpNodeStore';
import { ChevronDown, ChevronRight } from 'lucide-vue-next'
import { useProjectWorkbench } from '@/store/projectWorkbench/projectWorkbenchStore';
import { useHttpNodeResponse } from '@/store/httpNode/httpNodeResponseStore';
import { downloadStringAsText } from '@/helper'
import { formatUnit } from '@/helper'
import { storeToRefs } from 'pinia';
const SJsonEditor = defineAsyncComponent(() => import('@/components/common/jsonEditor/ClJsonEditor.vue'))

const httpNodeStore = useHttpNode();
const projectWorkbenchStore = useProjectWorkbench();
const httpNodeResponseStore = useHttpNodeResponse();
const { responseInfo } = storeToRefs(httpNodeResponseStore);
const { t } = useI18n()
const collapseStates = reactive({
  basicInfo: true,
  envelopeVars: false,
  headers: true,
  body: true,
})

const envelopeVariables = computed(() => responseInfo.value.requestData.envelopeVariables || []);

const headers = computed(() => {
  const requestHeaders = responseInfo.value.requestData.headers;
  const kvHeaders: Record<string, string> = {};
  for (const key in requestHeaders) {
    if (Array.isArray(requestHeaders[key])) {
      kvHeaders[key] = requestHeaders[key].join('; ');
    } else {
      kvHeaders[key] = requestHeaders[key]?.toString() || '';
    }
  }
  return kvHeaders;
});

const contentType = computed(() => httpNodeStore.httpNodeInfo.item.contentType); //contentType
const effectiveContentType = computed(() => {
  const headerCtKey = Object.keys(headers.value).find(k => k.toLowerCase() === 'content-type');
  const headerCt = headerCtKey ? headers.value[headerCtKey].split(';')[0].trim().toLowerCase() : '';
  if (headerCt) return headerCt;
  if (responseInfo.value.requestData.envelopeApplied) return 'application/json';
  return contentType.value;
});
const formatJsonStr = (code: string) => beautify(code, { indent_size: 4 });
const safedMultipart = (strBody: string) => {
  const boundary = contentType.value.match(/boundary=(.*?);/)?.[1] as string;
  const arrBody = strBody.split(boundary);
  let result = ''
  arrBody.forEach((item) => {
    if (item.length > 1024) {
      item = item.slice(0, 1024) + `<...>${t('超长部分被截断')}`;
    }
    result += item + '\n';
  })
  return result;
};
const { layout } = storeToRefs(projectWorkbenchStore)

</script>

<style lang='scss' scoped>
.request-info {
  width: 100%;
  word-break: break-all;
  height: calc(100vh - var(--apikeel-apidoc-request-view-height) - var(--apikeel-response-tabs-header-height) - var(--apikeel-response-summary-height) - var(--apikeel-doc-nav-height) - 10px);
  overflow-y: auto;

  &.vertical {
    height: calc(var(--apikeel-response-height) - var(--apikeel-response-tabs-header-height) - 10px);
  }
  .collapse-section {
    margin-bottom: 4px;

    .collapse-header {
      cursor: pointer;
      height: 25px;
      display: flex;
      align-items: center;
      user-select: none;
      color: var(--gray-800);
      font-size: 14px;
      font-weight: bold;

      &:hover {
        background: var(--gray-200);
      }

      .icon-wrapper {
        margin-top: 3px;
      }
    }

    .collapse-content {
      padding-right: 8px;
      padding-left: 20px;
      color: var(--gray-700);

      &.no-padding-x {
        padding-left: 0;
      }
    }
  }
  .body-wrap {
    height: 200px;
  }
  .pre-body {
    margin-left: 25px;
    .download {
      margin-top: -14px;
    }
  }
}
</style>

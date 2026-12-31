<div align="center">

![ApiKeel Logo](./docs/logo.jpg)

# ApiKeel

### 开源免费的一体化 API 设计、调试、OpenAPI 3.1 自动同步、服务端 Mock、AI Agent 与团队协作平台

[English](./README.md) | 简体中文

[![GitHub Release](https://img.shields.io/github/v/release/HaibinZhang1/apiKeel?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/releases/latest)
[![License](https://img.shields.io/github/license/HaibinZhang1/apiKeel?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/blob/main/LICENSE)
[![Downloads](https://img.shields.io/github/downloads/HaibinZhang1/apiKeel/total?style=flat-square)](https://github.com/HaibinZhang1/apiKeel/releases/latest)

[项目简介](#apikeel-是什么) · [核心特性](#核心特性) · [界面预览](#界面预览) · [客户端下载](#客户端下载) · [部署指南](#部署指南) · [客户端构建](#客户端本地构建) · [本地开发](#架构与本地开发) · [文档导航](#相关文档)

</div>

---

## ApiKeel 是什么？

**ApiKeel** 是一款 **100% 免费开源（MIT 协议）** 的现代化 API 研发与团队协作平台，旨在成为 **Postman / Apifox / Insomnia / Hoppscotch** 的开源替代方案，同时兼顾 **个人 Local-First 本地调试** 与 **企业及内网私有化团队协作** 场景。

除日常 HTTP / WebSocket / SSE 调试之外，ApiKeel 原生内置了完整的企业级协同闭环：**OpenAPI 3.1 定时自动同步**与只读文档/个人调试用例分离、**灵活报文外框与三层报文封装**、**服务端 + 本地双端 Mock 引擎**、**API 变更历史与多级订阅通知**、**支持在线填报协作表格的系统/团队公告**、**内置 AI Agent 与本机 MCP 服务**，以及面向无外网环境的 **轻量级热补丁部署方案**。

### 运行形态与版本模式

| 形态 | 适用场景 | 核心特点 |
| --- | --- | --- |
| **Web 在线协作模式**（`BUILD_TARGET=web`） | 团队日常协同 / 内网统一访问 | 纯浏览器运行（`onlineOnly`），免装客户端，HTTP 调试经后端代理转发并带 SSRF 白名单防护 |
| **Tauri 桌面客户端**（Windows / macOS / Linux） | 个人开发者 / 混合办公团队 | Rust 原生 HTTP 引擎（`reqwest` + `rustls`），支持 **离线 / 在线** 无缝切换、本地 HTTP/WS/SSE Mock 与本机 MCP 服务 |
| **纯净离线桌面版**（`APIKEEL_CLEAN_BUILD=true`） | 严格物理隔离单机环境 | 强制 `offlineOnly` 纯离线模式，隐藏登录入口与官方外链，支持自定义品牌名称 |
| **内网离线热更新套件**（`deploy/intranet/`） | 无外网 Linux 服务器（如麒麟 V10 x86_64） | Docker 运行底座固定 + 宿主机只读挂载热更新，日常仅需传输 **0.35 MB ~ 11.2 MB** 代码补丁包，3 秒升级并支持一键回滚 |

---

## 核心特性

### 1. 接口设计、多协议调试与文档导出
- **HTTP / REST 调试**：支持连接池与 keep-alive 连接复用、结构化 TLS 证书错误诊断、Query / Header / JSON / FormData / Urlencoded / Raw / Binary 多种请求体，以及 Cookie 与重定向控制。
- **WebSocket & SSE**：支持全双工 WebSocket 调试以及 Server-Sent Events（SSE）流式响应实时查看。
- **环境、变量与脚本**：项目级与环境级变量管理、公共请求头、请求前/请求后脚本执行（桌面端基于 Rust `rquickjs` 沙箱，Web 端基于 Worker）。
- **导入导出与加密分享**：支持 **OpenAPI 3.x**、**Postman**、**ApiKeel JSON**、**HTML**、**Word (.docx)**、**Markdown** 导入或导出；支持将已完成响应保存为多条命名示例（同一状态码支持多个示例）；支持生成带密码的在线分享链接及单文件离线分享页。

### 2. OpenAPI 3.1 自动同步与「文档 / 调试」分离
- **定时与手动同步**：内置 `croner` 调度器，支持单项目错峰调度与全局并发上限控制（`OPENAPI_SYNC_MAX_CONCURRENCY`），以及同步失败 Webhook 告警。
- **精细化 OpenAPI 3.1 渲染**：支持字段约束详情、树形 Schema 展示、中文接口标题优先解析，导入/同步时自动保留目录分组与 URL 前缀。
- **受管文档只读保护 + 独立调试用例**：自动同步目录与文档（`syncMeta.managed`）严格只读，防止手工误改引发同步冲突；成员可独立维护个人/团队可编辑调试用例（`DocDebugCase`），项目管理员可维护持久化人工补充说明（`DocManualNote`），定时同步绝不覆盖。

### 3. 灵活报文外框（Envelope）与三层报文封装
- 原生支持企业常见 **三层报文结构**（`commonHeader` / `bizHeader` / `bizBody`）及 **自定义外框模板**。
- 支持静态、模板与脚本型自定义变量、联动 HTTP 请求头、自动识别已封装报文防重复加壳，并与服务端 Mock 响应外框保持完全一致。

### 4. 双端 Mock 引擎（内网服务端 Mock + 桌面本地 Mock）
- **内网服务端 HTTP Mock**：统一入口 `/api/mock/:projectId/...`，支持项目级开关与可选 `x-mock-token` / `?_mockToken=` 鉴权。
  - **三级命中优先级**：`已启用的 HTTP Mock 节点 > 调试页保存的响应示例（默认 Mock 或请求头 x-mock-case 指定） > 文档响应字段自动生成`。
  - **入参条件分支与动态变量回显**：支持按 Body / Query / Header / Path 字段条件命中不同报文；支持 `{{$body.*}}`、`{{$query.*}}`、`{{$header.*}}`、`{{$path.*}}`、`{{$reqSeqNo}}`、`{{$isoTime}}`、`{{$uuid}}`、`{{$randomInt}}` 以及默认值回退 `{{变量 | 默认值}}`。
  - **目录归类与可观测性**：HTTP / WebSocket Mock 规则归类于专用 Mock 目录，支持三层响应外框自动封装、响应头 `X-Mock-Source` / `X-Mock-Rule` 命中追踪与近 7 天调用日志。
- **桌面端本地 Mock**：基于 Rust `axum` 提供本机 HTTP / WebSocket / SSE Mock 服务。
- 详细教程见 [服务端 Mock 使用说明](./docs/mock-guide.md)（应用内也可直接打开查看）。

### 5. 内置 AI Agent 与本机 MCP 服务
- **内置 AI Agent**：辅助接口设计、测试与问题排查，支持自定义大语言模型（**DeepSeek** 或任意 **OpenAI 兼容接口**），可在离线或企业内网环境下独立使用。
- **本机 MCP 服务（桌面端）**：内置 Model Context Protocol 服务，支持固定端口、访问令牌校验、**只读模式**及删除/覆盖操作二次保护，让 Codex 等本地 AI 工具安全调用 ApiKeel 离线接口数据。

### 6. 团队-模块协作、变更订阅与互动公告
- **团队-模块（Team-Module）工作空间与 RBAC**：支持无限团队与成员；模块归属主团队，支持开启 **跨团队公开只读**、添加协防团队与直属成员授权（`admin` / `readAndWrite` / `readOnly`），内置 RBAC 路由角色控制、回收站恢复与操作历史追踪。
- **API 变更历史与多级订阅**：自动记录接口变更明细，支持按 **模块 / 目录 / 单接口** 订阅，并按 **全部变更 / 结构变更 / 破坏性变更** 分级过滤，实时投递至站内消息收件箱。
- **系统与团队公告 + 在线协作填表**：
  - 支持草稿 / 立即发布 / 定时发布 / 撤回，可定向推送给 **全员 / 指定团队 / 指定成员**。
  - 支持可延后顶部强制横幅、强弹窗确认、已读/已确认/有问题反馈统计，以及磁盘持久化大附件（默认上限 200 MB，可配置）。
  - **交互式可填报表格**：支持在公告中嵌入结构化协作表格，自定义展示列与填报列（文本、多行文本、单选、多选、日期、数字、布尔）、按行指定答复人、支持多人填报或单人认领，并支持一键汇总导出。

### 7. 企业级安全基线与多语言支持
- **全模式强制鉴权与请求防篡改**：无论 `user` 还是 `official` 部署模式，所有非公开接口均强制校验 JWT；关键接口配备 SHA-256 防篡改签名与 nonce 防重放（支持配置 `REQ_SIGN_TTL_MS` 适配内网时钟偏差）；登出与切换账号时自动彻底清理状态与页签。
- **强密码策略与初始改密**：内置强默认初始密码（`ApiKeel@2026`，支持 `DEFAULT_USER_PASSWORD` 覆盖）、密码复杂度校验、首次登录或管理员重置密码后强制弹窗改密，并附带宿主机运维重置脚本 `./reset_admin_password.sh`。
- **SSRF 防护与精细限流**：代理与 OpenAPI 同步统一校验目标 URL，禁止访问本机回环、云元数据与数据库主机，私网网段须通过 `PROXY_ALLOWED_PRIVATE_HOSTS` 显式放行；限流按路由隔离并准确识别反向代理真实客户端 IP（`TRUST_PROXY_HOPS`）。
- **离线优先与 4 种界面语言**：本地 IndexedDB 持久化并支持离线/在线数据双向转换；完整支持 **简体中文**、**繁體中文**、**English**、**日本語**。

---

## 界面预览

### AI Agent 辅助设计调试
![AI Agent](./docs/zh/agent_zh.gif)

### SSE 流式响应与 Mock
![SSE 与 Mock](./docs/zh/sse_zh.gif)

<details>
<summary><strong>更多界面截图：同步接口文档与内网服务端 Mock</strong></summary>

#### 接口文档页复制 Mock 地址与一键创建 Mock 规则
![同步接口与一键创建 Mock](./docs/images/mock/synced-api-doc-mock.png)

#### 项目级服务端 Mock 与三层响应外框配置
![Mock 服务配置](./docs/images/mock/mock-service-config.png)

#### HTTP Mock 节点按入参条件分支匹配
![HTTP Mock 条件分支](./docs/images/mock/mock-node-condition.png)

</details>

---

## 客户端下载

从 GitHub Releases 获取各平台预编译桌面安装包：

| 平台 | 安装包类型 | 下载地址 |
| --- | --- | --- |
| **Windows** | NSIS `.exe` / MSI `.msi` / MSIX | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |
| **macOS** | `.dmg` / `.app` | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |
| **Linux** | `.deb` / `.AppImage` / `.rpm` | [GitHub Releases](https://github.com/HaibinZhang1/apiKeel/releases) |

> **旧版 Electron 客户端升级提示（< v0.9.82）：** 从 **v0.9.82** 起桌面客户端已全面重构为 **Tauri v2 + Rust**。由旧 Electron 版本升级时，请先在 **设置 → 本地数据 → 数据备份/导出** 中备份本地数据，直接下载安装新版后再恢复备份；后续升级将通过带签名的 Tauri 更新源自动完成。

---

## 部署指南

### 1. Docker Compose 一键部署

#### 环境要求
- Docker 与 Docker Compose v2

#### 首次部署

```bash
git clone https://github.com/HaibinZhang1/apiKeel.git
cd apiKeel

cp .env.example .env
# 编辑 .env，配置 MONGO_ROOT_PASSWORD、PROXY_ALLOWED_PRIVATE_HOSTS 等参数

# 使用国内加速镜像源（推荐国内服务器）
docker compose -f docker-compose.yml -f docker-compose.cn.yml pull
docker compose -f docker-compose.yml -f docker-compose.cn.yml up -d

# 或使用默认镜像源
# docker compose pull && docker compose up -d

# 验证服务健康状态
curl http://localhost
curl http://localhost/api/health
```

#### 首次登录与成员开号
1. 浏览器访问 `http://<服务器地址>`（或在桌面端右上角切换为 **在线/互联网模式** 并配置服务器地址）。
2. 使用内置管理员账号登录：
   - **用户名**：`admin`
   - **默认初始密码**：`ApiKeel@2026`（首次启动前可通过 `.env` 的 `DEFAULT_USER_PASSWORD` 自定义）
3. **首次登录强制改密**：系统会要求立即修改初始密码（8~64 位，至少包含大写字母、小写字母、数字、特殊字符中的 3 类，不含空白字符）。
4. 进入 **后台管理 → 用户管理** 为团队成员创建账号并分配团队或角色。
5. 如忘记管理员密码，可在宿主机项目目录执行 `./reset_admin_password.sh` 进行安全重置。

#### 在线版本更新与快照回滚

```bash
chmod +x update.sh rollback.sh

# 推荐使用脚本更新（自动记录版本快照；国内服务器加 --cn）
./update.sh --cn

# 精确回滚到最近一次 update.sh 留存的快照
./rollback.sh --previous --cn

# 或回滚到指定快照文件
./rollback.sh --file current_versions_20260122_120000.txt --cn
```

<details>
<summary><strong>阿里云 ECS 快速部署示例（Alibaba Cloud Linux 3，2核 2G 起）</strong></summary>

![阿里云购买](./docs/aliyun/aliyun_buy.gif)

```bash
# 安装 Docker 与 Compose 插件
sudo wget -O /etc/yum.repos.d/docker-ce.repo http://mirrors.cloud.aliyuncs.com/docker-ce/linux/centos/docker-ce.repo
sudo sed -i 's|https://mirrors.aliyun.com|http://mirrors.cloud.aliyuncs.com|g' /etc/yum.repos.d/docker-ce.repo
sudo dnf -y install dnf-plugin-releasever-adapter --repo alinux3-plus
sudo dnf -y install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo systemctl enable --now docker

# 拉取代码并启动（请自行修改数据库密码）
sudo dnf install -y git
git clone https://github.com/HaibinZhang1/apiKeel.git
cd apiKeel
cp .env.example .env
# 编辑 .env 设置强密码 MONGO_ROOT_PASSWORD

docker compose -f docker-compose.yml -f docker-compose.cn.yml pull
docker compose -f docker-compose.yml -f docker-compose.cn.yml up -d
curl -i http://localhost/api/health
```

![阿里云部署](./docs/aliyun/aliyun_linux.gif)

</details>

### 2. 内网离线部署与轻量热更新（无外网环境）

针对无法访问公网的企业内网服务器（如 **Kylin Linux Advanced Server V10 x86_64**），仓库提供 **“Docker 运行底座不变 + 宿主机只读挂载业务代码热补丁”** 方案（`deploy/intranet/`）：

- **首次全量离线安装包**（约 360 MB，含 `mongo:6` + `server` + `web`，剔除公网官网容器，默认仅对外暴露 `APP_PORT=18080`）：
  ```bash
  ./scripts/build-intranet-bundle.sh
  ```
- **日常轻量热更新补丁包**（开发机无需 Docker，3~10 秒生成）：
  ```bash
  ./scripts/build-intranet-patch.sh server   # 仅后端（~0.35 MB，仅重启 server）
  ./scripts/build-intranet-patch.sh web      # 仅前端（~10.8 MB，静态直挂零停机）
  ./scripts/build-intranet-patch.sh nginx    # 仅 Nginx 配置（< 5 KB）
  ./scripts/build-intranet-patch.sh all      # 前后端 + Nginx（~11.2 MB）
  ```
- **后端新增 npm 依赖时的底座升级包**（仅重打 `server` 镜像，约 45 MB，无需重传 MongoDB）：
  ```bash
  ./scripts/build-intranet-bundle.sh --server-only
  ```
- **内网服务器一键更新与回滚**（内置 SHA-256 校验、后端依赖指纹防漂移检测、自动留存最近 10 份历史备份）：
  ```bash
  cd /app/ApiKeel
  ./apply-patch.sh /app/apikeel-patch-all-*.tar.gz
  ./apply-patch.sh --status
  ./apply-patch.sh --rollback
  ```

完整架构与运维步骤详见 [docs/intranet-hot-deploy.md](./docs/intranet-hot-deploy.md) 与 [deploy/intranet/README.md](./deploy/intranet/README.md)。

### 3. 关键服务端环境变量速查

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `MONGODB_URI` | `mongodb://localhost:27017/apikeel` | MongoDB 连接串（可选配 `MONGODB_USER` / `MONGODB_PASS` / `MONGODB_AUTH_SOURCE`） |
| `DEPLOYMENT_TYPE` | `user` | `user`（基于团队/模块角色，仍强制校验 JWT）或 `official`（严格 RBAC 路由表 + 多域名官网模式） |
| `PROXY_ALLOWED_PRIVATE_HOSTS` | *(空)* | 允许 HTTP 在线调试代理与 OpenAPI 同步访问的内网测试网段白名单（逗号分隔，支持精准 IP / 前缀 `*` / CIDR） |
| `PROXY_REQUIRE_AUTH` | `false`（内网包为 `true`） | 为 `true` 时必须登录才可调用 `/api/proxy/http` |
| `REQ_SIGN_TTL_MS` | `60000`（内网包为 `0`） | 请求签名时间差窗口（毫秒）；设为 `0` 关闭时钟差限制（仍保留 SHA-256 校验与 nonce 防重放） |
| `OPENAPI_SYNC_MAX_CONCURRENCY` | `3` | OpenAPI 定时同步全局最大并发项目数（上限 `5`） |
| `DEFAULT_USER_PASSWORD` | `ApiKeel@2026` | 首次初始化及新建/导入用户的默认初始密码（首次登录强制改密） |
| `ALLOW_EMAIL_REGISTER` / `ALLOW_GUEST_LOGIN` | `false` | 是否开启邮箱自助注册 / 游客一键创建账号登录 |
| `TRUST_PROXY_HOPS` | `1` | 可信反向代理跳数，用于准确提取客户端真实 IP 与路由限流 |
| `ANNOUNCEMENT_ATTACHMENT_MAX_SIZE_MB` | `200` | 公告单个磁盘附件最大体积（MB，存储目录由 `UPLOAD_DIR` 控制） |

---

## 客户端本地构建

服务端部署完成后可直接通过浏览器访问；如需自行编译跨平台 Tauri 桌面客户端，请按以下步骤操作：

### 环境要求
- **Node.js**：`>= 22.12.0`
- **Rust**：`>= 1.85` 及目标平台原生编译工具链
- **macOS**：需安装 Xcode Command Line Tools（`xcode-select --install`）
- **Linux**：需安装 `libwebkit2gtk-4.1-dev`、`libssl-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev`、`patchelf`、`fakeroot`、`dpkg`
- 各平台安装包需在对应操作系统上原生构建（不支持跨平台打包安装包）。

### 安装与构建

```bash
git clone https://github.com/HaibinZhang1/apiKeel.git
cd apiKeel
npm ci && npm run bootstrap
```

> **提示（服务端地址）：** 打包完成后，用户可在应用内 **设置 → 应用配置 → 接口调用地址** 中随时修改后端地址，无需重新打包；如需修改编译期默认地址，可编辑 [packages/web/vite.config.ts](./packages/web/vite.config.ts) 中的 `defaultServerUrl`。

| 命令 | 说明 |
| --- | --- |
| `npm run web:build:local:pack` | 仅编译当前平台 Tauri 原生程序（不打安装包） |
| `npm run web:build:local:win` | 构建 Windows NSIS `.exe` 与 MSI `.msi` 安装包 |
| `npm run web:build:local:win:store` | 构建 Microsoft Store `.msix` 包（需要 Windows SDK） |
| `npm run web:build:local:mac` | 在 macOS 构建 `.dmg` / `.app` 安装包 |
| `npm run web:build:local:linux` | 在 Linux 构建 `.deb` / `.AppImage` 等安装包 |
| `npm run build:clean:pack` | 构建纯净离线版（`APIKEEL_CLEAN_BUILD=true`，支持 `build:clean:win/mac/linux` 及 `APIKEEL_BUILD_NAME` 自定义名称） |
| `npm run web:build` | 构建纯 Web 生产静态产物（输出至 `packages/web/dist/web`） |
| `npm run web:build:share` | 构建单文件离线分享页 |

Tauri 安装包输出在 `packages/web/src-tauri/target/release/bundle/`，Microsoft Store 包输出在 `packages/web/release/`。

<details>
<summary><strong>GitHub Actions 签名发版说明</strong></summary>

打标签发布（`v<版本号>` 须与 `packages/web/package.json` 保持一致）前，请在仓库配置密钥 `TAURI_SIGNING_PRIVATE_KEY`（如私钥加密另配 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）及变量 `TAURI_UPDATER_PUBLIC_KEY`（须与 `packages/web/src-tauri/tauri.conf.json` 一致）。`.github/workflows/build-tauri.yml` 会产出带签名的安装包与 MSIX 供验证发布并生成 `latest.json`。如需在修复 workflow 后重打已有标签，可从 `main` 分支手动触发 **Build Tauri** 并指定 `release_tag`。

</details>

---

## 架构与本地开发

### 多包目录结构

本项目采用多包结构（**非 npm workspaces**，根目录与各子包分别维护独立的 `package-lock.json`）：

| 目录 | 定位 | 技术栈 | 默认本地端口 |
| --- | --- | --- | --- |
| `packages/web` | 浏览器 Web 应用 + Tauri v2 桌面端 | Vue 3、TypeScript、Vite 8、Pinia、Element Plus、Monaco、Rust / Tauri 2 | `4000` |
| `packages/server` | 协作、RBAC、OpenAPI 同步、服务端 Mock 与代理后端 | Midway.js v3、Koa、Typegoose / MongoDB、`croner`、ESM | `7001` |
| `packages/website` | 官方网站 | Next.js 15（App Router）、React 19、Tailwind CSS v4、`next-intl` | `3000` |
| `deploy/` 与 `scripts/` | Docker 编排、内网离线全量包与热更新工具链 | Docker Compose、Nginx、MongoDB 6、Bash | `80` / `18080` |

### 快速启动

1. 准备 **Node.js >= 22.12.0** 与本地/远程 **MongoDB**（开发桌面端需额外安装 **Rust >= 1.85**）。
2. 安装依赖：
   ```bash
   git clone https://github.com/HaibinZhang1/apiKeel.git
   cd apiKeel

   # 安装根目录工具（npm-run-all）及 web / server 依赖
   npm ci && npm run bootstrap

   # 可选：如需开发官网
   npm --prefix packages/website ci
   ```
   *（若国内下载较慢，可取消根目录 `.npmrc` 中 `registry=https://registry.npmmirror.com` 的注释。）*
3. 按需复制 `.env.example` 为 `.env` 并配置 `MONGODB_URI`。
4. 启动开发服务：
   ```bash
   npm run dev        # 同时启动 Tauri 桌面端 (http://localhost:4000) 与后端 (http://localhost:7001)
   npm run dev:web    # 仅启动纯浏览器模式前端 (BUILD_TARGET=web, http://localhost:4000)
   npm run server:dev # 仅启动后端服务 (NODE_ENV=local, http://localhost:7001)
   ```

### 常用开发与验证命令

| 命令 | 说明 |
| --- | --- |
| `npm run dev` | 并行启动桌面端前端与后端开发服务 |
| `npm run dev:web` | 仅启动纯浏览器前端（`BUILD_TARGET=web`） |
| `npm run web:dev` | 仅启动 Tauri 桌面端 |
| `npm run server:dev` | 仅启动 Midway.js 后端（热重载） |
| `npm run web:type-check` | 运行 `packages/web` TypeScript 类型检查（`vue-tsc`） |
| `npm --prefix packages/web run test:native` | 运行 Rust 原生测试（`cargo test`，覆盖 HTTP/TLS/连接复用） |
| `npm --prefix packages/server run type-check` | 运行 `packages/server` TypeScript 类型检查 |
| `npm run server:lint` / `npm run server:lint:fix` | 使用 `mwts` 检查 / 修复后端代码风格 |
| `npm run server:build` | 编译后端至 `packages/server/dist` |
| `npm --prefix packages/website run dev` | 启动 Next.js 官网开发服务（`http://localhost:3000`） |

---

## 相关文档

- [服务端 Mock 使用说明](./docs/mock-guide.md) — 快速上手、条件分支、动态变量占位符与常见问题排查
- [内网离线部署与轻量热更新方案](./docs/intranet-hot-deploy.md) — 打包决策矩阵、热补丁流程与一键回滚说明
- [内网运维安装手册](./deploy/intranet/README.md) — 首次安装、防火墙放行、定时备份与数据库恢复
- [后端 API 接口清单](./packages/server/API.md) — REST 路由、参数 DTO 与守卫说明
- [开发者与 AI 代理协作指南](./AGENTS.md) — 核心架构边界、开发约定与发版检查清单
- [隐私政策](./PRIVACY_POLICY.md)

---

## 许可证

本项目采用 **MIT 许可证** 开源，详情请参阅 [LICENSE](./LICENSE)。

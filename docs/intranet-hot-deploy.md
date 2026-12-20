# 内网离线部署与轻量热更新方案（Docker 底座 + 补丁包）

> 本文档面向后续接手的开发与运维同学，说明本仓库在内网离线环境（如 **Kylin Linux Advanced Server V10 x86_64**）采用的 **“Docker 运行底座不变 + 业务产物目录只读挂载热更新”** 方案。
>
> **核心价值**：首次部署完成后，日常迭代修改前后端代码**无需重新构建或传输 350MB+ 的 Docker 镜像**，仅需在开发机 5 秒生成 **0.35MB~11MB** 的纯代码补丁包传进内网，3 秒热更新并支持一键回滚。

---

## 1. 架构原理与目录映射

全量离线安装包体积约 360MB，其中约 279MB 是长期无需升级的 `mongo:6` 镜像，其余为 Node.js / Nginx 基础运行层与生产 `node_modules`。

为兼顾 **Docker 环境隔离优势**（免去在麒麟宿主机安装/配置 MongoDB、Node.js、Nginx 及处理 `kysec` / glibc 兼容问题）与 **日常发版传输轻量化**，本仓库内网部署套件（`deploy/intranet/`）将业务编译产物抽离至宿主机 `/app/ApiKeel/app/` 并以只读方式挂载进容器：

| 宿主机路径（`/app/ApiKeel/`） | 容器内挂载点 | 权限标记 | 说明 |
| --- | --- | --- | --- |
| `./app/server-dist` | `apikeel-server:/app/dist` | `:ro,z` | 后端 TypeScript 编译产物（`packages/server/dist`），日常补丁约 **0.35 MB** |
| `./app/web-dist` | `apikeel-web:/usr/share/nginx/html` | `:ro,z` | 前端纯 Web 静态产物（`packages/web/dist/web`），日常补丁约 **10.8 MB** |
| `./app/nginx` | `apikeel-web:/etc/nginx/templates` | `:ro,z` | Nginx 配置模板目录（采用目录挂载而非单文件挂载，避免替换文件变更 inode 导致容器内失效） |
| `./app/VERSION` | 仅宿主机记录 | - | 当前热更新版本、构建时间与 Git Commit |
| `./app/DEPS_HASH` | 仅宿主机记录 | - | 当前底座镜像内置 `packages/server/package-lock.json` 的 SHA256 指纹（用于热更新依赖防漂移校验） |
| `./patches/` | 仅宿主机保存 | - | 每次热更新自动留存的旧版 `app/` 备份（默认保留最近 10 份，支持一键回滚） |
| `./backups/` | 仅宿主机保存 | - | `./backup-mongo.sh` 生成的 MongoDB 定时备份归档 |

> **端口与安全基线**：
> - 仅对外暴露 1 个非常用 Web 端口（默认 `18080`，可在 `.env` 修改 `APP_PORT`）；`mongo` 与 `server` 仅在 Docker 内部网络通信，不暴露宿主机端口。
> - 默认策略：`DEPLOYMENT_TYPE=user`、`REQ_SIGN_TTL_MS=0`（取消签名时钟差限制）、`PROXY_REQUIRE_AUTH=true`（代理需登录）、`ALLOW_GUEST_LOGIN=false`（隐藏并禁用游客登录）。

---

## 2. 发版决策矩阵：什么时候打“热补丁”？什么时候重打“底座镜像”？

| 改动类型 | 使用脚本 | 产出包体积 | 是否需要重启容器 |
| --- | --- | --- | --- |
| **仅改后端业务逻辑**（未动 `packages/server/package.json` 依赖） | `./scripts/build-intranet-patch.sh server` | **~0.35 MB** | 仅重启 `apikeel-server`（2~3 秒） |
| **仅改前端页面/交互**（无论是否新增前端 npm 依赖，因构建后全是静态资源） | `./scripts/build-intranet-patch.sh web` | **~10.8 MB** | **无需重启容器**（静态目录直挂秒级生效） |
| **仅改 Nginx 配置**（`packages/web/nginx.user.conf`） | `./scripts/build-intranet-patch.sh nginx` | **< 5 KB** | 仅重启 `apikeel-web`（1~2 秒） |
| **前后端代码同时改动**（未新增后端 npm 依赖） | `./scripts/build-intranet-patch.sh all` | **~11.2 MB** | 自动按需重启 `server` / `web` |
| **后端新增/升级了第三方 npm 依赖**（`packages/server/package-lock.json` 变更） | `./scripts/build-intranet-bundle.sh --server-only` | **~45 MB** | 重导 `apikeel-server` 镜像（无需重传 279MB 的 MongoDB） |
| **全新服务器首次安装**（或升级 MongoDB / Nginx 底座） | `./scripts/build-intranet-bundle.sh` | **~360 MB** | 全量导入 3 枚镜像并启动 |

> **依赖变更自动防呆**：`apply-patch.sh` 会在打后端补丁前自动比对补丁中的 `SERVER_DEPS_HASH` 与底座的 `app/DEPS_HASH`。如果有人改了后端 `package-lock.json` 却只打了热补丁，内网执行脚本会自动拦截并提示改用 `--server-only` 升级底座镜像，避免运行时报模块找不到。

---

## 3. 开发机打包命令速查

所有产物统一输出至 `release/` 目录（已在 `.gitignore` 与 `.dockerignore` 中忽略，不会污染 Git 或 Docker 构建上下文），并自动生成配套 `.sha256` 校验文件：

```bash
# 1. 首次部署：构建完整 linux/amd64 一键离线安装包（含 mongo:6 + server + web + app/）
./scripts/build-intranet-bundle.sh

# 2. 日常热更新（无需启动 Docker，本地 3~10 秒出包）
./scripts/build-intranet-patch.sh server   # 仅后端（~0.35 MB）
./scripts/build-intranet-patch.sh web      # 仅前端（~10.8 MB）
./scripts/build-intranet-patch.sh nginx    # 仅 Nginx 配置（< 5 KB）
./scripts/build-intranet-patch.sh all      # 前后端 + Nginx（~11.2 MB）

# 3. 后端新增第三方 npm 依赖时：仅重打后端底座镜像升级包（~45 MB，不带 MongoDB）
./scripts/build-intranet-bundle.sh --server-only
```

---

## 4. 内网服务器操作流程（`/app` -> `/app/ApiKeel`）

### 4.1 首次安装（仅执行一次）
将 `apikeel-intranet-v<版本>-linux-amd64.tar.gz` 与 `.sha256` 上传至内网 `/app/` 目录：

```bash
cd /app
sha256sum -c apikeel-intranet-v*-linux-amd64.tar.gz.sha256
tar -xzf apikeel-intranet-v*-linux-amd64.tar.gz
cd /app/ApiKeel
./install.sh
```

随后按提示编辑 `/app/ApiKeel/.env` 配置 `PROXY_ALLOWED_PRIVATE_HOSTS` 测试网段白名单并生效：

```bash
vi /app/ApiKeel/.env
cd /app/ApiKeel && docker compose up -d server
```

### 4.2 日常热更新（3 秒生效）
将补丁包（及 `.sha256`）上传至内网 `/app/` 目录后执行：

```bash
cd /app/ApiKeel
./apply-patch.sh /app/apikeel-patch-server-v0.9.87-YYYYMMDD-HHMMSS.tar.gz
```

脚本会自动完成：SHA256 校验 -> 依赖指纹检查 -> 备份当前 `app/` 至 `patches/` -> 原子目录替换 -> 按需精准重启 -> 健康检查等待。

### 4.3 一键回滚与状态查看

```bash
cd /app/ApiKeel
./apply-patch.sh --status          # 查看当前代码版本、底座依赖指纹与容器健康状态
./apply-patch.sh --list-backups    # 查看所有可回滚的历史备份
./apply-patch.sh --rollback        # 一键回滚到上一次热更新前的版本
./apply-patch.sh --rollback <名>   # 回滚到指定的历史备份目录
```

---

## 5. 相关脚本与配置文件清单

- [deploy/intranet/docker-compose.yml](../deploy/intranet/docker-compose.yml)：内网 3 容器编排与只读代码目录挂载配置
- [deploy/intranet/.env.example](../deploy/intranet/.env.example)：内网环境变量模板
- [deploy/intranet/install.sh](../deploy/intranet/install.sh)：内网首次一键安装与底座升级脚本
- [deploy/intranet/apply-patch.sh](../deploy/intranet/apply-patch.sh)：内网轻量热更新与一键回滚脚本
- [deploy/intranet/backup-mongo.sh](../deploy/intranet/backup-mongo.sh)：内置 MongoDB 定时备份脚本
- [deploy/intranet/uninstall.sh](../deploy/intranet/uninstall.sh)：安全停止与卸载脚本（默认保留 MongoDB 数据卷）
- [scripts/build-intranet-bundle.sh](../scripts/build-intranet-bundle.sh)：开发机全量/`--server-only` 离线镜像打包脚本
- [scripts/build-intranet-patch.sh](../scripts/build-intranet-patch.sh)：开发机轻量热更新补丁打包脚本
- [docs/mock-guide.md](./mock-guide.md)：面向开发与测试人员的服务端 Mock 使用说明（含截图与动态变量速查）

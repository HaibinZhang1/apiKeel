# ApiKeel 内网离线部署与热更新手册（Kylin Linux Advanced Server V10 x86_64）

## 1. 架构说明（Docker 底座 + 轻量热补丁）

本安装包采用 **“Docker 运行底座 + 宿主机代码目录只读挂载”** 方案：
- **首次安装**导入 3 枚镜像并启动底座（内置 MongoDB 6，已剔除公网官网 `website` 容器）；
- **后续日常改代码更新**无需重新传输 350MB+ 的 Docker 镜像，只需传入 **0.35MB~11MB** 的热更新补丁包执行 `./apply-patch.sh` 即可 3 秒完成升级并支持一键回滚。

| 容器名 | 镜像 | 对外端口 | 宿主机挂载热更目录 |
| --- | --- | --- | --- |
| `apikeel-web` | `apikeel/apikeel-web:<版本>` | **`18080` -> `80`**（可在 `.env` 修改 `APP_PORT`） | `./app/web-dist`（前端静态产物）、`./app/nginx`（Nginx 模板） |
| `apikeel-server` | `apikeel/apikeel-server:<版本>` | 仅内部通信（不暴露宿主机端口） | `./app/server-dist`（后端编译产物） |
| `apikeel-mongo` | `apikeel/apikeel-mongo:6` | 仅内部通信（不暴露宿主机端口） | Docker 命名卷 `apikeel_mongo_data` |

默认安全与内网适配策略：
- **部署模式**：`DEPLOYMENT_TYPE=user`（基于项目成员角色 `admin / readAndWrite / readOnly` 管理权限）
- **签名时间限制**：`REQ_SIGN_TTL_MS=0`（已取消客户端与服务器时钟差限制，仍保留 SHA-256 防篡改与 nonce 防重放）
- **代理鉴权**：`PROXY_REQUIRE_AUTH=true`（必须登录账号才可调用 `/api/proxy/http`）
- **账号入口**：`ALLOW_GUEST_LOGIN=false`、`ALLOW_EMAIL_REGISTER=false`（已彻底隐藏游客登录与邮箱注册，由管理员在后台统一开号）

---

## 2. 首次一键安装（安装包放 `/app`，安装目录 `/app/ApiKeel`）

1. 将全量离线安装包上传至服务器 `/app/` 目录并解压：
   ```bash
   cd /app
   sha256sum -c apikeel-intranet-v*.tar.gz.sha256
   tar -xzf apikeel-intranet-v*-linux-amd64.tar.gz
   ```
2. 执行一键安装脚本：
   ```bash
   cd /app/ApiKeel
   ./install.sh
   ```
3. 配置允许扫描和调试的 Spring Boot 测试网段白名单（**必须配置，否则私网 IP 会被 SSRF 防护拦截**）：
   ```bash
   vi /app/ApiKeel/.env
   # 示例（支持精确 IP、前缀*、CIDR 网段，多个用英文逗号分隔）：
   # PROXY_ALLOWED_PRIVATE_HOSTS=10.20.30.0/24,10.20.31.15
   ```
   保存后让后端容器加载新白名单：
   ```bash
   cd /app/ApiKeel && docker compose up -d server
   ```
4. 若服务器启用了 `firewalld`，放行 Web 端口（默认 `18080`）：
   ```bash
   firewall-cmd --permanent --add-port=18080/tcp
   firewall-cmd --reload
   ```
5. 浏览器访问 `http://<服务器IP>:18080`：
   - 初始管理员账号：`admin`，默认初始密码：`ApiKeel@2026`（可通过 `/app/ApiKeel/.env` 中的 `DEFAULT_USER_PASSWORD` 在首次初始化前自定义）
   - **首次登录将强制要求修改密码**（8~64 位，至少包含大写字母、小写字母、数字、特殊字符中的 3 类，不含空白字符），修改完成后可在「后台管理 -> 用户管理」为团队成员创建账号。

---

## 3. 日常轻量热更新（推荐，0.35MB~11MB 补丁包）

以后研发仅修改业务代码时，无需重传全量镜像包，只需将研发提供的 `apikeel-patch-*.tar.gz`（及 `.sha256`）上传至 `/app/` 目录，在 `/app/ApiKeel` 执行：

```bash
cd /app/ApiKeel
./apply-patch.sh /app/apikeel-patch-server-v0.9.87-YYYYMMDD-HHMMSS.tar.gz
```

更新特性：
- **仅改前端代码（~10.8 MB）**：直接原子替换 `./app/web-dist`，**无需重启容器**，秒级生效；
- **仅改后端代码（~0.35 MB）**：原子替换 `./app/server-dist` 并仅重启 `apikeel-server`（2~3 秒）且自动做健康检查；
- **自动备份 & 一键回滚**：每次更新前自动备份当前 `./app/` 至 `./patches/`（默认保留最近 10 份）：
  ```bash
  ./apply-patch.sh --rollback        # 一键回退到上一版本
  ./apply-patch.sh --list-backups    # 查看所有历史备份
  ./apply-patch.sh --status          # 查看当前版本、底座依赖指纹与容器状态
  ```
- **后端新增 npm 依赖自动防护**：若 `apply-patch.sh` 提示后端第三方依赖指纹（`DEPS_HASH`）变化，请使用研发通过 `./scripts/build-intranet-bundle.sh --server-only` 打出的后端底座升级包（约 45MB，不含 MongoDB）解压后重新运行 `./install.sh`（自动保留 `.env` 与全部数据）。

---

## 4. 修改对外访问端口

若 `18080` 端口已被占用或需要改为其他端口（例如 `28080`）：
```bash
vi /app/ApiKeel/.env          # 修改 APP_PORT=28080
cd /app/ApiKeel && docker compose up -d web
```

---

## 5. 日常运维、定时备份与数据恢复

| 操作 | 命令（在 `/app/ApiKeel` 下执行） |
| --- | --- |
| 查看服务状态 | `docker compose ps` |
| 查看当前代码与补丁版本 | `./apply-patch.sh --status` |
| 查看后端实时日志 | `docker compose logs -f --tail=100 server` |
| 重启服务 | `docker compose restart` |
| 备份数据库 | `./backup-mongo.sh`（产物在 `/app/ApiKeel/backups/`） |
| 重置管理员密码 | `./reset_admin_password.sh` |
| 停止服务（保留数据） | `./uninstall.sh` |
| 彻底卸载（删除数据） | `./uninstall.sh --purge-data` |

### 建议配置每日凌晨定时备份（crontab）
```bash
crontab -e
# 每天 03:00 自动备份 MongoDB（默认保留最近 14 份）
0 3 * * * /app/ApiKeel/backup-mongo.sh >> /app/ApiKeel/backups/backup.log 2>&1
```

### 从备份恢复数据库示例
```bash
cd /app/ApiKeel && source .env
docker exec -i apikeel-mongo mongorestore \
  --username "$MONGO_ROOT_USERNAME" \
  --password "$MONGO_ROOT_PASSWORD" \
  --authenticationDatabase admin \
  --drop --archive --gzip < /app/ApiKeel/backups/apikeel-mongo-YYYYMMDD-HHMMSS.archive.gz
```

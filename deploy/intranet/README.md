# ApiKeel 内网离线部署手册（Kylin Linux Advanced Server V10 x86_64）

## 1. 部署拓扑与端口说明

本安装包内置以下 3 个容器（已移除公网官网 `website` 容器）：

| 容器名 | 镜像 | 对外端口 | 说明 |
| --- | --- | --- | --- |
| `apikeel-web` | `apikeel/apikeel-web:<版本>` | **`18080` -> `80`**（可在 `.env` 修改 `APP_PORT`） | 前端静态资源 + Nginx `/api/` 反代 |
| `apikeel-server` | `apikeel/apikeel-server:<版本>` | 仅内部通信（不暴露宿主机端口） | Midway.js 后端、OpenAPI 定时同步与代理 |
| `apikeel-mongo` | `apikeel/apikeel-mongo:6` | 仅内部通信（不暴露宿主机端口） | 内置 MongoDB 6 数据库（数据持久化在 Docker 命名卷） |

默认安全与内网适配策略：
- **部署模式**：`DEPLOYMENT_TYPE=user`（基于项目成员角色 `admin / readAndWrite / readOnly` 管理权限）
- **签名时间限制**：`REQ_SIGN_TTL_MS=0`（已取消客户端与服务器时钟差限制，仍保留 SHA-256 防篡改与 nonce 防重放）
- **代理鉴权**：`PROXY_REQUIRE_AUTH=true`（必须登录账号才可调用 `/api/proxy/http`）
- **账号入口**：`ALLOW_GUEST_LOGIN=false`、`ALLOW_EMAIL_REGISTER=false`（已彻底隐藏游客登录与邮箱注册，由管理员在后台统一开号）

---

## 2. 一键安装步骤（安装包放 `/app`，安装目录 `/app/ApiKeel`）

1. 将离线安装包上传至服务器 `/app/` 目录：
   ```bash
   cd /app
   # 可选：校验安装包完整性
   sha256sum -c apikeel-intranet-v*.tar.gz.sha256
   # 解压到 /app/ApiKeel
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
   保存后热更新后端容器：
   ```bash
   cd /app/ApiKeel && docker compose up -d server
   ```
4. 若服务器启用了 `firewalld`，放行 Web 端口（默认 `18080`）：
   ```bash
   firewall-cmd --permanent --add-port=18080/tcp
   firewall-cmd --reload
   ```
5. 浏览器访问 `http://<服务器IP>:18080`：
   - 初始管理员账号：`admin`，密码：`111111`
   - **请登录后第一时间修改 `admin` 密码**，并在「后台管理 -> 用户管理」为团队成员创建账号。

---

## 3. 修改对外访问端口

若 `18080` 端口已被占用或需要改为其他端口（例如 `28080`）：
```bash
vi /app/ApiKeel/.env          # 修改 APP_PORT=28080
cd /app/ApiKeel && docker compose up -d web
```

---

## 4. 日常运维、升级与备份

| 操作 | 命令（在 `/app/ApiKeel` 下执行） |
| --- | --- |
| 查看服务状态 | `docker compose ps` |
| 查看后端实时日志 | `docker compose logs -f --tail=100 server` |
| 重启服务 | `docker compose restart` |
| 备份数据库 | `./backup-mongo.sh`（产物在 `/app/ApiKeel/backups/`） |
| 重置管理员密码 | `./reset_admin_password.sh` |
| 停止服务（保留数据） | `./uninstall.sh` |
| 彻底卸载（删除数据） | `./uninstall.sh --purge-data` |

### 版本升级
直接将新版本 `.tar.gz` 上传到 `/app/` 解压覆盖后再次执行 `/app/ApiKeel/install.sh`：
- 脚本会**保留已有的 `/app/ApiKeel/.env`（数据库密码、白名单、端口不变）**和 MongoDB 数据卷，自动导入新版镜像并平滑重建容器。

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

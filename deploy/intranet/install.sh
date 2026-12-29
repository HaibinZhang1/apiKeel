#!/usr/bin/env bash
set -euo pipefail

# ApiKeel 内网离线一键安装 / 底座镜像升级脚本（目标：Kylin Linux Advanced Server V10 x86_64）
# 架构模式：Docker 运行底座 + 宿主机 ./app/ 热补丁目录挂载
# 约定：安装包放于 /app 目录，默认安装目录为 /app/ApiKeel

DEFAULT_INSTALL_DIR="${INSTALL_DIR:-/app/ApiKeel}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

info()  { printf '\033[1;34m[INFO]\033[0m %s\n' "$*"; }
ok()    { printf '\033[1;32m[OK]\033[0m   %s\n' "$*"; }
warn()  { printf '\033[1;33m[WARN]\033[0m %s\n' "$*"; }
fail()  { printf '\033[1;31m[ERR]\033[0m  %s\n' "$*" >&2; exit 1; }

generate_random_password() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -base64 32 | tr -dc 'A-Za-z0-9' | head -c 24
  else
    LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 24
  fi
}

check_port_available() {
  local port="$1"
  # 若端口由已运行的 apikeel-web 占用，视为升级重启场景，允许继续
  if docker ps --filter "name=^/apikeel-web$" --format '{{.Ports}}' 2>/dev/null | grep -q ":${port}->80/tcp"; then
    return 0
  fi
  if command -v ss >/dev/null 2>&1; then
    if ss -tlnH 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\.)${port}$"; then
      return 1
    fi
  elif command -v netstat >/dev/null 2>&1; then
    if netstat -tln 2>/dev/null | awk '{print $4}' | grep -Eq "(:|\\.)${port}$"; then
      return 1
    fi
  fi
  return 0
}

get_host_ip() {
  hostname -I 2>/dev/null | awk '{print $1}' || echo "<服务器IP>"
}

# 1. 环境预检
info "正在校验目标服务器运行环境..."
ARCH="$(uname -m)"
if [[ "$ARCH" != "x86_64" && "$ARCH" != "amd64" ]]; then
  warn "检测到当前主机架构为 ${ARCH}，本离线包仅针对 x86_64 (linux/amd64) 构建！"
fi

if [[ -r /proc/cpuinfo ]] && ! grep -qm1 -w "avx" /proc/cpuinfo; then
  fail "当前 CPU 未检测到 AVX 指令集，内置 MongoDB 6 无法启动，请先在虚拟化平台开启 CPU 透传 (host-passthrough)"
fi

command -v docker >/dev/null 2>&1 || fail "未检测到 docker 命令，请先安装 Docker"
docker info >/dev/null 2>&1 || fail "Docker 服务未运行或当前用户无权限执行 docker，请检查 systemctl status docker"
docker compose version >/dev/null 2>&1 || fail "未检测到 docker compose 插件（请确认已安装 docker-compose-plugin）"
ok "Docker 与 Docker Compose 环境校验通过（$(docker --version) / $(docker compose version --short)）"

# 2. 对齐目标安装路径（默认 /app/ApiKeel）
TARGET_DIR="$DEFAULT_INSTALL_DIR"
if [[ "$SCRIPT_DIR" != "$TARGET_DIR" ]]; then
  info "当前目录为 ${SCRIPT_DIR}，正在同步部署文件至 ${TARGET_DIR} ..."
  mkdir -p "$TARGET_DIR/images" "$TARGET_DIR/backups" "$TARGET_DIR/patches"
  # 若目标目录已存在旧版热部署代码目录，先自动备份再更新
  if [[ -d "$TARGET_DIR/app" ]]; then
    BACKUP_NAME="pre-install-$(date +%Y%m%d-%H%M%S)"
    cp -a "$TARGET_DIR/app" "$TARGET_DIR/patches/${BACKUP_NAME}"
    echo "${BACKUP_NAME}" > "$TARGET_DIR/patches/.latest_backup"
    ok "已备份原有 app/ 目录至 ${TARGET_DIR}/patches/${BACKUP_NAME}"
  fi
  cp -f "$SCRIPT_DIR/docker-compose.yml" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/.env.example" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/install.sh" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/apply-patch.sh" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/backup-mongo.sh" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/uninstall.sh" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/README.md" "$TARGET_DIR/"
  [[ -f "$SCRIPT_DIR/reset_admin_password.sh" ]] && cp -f "$SCRIPT_DIR/reset_admin_password.sh" "$TARGET_DIR/"
  cp -f "$SCRIPT_DIR/images/"* "$TARGET_DIR/images/"
  if [[ -d "$SCRIPT_DIR/app" ]]; then
    rm -rf "$TARGET_DIR/app.new"
    cp -a "$SCRIPT_DIR/app" "$TARGET_DIR/app.new"
    rm -rf "$TARGET_DIR/app"
    mv "$TARGET_DIR/app.new" "$TARGET_DIR/app"
  fi
  chmod +x "$TARGET_DIR/"*.sh
else
  mkdir -p "$TARGET_DIR/backups" "$TARGET_DIR/patches"
fi

cd "$TARGET_DIR"
ok "安装目录就绪：${TARGET_DIR}"

# 校验热更新挂载目录完整并赋予容器只读权限
[[ -d "app/server-dist" ]] || fail "缺少 ${TARGET_DIR}/app/server-dist 目录，请检查安装包是否完整"
[[ -d "app/web-dist" ]] || fail "缺少 ${TARGET_DIR}/app/web-dist 目录，请检查安装包是否完整"
[[ -f "app/nginx/nginx.user.conf" ]] || fail "缺少 ${TARGET_DIR}/app/nginx/nginx.user.conf，请检查安装包是否完整"
chmod -R a+rX "${TARGET_DIR}/app"

# 检查目标目录所在分区剩余空间（建议至少 5GB）
AVAIL_KB="$(df -Pk "$TARGET_DIR" | awk 'NR==2 {print $4}')"
if [[ -n "$AVAIL_KB" && "$AVAIL_KB" -lt 5242880 ]]; then
  warn "磁盘剩余空间不足 5GB（当前约 $((AVAIL_KB / 1024)) MB），建议先清理磁盘后再继续"
fi

# 3. 校验并导入离线镜像
if [[ -f "images/SHA256SUMS" ]] && command -v sha256sum >/dev/null 2>&1; then
  info "正在校验离线镜像完整性 (SHA256)..."
  (cd images && sha256sum -c SHA256SUMS) || fail "离线镜像 SHA256 校验失败，请重新上传安装包"
  ok "离线镜像校验通过"
fi

shopt -s nullglob
IMAGE_TARS=(images/*.tar)
shopt -u nullglob
if [[ ${#IMAGE_TARS[@]} -eq 0 ]]; then
  fail "未在 ${TARGET_DIR}/images/ 下找到离线镜像 .tar 文件"
fi

for tar_file in "${IMAGE_TARS[@]}"; do
  info "正在导入镜像：${tar_file} ..."
  docker load -i "$tar_file"
done
ok "全部离线镜像导入完成"

# 4. 初始化或保留 .env 配置
if [[ ! -f ".env" ]]; then
  cp .env.example .env
  GEN_PWD="$(generate_random_password)"
  sed -i "s/^MONGO_ROOT_PASSWORD=.*/MONGO_ROOT_PASSWORD=${GEN_PWD}/" .env
  chmod 600 .env
  ok "已首次生成 ${TARGET_DIR}/.env（已自动生成 24 位随机 MongoDB 密码）"
else
  # 升级场景：保留原有数据库密码、白名单与端口配置，仅同步新版本号
  NEW_VER="$(grep -E '^APIKEEL_VERSION=' .env.example | cut -d= -f2- || true)"
  if [[ -n "$NEW_VER" ]]; then
    if grep -qE '^APIKEEL_VERSION=' .env; then
      sed -i "s/^APIKEEL_VERSION=.*/APIKEEL_VERSION=${NEW_VER}/" .env
    else
      echo "APIKEEL_VERSION=${NEW_VER}" >> .env
    fi
  fi
  ok "检测到已有 ${TARGET_DIR}/.env，保留原有配置并同步镜像版本至 ${NEW_VER:-当前}"
fi

# 读取关键配置
set -a
# shellcheck disable=SC1091
source .env
set +a

APP_PORT="${APP_PORT:-18080}"
if ! check_port_available "$APP_PORT"; then
  fail "端口 ${APP_PORT} 已被宿主机其他进程占用！请编辑 ${TARGET_DIR}/.env 修改 APP_PORT 后重新执行 ./install.sh"
fi

# 5. 启动服务并等待健康检查就绪
info "正在启动 ApiKeel 服务栈（mongo / server / web）..."
docker compose up -d

wait_healthy() {
  local container="$1"
  local timeout_sec="$2"
  local elapsed=0
  while (( elapsed < timeout_sec )); do
    local status
    status="$(docker inspect --format='{{if .State.Health}}{{.State.Health.Status}}{{else}}{{.State.Status}}{{end}}' "$container" 2>/dev/null || echo "missing")"
    if [[ "$status" == "healthy" ]]; then
      ok "容器 ${container} 已就绪 (healthy)"
      return 0
    fi
    if [[ "$status" == "exited" || "$status" == "dead" ]]; then
      docker compose logs --tail=60 "$container" || true
      fail "容器 ${container} 启动异常（状态：${status}）"
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  docker compose logs --tail=60 "$container" || true
  fail "等待容器 ${container} 健康检查超时（${timeout_sec}s）"
}

wait_healthy "apikeel-mongo" 90
wait_healthy "apikeel-server" 90
wait_healthy "apikeel-web" 60

HOST_IP="$(get_host_ip)"
echo ""
echo "============================================================"
ok "ApiKeel 内网部署完成！（Docker 底座 + 热补丁模式）"
echo "============================================================"
echo "  安装目录    : ${TARGET_DIR}"
echo "  访问地址    : http://${HOST_IP}:${APP_PORT}"
echo "  默认管理员  : admin / ${DEFAULT_USER_PASSWORD:-ApiKeel@2026}（首次登录将强制修改密码）"
echo "  安全策略    : 签名时间限制已取消 | 代理需登录 | 游客登录已隐藏"
echo "------------------------------------------------------------"
if [[ -z "${PROXY_ALLOWED_PRIVATE_HOSTS:-}" ]]; then
  warn "尚未配置测试服务白名单 PROXY_ALLOWED_PRIVATE_HOSTS，无法扫描/调试内网 Spring Boot！"
  echo "  请编辑 ${TARGET_DIR}/.env 配置测试网段（示例：PROXY_ALLOWED_PRIVATE_HOSTS=10.20.30.0/24）"
  echo "  然后执行：cd ${TARGET_DIR} && docker compose up -d server"
fi
echo "  如已开启 firewalld，请放行端口："
echo "    firewall-cmd --permanent --add-port=${APP_PORT}/tcp && firewall-cmd --reload"
echo "  后续日常代码热更新（无需重传 350MB+ 镜像，仅传 0.35MB~11MB 补丁包）："
echo "    应用补丁 : ./apply-patch.sh /app/apikeel-patch-<scope>-<时间>.tar.gz"
echo "    一键回滚 : ./apply-patch.sh --rollback"
echo "    查看版本 : ./apply-patch.sh --status"
echo "  常用运维命令（在 ${TARGET_DIR} 下执行）："
echo "    查看状态 : docker compose ps"
echo "    查看日志 : docker compose logs -f server"
echo "    数据备份 : ./backup-mongo.sh"
echo "    重置密码 : ./reset_admin_password.sh"
echo "============================================================"

#!/usr/bin/env bash
set -euo pipefail

# 构建 ApiKeel 内网轻量热更新补丁包（无需 Docker，本地 3~10 秒出包）
# 适用于日常业务代码修改，配合内网 /app/ApiKeel/apply-patch.sh 使用：
#   - server : 约 0.35 MB（仅替换后端 dist 并重启 server）
#   - web    : 约 10.8 MB（仅替换前端静态资源，Nginx 目录直挂免重启秒级生效）
#   - nginx  : < 5 KB（仅替换 Nginx 模板并重启 web）
#   - all    : 约 11.2 MB（前后端 + Nginx 一起更新，默认）
#
# 用法：
#   ./scripts/build-intranet-patch.sh [server|web|nginx|all] [--skip-build]

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

SCOPE="all"
SKIP_BUILD=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    server|web|nginx|all)
      SCOPE="$1"
      shift
      ;;
    --skip-build)
      SKIP_BUILD=true
      shift
      ;;
    -h|--help)
      sed -n '3,12p' "$0"
      exit 0
      ;;
    *)
      echo "[ERR] 未知参数：$1（支持：server | web | nginx | all | --skip-build）" >&2
      exit 1
      ;;
  esac
done

info() { printf '\033[1;34m[INFO]\033[0m %s\n' "$*"; }
ok()   { printf '\033[1;32m[OK]\033[0m   %s\n' "$*"; }
fail() { printf '\033[1;31m[ERR]\033[0m  %s\n' "$*" >&2; exit 1; }

sha256_cmd() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$@"
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$@"
  else
    fail "缺少 sha256sum 或 shasum 命令"
  fi
}

VERSION="$(node -p "require('./packages/web/package.json').version")"
GIT_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
BUILD_TIME="$(date '+%Y-%m-%d %H:%M:%S')"
TIMESTAMP="$(date '+%Y%m%d-%H%M%S')"
SERVER_DEPS_HASH="$(sha256_cmd packages/server/package-lock.json | awk '{print $1}')"

HAS_SERVER=false
HAS_WEB=false
HAS_NGINX=false

case "$SCOPE" in
  server) HAS_SERVER=true ;;
  web)    HAS_WEB=true ;;
  nginx)  HAS_NGINX=true ;;
  all)    HAS_SERVER=true; HAS_WEB=true; HAS_NGINX=true ;;
esac

if [[ "$SKIP_BUILD" != "true" ]]; then
  if [[ "$HAS_SERVER" == "true" ]]; then
    info "正在编译后端代码 (npm run server:build)..."
    npm run server:build
  fi
  if [[ "$HAS_WEB" == "true" ]]; then
    info "正在编译前端纯 Web 产物 (npm run web:build)..."
    npm run web:build
  fi
fi

RELEASE_DIR="${ROOT_DIR}/release"
STAGE_ROOT="${RELEASE_DIR}/.patch-stage-${SCOPE}-$$"
PATCH_DIR="${STAGE_ROOT}/patch"
ARCHIVE_NAME="apikeel-patch-${SCOPE}-v${VERSION}-${TIMESTAMP}.tar.gz"
ARCHIVE_PATH="${RELEASE_DIR}/${ARCHIVE_NAME}"

cleanup() {
  rm -rf "${STAGE_ROOT}"
}
trap cleanup EXIT

mkdir -p "${PATCH_DIR}" "${RELEASE_DIR}"

if [[ "$HAS_SERVER" == "true" ]]; then
  [[ -d "packages/server/dist" ]] || fail "未找到 packages/server/dist，请先执行 npm run server:build"
  cp -a packages/server/dist "${PATCH_DIR}/server-dist"
fi

if [[ "$HAS_WEB" == "true" ]]; then
  [[ -d "packages/web/dist/web" ]] || fail "未找到 packages/web/dist/web，请先执行 npm run web:build"
  cp -a packages/web/dist/web "${PATCH_DIR}/web-dist"
fi

if [[ "$HAS_NGINX" == "true" ]]; then
  mkdir -p "${PATCH_DIR}/nginx"
  cp packages/web/nginx.user.conf "${PATCH_DIR}/nginx/nginx.user.conf"
  cp packages/web/nginx.conf "${PATCH_DIR}/nginx/nginx.official.conf"
fi

cat > "${PATCH_DIR}/PATCH_META" <<EOF
PATCH_SCOPE=${SCOPE}
PATCH_VERSION=${VERSION}
BUILD_TIME=${BUILD_TIME}
GIT_COMMIT=${GIT_COMMIT}
SERVER_DEPS_HASH=${SERVER_DEPS_HASH}
HAS_SERVER=${HAS_SERVER}
HAS_WEB=${HAS_WEB}
HAS_NGINX=${HAS_NGINX}
EOF

COPYFILE_DISABLE=1 tar -czf "${ARCHIVE_PATH}" -C "${STAGE_ROOT}" patch
(
  cd "${RELEASE_DIR}"
  sha256_cmd "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
)

echo ""
echo "============================================================"
ok "轻量热更新补丁包构建完成！"
echo "============================================================"
echo "  补丁范围   : ${SCOPE}"
echo "  补丁路径   : ${ARCHIVE_PATH}"
echo "  补丁大小   : $(du -h "${ARCHIVE_PATH}" | awk '{print $1}')"
echo "  校验文件   : ${ARCHIVE_PATH}.sha256"
echo "  内网更新   : 将补丁包与 .sha256 上传至 /app 目录后执行："
echo "    cd /app/ApiKeel && ./apply-patch.sh /app/${ARCHIVE_NAME}"
echo "  异常回滚   : cd /app/ApiKeel && ./apply-patch.sh --rollback"
echo "============================================================"

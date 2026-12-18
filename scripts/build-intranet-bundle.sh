#!/usr/bin/env bash
set -euo pipefail

# 构建 ApiKeel 内网离线一键安装包（目标平台：linux/amd64，适用于 Kylin Linux Advanced Server V10 x86_64）
# 架构模式：Docker 运行底座 + 宿主机 ./app/ 热补丁目录挂载
#
# 用法：
#   ./scripts/build-intranet-bundle.sh                # 首次安装全量包（含 mongo:6 + server + web + app/，约 360MB）
#   ./scripts/build-intranet-bundle.sh --server-only  # 后端依赖升级包（仅含 server 底座镜像 + server-dist，约 45MB，跳过 279MB mongo）
#
# 环境变量：
#   USE_NPM_MIRROR=true|false   是否使用国内 npm 镜像源（默认 true）
#   SKIP_BUILD=true|false       是否复用本地已构建好的 linux/amd64 镜像（默认 false）

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

TARGET_PLATFORM="${TARGET_PLATFORM:-linux/amd64}"
USE_NPM_MIRROR="${USE_NPM_MIRROR:-true}"
SKIP_BUILD="${SKIP_BUILD:-false}"
SERVER_ONLY=false

while [[ $# -gt 0 ]]; do
  case "$1" in
    --server-only)
      SERVER_ONLY=true
      shift
      ;;
    -h|--help)
      sed -n '3,14p' "$0"
      exit 0
      ;;
    *)
      echo "[ERR] 未知参数：$1" >&2
      exit 1
      ;;
  esac
done

VERSION="$(node -p "require('./packages/web/package.json').version")"
GIT_COMMIT="$(git rev-parse --short HEAD 2>/dev/null || echo 'unknown')"
BUILD_TIME="$(date '+%Y-%m-%d %H:%M:%S')"

SERVER_IMAGE="apikeel/apikeel-server:${VERSION}"
WEB_IMAGE="apikeel/apikeel-web:${VERSION}"
MONGO_IMAGE="apikeel/apikeel-mongo:6"

RELEASE_DIR="${ROOT_DIR}/release"
STAGE_ROOT="${RELEASE_DIR}/.stage-v${VERSION}-$$"
BUNDLE_DIR="${STAGE_ROOT}/ApiKeel"

if [[ "$SERVER_ONLY" == "true" ]]; then
  ARCHIVE_NAME="apikeel-intranet-server-base-v${VERSION}-linux-amd64.tar.gz"
else
  ARCHIVE_NAME="apikeel-intranet-v${VERSION}-linux-amd64.tar.gz"
fi
ARCHIVE_PATH="${RELEASE_DIR}/${ARCHIVE_NAME}"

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

file_sha256() {
  sha256_cmd "$1" | awk '{print $1}'
}

verify_image_arch() {
  local img="$1"
  local actual
  actual="$(docker image inspect --format='{{.Os}}/{{.Architecture}}' "$img" 2>/dev/null || echo "missing")"
  if [[ "$actual" != "$TARGET_PLATFORM" ]]; then
    fail "镜像 ${img} 架构校验失败：期望 ${TARGET_PLATFORM}，实际 ${actual}"
  fi
  ok "镜像架构校验通过：${img} (${actual})"
}

extract_from_image() {
  local img="$1"
  local src_path="$2"
  local dst_dir="$3"
  local cid
  cid="$(docker create --platform "${TARGET_PLATFORM}" "$img")"
  mkdir -p "$dst_dir"
  docker cp "${cid}:${src_path}/." "$dst_dir/"
  docker rm -f "$cid" >/dev/null
}

cleanup() {
  rm -rf "${STAGE_ROOT}"
}
trap cleanup EXIT

command -v docker >/dev/null 2>&1 || fail "未检测到 docker"
docker buildx version >/dev/null 2>&1 || fail "未检测到 docker buildx"

SERVER_DEPS_HASH="$(file_sha256 packages/server/package-lock.json)"

if [[ "$SERVER_ONLY" == "true" ]]; then
  info "开始构建 ApiKeel v${VERSION} 后端底座升级包（--server-only，目标平台：${TARGET_PLATFORM}）"
else
  info "开始构建 ApiKeel v${VERSION} 内网离线全量一键包（目标平台：${TARGET_PLATFORM}）"
fi

if [[ "$SKIP_BUILD" != "true" ]]; then
  info "构建服务端底座镜像：${SERVER_IMAGE} (${TARGET_PLATFORM})..."
  docker buildx build \
    --platform "${TARGET_PLATFORM}" \
    --provenance=false \
    --sbom=false \
    --build-arg "USE_NPM_MIRROR=${USE_NPM_MIRROR}" \
    -f packages/server/Dockerfile \
    -t "${SERVER_IMAGE}" \
    --load \
    .

  if [[ "$SERVER_ONLY" != "true" ]]; then
    info "构建前端 Web 底座镜像：${WEB_IMAGE} (${TARGET_PLATFORM})..."
    docker buildx build \
      --platform "${TARGET_PLATFORM}" \
      --provenance=false \
      --sbom=false \
      --build-arg "USE_NPM_MIRROR=${USE_NPM_MIRROR}" \
      -f packages/web/Dockerfile \
      -t "${WEB_IMAGE}" \
      --load \
      .

    info "构建单架构 MongoDB 镜像：${MONGO_IMAGE} (${TARGET_PLATFORM})..."
    docker buildx build \
      --platform "${TARGET_PLATFORM}" \
      --provenance=false \
      --sbom=false \
      -f deploy/mongo/Dockerfile \
      -t "${MONGO_IMAGE}" \
      --load \
      deploy/mongo
  fi
fi

# 严格校验镜像架构均为 linux/amd64
verify_image_arch "${SERVER_IMAGE}"
if [[ "$SERVER_ONLY" != "true" ]]; then
  verify_image_arch "${WEB_IMAGE}"
  verify_image_arch "${MONGO_IMAGE}"
fi

info "组装离线安装目录与热更新底座目录 (ApiKeel/app/)..."
rm -rf "${STAGE_ROOT}"
mkdir -p "${BUNDLE_DIR}/images" "${BUNDLE_DIR}/app/nginx" "${RELEASE_DIR}"

cp deploy/intranet/docker-compose.yml "${BUNDLE_DIR}/docker-compose.yml"
cp deploy/intranet/.env.example "${BUNDLE_DIR}/.env.example"
cp deploy/intranet/install.sh "${BUNDLE_DIR}/install.sh"
cp deploy/intranet/apply-patch.sh "${BUNDLE_DIR}/apply-patch.sh"
cp deploy/intranet/backup-mongo.sh "${BUNDLE_DIR}/backup-mongo.sh"
cp deploy/intranet/uninstall.sh "${BUNDLE_DIR}/uninstall.sh"
cp deploy/intranet/README.md "${BUNDLE_DIR}/README.md"
cp reset_admin_password.sh "${BUNDLE_DIR}/reset_admin_password.sh"

# 同步当前版本号到模板文件
if sed --version >/dev/null 2>&1; then
  sed -i "s/^APIKEEL_VERSION=.*/APIKEEL_VERSION=${VERSION}/" "${BUNDLE_DIR}/.env.example"
  sed -i "s/\${APIKEEL_VERSION:-[^}]*}/\${APIKEEL_VERSION:-${VERSION}}/g" "${BUNDLE_DIR}/docker-compose.yml"
else
  sed -i '' "s/^APIKEEL_VERSION=.*/APIKEEL_VERSION=${VERSION}/" "${BUNDLE_DIR}/.env.example"
  sed -i '' "s/\${APIKEEL_VERSION:-[^}]*}/\${APIKEEL_VERSION:-${VERSION}}/g" "${BUNDLE_DIR}/docker-compose.yml"
fi
chmod +x "${BUNDLE_DIR}/"*.sh

# 直接从刚构建好的镜像抽取编译产物到 app/，保证首装挂载目录与镜像 100% 同源一致
extract_from_image "${SERVER_IMAGE}" "/app/dist" "${BUNDLE_DIR}/app/server-dist"
if [[ "$SERVER_ONLY" != "true" ]]; then
  extract_from_image "${WEB_IMAGE}" "/usr/share/nginx/html" "${BUNDLE_DIR}/app/web-dist"
else
  # server-only 模式下仍确保本地前端产物同步打包或由 install.sh 保留，此处直接编/抽当前 web-dist 保持完整
  if docker image inspect "${WEB_IMAGE}" >/dev/null 2>&1; then
    extract_from_image "${WEB_IMAGE}" "/usr/share/nginx/html" "${BUNDLE_DIR}/app/web-dist"
  elif [[ -d "packages/web/dist/web" ]]; then
    cp -a packages/web/dist/web "${BUNDLE_DIR}/app/web-dist"
  else
    npm run web:build
    cp -a packages/web/dist/web "${BUNDLE_DIR}/app/web-dist"
  fi
fi

# 填充 Nginx 模板目录（目录挂载避免单文件替换 inode 失效）
cp packages/web/nginx.user.conf "${BUNDLE_DIR}/app/nginx/nginx.user.conf"
cp packages/web/nginx.conf "${BUNDLE_DIR}/app/nginx/nginx.official.conf"

# 写入版本与后端依赖指纹（供 apply-patch.sh 自动校验 npm 依赖是否漂移）
printf '%s\n' "${SERVER_DEPS_HASH}" > "${BUNDLE_DIR}/app/DEPS_HASH"
cat > "${BUNDLE_DIR}/app/VERSION" <<EOF
VERSION=${VERSION}
LAST_UPDATE_TYPE=full-install
UPDATED_AT=${BUILD_TIME}
BUILD_TIME=${BUILD_TIME}
GIT_COMMIT=${GIT_COMMIT}
EOF

# 导出离线镜像并生成镜像级 SHA256SUMS
docker save -o "${BUNDLE_DIR}/images/apikeel-server-${VERSION}.tar" "${SERVER_IMAGE}"
IMAGE_FILES=("apikeel-server-${VERSION}.tar")
if [[ "$SERVER_ONLY" != "true" ]]; then
  docker save -o "${BUNDLE_DIR}/images/apikeel-web-${VERSION}.tar" "${WEB_IMAGE}"
  docker save -o "${BUNDLE_DIR}/images/apikeel-mongo-6.tar" "${MONGO_IMAGE}"
  IMAGE_FILES+=("apikeel-web-${VERSION}.tar" "apikeel-mongo-6.tar")
fi

(
  cd "${BUNDLE_DIR}/images"
  sha256_cmd "${IMAGE_FILES[@]}" > SHA256SUMS
)

# COPYFILE_DISABLE=1 避免 macOS 产生 ._* AppleDouble 文件污染 Linux 解压目录
COPYFILE_DISABLE=1 tar -czf "${ARCHIVE_PATH}" -C "${STAGE_ROOT}" ApiKeel
(
  cd "${RELEASE_DIR}"
  sha256_cmd "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
)

echo ""
echo "============================================================"
ok "离线一键安装包构建完成！"
echo "============================================================"
echo "  安装包路径 : ${ARCHIVE_PATH}"
echo "  安装包大小 : $(du -h "${ARCHIVE_PATH}" | awk '{print $1}')"
echo "  校验文件   : ${ARCHIVE_PATH}.sha256"
echo "  依赖指纹   : ${SERVER_DEPS_HASH}"
echo "  内网安装   : 上传至 /app 目录后执行："
echo "    cd /app && tar -xzf ${ARCHIVE_NAME} && cd /app/ApiKeel && ./install.sh"
echo "  日常热更   : 后续改代码无需重打镜像，执行 ./scripts/build-intranet-patch.sh [server|web|all]"
echo "============================================================"

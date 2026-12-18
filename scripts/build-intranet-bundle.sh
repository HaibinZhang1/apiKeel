#!/usr/bin/env bash
set -euo pipefail

# 构建 ApiKeel 内网离线一键安装包（目标平台：linux/amd64，适用于 Kylin Linux Advanced Server V10 x86_64）
# 输出：release/apikeel-intranet-v<version>-linux-amd64.tar.gz 及配套 .sha256 校验文件

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

TARGET_PLATFORM="${TARGET_PLATFORM:-linux/amd64}"
USE_NPM_MIRROR="${USE_NPM_MIRROR:-true}"
SKIP_BUILD="${SKIP_BUILD:-false}"

VERSION="$(node -p "require('./packages/web/package.json').version")"
SERVER_IMAGE="apikeel/apikeel-server:${VERSION}"
WEB_IMAGE="apikeel/apikeel-web:${VERSION}"
MONGO_IMAGE="apikeel/apikeel-mongo:6"

RELEASE_DIR="${ROOT_DIR}/release"
STAGE_ROOT="${RELEASE_DIR}/.stage-v${VERSION}"
BUNDLE_DIR="${STAGE_ROOT}/ApiKeel"
ARCHIVE_NAME="apikeel-intranet-v${VERSION}-linux-amd64.tar.gz"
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

verify_image_arch() {
  local img="$1"
  local actual
  actual="$(docker image inspect --format='{{.Os}}/{{.Architecture}}' "$img" 2>/dev/null || echo "missing")"
  if [[ "$actual" != "$TARGET_PLATFORM" ]]; then
    fail "镜像 ${img} 架构校验失败：期望 ${TARGET_PLATFORM}，实际 ${actual}"
  fi
  ok "镜像架构校验通过：${img} (${actual})"
}

command -v docker >/dev/null 2>&1 || fail "未检测到 docker"
docker buildx version >/dev/null 2>&1 || fail "未检测到 docker buildx"

info "开始构建 ApiKeel v${VERSION} 内网离线安装包（目标平台：${TARGET_PLATFORM}）"

if [[ "$SKIP_BUILD" != "true" ]]; then
  info "1/4 构建服务端镜像：${SERVER_IMAGE} (${TARGET_PLATFORM})..."
  docker buildx build \
    --platform "${TARGET_PLATFORM}" \
    --provenance=false \
    --sbom=false \
    --build-arg "USE_NPM_MIRROR=${USE_NPM_MIRROR}" \
    -f packages/server/Dockerfile \
    -t "${SERVER_IMAGE}" \
    --load \
    .

  info "2/4 构建前端 Web 镜像：${WEB_IMAGE} (${TARGET_PLATFORM})..."
  docker buildx build \
    --platform "${TARGET_PLATFORM}" \
    --provenance=false \
    --sbom=false \
    --build-arg "USE_NPM_MIRROR=${USE_NPM_MIRROR}" \
    -f packages/web/Dockerfile \
    -t "${WEB_IMAGE}" \
    --load \
    .

  info "3/4 构建单架构 MongoDB 镜像：${MONGO_IMAGE} (${TARGET_PLATFORM})..."
  docker buildx build \
    --platform "${TARGET_PLATFORM}" \
    --provenance=false \
    --sbom=false \
    -f deploy/mongo/Dockerfile \
    -t "${MONGO_IMAGE}" \
    --load \
    deploy/mongo
fi

# 严格校验三个镜像均为 linux/amd64
verify_image_arch "${SERVER_IMAGE}"
verify_image_arch "${WEB_IMAGE}"
verify_image_arch "${MONGO_IMAGE}"

info "4/4 导出离线镜像并打包一键安装包..."
rm -rf "${STAGE_ROOT}"
mkdir -p "${BUNDLE_DIR}/images" "${RELEASE_DIR}"

# 拷贝内网部署清单与脚本，并自动写入当前版本号
cp deploy/intranet/docker-compose.yml "${BUNDLE_DIR}/docker-compose.yml"
cp deploy/intranet/.env.example "${BUNDLE_DIR}/.env.example"
cp deploy/intranet/install.sh "${BUNDLE_DIR}/install.sh"
cp deploy/intranet/backup-mongo.sh "${BUNDLE_DIR}/backup-mongo.sh"
cp deploy/intranet/uninstall.sh "${BUNDLE_DIR}/uninstall.sh"
cp deploy/intranet/README.md "${BUNDLE_DIR}/README.md"
cp reset_admin_password.sh "${BUNDLE_DIR}/reset_admin_password.sh"

# 替换模板中的版本号为当前版本
if sed --version >/dev/null 2>&1; then
  sed -i "s/^APIKEEL_VERSION=.*/APIKEEL_VERSION=${VERSION}/" "${BUNDLE_DIR}/.env.example"
  sed -i "s/\${APIKEEL_VERSION:-[^}]*}/\${APIKEEL_VERSION:-${VERSION}}/g" "${BUNDLE_DIR}/docker-compose.yml"
else
  sed -i '' "s/^APIKEEL_VERSION=.*/APIKEEL_VERSION=${VERSION}/" "${BUNDLE_DIR}/.env.example"
  sed -i '' "s/\${APIKEEL_VERSION:-[^}]*}/\${APIKEEL_VERSION:-${VERSION}}/g" "${BUNDLE_DIR}/docker-compose.yml"
fi
chmod +x "${BUNDLE_DIR}/"*.sh

docker save -o "${BUNDLE_DIR}/images/apikeel-server-${VERSION}.tar" "${SERVER_IMAGE}"
docker save -o "${BUNDLE_DIR}/images/apikeel-web-${VERSION}.tar" "${WEB_IMAGE}"
docker save -o "${BUNDLE_DIR}/images/apikeel-mongo-6.tar" "${MONGO_IMAGE}"

(
  cd "${BUNDLE_DIR}/images"
  sha256_cmd apikeel-server-"${VERSION}".tar apikeel-web-"${VERSION}".tar apikeel-mongo-6.tar > SHA256SUMS
)

# 使用 COPYFILE_DISABLE=1 避免 macOS 生成 ._* AppleDouble 垃圾文件污染 Linux 解压目录
COPYFILE_DISABLE=1 tar -czf "${ARCHIVE_PATH}" -C "${STAGE_ROOT}" ApiKeel
(
  cd "${RELEASE_DIR}"
  sha256_cmd "${ARCHIVE_NAME}" > "${ARCHIVE_NAME}.sha256"
)
rm -rf "${STAGE_ROOT}"

echo ""
echo "============================================================"
ok "离线一键安装包构建完成！"
echo "============================================================"
echo "  安装包路径 : ${ARCHIVE_PATH}"
echo "  安装包大小 : $(du -h "${ARCHIVE_PATH}" | awk '{print $1}')"
echo "  校验文件   : ${ARCHIVE_PATH}.sha256"
echo "  内网安装   : 上传至 /app 目录后执行："
echo "    cd /app && tar -xzf ${ARCHIVE_NAME} && cd /app/ApiKeel && ./install.sh"
echo "============================================================"

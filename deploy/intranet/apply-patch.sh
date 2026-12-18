#!/usr/bin/env bash
set -euo pipefail

# ApiKeel 内网轻量热更新 & 一键回滚脚本（安装目录：/app/ApiKeel）
# 配合 scripts/build-intranet-patch.sh 使用：
#   - 仅改后端代码：约 0.35 MB 补丁包，替换 ./app/server-dist 并重启 server（约 2~3 秒）
#   - 仅改前端代码：约 10.8 MB 补丁包，替换 ./app/web-dist（静态资源免重启秒级生效）
#   - 含 Nginx 配置：替换 ./app/nginx 并重启 web 容器
#   - 内置依赖漂移守卫：当检测到后端新增/升级 npm 依赖时自动拦截提醒更新底座镜像

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PATCH_BACKUP_DIR="${SCRIPT_DIR}/patches"
KEEP_BACKUPS="${KEEP_BACKUPS:-10}"

info()  { printf '\033[1;34m[INFO]\033[0m %s\n' "$*"; }
ok()    { printf '\033[1;32m[OK]\033[0m   %s\n' "$*"; }
warn()  { printf '\033[1;33m[WARN]\033[0m %s\n' "$*"; }
fail()  { printf '\033[1;31m[ERR]\033[0m  %s\n' "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
用法（请在 /app/ApiKeel 目录下执行）：
  ./apply-patch.sh <补丁包路径.tar.gz>          应用轻量热更新补丁（自动备份旧版）
  ./apply-patch.sh --force <补丁包路径.tar.gz>  忽略后端 npm 依赖变化提醒并强制应用
  ./apply-patch.sh --rollback [备份目录名]       一键回滚到最近一次（或指定）备份
  ./apply-patch.sh --list-backups               查看本地可回滚的历史备份
  ./apply-patch.sh --status                     查看当前热更新版本、底座依赖指纹与容器状态

示例：
  ./apply-patch.sh /app/apikeel-patch-server-v0.9.87-20261218-171500.tar.gz
  ./apply-patch.sh /app/apikeel-patch-web-v0.9.87-20261218-171500.tar.gz
  ./apply-patch.sh --rollback
EOF
}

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
      fail "容器 ${container} 启动异常（状态：${status}），可执行 ./apply-patch.sh --rollback 回退上一版本"
    fi
    sleep 2
    elapsed=$((elapsed + 2))
  done
  docker compose logs --tail=60 "$container" || true
  fail "等待容器 ${container} 健康检查超时（${timeout_sec}s），可执行 ./apply-patch.sh --rollback 回退上一版本"
}

atomic_replace_dir() {
  local src_dir="$1"
  local dst_dir="$2"
  local parent_dir
  parent_dir="$(dirname "$dst_dir")"
  local tmp_new="${dst_dir}.new.$$"
  local tmp_old="${dst_dir}.old.$$"
  mkdir -p "$parent_dir"
  rm -rf "$tmp_new" "$tmp_old"
  cp -a "$src_dir" "$tmp_new"
  chmod -R a+rX "$tmp_new"
  if [[ -d "$dst_dir" ]]; then
    mv "$dst_dir" "$tmp_old"
  fi
  mv "$tmp_new" "$dst_dir"
  rm -rf "$tmp_old"
}

backup_current_app() {
  local label="${1:-backup}"
  mkdir -p "$PATCH_BACKUP_DIR"
  local backup_name="${label}-$(date +%Y%m%d-%H%M%S)"
  cp -a "${SCRIPT_DIR}/app" "${PATCH_BACKUP_DIR}/${backup_name}"
  echo "${backup_name}" > "${PATCH_BACKUP_DIR}/.latest_backup"
  ok "已备份当前运行代码至 patches/${backup_name}"

  # 仅保留最近 KEEP_BACKUPS 份备份
  local old_list
  old_list="$(ls -1dt "${PATCH_BACKUP_DIR}"/backup-* "${PATCH_BACKUP_DIR}"/pre-install-* 2>/dev/null | tail -n +"$((KEEP_BACKUPS + 1))" || true)"
  if [[ -n "$old_list" ]]; then
    while IFS= read -r dir_to_rm; do
      [[ -n "$dir_to_rm" ]] && rm -rf "$dir_to_rm"
    done <<< "$old_list"
  fi
}

show_status() {
  echo "============================================================"
  echo "  ApiKeel 当前运行状态（目录：${SCRIPT_DIR}）"
  echo "============================================================"
  if [[ -f "app/VERSION" ]]; then
    cat app/VERSION
  else
    echo "  未找到 app/VERSION 文件"
  fi
  if [[ -f "app/DEPS_HASH" ]]; then
    echo "BASE_SERVER_DEPS_HASH=$(cat app/DEPS_HASH)"
  fi
  echo "------------------------------------------------------------"
  docker compose ps 2>/dev/null || warn "无法获取 docker compose 状态"
  echo "============================================================"
}

list_backups() {
  mkdir -p "$PATCH_BACKUP_DIR"
  echo "本地可回滚备份（目录：${PATCH_BACKUP_DIR}）："
  local found=false
  while IFS= read -r dir_path; do
    [[ -z "$dir_path" ]] && continue
    found=true
    local name
    name="$(basename "$dir_path")"
    local ver_line=""
    if [[ -f "${dir_path}/VERSION" ]]; then
      ver_line="$(tr '\n' ' ' < "${dir_path}/VERSION" | sed 's/[[:space:]]\+/ /g')"
    fi
    echo "  - ${name}  ${ver_line}"
  done < <(ls -1dt "${PATCH_BACKUP_DIR}"/backup-* "${PATCH_BACKUP_DIR}"/pre-install-* 2>/dev/null || true)
  if [[ "$found" == "false" ]]; then
    echo "  （暂无历史备份）"
  fi
}

do_rollback() {
  local target_name="${1:-}"
  if [[ -z "$target_name" ]]; then
    if [[ -f "${PATCH_BACKUP_DIR}/.latest_backup" ]]; then
      target_name="$(cat "${PATCH_BACKUP_DIR}/.latest_backup")"
    else
      target_name="$(ls -1dt "${PATCH_BACKUP_DIR}"/backup-* "${PATCH_BACKUP_DIR}"/pre-install-* 2>/dev/null | head -n 1 | xargs -r basename || true)"
    fi
  fi
  [[ -n "$target_name" ]] || fail "未找到可回滚的备份目录，可执行 ./apply-patch.sh --list-backups 查看"
  local backup_path="${PATCH_BACKUP_DIR}/${target_name}"
  [[ -d "$backup_path" ]] || fail "指定的备份目录不存在：${backup_path}"

  info "正在回滚至备份：${target_name} ..."
  [[ -d "${backup_path}/server-dist" ]] && atomic_replace_dir "${backup_path}/server-dist" "${SCRIPT_DIR}/app/server-dist"
  [[ -d "${backup_path}/web-dist" ]] && atomic_replace_dir "${backup_path}/web-dist" "${SCRIPT_DIR}/app/web-dist"
  [[ -d "${backup_path}/nginx" ]] && atomic_replace_dir "${backup_path}/nginx" "${SCRIPT_DIR}/app/nginx"
  [[ -f "${backup_path}/VERSION" ]] && cp -f "${backup_path}/VERSION" "${SCRIPT_DIR}/app/VERSION"
  chmod -R a+rX "${SCRIPT_DIR}/app"

  info "正在重启 server 与 web 容器以加载回滚版本..."
  docker compose restart server web
  wait_healthy "apikeel-server" 60
  wait_healthy "apikeel-web" 40
  ok "回滚完成！当前已恢复至备份：${target_name}"
}

# 解析参数
FORCE=false
MODE="apply"
TARGET_ARG=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --force)
      FORCE=true
      shift
      ;;
    --rollback)
      MODE="rollback"
      shift
      if [[ $# -gt 0 && "${1:0:1}" != "-" ]]; then
        TARGET_ARG="$1"
        shift
      fi
      ;;
    --list-backups)
      MODE="list"
      shift
      ;;
    --status)
      MODE="status"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      if [[ -z "$TARGET_ARG" ]]; then
        TARGET_ARG="$1"
        shift
      else
        fail "未知参数：$1（使用 --help 查看用法）"
      fi
      ;;
  esac
done

case "$MODE" in
  status)
    show_status
    exit 0
    ;;
  list)
    list_backups
    exit 0
    ;;
  rollback)
    do_rollback "$TARGET_ARG"
    exit 0
    ;;
esac

[[ -n "$TARGET_ARG" ]] || { usage; exit 1; }
[[ -f "$TARGET_ARG" ]] || fail "补丁包不存在：${TARGET_ARG}"
[[ -d "${SCRIPT_DIR}/app" ]] || fail "未检测到 ${SCRIPT_DIR}/app 目录，请先使用 ./install.sh 完成首次底座安装"

# 1. 若同目录存在 .sha256 校验文件，自动校验完整性
if [[ -f "${TARGET_ARG}.sha256" ]] && command -v sha256sum >/dev/null 2>&1; then
  info "正在校验补丁包完整性 (SHA256)..."
  (
    cd "$(dirname "$TARGET_ARG")"
    sha256sum -c "$(basename "${TARGET_ARG}.sha256")"
  ) || fail "补丁包 SHA256 校验失败，请重新上传补丁包"
  ok "补丁包校验通过"
fi

# 2. 解压至临时目录并解析元信息
TMP_DIR="$(mktemp -d "${SCRIPT_DIR}/.patch-tmp.XXXXXX")"
trap 'rm -rf "$TMP_DIR"' EXIT

info "正在解压补丁包：${TARGET_ARG} ..."
tar -xzf "$TARGET_ARG" -C "$TMP_DIR"

PATCH_ROOT="$TMP_DIR"
if [[ -d "${TMP_DIR}/patch" ]]; then
  PATCH_ROOT="${TMP_DIR}/patch"
fi

[[ -f "${PATCH_ROOT}/PATCH_META" ]] || fail "非法补丁包：缺少 PATCH_META 元信息文件"

# 安全读取元信息（仅识别约定字段）
PATCH_SCOPE=""
PATCH_VERSION=""
BUILD_TIME=""
GIT_COMMIT=""
SERVER_DEPS_HASH=""
HAS_SERVER="false"
HAS_WEB="false"
HAS_NGINX="false"

while IFS='=' read -r k v; do
  case "$k" in
    PATCH_SCOPE)      PATCH_SCOPE="$v" ;;
    PATCH_VERSION)    PATCH_VERSION="$v" ;;
    BUILD_TIME)       BUILD_TIME="$v" ;;
    GIT_COMMIT)       GIT_COMMIT="$v" ;;
    SERVER_DEPS_HASH) SERVER_DEPS_HASH="$v" ;;
    HAS_SERVER)       HAS_SERVER="$v" ;;
    HAS_WEB)          HAS_WEB="$v" ;;
    HAS_NGINX)        HAS_NGINX="$v" ;;
  esac
done < "${PATCH_ROOT}/PATCH_META"

info "补丁信息：scope=${PATCH_SCOPE} | version=${PATCH_VERSION} | commit=${GIT_COMMIT} | time=${BUILD_TIME}"

# 3. 后端 npm 依赖一致性校验（避免新增依赖后仅热更 dist 导致运行时缺包）
if [[ "$HAS_SERVER" == "true" && -n "$SERVER_DEPS_HASH" && -f "${SCRIPT_DIR}/app/DEPS_HASH" ]]; then
  CURRENT_DEPS_HASH="$(tr -d '[:space:]' < "${SCRIPT_DIR}/app/DEPS_HASH")"
  if [[ -n "$CURRENT_DEPS_HASH" && "$CURRENT_DEPS_HASH" != "$SERVER_DEPS_HASH" ]]; then
    if [[ "$FORCE" != "true" ]]; then
      echo ""
      warn "检测到后端第三方依赖 (packages/server/package-lock.json) 已发生变化！"
      echo "  底座镜像依赖指纹 : ${CURRENT_DEPS_HASH}"
      echo "  补丁构建依赖指纹 : ${SERVER_DEPS_HASH}"
      echo "  仅替换 dist 可能导致运行时缺少新增 npm 模块。"
      echo "  建议做法：使用 ./scripts/build-intranet-bundle.sh --server-only 打包仅含后端镜像的升级包（约 45MB），再执行 ./install.sh。"
      echo "  若确认本次改动未引入运行时新依赖，可加参数强制执行：./apply-patch.sh --force ${TARGET_ARG}"
      exit 2
    else
      warn "已传入 --force，跳过后端依赖指纹变更拦截"
    fi
  fi
fi

# 4. 备份当前代码并原子替换目标目录
backup_current_app "backup"

if [[ "$HAS_SERVER" == "true" ]]; then
  [[ -d "${PATCH_ROOT}/server-dist" ]] || fail "补丁声明包含 server，但缺少 server-dist 目录"
  info "正在热替换后端编译产物 app/server-dist ..."
  atomic_replace_dir "${PATCH_ROOT}/server-dist" "${SCRIPT_DIR}/app/server-dist"
  ok "后端编译产物替换完成"
fi

if [[ "$HAS_WEB" == "true" ]]; then
  [[ -d "${PATCH_ROOT}/web-dist" ]] || fail "补丁声明包含 web，但缺少 web-dist 目录"
  info "正在热替换前端静态产物 app/web-dist ..."
  atomic_replace_dir "${PATCH_ROOT}/web-dist" "${SCRIPT_DIR}/app/web-dist"
  ok "前端静态产物替换完成"
fi

if [[ "$HAS_NGINX" == "true" ]]; then
  [[ -d "${PATCH_ROOT}/nginx" ]] || fail "补丁声明包含 nginx，但缺少 nginx 目录"
  info "正在热替换 Nginx 模板目录 app/nginx ..."
  atomic_replace_dir "${PATCH_ROOT}/nginx" "${SCRIPT_DIR}/app/nginx"
  ok "Nginx 模板替换完成"
fi

# 更新当前版本记录（注意：不修改 app/DEPS_HASH，它始终代表当前底座镜像的 node_modules）
cat > "${SCRIPT_DIR}/app/VERSION" <<EOF
VERSION=${PATCH_VERSION}
LAST_UPDATE_TYPE=patch(${PATCH_SCOPE})
UPDATED_AT=$(date '+%Y-%m-%d %H:%M:%S')
BUILD_TIME=${BUILD_TIME}
GIT_COMMIT=${GIT_COMMIT}
EOF
chmod 644 "${SCRIPT_DIR}/app/VERSION"

# 5. 按需精准重启与健康校验
if [[ "$HAS_SERVER" == "true" ]]; then
  info "正在重启 apikeel-server 加载新版后端代码..."
  docker compose restart server
  wait_healthy "apikeel-server" 60
fi

if [[ "$HAS_NGINX" == "true" ]]; then
  info "Nginx 配置已变更，正在重启 apikeel-web 应用新配置..."
  docker compose restart web
  wait_healthy "apikeel-web" 40
elif [[ "$HAS_WEB" == "true" ]]; then
  ok "前端静态资源为目录直挂模式，无需重启 apikeel-web，已秒级生效（浏览器强刷即可获取新版）"
  wait_healthy "apikeel-web" 20
fi

echo ""
echo "============================================================"
ok "热更新完成！（scope=${PATCH_SCOPE} | commit=${GIT_COMMIT}）"
echo "  如发现异常，可随时一键回退上一版本："
echo "    cd ${SCRIPT_DIR} && ./apply-patch.sh --rollback"
echo "============================================================"

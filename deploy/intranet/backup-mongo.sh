#!/usr/bin/env bash
set -euo pipefail

# 一键备份内置 MongoDB 数据到 /app/ApiKeel/backups/（默认保留最近 14 份）

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

[[ -f ".env" ]] || { echo "[ERR] 未找到 ${SCRIPT_DIR}/.env"; exit 1; }

set -a
# shellcheck disable=SC1091
source .env
set +a

BACKUP_DIR="${BACKUP_DIR:-${SCRIPT_DIR}/backups}"
KEEP_COUNT="${KEEP_COUNT:-14}"
mkdir -p "$BACKUP_DIR"

TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
ARCHIVE_FILE="${BACKUP_DIR}/apikeel-mongo-${TIMESTAMP}.archive.gz"

echo "[INFO] 正在备份 MongoDB 数据库 (${MONGO_DATABASE:-apikeel}) -> ${ARCHIVE_FILE} ..."
docker exec apikeel-mongo mongodump \
  --username "${MONGO_ROOT_USERNAME}" \
  --password "${MONGO_ROOT_PASSWORD}" \
  --authenticationDatabase admin \
  --db "${MONGO_DATABASE:-apikeel}" \
  --archive --gzip > "${ARCHIVE_FILE}"

if [[ ! -s "${ARCHIVE_FILE}" ]]; then
  rm -f "${ARCHIVE_FILE}"
  echo "[ERR] 备份失败：生成的归档文件为空" >&2
  exit 1
fi

echo "[OK]   备份完成：${ARCHIVE_FILE}（大小：$(du -h "${ARCHIVE_FILE}" | awk '{print $1}')）"

# 清理超出保留数量的旧备份
mapfile -t OLD_BACKUPS < <(ls -1t "${BACKUP_DIR}"/apikeel-mongo-*.archive.gz 2>/dev/null | tail -n +"$((KEEP_COUNT + 1))")
if [[ ${#OLD_BACKUPS[@]} -gt 0 ]]; then
  rm -f "${OLD_BACKUPS[@]}"
  echo "[INFO] 已清理 ${#OLD_BACKUPS[@]} 份过期备份（保留最新 ${KEEP_COUNT} 份）"
fi

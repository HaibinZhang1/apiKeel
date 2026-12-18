#!/usr/bin/env bash
set -euo pipefail

# 停止并卸载 ApiKeel 容器（默认保留 MongoDB 数据卷；传入 --purge-data 才会彻底删除数据卷）

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

PURGE_DATA=false
if [[ "${1:-}" == "--purge-data" ]]; then
  PURGE_DATA=true
fi

if [[ "$PURGE_DATA" == "true" ]]; then
  echo "[WARN] 即将停止容器并彻底清空 MongoDB 数据卷与日志卷！"
  read -r -p "请输入 YES 确认彻底清空数据: " CONFIRM
  if [[ "$CONFIRM" != "YES" ]]; then
    echo "[INFO] 已取消操作"
    exit 0
  fi
  docker compose down -v --remove-orphans
  echo "[OK]   已停止容器并删除全部数据卷"
else
  docker compose down --remove-orphans
  echo "[OK]   已停止并移除容器（MongoDB 数据卷已保留，重新执行 ./install.sh 可无损恢复）"
fi

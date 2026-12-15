#!/usr/bin/env bash
# VinyPulse 一键重新部署
#   装依赖 -> 构建前端 -> 预编译后端(TS->JS) -> 重启 systemd -> 健康检查
#
# 用法：
#   ./redeploy.sh                 只重新构建并重启（改了代码但没拉新提交时用）
#   ./redeploy.sh --pull          先 git pull --ff-only 再构建
#   ./redeploy.sh --skip-install  跳过 npm install（依赖没变时更快）
#
# 注意：server.ts 在 Node 20 下不能直接运行，必须用 esbuild 预编译成 server.js，
#       所以改了后端代码一定要走这个脚本（或手动执行第 4 步）。
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/vinypulse}"
SERVICE="${SERVICE:-vinypulse}"
HEALTH_URL="${HEALTH_URL:-http://127.0.0.1:3000/api/health}"
PULL=0
SKIP_INSTALL=0

usage() {
  cat <<'EOF'
用法: redeploy.sh [选项]

  --pull            部署前先拉取最新代码（工作区有未提交改动时自动跳过 pull）
  --skip-install    跳过 npm install
  -h, --help        显示帮助

可用环境变量: APP_DIR / SERVICE / HEALTH_URL
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --pull) PULL=1 ;;
    --skip-install) SKIP_INSTALL=1 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage; exit 2 ;;
  esac
  shift
done

cd "${APP_DIR}"

echo "==> [1/6] 拉取代码"
if [ "${PULL}" -eq 1 ]; then
  if [ -n "$(git status --porcelain 2>/dev/null)" ]; then
    echo "    工作区有未提交改动，跳过 git pull（先 commit/stash 再试）"
  else
    git pull --ff-only
  fi
else
  echo "    跳过（加 --pull 才会拉取）"
fi

echo "==> [2/6] 安装依赖"
if [ "${SKIP_INSTALL}" -eq 1 ]; then
  echo "    跳过"
else
  npm install --no-audit --no-fund
fi

echo "==> [3/6] 构建前端（vite build -> dist/）"
npm run build

echo "==> [4/6] 预编译后端（server.ts -> server.js）"
npx esbuild server.ts \
  --bundle --platform=node --format=esm --target=node20 \
  --packages=external --outfile=server.js

echo "==> [5/6] 重启服务 ${SERVICE}"
sudo -n systemctl restart "${SERVICE}"

echo "==> [6/6] 健康检查"
for _ in $(seq 1 20); do
  if body=$(curl -fsS -m 3 "${HEALTH_URL}" 2>/dev/null); then
    echo "    就绪: ${body}"
    echo
    echo "部署完成。磁盘占用："
    df -h / | tail -1
    exit 0
  fi
  sleep 1
done

echo "健康检查失败，最近日志：" >&2
sudo -n journalctl -u "${SERVICE}" -n 30 --no-pager >&2
exit 1

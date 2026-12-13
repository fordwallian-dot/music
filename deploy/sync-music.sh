#!/usr/bin/env bash
set -euo pipefail

# 云端个人音乐自动同步脚本（配合 0xHJK/music-dl + Cron 定时任务）
# 用法示例：
#   1. chmod +x deploy/sync-music.sh
#   2. 在 /var/www/music/wishlist.txt 中每行填写一首“歌名 歌手”或“专辑名”
#   3. 添加 Crontab: 0 3 * * * /opt/vinypulse/deploy/sync-music.sh >> /var/log/music-sync.log 2>&1

MUSIC_DIR="${MUSIC_DIR:-/var/www/music}"
WISHLIST_FILE="${WISHLIST_FILE:-${MUSIC_DIR}/wishlist.txt}"
PLAYER_API_URL="${PLAYER_API_URL:-http://127.0.0.1:3000}"

mkdir -p "${MUSIC_DIR}"

if command -v music-dl >/dev/null 2>&1 && [ -f "${WISHLIST_FILE}" ]; then
  while IFS= read -r keyword || [ -n "${keyword}" ]; do
    # 跳过空行与注释行
    [[ -z "${keyword// /}" || "${keyword}" == \#* ]] && continue
    echo "[$(date '+%F %T')] Downloading: ${keyword}"
    music-dl -k "${keyword}" -o "${MUSIC_DIR}" --lyrics --cover || true
  done < "${WISHLIST_FILE}"
fi

# 通知 Node 后端立即刷新索引（即使目录监听未开启也能即时生效）
curl -fsS -X POST "${PLAYER_API_URL}/api/server-library/scan" >/dev/null && \
  echo "[$(date '+%F %T')] Server library rescanned: ${MUSIC_DIR}"

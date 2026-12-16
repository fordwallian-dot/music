#!/usr/bin/env bash
# 云端个人音乐自动同步脚本（配合 deploy/fetch-music.py + Cron 定时任务）
#
# 用法：
#   1. chmod +x deploy/sync-music.sh
#   2. 在 /var/www/music/wishlist.txt 中每行填写一首「歌名 歌手」
#   3. crontab: 0 3 * * * MUSIC_DIR=/var/www/music /opt/vinypulse/deploy/sync-music.sh >> /var/log/music-sync.log 2>&1
#
# 同步模式：
#   默认（增量）：先离线算出哪些歌已经下好了，循环里直接跳过，不再为每首已存在的歌
#                起一次抓取进程、等一次请求间隔。清单 120 首里有 61 首已下载时，
#                旧版每轮要空跑 120 次搜索（约 10 分钟），现在几秒扫完。
#   --all      （全部）：忽略已下载记录，逐首重新抓取并覆盖。SYNC_ALL=1 等价。
#
# 抓取策略（deploy/fetch-music.py 内部实现）：
#   先走 musicdl 的国内音源（实测仅 kuwo 有真无损、fivesing 有翻唱，其余已失效）；
#   搜不到再回落到 yt-dlp 的 YouTube / Bilibili（需要 /opt/vinypulse/deploy/cookies/ 下有 cookies.txt）。
#   音频统一转 mp3 192k 落盘，省空间；要无损把 MUSIC_FORMAT 设为 original。
set -uo pipefail

MUSIC_DIR="${MUSIC_DIR:-/var/www/music}"
WISHLIST_FILE="${WISHLIST_FILE:-${MUSIC_DIR}/wishlist.txt}"
PLAYER_API_URL="${PLAYER_API_URL:-http://127.0.0.1:3000}"
FETCH_BIN="${FETCH_BIN:-/opt/vinypulse/deploy/fetch-music.py}"

MUSIC_SOURCES="${MUSIC_SOURCES:-kuwo,fivesing}"
MUSIC_PLATFORMS="${MUSIC_PLATFORMS:-youtube,bilibili}"
MUSIC_ENGINE="${MUSIC_ENGINE:-auto}"
MUSIC_FORMAT="${MUSIC_FORMAT:-mp3}"
MUSIC_BITRATE="${MUSIC_BITRATE:-192k}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
if [ -z "${COOKIE_PATH:-}" ]; then
  if [ -d "${PROJECT_ROOT}/data/cookies" ] && compgen -G "${PROJECT_ROOT}/data/cookies/*.txt" >/dev/null 2>&1; then
    COOKIE_PATH="${PROJECT_ROOT}/data/cookies"
  else
    COOKIE_PATH="/opt/vinypulse/deploy/cookies"
  fi
fi
# 音源连续快速请求会触发限流，保留短暂间隔与快速重试即可
SLEEP_BETWEEN="${SLEEP_BETWEEN:-1}"
RETRY_WAIT="${RETRY_WAIT:-3}"

# 同步模式：incremental（默认，只抓新增）/ all（全部重抓）
SYNC_ALL="${SYNC_ALL:-0}"
for _arg in "$@"; do
  case "${_arg}" in
    --all|--force-all) SYNC_ALL=1 ;;
    --incremental|--new) SYNC_ALL=0 ;;
    -h|--help)
      echo "用法: $0 [--all|--incremental]"
      echo "  --all          忽略已下载记录，全部重新抓取"
      echo "  --incremental  只抓新增（默认）"
      exit 0
      ;;
    *) echo "未知参数: ${_arg}" >&2; exit 2 ;;
  esac
done
unset _arg

mkdir -p "${MUSIC_DIR}"

# 并发锁：两个同步进程同时跑会互相干扰。实测过一次误操作导致两个循环同读一个
# wishlist，关键词被啃掉开头几个字节（"玫瑰花的葬礼 许嵩" 变成 "的葬礼 许嵩"），
# 还会同时往同一个目标文件名下载。cron 与手动执行也容易撞车，必须加锁。
LOCK_FILE="${LOCK_FILE:-/var/lock/vinypulse-sync.lock}"
exec 9>"${LOCK_FILE}" 2>/dev/null || true
if command -v flock >/dev/null 2>&1; then
  if ! flock -n 9; then
    echo "[$(date '+%F %T')] 已有同步任务在运行，本次跳过"
    exit 0
  fi
fi

if [ ! -f "${WISHLIST_FILE}" ]; then
  echo "[$(date '+%F %T')] 未找到清单 ${WISHLIST_FILE}，跳过下载"
elif [ ! -x "${FETCH_BIN}" ]; then
  echo "[$(date '+%F %T')] 抓取器不可执行: ${FETCH_BIN}，跳过下载" >&2
else
  ok=0
  fail=0
  skipped=0

  # 全部模式要强制重下；增量模式先离线算一遍「哪些已经有了」
  FETCH_FORCE=()
  if [ "${SYNC_ALL}" = "1" ]; then
    FETCH_FORCE=(--force)
    echo "[$(date '+%F %T')] 模式: 全部重抓（忽略已下载记录）"
  else
    declare -A HAVE=()
    while IFS= read -r _existing; do
      [ -n "${_existing}" ] && HAVE["${_existing}"]=1
    done < <("${FETCH_BIN}" --list-existing "${WISHLIST_FILE}" -o "${MUSIC_DIR}" 2>/dev/null || true)
    unset _existing
    echo "[$(date '+%F %T')] 模式: 增量（已存在 ${#HAVE[@]} 首，只抓新增；要全部重抓加 --all）"
  fi

  fetch_one() {
    # 两个坑一起踩过，务必保留这两处重定向：
    # 1) < /dev/null —— 循环是 `while read ... done < wishlist`，子进程会继承这个 fd。
    #    musicdl/rich 会去读 stdin，把 wishlist 的字节吃掉，导致下一轮 read 从半个汉字
    #    中间开始 —— 实测出现过关键词变成「迅」「\udc91\udca8杰伦」这种鬼东西。
    # 2) tr '\r' '\n' —— musicdl 用 rich 画进度条（靠 \r 回退光标），日志重定向到文件时
    #    会把后面 echo 的行叠在一起，甚至覆盖掉「处理: 歌名」。转成换行后日志立刻可读。
    #    pipefail 保证退出码仍然准确。
    "${FETCH_BIN}" -k "$1" -o "${MUSIC_DIR}" \
      -s "${MUSIC_SOURCES}" -p "${MUSIC_PLATFORMS}" -e "${MUSIC_ENGINE}" \
      --format "${MUSIC_FORMAT}" --bitrate "${MUSIC_BITRATE}" --cookies "${COOKIE_PATH}" \
      "${FETCH_FORCE[@]}" \
      < /dev/null 2>&1 | tr '\r' '\n'
    return "${PIPESTATUS[0]}"
  }

  while IFS= read -r keyword || [ -n "${keyword}" ]; do
    # 跳过空行与注释行
    [[ -z "${keyword// /}" || "${keyword}" == \#* ]] && continue
    # 增量模式：已经在曲库里的直接跳过，不启动抓取进程、不占用请求间隔
    if [ "${SYNC_ALL}" != "1" ] && [ -n "${HAVE[${keyword}]:-}" ]; then
      skipped=$((skipped + 1))
      echo "[$(date '+%F %T')] 跳过（已存在）: ${keyword}"
      continue
    fi
    echo "[$(date '+%F %T')] 处理: ${keyword}"
    if fetch_one "${keyword}"; then
      ok=$((ok + 1))
    else
      echo "[$(date '+%F %T')] 首次未成功，${RETRY_WAIT}s 后重试: ${keyword}"
      sleep "${RETRY_WAIT}"
      if fetch_one "${keyword}"; then
        ok=$((ok + 1))
      else
        fail=$((fail + 1))
        echo "[$(date '+%F %T')] 最终失败: ${keyword}" >&2
      fi
    fi
    sleep "${SLEEP_BETWEEN}"
  done < "${WISHLIST_FILE}"
  echo "[$(date '+%F %T')] 本轮结束: 新增 ${ok} 首，跳过 ${skipped} 首（已存在），失败 ${fail} 首"
fi

# 通知 Node 后端立即刷新索引（目录监听之外再兜一层，确保新歌立刻可见）
curl -fsS -X POST "${PLAYER_API_URL}/api/server-library/scan" >/dev/null && \
  echo "[$(date '+%F %T')] Server library rescanned: ${MUSIC_DIR}"

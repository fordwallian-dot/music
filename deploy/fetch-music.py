#!/opt/music-dl/venv/bin/python
# -*- coding: utf-8 -*-
"""VinyPulse 曲库抓取器：按「歌名 歌手」搜索并下载单曲（音频 + LRC 歌词 + 封面）。

双引擎设计
----------
引擎 A（musicdl）：走国内音乐站的非公开接口。
    实测可用：kuwo（有真无损 FLAC）、fivesing（翻唱 mp3）；
    实测已死：qq / kugou / migu（恒返回 0 条）；netease 能搜但单次约 200s 且噪声大，默认不启用。

引擎 B（yt-dlp）：走通用站点。
    YouTube / Bilibili 在云服务器 IP 上会被风控（YouTube 要求 "Sign in to confirm you're not a bot"，
    Bilibili 直接 412），必须提供 cookies.txt 才能用；SoundCloud 免 cookie 但中文歌多为翻唱。
    cookie 支持单文件，也支持一个目录（自动合并其中所有 *.txt），因为浏览器插件通常按站点分别导出。

默认是 auto：先用 musicdl，搜不到再回落到 yt-dlp，都不会就明确报错（不静默成功）。

省空间
------
默认把音频统一转成 mp3 192k（一首约 4~6MB，同样空间能存 5 倍于 FLAC 的曲目数）。
kuwo 下到的 FLAC 会转码后删源文件。要保留无损用 --format original。

落盘约定（与 server/storage.ts 的扫描规则对齐）：
    <歌手> - <歌名>.mp3  +  同名 .lrc  +  同名 .jpg

用法：
  fetch-music.py -k "稻香 周杰伦" -o /var/www/music
  fetch-music.py -k "稻香 周杰伦" -l              # 只列候选，不下载
  fetch-music.py -k "稻香 周杰伦" --engine ytdlp  # 只用 yt-dlp
  fetch-music.py --doctor                         # 自检：依赖、cookie、各站点可达性
"""
import argparse
import ast
import concurrent.futures
import glob
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request

# musicdl 用 tqdm 打进度条（靠 \r 覆盖），会把 cron 日志变成二进制，
# 甚至把「处理: xxx」这类行覆盖成半截（实测出现过只剩「迅」的假象）。直接关掉。
os.environ.setdefault("TQDM_DISABLE", "1")

AUDIO_EXTS = (".flac", ".mp3", ".m4a", ".wav", ".ape", ".ogg", ".aac", ".wv", ".tta", ".dsf", ".dff")
LOSSLESS_EXTS = {"flac", "wav", "alac", "ape", "wv", "tta", "dsf", "dff"}
MIN_AUDIO_BYTES = 500 * 1024
MIN_DURATION_SEC = 90
MAX_DURATION_SEC = 600
# 各家的私有加密格式：ffmpeg 解不了，下下来也放不出声，直接排除
# （实测踩过：搜「两只蝴蝶 庞龙」排第一的是「胜哥爱听歌 - 庞龙《两只蝴蝶》」的 .mgg）
UNSUPPORTED_EXTS = {
    "mgg", "mgg1", "mggl", "kgm", "kgma", "ncm", "qmc0", "qmc3", "qmcflac", "qmcogg",
    "tm0", "tm2", "tm3", "xm", "bkcmp3", "bkcflac", "mflac", "mflac0", "mmp4",
}
SEPARATORS = set(";,，、|*/\\ \t")
MANIFEST_NAME = ".fetch-manifest.json"
ILLEGAL_CHARS = re.compile(r'[<>:"/\\|?*\x00-\x1f]')

def _default_cookie_path():
    repo_root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    for p in (
        os.path.join(repo_root, "data", "cookies"),
        "/opt/vinypulse/deploy/cookies",
        os.path.join(repo_root, "deploy", "cookies"),
    ):
        if os.path.isdir(p) and glob.glob(os.path.join(p, "*.txt")):
            return p
    return "/opt/vinypulse/deploy/cookies"


DEFAULT_COOKIE_PATH = _default_cookie_path()


def find_ytdlp():
    """yt-dlp 装在 venv 里，cron 的 PATH 只有 /usr/bin:/bin，所以要多找几个位置。"""
    found = shutil.which("yt-dlp")
    if found:
        return found
    # 与本脚本同一个 venv
    candidate = os.path.join(os.path.dirname(sys.executable), "yt-dlp")
    if os.path.isfile(candidate):
        return candidate
    for path in ("/usr/bin/yt-dlp", "/usr/local/bin/yt-dlp",
                 "/opt/music-dl/venv/bin/yt-dlp"):
        if os.path.isfile(path):
            return path
    return None


YTDLP_BIN = find_ytdlp()

# 简名 -> musicdl 的客户端类名
SOURCE_ALIASES = {
    "kuwo": "KuwoMusicClient",
    "netease": "NeteaseMusicClient",
    "163": "NeteaseMusicClient",
    "qq": "QQMusicClient",
    "kugou": "KugouMusicClient",
    "migu": "MiguMusicClient",
    "qianqian": "QianqianMusicClient",
    "fivesing": "FiveSingMusicClient",
    "bodian": "BodianMusicClient",
}

# 简名 -> yt-dlp 的搜索前缀（%d 是候选数）
PLATFORM_PREFIX = {
    "youtube": "ytsearch%d:",
    "yt": "ytsearch%d:",
    "bilibili": "bilisearch%d:",
    "b站": "bilisearch%d:",
    "soundcloud": "scsearch%d:",
}

# 这几个平台在机房 IP 上必须带 cookie，没有就干脆别试（试了也只是浪费时间 + 选到无关结果）
COOKIE_REQUIRED = {"youtube", "yt", "bilibili", "b站"}

# 同名歌曲里常见的非原版特征词，排序时降权
BAD_WORDS = (
    "伴奏", "remix", "dj", "翻唱", "翻自", "cover", "片段", "铃声",
    "现场", "live", "纯音乐", "治愈版", "钢琴版", "吉他版",
    "加速", "慢速", "男声版", "女声版", "0.8x", "1.2x", "beat",
)

# 硬拦截词：非原唱/短视频原声/伴奏/翻唱/DJ/串烧/Live 一律排除（除非关键词本身明确要求）
HARD_REJECT_WORDS = (
    "创作的原声", "抖音原声", "快手原声", "视频原声", "网友原声",
    "伴奏", "纯音乐", "消音", "无人声", "人声消除", "ktv版", "karaoke", "instrumental",
    "钢琴版", "吉他版", "古筝版", "笛子版", "二胡版", "小提琴版", "萨克斯版", "八音盒", "轻音乐", "翻奏", "演奏版", "器乐版",
    "翻唱", "翻自", "原唱:", "原唱：", "(原唱", "（原唱", "[原唱", "【原唱", "弹唱", "清唱", "合唱版", "ai翻唱", "ai版", "仿唱",
    "dj版", "电音版", "夜店版", "车载版", "串烧", "mashup", "混音",
    "0.8x", "0.85x", "0.9x", "1.1x", "1.2x", "1.25x", "1.5x", "变速", "加速", "慢速", "降调", "升调", "男声版", "女声版", "戏腔版", "鬼畜", "念白", "朗诵",
    "演唱会", "现场版", "现场", "livehouse",
    "独奏", "指弹", "鼓谱", "吉他谱", "钢琴谱", "简谱", "曲谱", "教学", "教程", "扒谱", "合集", "盘点",
    "片段", "铃声", "小样", "试听", "前奏", "高潮版", "副歌", "配乐",
)
HARD_REJECT_WORD_REGEXES = (
    ("dj", re.compile(r"\bdj\b", re.IGNORECASE)),
    ("live", re.compile(r"\blive\b", re.IGNORECASE)),
    ("cover", re.compile(r"\bcover\b", re.IGNORECASE)),
    ("remix", re.compile(r"\bremix\b", re.IGNORECASE)),
    ("ktv", re.compile(r"\bktv\b", re.IGNORECASE)),
    ("beat", re.compile(r"\bbeat\b", re.IGNORECASE)),
    ("bgm", re.compile(r"\bbgm\b", re.IGNORECASE)),
    ("demo", re.compile(r"\bdemo\b", re.IGNORECASE)),
)
SHORT_REQUEST_WORDS = ("片段", "铃声", "前奏", "试听", "小样", "demo")

# 从标题里清理掉的常见噪音（主要针对 YouTube 视频标题）
TITLE_NOISE = re.compile(
    r"[\(\[【（][^\)\]】）]*(official|mv|m/v|lyrics?|audio|video|hd|hq|4k|1080p|720p|"
    r"高清|官方|完整版|无损|高音质)[^\)\]】）]*[\)\]】）]",
    re.IGNORECASE,
)
TITLE_TAIL = re.compile(r"\s*[-|｜]\s*(official|lyrics?|audio|video|mv).*$", re.IGNORECASE)


class Cand(object):
    """统一的候选表示，让两个引擎共用同一套排序逻辑。"""

    __slots__ = ("engine", "source", "title", "artist", "ext", "size", "url", "duration", "raw")

    def __init__(self, engine, source, title, artist, ext, size, url, duration=None, raw=None):
        self.engine = engine
        self.source = source
        self.title = (title or "").strip()
        self.artist = (artist or "").strip()
        self.ext = (ext or "").lower().lstrip(".")
        self.size = int(size or 0)
        self.url = url
        self.duration = duration
        self.raw = raw

    def __repr__(self):
        return "<%s %s - %s %s>" % (self.engine, self.artist, self.title, self.ext)


def tokenize(keyword):
    """把 "歌名 歌手" 拆成词用于匹配，兼容中英文分隔符。"""
    tokens, cur = [], ""
    for ch in keyword:
        if ch in SEPARATORS:
            if cur:
                tokens.append(cur)
                cur = ""
        else:
            cur += ch
    if cur:
        tokens.append(cur)
    return [t.strip().lower() for t in tokens if t.strip()]


def norm(text):
    """归一化：去空格、标点、大小写，用于宽松包含比较。"""
    return re.sub(r"[\s\-_·・,，.。()（）\[\]【】'\"!！?？&/+]", "", (text or "").lower())


def relevance_ok(c, tokens):
    """相关性硬门槛：宁可不下载，也绝不能把不相干的歌塞进曲库。

    支持：
    - 单词查询（如 "张宇" 或 "稻香"）：出现在歌名或歌手中即可；
    - 多词查询（同时兼容 "歌名 歌手" 与 "歌手 歌名" 两种顺序）：所有关键词均须命中歌名或歌手。
    """
    if not tokens:
        return True
    title_n = norm(c.title)
    artist_n = norm(c.artist)
    combined_n = title_n + " " + artist_n

    norm_tokens = [norm(t) for t in tokens if norm(t)]
    if not norm_tokens:
        return True

    if len(norm_tokens) == 1:
        t0 = norm_tokens[0]
        return t0 in title_n or t0 in artist_n

    # 多词查询：要求每个 token 都命中歌名或歌手，且至少有一个命中歌名（防止搜 "周杰伦 稻香" 匹配到无关歌手）
    all_hit = all(t in combined_n for t in norm_tokens)
    if not all_hit:
        return False
    any_title = any(t in title_n for t in norm_tokens)
    if not any_title:
        return False
    if str(c.source or "").lower() == "kuwo":
        if not any(t in artist_n for t in norm_tokens):
            return False
    return True


def rank_score(c, tokens):
    haystack = ("%s %s" % (c.title, c.artist)).lower()
    norm_tokens = [norm(t) for t in tokens if norm(t)]
    hits = sum(1 for t in tokens if t in haystack)
    exact = 1 if any(norm(c.title) == nt for nt in norm_tokens) else 0
    clean = 0 if any(w in haystack for w in BAD_WORDS) else 1
    # 歌手完全一致优先，避免下到「五月天&李荣浩&萧敬腾&毛不易」这种拼盘版
    artist_n = norm(c.artist)
    artist_exact = 1 if len(norm_tokens) > 1 and any(artist_n == nt for nt in norm_tokens) else 0
    # 时长合理性：完整歌曲 1.5~10 分钟
    dur_ok = 1 if (c.duration and MIN_DURATION_SEC <= c.duration <= MAX_DURATION_SEC) else 0
    return (
        exact,
        clean,
        artist_exact,
        dur_ok,
        1 if tokens and hits == len(tokens) else 0,
        1 if c.ext in LOSSLESS_EXTS else 0,
        min(c.size, 80 * 1024 * 1024),
    )


def safe_name(text, fallback="unknown"):
    cleaned = ILLEGAL_CHARS.sub("_", (text or "").strip())
    cleaned = re.sub(r"\s+", " ", cleaned).strip(" .")
    return cleaned or fallback


def clean_display_title(title):
    """去掉标题里的 (Official Music Video) / 【高清】 之类噪音，让歌名干净些。"""
    text = TITLE_NOISE.sub("", title or "")
    text = TITLE_TAIL.sub("", text)
    text = re.sub(r"\s+", " ", text).strip(" -|｜")
    return text or (title or "").strip()


def clean_lyrics_text(lyric_text):
    """去掉酷我等音源塞进来的私有标签行（[kuwo:020]、[ver:v1.0]），保留标准 LRC 时间轴。"""
    if not lyric_text:
        return ""
    keep = []
    for line in lyric_text.replace("\r\n", "\n").split("\n"):
        stripped = line.strip()
        if re.match(r"^\[(kuwo|ver|kg|qq|by|hash|total|sign|krc):", stripped, re.IGNORECASE):
            continue
        if stripped:
            keep.append(stripped)
    return "\n".join(keep)


def write_lyrics(audio_path, lyric_text=None):
    """整理 sidecar .lrc：musicdl 自身会写一份，但可能带私有标签；缺失时用搜索结果的歌词补。"""
    lrc_path = os.path.splitext(audio_path)[0] + ".lrc"
    raw = ""
    if os.path.exists(lrc_path) and os.path.getsize(lrc_path) > 0:
        with open(lrc_path, "r", encoding="utf-8", errors="replace") as fp:
            raw = fp.read()
    source_text = raw or lyric_text
    cleaned = clean_lyrics_text(source_text)
    if not cleaned.strip():
        return None
    if cleaned != raw.strip():
        with open(lrc_path, "w", encoding="utf-8") as fp:
            fp.write(cleaned + "\n")
    return lrc_path


def fetch_cover_from_itunes(title, artist, timeout=6):
    """从 iTunes 公开搜索接口取 600x600 封面，用作 Kuwo 缺图时的兜底。

    只接受「歌名能对上」的结果，宁可不贴图也不贴错图。
    """
    title = clean_display_title(title or "").strip()
    artist = (artist or "").strip()
    if not title:
        return None
    query = ("%s %s" % (title, artist)).strip()
    try:
        import requests

        resp = requests.get(
            "https://itunes.apple.com/search",
            params={"term": query, "entity": "song", "limit": 5},
            timeout=timeout,
            headers={"User-Agent": "Mozilla/5.0"},
        )
        resp.raise_for_status()
        results = resp.json().get("results", [])
    except Exception:
        return None
    low = title.lower()
    for item in results:
        name = (item.get("trackName") or "").lower()
        if not name:
            continue
        if low not in name and name not in low:
            continue
        art = item.get("artworkUrl100") or ""
        if art:
            return art.replace("100x100bb", "600x600bb")
    return None


def write_cover(audio_path, cover_source):
    """cover_source 可以是 http(s) 链接，也可以是本地图片路径。"""
    if not cover_source:
        return None
    base = os.path.splitext(audio_path)[0]
    data, ext = None, ".jpg"

    if cover_source.startswith(("http://", "https://")):
        import requests

        # 酷我图床偶发读超时，限定较短超时并最多重试一次，避免单首卡死
        for attempt in range(2):
            try:
                resp = requests.get(cover_source, timeout=8, headers={"User-Agent": "Mozilla/5.0"})
                resp.raise_for_status()
                data = resp.content
                if "png" in resp.headers.get("Content-Type", ""):
                    ext = ".png"
                break
            except Exception as err:
                if attempt == 1:
                    print("[fetch] 封面下载失败（已跳过）: %s" % err, file=sys.stderr)
                    return None
                time.sleep(0.5)
    elif os.path.isfile(cover_source):
        with open(cover_source, "rb") as fp:
            data = fp.read()
        if cover_source.lower().endswith(".png"):
            ext = ".png"

    if not data:
        return None
    cover_path = base + ext
    with open(cover_path, "wb") as fp:
        fp.write(data)
    return cover_path


def drop_stray_pkl(outdir):
    """musicdl 会把 download_results.pkl 写到产物同目录，顺手清掉，别污染音乐目录。"""
    for name in ("download_results.pkl", "search_results.pkl"):
        try:
            os.remove(os.path.join(outdir, name))
        except OSError:
            pass


def find_existing_file(outdir, keyword):
    """manifest 缺记录时的兜底：看「歌名 + 歌手」是否都出现在已有文件名里。

    早期版本写进 manifest 的 key 可能是被 stdin 截断的半个汉字（如 "迅"），
    这类脏 key 永远不会再命中，导致同一首歌每次同步都被重下。
    落盘命名固定为「歌手 - 歌名.mp3」，所以按文件名反查就能认出来。
    """
    tokens = tokenize(keyword)
    if not tokens:
        return None
    try:
        names = os.listdir(outdir)
    except OSError:
        return None
    for name in sorted(names):
        if not name.lower().endswith(AUDIO_EXTS):
            continue
        stem = os.path.splitext(name)[0].lower()
        if all(t in stem for t in tokens):
            return name
    return None


def load_manifest(outdir):
    try:
        with open(os.path.join(outdir, MANIFEST_NAME), "r", encoding="utf-8") as fp:
            data = json.load(fp)
    except (OSError, ValueError):
        return {}
    if not isinstance(data, dict):
        return {}
    # 丢掉带代理字符的脏 key（早期 stdin 被截断留下的半个汉字），
    # 它们永远匹配不上新关键词，只会让 manifest 越来越肿。
    return {k: v for k, v in data.items()
            if isinstance(v, dict) and not any(0xD800 <= ord(ch) <= 0xDFFF for ch in k)}


def save_manifest(outdir, manifest):
    path = os.path.join(outdir, MANIFEST_NAME)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as fp:
        json.dump(manifest, fp, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def has_ffmpeg():
    return shutil.which("ffmpeg") is not None


def transcode_to_mp3(src, dst, bitrate="192k", title=None, artist=None, album=None):
    """转成 mp3 以省空间。已经是 mp3 就直接搬过去，不重编码（避免二次损失）。"""
    if src.lower().endswith(".mp3"):
        shutil.move(src, dst)
        return dst
    if not has_ffmpeg():
        raise RuntimeError("需要 ffmpeg 才能转码，请先安装")
    cmd = [
        "ffmpeg", "-y", "-hide_banner", "-loglevel", "error",
        "-i", src, "-vn", "-c:a", "libmp3lame", "-b:a", bitrate,
        "-map_metadata", "0", "-id3v2_version", "3",
    ]
    # 酷我有一部分文件的标签全是占位值（实测「倒带」是 title=kuwo/artist=kuwo），
    # 原样复制会让播放器把歌名显示成 kuwo，所以后面显式覆盖。
    for flag, value in (("title", title), ("artist", artist), ("album", album)):
        if value and str(value).strip() and str(value).strip().lower() != "kuwo":
            cmd += ["-metadata", "%s=%s" % (flag, str(value).strip())]
    cmd.append(dst)
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode != 0 or not os.path.exists(dst):
        raise RuntimeError("ffmpeg 转码失败: %s" % proc.stderr.decode("utf-8", "replace")[-300:])
    try:
        os.remove(src)
    except OSError:
        pass
    return dst


def resolve_cookies(path):
    """cookie 可以是单个文件，也可以是一个目录（合并其中所有 *.txt）。返回临时合并文件路径。"""
    if not path:
        return None
    path = os.path.abspath(path)
    if os.path.isfile(path):
        return path if os.path.getsize(path) > 0 else None
    if os.path.isdir(path):
        files = sorted(glob.glob(os.path.join(path, "*.txt")))
        if not files:
            return None
        lines = ["# Netscape HTTP Cookie File"]
        seen = set()
        for item in files:
            with open(item, "r", encoding="utf-8", errors="replace") as fp:
                for line in fp:
                    stripped = line.rstrip("\n")
                    # 保留 #HttpOnly_ 开头的真实 cookie 行，只跳过注释与表头
                    if not stripped.strip():
                        continue
                    if stripped.startswith("#") and not stripped.startswith("#HttpOnly_"):
                        continue
                    if stripped in seen:
                        continue
                    seen.add(stripped)
                    lines.append(stripped)
        if len(lines) <= 1:
            return None
        merged = tempfile.NamedTemporaryFile(
            mode="w", prefix="cookies-", suffix=".txt", delete=False, encoding="utf-8")
        merged.write("\n".join(lines) + "\n")
        merged.close()
        os.chmod(merged.name, 0o600)
        return merged.name
    return None


def run_ytdlp(args, timeout=180):
    if not YTDLP_BIN:
        raise RuntimeError("找不到 yt-dlp，请先安装（pip install yt-dlp）")
    cmd = [YTDLP_BIN]
    if shutil.which("node"):
        cmd += ["--js-runtimes", "node"]
    cmd += args
    try:
        proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=timeout)
    except subprocess.TimeoutExpired:
        raise RuntimeError("yt-dlp 超时（%ss）" % timeout)
    return proc.returncode, proc.stdout.decode("utf-8", "replace"), proc.stderr.decode("utf-8", "replace")


_PATCHED_REQUESTS_LOCK = threading.Lock()
_ORIG_SESSION_REQUEST = None


def apply_requests_default_timeout(default_timeout):
    """给 musicdl 内部的 requests 请求加上默认超时兜底，防止慢音源永久卡死。"""
    global _ORIG_SESSION_REQUEST
    try:
        import requests
    except ImportError:
        return
    with _PATCHED_REQUESTS_LOCK:
        if _ORIG_SESSION_REQUEST is None:
            _ORIG_SESSION_REQUEST = requests.sessions.Session.request
        orig = _ORIG_SESSION_REQUEST

        def bounded_request(self, method, url, **kwargs):
            if kwargs.get("timeout") is None:
                kwargs["timeout"] = default_timeout
            else:
                try:
                    if float(kwargs["timeout"]) > default_timeout:
                        kwargs["timeout"] = default_timeout
                except (TypeError, ValueError):
                    kwargs["timeout"] = default_timeout
            return orig(self, method, url, **kwargs)

        requests.sessions.Session.request = bounded_request


def _parse_kuwo_minfo(minfo):
    """从酷我 MINFO 字符串里挑选最高音质格式与大致大小。"""
    best_fmt = "mp3"
    best_size = 0
    best_rank = -1
    for part in (minfo or "").split(";"):
        kvs = {}
        for item in part.split(","):
            if ":" in item:
                k, v = item.split(":", 1)
                kvs[k.strip().lower()] = v.strip()
        fmt = kvs.get("format", "").lower()
        if not fmt or fmt in UNSUPPORTED_EXTS:
            continue
        rank = 3 if fmt in LOSSLESS_EXTS else (2 if fmt == "mp3" else 1)
        try:
            bitrate = int(kvs.get("bitrate", "0"))
        except ValueError:
            bitrate = 0
        rank_tuple = (rank, bitrate)
        size_str = kvs.get("size", "").lower()
        size_bytes = 0
        m = re.match(r"([\d.]+)\s*(mb|kb|gb|b)?", size_str)
        if m:
            num = float(m.group(1))
            unit = m.group(2) or "b"
            mult = {"gb": 1024 ** 3, "mb": 1024 ** 2, "kb": 1024, "b": 1}.get(unit, 1)
            size_bytes = int(num * mult)
        if best_rank == -1 or rank_tuple > best_rank:
            best_rank = rank_tuple
            best_fmt = fmt
            best_size = size_bytes
    return best_fmt, best_size


def search_kuwo_fast(keyword, limit=8, timeout=5):
    """仅用于 -l 预览候选的轻量级酷我直连检索（通常 0.5~1.5s 返回，不拉取完整音频链接）。"""
    qs = urllib.parse.urlencode({
        "all": keyword,
        "ft": "music",
        "itemset": "web_2013",
        "client": "kt",
        "pn": 0,
        "rn": max(5, limit),
        "rformat": "json",
        "encoding": "utf8",
    })
    url = "https://search.kuwo.cn/r.s?" + qs
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
            "Referer": "https://www.kuwo.cn/",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", "replace")
    except Exception as err:
        print("[fetch] kuwo 快速搜索异常: %s" % err, file=sys.stderr)
        return []

    try:
        data = json.loads(raw)
    except ValueError:
        # 酷我常返回单引号 JS 对象字面量，用 ast.literal_eval 安全解析，避免 \u0026 二次转义
        try:
            data = ast.literal_eval(raw)
        except Exception:
            return []
    if not isinstance(data, dict):
        return []

    abslist = data.get("abslist") or []
    out = []
    for item in abslist:
        if not isinstance(item, dict):
            continue
        title = html.unescape(item.get("SONGNAME") or item.get("NAME") or "").replace("\xa0", " ").strip()
        artist = html.unescape(item.get("ARTIST") or "").replace("\xa0", " ").replace("&", "、").strip()
        rid = (item.get("MUSICRID") or "").replace("MUSIC_", "").strip()
        if not title or not rid:
            continue
        try:
            duration = int(float(item.get("DURATION") or 0)) or None
        except (TypeError, ValueError):
            duration = None
        fmt, size = _parse_kuwo_minfo(item.get("MINFO") or "")
        if 0 < size < MIN_AUDIO_BYTES:
            continue
        out.append(Cand(
            "musicdl",
            "kuwo",
            title,
            artist or "未知歌手",
            fmt,
            size,
            "kuwo://%s" % rid,
            duration,
            raw={"rid": rid, "title": title, "artist": artist},
        ))
    return out


def search_ytdlp(keyword, platforms, number, cookies, timeout=90):
    """用 yt-dlp 的搜索前缀并行列候选。单平台失败只记警告，不影响其他平台。"""
    valid_platforms = []
    for name in platforms:
        prefix = PLATFORM_PREFIX.get(name.lower())
        if not prefix:
            print("[fetch] 未知平台，跳过: %s" % name, file=sys.stderr)
            continue
        valid_platforms.append((name, prefix))
    if not valid_platforms:
        return []

    def _query_one(item):
        name, prefix = item
        query = (prefix % number) + keyword
        args = [
            "--flat-playlist", "--no-warnings", "--ignore-errors",
            "--print", "%(id)s\t%(title)s\t%(duration)s\t%(uploader,channel,artist)s\t%(webpage_url)s\t%(url)s",
            query,
        ]
        if cookies:
            args = ["--cookies", cookies] + args
        try:
            code, stdout, stderr = run_ytdlp(args, timeout=timeout)
        except RuntimeError as err:
            print("[fetch] %s 搜索超时: %s" % (name, err), file=sys.stderr)
            return []
        if code != 0 and not stdout.strip():
            hint = stderr.strip().splitlines()[-1] if stderr.strip() else "未知错误"
            if "Sign in to confirm" in stderr:
                hint = "YouTube 要求验证机器人身份 —— 需要提供 cookies.txt"
            elif "412" in stderr:
                hint = "HTTP 412 —— 海外 IP 被拦截，需要提供 cookies.txt"
            print("[fetch] %s 搜索失败: %s" % (name, hint), file=sys.stderr)
            return []
        items = []
        for line in stdout.splitlines():
            parts = line.split("\t")
            if len(parts) < 2 or not parts[0].strip():
                continue
            vid = parts[0].strip()
            title = parts[1].strip()
            duration = None
            if len(parts) > 2 and parts[2].strip() not in ("", "NA", "None"):
                try:
                    duration = int(float(parts[2]))
                except ValueError:
                    duration = None
            uploader = parts[3].strip() if len(parts) > 3 else ""
            full_url = ""
            for idx in (4, 5):
                if len(parts) > idx and parts[idx].strip().startswith("http"):
                    full_url = parts[idx].strip()
                    break
            items.append(Cand("ytdlp", name, title, uploader, "mp3", 0,
                              full_url or vid, duration, raw={"id": vid, "url": full_url}))
        return items

    out = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(valid_platforms)) as pool:
        for res in pool.map(_query_one, valid_platforms):
            out.extend(res)
    return out


def search_musicdl(keyword, sources, work_dir, search_size=5, req_timeout=10, wall_timeout=14):
    """并行检索各 musicdl 音源，限制单音源 HTTP 超时与总等待时间。"""
    from musicdl import musicdl

    apply_requests_default_timeout(req_timeout)
    clients = {}
    out = []

    def _search_one(src):
        sub_dir = os.path.join(work_dir, src)
        os.makedirs(sub_dir, exist_ok=True)
        cli = musicdl.MusicClient(
            music_sources=[src],
            init_music_clients_cfg={src: {"work_dir": sub_dir, "search_size_per_source": search_size}},
        )
        res = cli.search(keyword=keyword)
        cands = []
        for items in (res or {}).values():
            for info in (items or []):
                if not getattr(info, "download_url", None):
                    continue
                ext = str(getattr(info, "ext", "") or "").lower().lstrip(".")
                if ext in UNSUPPORTED_EXTS:
                    continue
                try:
                    size = int(info.file_size_bytes or 0)
                except (TypeError, ValueError):
                    size = 0
                if 0 < size < MIN_AUDIO_BYTES:
                    print("[fetch] 丢弃过小候选: %s - %s (%d bytes)"
                          % (info.singers, info.song_name, size))
                    continue
                cands.append(Cand("musicdl", info.source, info.song_name, info.singers,
                                  info.ext, size, info.download_url, None, raw=info))
        return src, cli, cands

    if not sources:
        return None, []

    pool = concurrent.futures.ThreadPoolExecutor(max_workers=len(sources))
    futures = {pool.submit(_search_one, src): src for src in sources}
    try:
        done, not_done = concurrent.futures.wait(futures.keys(), timeout=wall_timeout)
        for fut in done:
            src = futures[fut]
            try:
                _, cli, cands = fut.result()
                clients[src] = cli
                out.extend(cands)
            except Exception as err:
                print("[fetch] %s 搜索异常: %s" % (src, err), file=sys.stderr)
        for fut in not_done:
            src = futures[fut]
            print("[fetch] %s 搜索超时（>%ss），已跳过" % (src, wall_timeout), file=sys.stderr)
            fut.cancel()
    finally:
        pool.shutdown(wait=False)

    # 返回一个聚合/匹配 client 映射，方便 download_musicdl 按 source 路由
    return clients, out


def download_musicdl(client_or_map, cand, outdir, want_mp3, bitrate, tmpdir):
    apply_requests_default_timeout(20)
    info = cand.raw
    ext = str(info.ext or "mp3").lower().lstrip(".")
    base = "%s - %s" % (safe_name(info.singers), safe_name(info.song_name))
    raw_target = os.path.join(tmpdir, "%s.%s" % (base, ext))
    info._save_path = raw_target

    if isinstance(client_or_map, dict):
        src_key = SOURCE_ALIASES.get(str(cand.source or "").lower(), "")
        client = client_or_map.get(src_key) or next(iter(client_or_map.values()), None)
    else:
        client = client_or_map
    if not client:
        raise RuntimeError("musicdl 客户端不可用")

    downloaded = client.download(song_infos=[info])
    drop_stray_pkl(outdir)
    drop_stray_pkl(tmpdir)
    if not os.path.exists(raw_target):
        # 兜底：部分 musicdl 版本会把文件写入 work_dir 子目录
        fallback_files = [
            p for p in glob.glob(os.path.join(tmpdir, "**", "*.*"), recursive=True)
            if os.path.splitext(p)[1].lower() in AUDIO_EXTS and os.path.getsize(p) >= MIN_AUDIO_BYTES
        ]
        if fallback_files:
            raw_target = fallback_files[0]
        elif not downloaded:
            raise RuntimeError("musicdl 下载失败")
        else:
            raise RuntimeError("musicdl 未生成有效音频文件")

    if want_mp3:
        target = os.path.join(outdir, base + ".mp3")
        transcode_to_mp3(raw_target, target, bitrate,
                         title=clean_display_title(getattr(info, "song_name", "")),
                         artist=getattr(info, "singers", None),
                         album=getattr(info, "album", None))
    else:
        target = os.path.join(outdir, os.path.basename(raw_target))
        shutil.move(raw_target, target)

    lrc = write_lyrics(target, getattr(info, "lyric", None))
    cover_src = getattr(info, "cover_url", None)
    if not cover_src:
        # Kuwo 对一部分歌压根不返回封面地址（实测「听海」「日不落」都是这样），
        # 用 iTunes 的公开搜索接口兜一张，歌名对不上就不要，避免贴错图。
        cover_src = fetch_cover_from_itunes(getattr(info, "song_name", ""), getattr(info, "singers", ""))
    cover = write_cover(target, cover_src)
    return target, lrc, cover


def download_ytdlp(cand, outdir, want_mp3, bitrate, cookies, tmpdir):
    if str(cand.url).startswith("http"):
        url = cand.url
    elif cand.source.lower() in ("bilibili", "b站"):
        url = "https://www.bilibili.com/video/%s" % cand.url
    else:
        url = "https://www.youtube.com/watch?v=%s" % cand.url

    stem = os.path.join(tmpdir, "audio")
    args = [
        "--no-playlist", "--no-warnings", "--ignore-errors", "--retries", "3",
        "--concurrent-fragments", "4", "--socket-timeout", "20",
        "--embed-metadata", "--write-thumbnail", "--convert-thumbnails", "jpg",
        "-o", stem + ".%(ext)s",
    ]
    if want_mp3:
        args += ["-x", "--audio-format", "mp3", "--audio-quality", bitrate.upper()]
    else:
        args += ["-f", "bestaudio/best"]
    if cookies:
        args = ["--cookies", cookies] + args
    args.append(url)

    code, stdout, stderr = run_ytdlp(args, timeout=300)
    produced = [p for p in glob.glob(stem + ".*")
                if os.path.splitext(p)[1].lower() in AUDIO_EXTS]
    if not produced:
        tail = stderr.strip().splitlines()[-1] if stderr.strip() else "无输出"
        raise RuntimeError("yt-dlp 下载失败: %s" % tail)

    audio = produced[0]
    base = "%s - %s" % (safe_name(cand.artist, "未知歌手"), safe_name(clean_display_title(cand.title)))
    if want_mp3:
        target = os.path.join(outdir, base + ".mp3")
        transcode_to_mp3(audio, target, bitrate,
                         title=clean_display_title(cand.title),
                         artist=cand.artist)
    else:
        target = os.path.join(outdir, "%s%s" % (base, os.path.splitext(audio)[1]))
        shutil.move(audio, target)

    cover_file = None
    for pic in glob.glob(stem + ".jp*g") + glob.glob(stem + ".png"):
        cover_file = pic
        break
    cover = write_cover(target, cover_file) if cover_file else None
    lrc = write_lyrics(target)
    return target, lrc, cover


def cmd_list_existing(args):
    """离线检查清单里哪些歌已经下载完成（不联网、不搜索）。

    增量同步靠它：一次进程内把「已存在」全算出来，脚本循环里直接跳过，
    不再为每首已下载的歌起一次进程、等一次搜索间隔。
    判定顺序与单曲下载一致：先看 manifest 记录的文件是否还在，再按文件名兜底。
    """
    outdir = os.path.abspath(args.outdir)
    listfile = os.path.abspath(args.list_existing)
    if not os.path.isfile(listfile):
        print("[fetch] 清单不存在: %s" % listfile, file=sys.stderr)
        return 2

    manifest = load_manifest(outdir)
    try:
        names = sorted(n for n in os.listdir(outdir) if n.lower().endswith(AUDIO_EXTS))
    except OSError:
        names = []
    stems = [os.path.splitext(n)[0].lower() for n in names]

    have, missing = [], []
    seen = set()
    with open(listfile, "r", encoding="utf-8", errors="replace") as fp:
        for raw in fp:
            keyword = " ".join(raw.split())
            if not keyword or keyword.startswith("#") or keyword in seen:
                continue
            seen.add(keyword)
            record = manifest.get(keyword) or {}
            recorded = record.get("file")
            ok = bool(recorded) and os.path.exists(os.path.join(outdir, recorded))
            if not ok:
                tokens = tokenize(keyword)
                ok = bool(tokens) and any(all(t in stem for t in tokens) for stem in stems)
            (have if ok else missing).append(keyword)

    for keyword in have:
        print(keyword)
    for keyword in missing:
        print("[fetch] 待抓: %s" % keyword, file=sys.stderr)
    print("[fetch] 已存在 %d 首，待抓 %d 首" % (len(have), len(missing)), file=sys.stderr)
    return 0


def cmd_doctor(args):
    """自检：依赖是否齐、cookie 是否就位、各站点现在能不能连。"""
    print("== 依赖 ==")
    print("  python      : %s" % sys.version.split()[0])
    print("  ffmpeg      : %s" % ("可用" if has_ffmpeg() else "缺失（转 mp3 需要）"))
    print("  yt-dlp      : %s" % (shutil.which(YTDLP_BIN) or "缺失"))
    print("  node(JS运行时): %s" % (shutil.which("node") or "缺失（YouTube 提取需要）"))

    print("\n== cookies ==")
    cookie_file = resolve_cookies(args.cookies)
    if cookie_file:
        count = sum(1 for line in open(cookie_file, encoding="utf-8", errors="replace")
                    if line.strip() and not line.startswith("#") or line.startswith("#HttpOnly_"))
        print("  路径: %s" % args.cookies)
        print("  条目: %d 行" % count)
        domains = set()
        for line in open(cookie_file, encoding="utf-8", errors="replace"):
            if line.startswith("#HttpOnly_"):
                domains.add(line[10:].split("\t")[0])
            elif line.strip() and not line.startswith("#"):
                domains.add(line.split("\t")[0])
        print("  站点: %s" % (", ".join(sorted(d for d in domains if d)) or "无"))
    else:
        print("  未找到 cookies —— YouTube / Bilibili 将无法下载")

    print("\n== 站点可达性 ==")
    print("  （搜索能过不等于能下载，这里用 --simulate 走完整提取，才能真正探出风控）")
    if not YTDLP_BIN:
        print("  跳过：未找到 yt-dlp")
        return 0
    for name in ["youtube", "bilibili", "soundcloud"]:
        prefix = PLATFORM_PREFIX[name] % 1
        probe = ["--simulate", "-f", "bestaudio/best", "--no-warnings", "--ignore-errors",
                 "--print", "%(title)s", prefix + "test"]
        if cookie_file:
            probe = ["--cookies", cookie_file] + probe
        try:
            code, stdout, stderr = run_ytdlp(probe, timeout=60)
            if stdout.strip():
                print("  %-11s 可下载" % name)
                continue
            if "Sign in to confirm" in stderr:
                note = "仅搜索可用，提取被风控 —— 需要 cookies"
            elif "412" in stderr:
                note = "HTTP 412 —— 海外 IP 被拦截，需要 cookies"
            else:
                note = (stderr.strip().splitlines() or ["失败"])[-1][:70]
            print("  %-11s 不可下载：%s" % (name, note))
        except RuntimeError as err:
            print("  %-11s 超时 %s" % (name, err))
    return 0


def main():
    parser = argparse.ArgumentParser(prog="fetch-music", description="搜索并下载单曲（音频+歌词+封面）")
    parser.add_argument("-k", "--keyword", help="歌名 歌手")
    parser.add_argument("-o", "--outdir", default="/var/www/music")
    parser.add_argument("-s", "--sources", default="kuwo,fivesing",
                        help="musicdl 音源，逗号分隔（kuwo / fivesing / netease / qq / migu …）。"
                             "实测 qq/kugou/migu 已失效，netease 极慢且噪声大，默认不启用")
    parser.add_argument("-p", "--platforms", default="youtube,bilibili",
                        help="yt-dlp 平台，逗号分隔（youtube / bilibili / soundcloud）")
    parser.add_argument("-e", "--engine", default="auto", choices=["auto", "musicdl", "ytdlp"],
                        help="auto=先 musicdl 再回落 yt-dlp；也可强制单引擎")
    parser.add_argument("--format", default="mp3", choices=["mp3", "original"],
                        help="mp3=统一转 192k 省空间（默认）；original=保留原格式（无损仍为 FLAC）")
    parser.add_argument("--bitrate", default="192k", help="mp3 码率，默认 192k")
    parser.add_argument("--cookies", default=DEFAULT_COOKIE_PATH,
                        help="cookies.txt 文件或存放多个 txt 的目录（默认 %s）" % DEFAULT_COOKIE_PATH)
    parser.add_argument("-n", "--number", type=int, default=5, help="每平台列出的候选数量")
    parser.add_argument("-l", "--list", action="store_true", help="只列候选，不下载")
    parser.add_argument("-f", "--force", action="store_true", help="忽略已下载记录，强制重新下载")
    parser.add_argument("--list-existing", metavar="LISTFILE", dest="list_existing",
                        help="离线列出清单中已下载完成的关键词（不联网），供增量同步跳过用")
    parser.add_argument("--doctor", action="store_true", help="自检依赖、cookies 与站点可达性")
    parser.add_argument("--tmpdir", default="/var/tmp/fetch-music", help="中间文件目录")
    args = parser.parse_args()

    if args.doctor:
        return cmd_doctor(args)

    if args.list_existing:
        return cmd_list_existing(args)

    if not args.keyword:
        parser.error("需要 -k 指定歌名")

    keyword = " ".join(args.keyword.split())
    if not keyword:
        print("[fetch] 关键词为空", file=sys.stderr)
        return 2

    outdir = os.path.abspath(args.outdir)
    os.makedirs(outdir, exist_ok=True)
    want_mp3 = args.format == "mp3"
    sources = [SOURCE_ALIASES.get(s.strip().lower(), s.strip()) for s in args.sources.split(",") if s.strip()]
    platforms = [s.strip() for s in args.platforms.split(",") if s.strip()]
    cookies = resolve_cookies(args.cookies)

    if not cookies:
        skipped = [p for p in platforms if p.lower() in COOKIE_REQUIRED]
        if skipped:
            print("[fetch] 跳过 %s：未配置 cookies（说明见 deploy/cookies/README.md）"
                  % ",".join(skipped))
            platforms = [p for p in platforms if p.lower() not in COOKIE_REQUIRED]

    manifest = load_manifest(outdir)
    if not args.force and not args.list:
        record = manifest.get(keyword) or {}
        recorded = record.get("file")
        if recorded and os.path.exists(os.path.join(outdir, recorded)):
            print("[fetch] 已存在，跳过: %s -> %s" % (keyword, recorded))
            return 0
        # manifest 里没有可用记录（历史脏 key / 旧版条目）时按文件名兜底，
        # 顺手把正确 key 写回去，下次就不用再扫目录了。
        reused = find_existing_file(outdir, keyword)
        if reused:
            manifest[keyword] = dict(
                record,
                file=reused,
                ext=os.path.splitext(reused)[1].lstrip("."),
                bytes=os.path.getsize(os.path.join(outdir, reused)),
            )
            save_manifest(outdir, manifest)
            print("[fetch] 已存在（按文件名匹配），跳过: %s -> %s" % (keyword, reused))
            return 0

    work_root = os.path.abspath(args.tmpdir)
    os.makedirs(work_root, exist_ok=True)
    work_dir = tempfile.mkdtemp(prefix="run-", dir=work_root)

    client = None
    candidates = []
    try:
        # -l（仅列表预览）快速通道：先走酷我轻量直连检索（~0.5-1.5s），命中即刻返回，避免 musicdl 逐条探测链接耗时 10-20s
        if args.list and args.engine in ("auto", "musicdl") and "KuwoMusicClient" in sources:
            candidates = search_kuwo_fast(keyword, limit=max(8, args.number * 2), timeout=5)
            if candidates:
                print("[fetch] 快速通道命中 %d 个候选（来源 kuwo）" % len(candidates))

        if not candidates and args.engine in ("auto", "musicdl"):
            try:
                req_to = 5 if args.list else 8
                wall_to = 7 if args.list else 12
                sz = 4 if args.list else 5
                client, candidates = search_musicdl(
                    keyword, sources, work_dir,
                    search_size=sz, req_timeout=req_to, wall_timeout=wall_to,
                )
            except Exception as err:
                print("[fetch] musicdl 搜索异常: %s" % err, file=sys.stderr)
                candidates = []
            if candidates:
                print("[fetch] musicdl 命中 %d 个候选（来源 %s）" % (len(candidates), ",".join(sources)))

        if args.engine == "ytdlp" or (args.engine == "auto" and not candidates):
            if platforms:
                if args.engine == "auto":
                    print("[fetch] musicdl 无结果，回落到 yt-dlp（%s）" % ",".join(platforms))
                yt_timeout = 10 if args.list else 20
                candidates += search_ytdlp(keyword, platforms, args.number, cookies, timeout=yt_timeout)

        if not candidates:
            print("[fetch] 无可用候选: %s" % keyword, file=sys.stderr)
            print("[fetch] 提示：跑 `fetch-music.py --doctor` 看各站点状态；"
                  "YouTube/Bilibili 云服务器必须配 cookies", file=sys.stderr)
            return 3

        tokens = tokenize(keyword)
        low_kw = keyword.lower()
        allow_short = any(w in low_kw for w in SHORT_REQUEST_WORDS)
        kept = []
        for c in candidates:
            hay = ("%s %s" % (c.title, c.artist)).lower()
            if (c.artist.strip().startswith("@") or c.title.strip().startswith("@")) and "@" not in keyword:
                print("[fetch] 排除短视频原声账号: %s - %s" % (c.artist, c.title))
                continue
            bad = [w for w in HARD_REJECT_WORDS if w in hay and w not in low_kw]
            if not bad:
                bad = [lbl for lbl, pat in HARD_REJECT_WORD_REGEXES if pat.search(hay) and not pat.search(low_kw)]
            if bad:
                print("[fetch] 排除非原唱候选: %s - %s（含「%s」）" % (c.artist, c.title, bad[0]))
                continue
            if c.title.count("+") >= 2 and "+" not in keyword:
                print("[fetch] 排除多首串烧: %s - %s" % (c.artist, c.title))
                continue
            if not allow_short and c.duration:
                if c.duration < MIN_DURATION_SEC:
                    print("[fetch] 排除过短片段 (%ds): %s - %s" % (c.duration, c.artist, c.title))
                    continue
                if c.duration > MAX_DURATION_SEC:
                    print("[fetch] 排除超长合集 (%ds): %s - %s" % (c.duration, c.artist, c.title))
                    continue
            kept.append(c)
        candidates = kept

        matched = [c for c in candidates if relevance_ok(c, tokens)]
        if not matched:
            print("[fetch] 未找到符合完整原唱标准的候选（≥90秒、非翻唱/DJ/伴奏/片段）: %s" % keyword,
                  file=sys.stderr)
            for c in candidates[:3]:
                print("         已跳过候选: %s - %s" % (c.artist, c.title), file=sys.stderr)
            return 5
        candidates = matched
        candidates.sort(key=lambda c: rank_score(c, tokens), reverse=True)

        if args.list:
            print("\n候选（按完整原唱匹配度/时长/无损/大小排序）：")
            for idx, c in enumerate(candidates[: max(1, args.number)]):
                dur = "%ds" % c.duration if c.duration else "-"
                size = "%.1fMB" % (c.size / 1048576.0) if c.size else "-"
                print("  [%d] %-9s %s - %s | %s | %s | %s"
                      % (idx, c.source, c.artist, c.title, c.ext, size, dur))
            print("共 %d 个可用候选" % len(candidates))
            return 0

        best = candidates[0]
        print("[fetch] 选中: %s - %s (%s, %s, 来源 %s)"
              % (best.artist, best.title, best.ext,
                 "%.1fMB" % (best.size / 1048576.0) if best.size else "大小未知", best.source))

        started = time.time()
        if best.engine == "musicdl":
            target, lrc, cover = download_musicdl(client, best, outdir, want_mp3, args.bitrate, work_dir)
        else:
            target, lrc, cover = download_ytdlp(best, outdir, want_mp3, args.bitrate, cookies, work_dir)

        got = os.path.getsize(target)
        if got < MIN_AUDIO_BYTES and not allow_short:
            for p in (target, lrc, cover):
                try:
                    if p and os.path.exists(p):
                        os.remove(p)
                except OSError:
                    pass
            raise RuntimeError("下载产物只有 %d 字节（低于 500KB 原唱标准），疑似试听片段，已丢弃" % got)
        if not allow_short and shutil.which("ffprobe"):
            try:
                probe = subprocess.run(
                    ["ffprobe", "-v", "error", "-show_entries", "format=duration",
                     "-of", "default=noprint_wrappers=1:nokey=1", target],
                    stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10,
                )
                actual_dur = float((probe.stdout or b"").decode("utf-8", "ignore").strip() or "0")
                if 0 < actual_dur < MIN_DURATION_SEC:
                    for p in (target, lrc, cover):
                        try:
                            if p and os.path.exists(p):
                                os.remove(p)
                        except OSError:
                            pass
                    raise RuntimeError("音频实际时长仅 %ds（低于 90 秒原唱标准，疑似试听片段），已丢弃" % int(actual_dur))
            except ValueError:
                pass

        manifest[keyword] = {
            "file": os.path.basename(target),
            "title": clean_display_title(best.title),
            "artist": best.artist,
            "source": best.source,
            "engine": best.engine,
            "ext": os.path.splitext(target)[1].lstrip("."),
            "bytes": os.path.getsize(target),
            "fetchedAt": int(time.time()),
            "elapsedSec": round(time.time() - started, 1),
            "lyrics": bool(lrc),
            "cover": bool(cover),
        }
        save_manifest(outdir, manifest)

        print("[fetch] 完成: %s (%.1f MB)%s%s"
              % (os.path.basename(target), os.path.getsize(target) / 1048576.0,
                 " + lrc" if lrc else "", " + cover" if cover else ""))
        return 0
    except Exception as err:
        print("[fetch] 失败: %s" % err, file=sys.stderr)
        return 4
    finally:
        shutil.rmtree(work_dir, ignore_errors=True)
        if cookies and cookies.startswith(tempfile.gettempdir()) and "cookies-" in cookies:
            try:
                os.remove(cookies)
            except OSError:
                pass


if __name__ == "__main__":
    sys.exit(main())

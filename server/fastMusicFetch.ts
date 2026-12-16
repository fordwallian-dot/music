import {execFile} from 'child_process';
import fs from 'fs';
import {parseFile} from 'music-metadata';
import path from 'path';
import {promisify} from 'util';
import type {Track, WishlistCandidate} from '../src/types/music.ts';
import {fetchSyncedLyrics, searchAudiusTracks} from './musicSources.ts';
import {getActiveCookieFile, getCookieHeaderForPlatform} from './platformAccounts.ts';
import {
  getServerLibraryTracks,
  indexSingleServerFile,
  MUSIC_DIR,
  readFetchManifest,
  writeFetchManifestEntry,
} from './storage.ts';

const execFileAsync = promisify(execFile);

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const MIN_AUDIO_BYTES = 500 * 1024;
const MIN_SHORT_AUDIO_BYTES = 100 * 1024;
const MIN_DURATION_SEC = 90;
const MAX_DURATION_SEC = 600;
const SEARCH_CACHE_TTL_MS = 120_000;

export interface FastCandidate extends WishlistCandidate {
  artist: string;
  durationSec?: number;
  sizeBytes?: number;
  url: string;
  coverUrl?: string;
}

const searchCache = new Map<string, {expiresAt: number; candidates: FastCandidate[]; logs: string[]}>();

export function clearFastSearchCache(): void {
  searchCache.clear();
}

function findYtDlpBin(): string | null {
  const candidates = ['/opt/music-dl/venv/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function decodeHtml(input: string): string {
  return (input || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\u00a0/g, ' ')
    .trim();
}

function safeFilePart(text: string, fallback = 'unknown'): string {
  const cleaned = (text || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[ .]+|[ .]+$/g, '');
  return cleaned || fallback;
}

function normalizeMatch(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/[\s\-_·・,，.。()（）[\]【】'"!！?？&/+、]/g, '');
}

function tokenizeKeyword(keyword: string): string[] {
  return keyword
    .split(/[\s;,，、|*/\\]+/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

const HARD_REJECT_PHRASES = [
  '创作的原声',
  '抖音原声',
  '快手原声',
  '视频原声',
  '网友原声',
  '伴奏',
  '纯音乐',
  '消音',
  '无人声',
  '人声消除',
  'ktv版',
  'karaoke',
  'instrumental',
  '钢琴版',
  '吉他版',
  '古筝版',
  '笛子版',
  '二胡版',
  '小提琴版',
  '萨克斯版',
  '八音盒',
  '轻音乐',
  '翻奏',
  '演奏版',
  '器乐版',
  '翻唱',
  '翻自',
  '原唱:',
  '原唱：',
  '(原唱',
  '（原唱',
  '[原唱',
  '【原唱',
  '弹唱',
  '清唱',
  '合唱版',
  'ai翻唱',
  'ai版',
  '仿唱',
  'dj版',
  '电音版',
  '夜店版',
  '车载版',
  '串烧',
  'mashup',
  '混音',
  '0.8x',
  '0.85x',
  '0.9x',
  '1.1x',
  '1.2x',
  '1.25x',
  '1.5x',
  '变速',
  '加速',
  '慢速',
  '降调',
  '升调',
  '男声版',
  '女声版',
  '戏腔版',
  '鬼畜',
  '念白',
  '朗诵',
  '演唱会',
  '现场版',
  '现场',
  'livehouse',
  '独奏',
  '指弹',
  '鼓谱',
  '吉他谱',
  '钢琴谱',
  '简谱',
  '曲谱',
  '教学',
  '教程',
  '扒谱',
  '反应',
  'reaction',
  '合集',
  '盘点',
  '铃声',
  '片段',
  '试听',
  '小样',
  '前奏',
  '高潮版',
  '副歌',
  '配乐',
];

const HARD_REJECT_WORD_REGEXES: Array<{label: string; re: RegExp}> = [
  {label: 'dj', re: /\bdj\b/i},
  {label: 'live', re: /\blive\b/i},
  {label: 'cover', re: /\bcover\b/i},
  {label: 'remix', re: /\bremix\b/i},
  {label: 'ktv', re: /\bktv\b/i},
  {label: 'beat', re: /\bbeat\b/i},
  {label: 'bgm', re: /\bbgm\b/i},
  {label: 'demo', re: /\bdemo\b/i},
];

function isShortVersionRequested(rawKeyword: string): boolean {
  const kw = rawKeyword.toLowerCase();
  return ['片段', '铃声', '前奏', '试听', '小样', 'demo'].some((w) => kw.includes(w));
}

function getPureSongTitle(cand: FastCandidate): string {
  const dashIdx = cand.title.indexOf(' - ');
  if ((cand.source === 'kuwo' || cand.source === 'audius') && dashIdx > 0) {
    return cand.title.slice(dashIdx + 3).trim();
  }
  return cand.title;
}

function isCandidateRelevant(cand: FastCandidate, tokens: string[]): boolean {
  const normTokens = tokens.map(normalizeMatch).filter(Boolean);
  if (normTokens.length === 0) return true;

  const titleN = normalizeMatch(cand.title);
  const songTitleN = normalizeMatch(getPureSongTitle(cand));
  const artistN = normalizeMatch(cand.artist);
  const combined = `${titleN} ${artistN}`;

  if (normTokens.length === 1) {
    const t0 = normTokens[0];
    return titleN.includes(t0) || artistN.includes(t0);
  }

  // Multi-token query (e.g. "晴天 周杰伦" or "周杰伦 晴天"):
  // every token must hit title/artist, and at least one token must hit song title.
  const allHit = normTokens.every((nt) => combined.includes(nt));
  if (!allHit) return false;

  const anyTitleHit = normTokens.some((nt) => songTitleN.includes(nt));
  if (!anyTitleHit) return false;

  // For structured Kuwo metadata, ensure the listed artist matches at least one query token
  // so cover artists crediting "(原唱:周杰伦)" in title cannot impersonate the original singer.
  if (cand.source === 'kuwo') {
    const artistMatched = normTokens.some((nt) => artistN.includes(nt));
    if (!artistMatched) return false;
  }

  return true;
}

function getCandidateRejectReason(
  cand: FastCandidate,
  tokens: string[],
  rawKeyword: string
): string | null {
  const kwLower = rawKeyword.toLowerCase();
  const rawLower = `${cand.title} ${cand.artist}`.toLowerCase();
  const artistTrim = (cand.artist || '').trim();
  const songTitleTrim = getPureSongTitle(cand).trim();

  if ((artistTrim.startsWith('@') || songTitleTrim.startsWith('@')) && !rawKeyword.includes('@')) {
    return '短视频原声账号';
  }

  for (const phrase of HARD_REJECT_PHRASES) {
    if (rawLower.includes(phrase) && !kwLower.includes(phrase)) {
      return `非原唱版本（含「${phrase}」）`;
    }
  }

  for (const {label, re} of HARD_REJECT_WORD_REGEXES) {
    if (re.test(rawLower) && !re.test(kwLower)) {
      return `非原唱版本（含「${label}」）`;
    }
  }

  const plusCount = (cand.title.match(/\+/g) || []).length;
  if (plusCount >= 2 && !rawKeyword.includes('+')) {
    return '多首串烧合集';
  }

  if (!isShortVersionRequested(rawKeyword) && cand.durationSec && cand.durationSec > 0) {
    if (cand.durationSec < MIN_DURATION_SEC) {
      return `时长仅 ${cand.durationSec} 秒（低于 90 秒原唱标准）`;
    }
    if (cand.durationSec > MAX_DURATION_SEC) {
      return `时长 ${cand.durationSec} 秒（疑似合集/长视频）`;
    }
  }

  if (!isCandidateRelevant(cand, tokens)) {
    return '歌名或歌手不匹配';
  }

  return null;
}

function scoreCandidate(cand: FastCandidate, tokens: string[]): number {
  const titleN = normalizeMatch(cand.title);
  const songTitleN = normalizeMatch(getPureSongTitle(cand));
  const artistN = normalizeMatch(cand.artist);
  const combined = `${titleN} ${artistN}`;
  const rawLower = `${cand.title} ${cand.artist}`.toLowerCase();

  let score = 0;
  const normTokens = tokens.map(normalizeMatch).filter(Boolean);
  let hits = 0;
  for (const nt of normTokens) {
    if (combined.includes(nt)) hits += 1;
    if (songTitleN === nt || titleN === nt) score += 70;
    if (artistN === nt) score += 55;
  }
  if (normTokens.length > 0 && hits === normTokens.length) score += 80;
  else score += hits * 20;

  if (cand.source === 'kuwo') score += 35;
  else if (cand.source === 'bilibili') score += 16;
  else if (cand.source === 'youtube') score += 16;
  else if (cand.source === 'audius') score += 10;

  // Prefer normal full-song duration (2.5~6 min gets highest bonus, >=90s gets base bonus)
  if (cand.durationSec) {
    if (cand.durationSec >= 150 && cand.durationSec <= 380) score += 28;
    else if (cand.durationSec >= MIN_DURATION_SEC && cand.durationSec <= MAX_DURATION_SEC) score += 16;
  }

  if (['官方', 'official', '完整版', '原版', 'mv', 'hi-res', '无损'].some((w) => rawLower.includes(w))) {
    score += 12;
  }

  return score;
}

function parseLooseJsObject<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    let out = '';
    let i = 0;
    let inSingle = false;
    let inDouble = false;
    while (i < raw.length) {
      const ch = raw[i];
      const next = raw[i + 1];
      if (inSingle) {
        if (ch === '\\' && next !== undefined) {
          out += next === "'" ? "'" : next === '"' ? '\\"' : ch + next;
          i += 2;
          continue;
        }
        if (ch === "'") {
          inSingle = false;
          out += '"';
        } else if (ch === '"') {
          out += '\\"';
        } else if (ch === '\n') {
          out += '\\n';
        } else if (ch === '\r') {
          out += '\\r';
        } else {
          out += ch;
        }
        i++;
        continue;
      }
      if (inDouble) {
        if (ch === '\\' && next !== undefined) {
          out += ch + next;
          i += 2;
          continue;
        }
        if (ch === '"') inDouble = false;
        out += ch;
        i++;
        continue;
      }
      if (ch === "'") {
        inSingle = true;
        out += '"';
      } else if (ch === '"') {
        inDouble = true;
        out += '"';
      } else {
        out += ch;
      }
      i++;
    }
    return JSON.parse(out) as T;
  }
}

async function searchKuwoDirect(keyword: string, limit = 8): Promise<FastCandidate[]> {
  try {
    const qs = new URLSearchParams({
      all: keyword,
      ft: 'music',
      itemset: 'web_2013',
      client: 'kt',
      pn: '0',
      rn: String(Math.max(6, limit)),
      rformat: 'json',
      encoding: 'utf8',
    });
    const res = await fetch(`https://search.kuwo.cn/r.s?${qs.toString()}`, {
      headers: {'User-Agent': BROWSER_UA, Referer: 'https://www.kuwo.cn/'},
      signal: AbortSignal.timeout(7500),
    });
    if (!res.ok) return [];
    const text = await res.text();
    const data = parseLooseJsObject<{
      abslist?: Array<{
        SONGNAME?: string;
        NAME?: string;
        ARTIST?: string;
        MUSICRID?: string;
        DURATION?: string;
        MINFO?: string;
      }>;
    }>(text);

    const out: FastCandidate[] = [];
    for (const item of data.abslist || []) {
      const title = decodeHtml(item.SONGNAME || item.NAME || '');
      const artist = decodeHtml((item.ARTIST || '未知歌手').replace(/&/g, '、'));
      const rid = (item.MUSICRID || '').replace(/^MUSIC_/, '').trim();
      if (!title || !rid) continue;
      const dur = Number(item.DURATION || 0);
      const durationSec = Number.isFinite(dur) && dur > 0 ? Math.round(dur) : undefined;
      out.push({
        index: out.length,
        source: 'kuwo',
        title: `${artist} - ${title}`,
        artist,
        format: 'mp3',
        size: '-',
        duration: durationSec ? `${durationSec}s` : '-',
        durationSec,
        url: `kuwo://${rid}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

let cachedBiliGuestCookie = '';
let cachedBiliGuestExpires = 0;

async function getBilibiliEffectiveCookie(): Promise<string> {
  const accountCookie = getCookieHeaderForPlatform('bilibili');
  if (accountCookie) return accountCookie;
  if (cachedBiliGuestCookie && cachedBiliGuestExpires > Date.now()) {
    return cachedBiliGuestCookie;
  }
  try {
    const res = await fetch('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: {'User-Agent': BROWSER_UA, Referer: 'https://www.bilibili.com/'},
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) {
      const json = (await res.json()) as {data?: {b_3?: string; b_4?: string}};
      if (json.data?.b_3) {
        cachedBiliGuestCookie = `buvid3=${json.data.b_3}; buvid4=${json.data.b_4 || ''}`;
        cachedBiliGuestExpires = Date.now() + 30 * 60_000;
        return cachedBiliGuestCookie;
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function parseBiliDuration(durStr?: string): number | undefined {
  if (!durStr) return undefined;
  const parts = durStr.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return undefined;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return undefined;
}

async function searchBilibiliDirect(keyword: string, limit = 6): Promise<FastCandidate[]> {
  try {
    const cookie = await getBilibiliEffectiveCookie();
    const qs = new URLSearchParams({
      search_type: 'video',
      keyword,
      page: '1',
      page_size: String(limit),
    });
    const headers: Record<string, string> = {
      'User-Agent': BROWSER_UA,
      Referer: 'https://search.bilibili.com/',
    };
    if (cookie) headers.Cookie = cookie;

    const res = await fetch(`https://api.bilibili.com/x/web-interface/search/type?${qs.toString()}`, {
      headers,
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {
      code?: number;
      data?: {
        result?: Array<{
          bvid?: string;
          title?: string;
          author?: string;
          duration?: string;
          pic?: string;
        }>;
      };
    };
    if (json.code !== 0 || !Array.isArray(json.data?.result)) return [];

    const out: FastCandidate[] = [];
    for (const item of json.data.result) {
      const bvid = item.bvid?.trim();
      const title = decodeHtml(item.title || '');
      const artist = decodeHtml(item.author || 'B站UP主');
      if (!bvid || !title) continue;
      const durationSec = parseBiliDuration(item.duration);
      if (durationSec && (durationSec < 30 || durationSec > 900)) continue;
      const coverUrl = item.pic?.startsWith('//') ? `https:${item.pic}` : item.pic;
      out.push({
        index: out.length,
        source: 'bilibili',
        title,
        artist,
        format: 'm4a',
        size: '-',
        duration: durationSec ? `${durationSec}s` : '-',
        durationSec,
        url: `https://www.bilibili.com/video/${bvid}`,
        coverUrl,
      });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchYouTubeWithYtDlp(keyword: string, limit = 4): Promise<FastCandidate[]> {
  const bin = findYtDlpBin();
  const cookieFile = getActiveCookieFile('youtube');
  if (!bin || !cookieFile) return [];
  try {
    const {stdout} = await execFileAsync(
      bin,
      [
        '--cookies',
        cookieFile,
        '--flat-playlist',
        '--no-warnings',
        '--ignore-errors',
        '--print',
        '%(id)s\t%(title)s\t%(duration)s\t%(uploader,channel,artist)s\t%(webpage_url)s',
        `ytsearch${limit}:${keyword}`,
      ],
      {timeout: 6500, maxBuffer: 1024 * 1024}
    );
    const out: FastCandidate[] = [];
    for (const line of stdout.split(/\r?\n/)) {
      const parts = line.split('\t');
      if (parts.length < 2 || !parts[0].trim()) continue;
      const vid = parts[0].trim();
      const title = parts[1].trim();
      const durNum = Number(parts[2] || 0);
      const durationSec = Number.isFinite(durNum) && durNum > 0 ? Math.round(durNum) : undefined;
      const artist = (parts[3] || '').trim() || 'YouTube';
      const webpage = (parts[4] || '').trim();
      out.push({
        index: out.length,
        source: 'youtube',
        title,
        artist,
        format: 'm4a',
        size: '-',
        duration: durationSec ? `${durationSec}s` : '-',
        durationSec,
        url: webpage.startsWith('http') ? webpage : `https://www.youtube.com/watch?v=${vid}`,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export async function fastSearchMusicCandidates(rawKeyword: string): Promise<{
  keyword: string;
  candidates: FastCandidate[];
  logs: string[];
  message?: string;
}> {
  const keyword = rawKeyword.replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!keyword) {
    throw new Error('请输入搜索关键词');
  }

  const cacheKey = keyword.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return {keyword, candidates: cached.candidates, logs: cached.logs};
  }

  const logs: string[] = [];
  const startedAt = Date.now();
  const [kuwoRes, biliRes, ytRes, audiusRes] = await Promise.allSettled([
    searchKuwoDirect(keyword, 15),
    searchBilibiliDirect(keyword, 10),
    searchYouTubeWithYtDlp(keyword, 6),
    searchAudiusTracks(keyword, 4),
  ]);

  const rawList: FastCandidate[] = [];
  if (kuwoRes.status === 'fulfilled' && kuwoRes.value.length > 0) {
    logs.push(`[fast] kuwo 命中 ${kuwoRes.value.length} 条`);
    rawList.push(...kuwoRes.value);
  }
  if (biliRes.status === 'fulfilled' && biliRes.value.length > 0) {
    logs.push(`[fast] bilibili 命中 ${biliRes.value.length} 条`);
    rawList.push(...biliRes.value);
  }
  if (ytRes.status === 'fulfilled' && ytRes.value.length > 0) {
    logs.push(`[fast] youtube 命中 ${ytRes.value.length} 条`);
    rawList.push(...ytRes.value);
  }
  if (audiusRes.status === 'fulfilled' && audiusRes.value.length > 0) {
    for (const t of audiusRes.value) {
      rawList.push({
        index: rawList.length,
        source: 'audius',
        title: `${t.artist} - ${t.title}`,
        artist: t.artist,
        format: 'mp3',
        size: '-',
        duration: t.duration ? `${t.duration}s` : '-',
        durationSec: t.duration,
        url: `audius://${t.sourceId}`,
        coverUrl: t.artwork,
      });
    }
  }

  const tokens = tokenizeKeyword(keyword);
  const accepted: FastCandidate[] = [];
  let rejectedCount = 0;
  for (const cand of rawList) {
    const reason = getCandidateRejectReason(cand, tokens, keyword);
    if (reason) {
      rejectedCount += 1;
      continue;
    }
    accepted.push(cand);
  }
  if (rejectedCount > 0) {
    logs.push(`[fast] 已按原唱标准过滤 ${rejectedCount} 条非原版/短片段/不匹配候选`);
  }

  const ranked = accepted
    .map((c) => ({c, score: scoreCandidate(c, tokens)}))
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)
    .map((item, idx) => ({
      ...item.c,
      index: idx,
      candidateKey: `${item.c.source}:${item.c.url}`,
    }));

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(2);
  logs.push(`[fast] 并发检索完成，耗时 ${elapsed}s，通过原唱筛选 ${ranked.length} 条`);

  searchCache.set(cacheKey, {
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
    candidates: ranked,
    logs,
  });

  return {
    keyword,
    candidates: ranked,
    logs,
    message:
      ranked.length === 0
        ? '未找到符合完整原唱标准（≥90秒、非翻唱/DJ/伴奏/短视频原声）的候选；如需其他版本，请在关键词中加入 Live / 翻唱 / DJ'
        : undefined,
  };
}

function cleanupDownloadedArtifacts(audioPath: string): void {
  const base = audioPath.slice(0, audioPath.length - path.extname(audioPath).length);
  for (const p of [audioPath, `${audioPath}.part`, `${base}.jpg`, `${base}.png`, `${base}.lrc`]) {
    try {
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore cleanup error
    }
  }
}

async function verifyDownloadedAudio(audioPath: string, rawKeyword: string): Promise<void> {
  if (!fs.existsSync(audioPath)) {
    throw new Error('音频文件未生成');
  }
  const allowShort = isShortVersionRequested(rawKeyword);
  const minBytes = allowShort ? MIN_SHORT_AUDIO_BYTES : MIN_AUDIO_BYTES;
  const size = fs.statSync(audioPath).size;
  if (size < minBytes) {
    cleanupDownloadedArtifacts(audioPath);
    throw new Error(`音频文件过小 (${Math.round(size / 1024)} KB)，疑似试听片段或无效文件，已自动丢弃`);
  }
  if (!allowShort) {
    try {
      const meta = await parseFile(audioPath, {skipCovers: true, duration: true});
      const dur = meta.format.duration || 0;
      if (dur > 0 && dur < MIN_DURATION_SEC) {
        cleanupDownloadedArtifacts(audioPath);
        throw new Error(`音频实际时长仅 ${Math.round(dur)} 秒（低于 90 秒原唱标准，疑似试听片段/短视频原声），已自动跳过`);
      }
      if (dur > MAX_DURATION_SEC) {
        cleanupDownloadedArtifacts(audioPath);
        throw new Error(`音频时长 ${Math.round(dur)} 秒（超过 10 分钟，疑似合集/直播），已自动跳过`);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('已自动')) {
        throw err;
      }
      // If duration parsing fails on a valid >=500KB audio file, allow it rather than breaking playback
    }
  }
}

async function downloadBinaryFile(
  url: string,
  destPath: string,
  headers: Record<string, string>,
  timeoutMs = 25000,
  minBytes = MIN_AUDIO_BYTES
): Promise<number> {
  const res = await fetch(url, {
    headers,
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const ctype = (res.headers.get('content-type') || '').toLowerCase();
  if (ctype.includes('text/html') || ctype.includes('application/json')) {
    throw new Error(`上游返回非音频内容 (${ctype})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < minBytes) {
    throw new Error(`音频文件过小 (${Math.round(buf.length / 1024)} KB，疑似试听片段)`);
  }
  const tmpPath = destPath + '.part';
  fs.writeFileSync(tmpPath, buf);
  fs.renameSync(tmpPath, destPath);
  return buf.length;
}

async function saveSidecarCoverAndLyrics(
  audioPath: string,
  title: string,
  artist: string,
  coverUrl?: string,
  kuwoRid?: string
): Promise<void> {
  const base = audioPath.slice(0, audioPath.length - path.extname(audioPath).length);
  const coverTask = (async () => {
    let targetCover = coverUrl;
    if (!targetCover && title) {
      try {
        const qs = new URLSearchParams({term: `${title} ${artist}`.trim(), entity: 'song', limit: '3'});
        const r = await fetch(`https://itunes.apple.com/search?${qs.toString()}`, {
          signal: AbortSignal.timeout(4000),
        });
        if (r.ok) {
          const j = (await r.json()) as {results?: Array<{artworkUrl100?: string}>};
          const art = j.results?.[0]?.artworkUrl100;
          if (art) targetCover = art.replace('100x100bb', '600x600bb');
        }
      } catch {
        // ignore cover fallback failure
      }
    }
    if (!targetCover) return;
    try {
      const resp = await fetch(targetCover, {
        headers: {'User-Agent': BROWSER_UA},
        signal: AbortSignal.timeout(6000),
      });
      if (!resp.ok) return;
      const ext = (resp.headers.get('content-type') || '').includes('png') ? '.png' : '.jpg';
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length > 1024) {
        fs.writeFileSync(base + ext, buf);
      }
    } catch {
      // ignore
    }
  })();

  const lrcTask = (async () => {
    const lrcPath = base + '.lrc';
    if (fs.existsSync(lrcPath)) return;
    if (kuwoRid) {
      try {
        const r = await fetch(
          `https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=${encodeURIComponent(kuwoRid)}`,
          {headers: {'User-Agent': BROWSER_UA}, signal: AbortSignal.timeout(4000)}
        );
        if (r.ok) {
          const j = (await r.json()) as {
            data?: {lrclist?: Array<{time?: string; lineLyric?: string}>};
          };
          const list = j.data?.lrclist || [];
          if (list.length > 0) {
            const lines = list
              .map((row) => {
                const sec = Number(row.time || 0);
                const mins = Math.floor(sec / 60);
                const rem = (sec - mins * 60).toFixed(2).padStart(5, '0');
                return `[${String(mins).padStart(2, '0')}:${rem}]${(row.lineLyric || '').trim()}`;
              })
              .join('\n');
            if (lines.trim()) {
              fs.writeFileSync(lrcPath, lines + '\n', 'utf-8');
              return;
            }
          }
        }
      } catch {
        // fallback to lrclib
      }
    }
    try {
      const res = await fetchSyncedLyrics('', title, artist);
      if (res.syncedLyrics) {
        fs.writeFileSync(lrcPath, res.syncedLyrics + '\n', 'utf-8');
      }
    } catch {
      // ignore
    }
  })();

  await Promise.allSettled([coverTask, lrcTask]);
}

async function resolveKuwoAudioUrls(rid: string): Promise<Array<{url: string; ext: string}>> {
  const candidates: Array<{url: string; ext: string}> = [];
  const tasks = [
    (async () => {
      const res = await fetch(
        `https://www.kuwo.cn/api/v1/www/music/playUrl?mid=${encodeURIComponent(rid)}&type=music&httpsStatus=1`,
        {headers: {'User-Agent': BROWSER_UA, Referer: 'https://www.kuwo.cn/'}, signal: AbortSignal.timeout(5000)}
      );
      if (res.ok) {
        const json = (await res.json()) as {data?: {url?: string}};
        if (json.data?.url && json.data.url.startsWith('http')) {
          candidates.push({url: json.data.url, ext: '.mp3'});
        }
      }
    })(),
    (async () => {
      const res = await fetch(
        `http://antiserver.kuwo.cn/anti.s?type=convert_url&rid=${encodeURIComponent(rid)}&format=mp3&response=url`,
        {headers: {'User-Agent': BROWSER_UA}, signal: AbortSignal.timeout(5000)}
      );
      if (res.ok) {
        const txt = (await res.text()).trim();
        if (txt.startsWith('http')) {
          candidates.push({url: txt, ext: '.mp3'});
        }
      }
    })(),
    (async () => {
      const res = await fetch(
        `http://mobi.kuwo.cn/mobi.s?f=web&source=kwplayer_ar_5.1.0.0_B_jiakong_vh.apk&type=convert_url_with_sign&rid=${encodeURIComponent(
          rid
        )}&br=320kmp3`,
        {headers: {'User-Agent': BROWSER_UA}, signal: AbortSignal.timeout(5000)}
      );
      if (res.ok) {
        const text = await res.text();
        const match = text.match(/url=(https?:\/\/\S+)/);
        if (match?.[1]) {
          candidates.push({url: match[1].trim(), ext: '.mp3'});
        }
      }
    })(),
  ];
  await Promise.allSettled(tasks);
  return candidates;
}

async function downloadKuwoCandidate(
  cand: FastCandidate,
  outdir: string
): Promise<{filePath: string; title: string; artist: string; ext: string; bytes: number}> {
  const rid = cand.url.replace(/^kuwo:\/\//, '');
  const urls = await resolveKuwoAudioUrls(rid);
  if (urls.length === 0) {
    throw new Error('酷我音源暂未返回直链');
  }
  const dashIdx = cand.title.indexOf(' - ');
  const artist = safeFilePart(
    cand.artist || (dashIdx > 0 ? cand.title.slice(0, dashIdx) : '未知歌手'),
    '未知歌手'
  );
  const songTitle = safeFilePart(dashIdx > 0 ? cand.title.slice(dashIdx + 3) : cand.title, 'track');
  const destPath = path.join(outdir, `${artist} - ${songTitle}.mp3`);

  let lastErr: unknown = null;
  for (const u of urls) {
    try {
      const bytes = await downloadBinaryFile(u.url, destPath, {'User-Agent': BROWSER_UA}, 20000);
      await saveSidecarCoverAndLyrics(destPath, songTitle, artist, cand.coverUrl, rid);
      return {filePath: destPath, title: songTitle, artist, ext: 'mp3', bytes};
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('酷我音频下载失败');
}

async function downloadBilibiliCandidate(
  cand: FastCandidate,
  outdir: string
): Promise<{filePath: string; title: string; artist: string; ext: string; bytes: number}> {
  const bvidMatch = cand.url.match(/BV[0-9A-Za-z]+/);
  if (!bvidMatch) {
    throw new Error('无效的 B站视频地址');
  }
  const bvid = bvidMatch[0];
  const cookie = await getBilibiliEffectiveCookie();
  const headers: Record<string, string> = {
    'User-Agent': BROWSER_UA,
    Referer: `https://www.bilibili.com/video/${bvid}`,
  };
  if (cookie) headers.Cookie = cookie;

  const viewRes = await fetch(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  const viewJson = (await viewRes.json()) as {
    code?: number;
    message?: string;
    data?: {cid?: number; title?: string; pic?: string; owner?: {name?: string}};
  };
  if (viewJson.code !== 0 || !viewJson.data?.cid) {
    throw new Error(viewJson.message || '无法读取 B站视频信息（可能需要更新 B站 Cookie）');
  }

  const cid = viewJson.data.cid;
  const playRes = await fetch(
    `https://api.bilibili.com/x/player/wbi/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&fnval=16&fourk=1`,
    {headers, signal: AbortSignal.timeout(8000)}
  );
  const playJson = (await playRes.json()) as {
    code?: number;
    message?: string;
    data?: {
      dash?: {audio?: Array<{baseUrl?: string; base_url?: string; backupUrl?: string[]; bandwidth?: number}>};
      durl?: Array<{url?: string}>;
    };
  };
  if (playJson.code !== 0) {
    throw new Error(playJson.message || 'B站音频流获取受限，请先在「平台账号」登录 B站');
  }

  const dashAudios = (playJson.data?.dash?.audio || [])
    .slice()
    .sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));

  const title = safeFilePart(decodeHtml(viewJson.data.title || cand.title), bvid);
  const artist = safeFilePart(decodeHtml(viewJson.data.owner?.name || cand.artist || 'B站UP主'), 'B站UP主');
  const destPath = path.join(outdir, `${artist} - ${title}.m4a`);
  const coverUrl = viewJson.data.pic?.startsWith('//')
    ? `https:${viewJson.data.pic}`
    : viewJson.data.pic || cand.coverUrl;

  const audioUrls: string[] = [];
  for (const a of dashAudios) {
    const primary = a.baseUrl || a.base_url;
    if (primary) audioUrls.push(primary);
    for (const bk of a.backupUrl || []) {
      if (bk) audioUrls.push(bk);
    }
  }

  let lastErr: unknown = null;
  for (const u of audioUrls) {
    try {
      const bytes = await downloadBinaryFile(u, destPath, headers, 30000);
      await saveSidecarCoverAndLyrics(destPath, title, artist, coverUrl);
      return {filePath: destPath, title, artist, ext: 'm4a', bytes};
    } catch (err) {
      lastErr = err;
    }
  }

  // Fallback to yt-dlp if available with active cookie
  const ytBin = findYtDlpBin();
  const biliCookieFile = getActiveCookieFile('bilibili');
  if (ytBin) {
    const args = [
      ...(biliCookieFile ? ['--cookies', biliCookieFile] : []),
      '--no-playlist',
      '--no-warnings',
      '--concurrent-fragments',
      '4',
      '-f',
      'bestaudio[ext=m4a]/bestaudio/best',
      '-o',
      destPath,
      `https://www.bilibili.com/video/${bvid}`,
    ];
    await execFileAsync(ytBin, args, {timeout: 90000});
    if (fs.existsSync(destPath) && fs.statSync(destPath).size >= MIN_AUDIO_BYTES) {
      await saveSidecarCoverAndLyrics(destPath, title, artist, coverUrl);
      return {filePath: destPath, title, artist, ext: 'm4a', bytes: fs.statSync(destPath).size};
    }
  }

  throw lastErr instanceof Error ? lastErr : new Error('B站音频流下载失败（请检查 B站账号登录状态）');
}

async function downloadYouTubeCandidate(
  cand: FastCandidate,
  outdir: string
): Promise<{filePath: string; title: string; artist: string; ext: string; bytes: number}> {
  const ytBin = findYtDlpBin();
  if (!ytBin) {
    throw new Error('服务器未安装 yt-dlp，暂无法直接抓取 YouTube 音频');
  }
  const cookieFile = getActiveCookieFile('youtube');
  if (!cookieFile) {
    throw new Error('YouTube 需要登录 Cookie，请先在「平台账号」配置 YouTube 账号');
  }
  const title = safeFilePart(cand.title, 'YouTube Track');
  const artist = safeFilePart(cand.artist || 'YouTube', 'YouTube');
  const destPath = path.join(outdir, `${artist} - ${title}.m4a`);

  await execFileAsync(
    ytBin,
    [
      '--cookies',
      cookieFile,
      '--no-playlist',
      '--no-warnings',
      '--concurrent-fragments',
      '4',
      '--socket-timeout',
      '15',
      '-f',
      'bestaudio[ext=m4a]/bestaudio/best',
      '-x',
      '--audio-format',
      'm4a',
      '-o',
      destPath,
      cand.url,
    ],
    {timeout: 120000}
  );
  if (!fs.existsSync(destPath) || fs.statSync(destPath).size < MIN_AUDIO_BYTES) {
    throw new Error('YouTube 音频下载失败，请检查 Cookie 是否有效');
  }
  await saveSidecarCoverAndLyrics(destPath, title, artist, cand.coverUrl);
  return {filePath: destPath, title, artist, ext: 'm4a', bytes: fs.statSync(destPath).size};
}

async function downloadAudiusCandidate(
  cand: FastCandidate,
  outdir: string
): Promise<{filePath: string; title: string; artist: string; ext: string; bytes: number}> {
  const id = cand.url.replace(/^audius:\/\//, '');
  const dashIdx = cand.title.indexOf(' - ');
  const artist = safeFilePart(cand.artist || (dashIdx > 0 ? cand.title.slice(0, dashIdx) : 'Artist'));
  const title = safeFilePart(dashIdx > 0 ? cand.title.slice(dashIdx + 3) : cand.title);
  const destPath = path.join(outdir, `${artist} - ${title}.mp3`);
  const bytes = await downloadBinaryFile(
    `https://api.audius.co/v1/tracks/${encodeURIComponent(id)}/stream`,
    destPath,
    {'User-Agent': BROWSER_UA},
    25000
  );
  await saveSidecarCoverAndLyrics(destPath, title, artist, cand.coverUrl);
  return {filePath: destPath, title, artist, ext: 'mp3', bytes};
}

export async function fastFetchSingleTrack(
  rawKeyword: string,
  options: {
    force?: boolean;
    candidate?: {source?: string; url?: string; title?: string; artist?: string; coverUrl?: string};
  } = {}
): Promise<{
  ok: boolean;
  fallbackToPython?: boolean;
  keyword: string;
  skippedExisting: boolean;
  message: string;
  logs: string[];
  tracks: Track[];
  matchedTrack?: Track;
}> {
  const keyword = rawKeyword.replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!keyword) {
    throw new Error('请输入「歌名 歌手」关键词');
  }

  fs.mkdirSync(MUSIC_DIR, {recursive: true});
  const logs: string[] = [];

  if (!options.force) {
    const manifest = readFetchManifest();
    const record = manifest[keyword];
    const currentTracks = getServerLibraryTracks();
    if (record?.file) {
      const fullPath = path.join(MUSIC_DIR, record.file);
      if (fs.existsSync(fullPath)) {
        const track =
          currentTracks.find((t) => path.basename(t.sourceId) === record.file) ||
          (await indexSingleServerFile(fullPath)) ||
          undefined;
        return {
          ok: true,
          keyword,
          skippedExisting: true,
          message: `曲库中已存在「${keyword}」，秒速载入播放`,
          logs: [`[fast] 命中本地缓存文件: ${record.file}`],
          tracks: getServerLibraryTracks(),
          matchedTrack: track,
        };
      }
    }

    const tokens = tokenizeKeyword(keyword);
    const hitByName = currentTracks.find((t) => {
      const hay = `${t.title} ${t.artist} ${t.sourceId}`.toLowerCase();
      return tokens.length > 0 && tokens.every((tok) => hay.includes(tok));
    });
    if (hitByName) {
      return {
        ok: true,
        keyword,
        skippedExisting: true,
        message: `曲库中已存在「${hitByName.title}」，秒速载入播放`,
        logs: [`[fast] 命中曲库已有曲目: ${hitByName.sourceId}`],
        tracks: currentTracks,
        matchedTrack: hitByName,
      };
    }
  }

  let candidateList: FastCandidate[] = [];
  if (options.candidate?.url && options.candidate?.source) {
    candidateList.push({
      index: 0,
      source: options.candidate.source,
      title: options.candidate.title || keyword,
      artist: options.candidate.artist || '',
      format: options.candidate.source === 'kuwo' ? 'mp3' : 'm4a',
      size: '-',
      duration: '-',
      url: options.candidate.url,
      coverUrl: options.candidate.coverUrl,
    });
  } else {
    const searchRes = await fastSearchMusicCandidates(keyword);
    logs.push(...searchRes.logs);
    candidateList = searchRes.candidates;
  }

  if (candidateList.length === 0) {
    return {
      ok: false,
      fallbackToPython: true,
      keyword,
      skippedExisting: false,
      message: '未找到符合完整原唱标准（≥90秒、非翻唱/DJ/伴奏/片段）的音源，尝试备用引擎...',
      logs,
      tracks: getServerLibraryTracks(),
    };
  }

  let lastErr = '';
  for (const cand of candidateList.slice(0, 4)) {
    try {
      const t0 = Date.now();
      let dl: {filePath: string; title: string; artist: string; ext: string; bytes: number};
      if (cand.source === 'kuwo') {
        dl = await downloadKuwoCandidate(cand, MUSIC_DIR);
      } else if (cand.source === 'bilibili') {
        dl = await downloadBilibiliCandidate(cand, MUSIC_DIR);
      } else if (cand.source === 'youtube') {
        dl = await downloadYouTubeCandidate(cand, MUSIC_DIR);
      } else if (cand.source === 'audius') {
        dl = await downloadAudiusCandidate(cand, MUSIC_DIR);
      } else {
        continue;
      }

      await verifyDownloadedAudio(dl.filePath, keyword);

      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      writeFetchManifestEntry(keyword, {
        file: path.basename(dl.filePath),
        title: dl.title,
        artist: dl.artist,
        source: cand.source,
        ext: dl.ext,
        bytes: dl.bytes,
      });

      const indexed = await indexSingleServerFile(dl.filePath);
      logs.push(`[fast] 下载完成 (${cand.source}, ${elapsed}s): ${path.basename(dl.filePath)}`);
      return {
        ok: true,
        keyword,
        skippedExisting: false,
        message: `「${dl.title}」极速抓取完成 (${elapsed}s)`,
        logs,
        tracks: getServerLibraryTracks(),
        matchedTrack: indexed || undefined,
      };
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
      logs.push(`[fast] ${cand.source} 下载失败: ${lastErr}`);
    }
  }

  return {
    ok: false,
    fallbackToPython: true,
    keyword,
    skippedExisting: false,
    message: lastErr || '直连抓取失败（未匹配到合规完整原唱）',
    logs,
    tracks: getServerLibraryTracks(),
  };
}

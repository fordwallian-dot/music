import {execFile} from 'child_process';
import fs from 'fs';
import path from 'path';
import {promisify} from 'util';
import type {Track} from '../src/types/music.ts';
import {fastFetchSingleTrack, fastSearchMusicCandidates} from './fastMusicFetch.ts';
import {getActiveCookieDir} from './platformAccounts.ts';
import {
  getServerLibraryTracks,
  MUSIC_DIR,
  readFetchManifest,
  scanServerLibrary,
} from './storage.ts';

const execFileAsync = promisify(execFile);

function resolveFirstExisting(candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates.find(Boolean) || '';
}

function getFetchBin(): string {
  return resolveFirstExisting([
    process.env.FETCH_BIN,
    '/opt/vinypulse/deploy/fetch-music.py',
    path.resolve(process.cwd(), 'deploy', 'fetch-music.py'),
  ]);
}

function getPythonBin(): string {
  if (process.env.FETCH_PYTHON && fs.existsSync(process.env.FETCH_PYTHON)) {
    return process.env.FETCH_PYTHON;
  }
  const venvPy = '/opt/music-dl/venv/bin/python';
  if (fs.existsSync(venvPy)) {
    return venvPy;
  }
  return 'python3';
}

const MAX_LOG_LINES = 200;
const SYNC_CONCURRENCY = 3;

export interface WishlistItem {
  keyword: string;
  line: number;
}

export interface WishlistCandidate {
  index: number;
  source: string;
  title: string;
  artist?: string;
  format: string;
  size: string;
  duration: string;
  url?: string;
  candidateKey?: string;
}

export interface WishlistSearchResult {
  keyword: string;
  candidates: WishlistCandidate[];
  logs: string[];
  message?: string;
}

export type SyncMode = 'incremental' | 'all';

export interface SyncStatus {
  running: boolean;
  mode: SyncMode;
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  logs: string[];
}

const syncState: SyncStatus = {
  running: false,
  mode: 'incremental',
  startedAt: null,
  finishedAt: null,
  exitCode: null,
  logs: [],
};

const inFlightKeywords = new Set<string>();

export function getWishlistPath(): string {
  return path.join(MUSIC_DIR, 'wishlist.txt');
}

function readRawLines(): string[] {
  const filePath = getWishlistPath();
  if (!fs.existsSync(filePath)) return [];
  return fs.readFileSync(filePath, 'utf-8').split(/\r?\n/);
}

export function readWishlist(): {path: string; items: WishlistItem[]} {
  const filePath = getWishlistPath();
  const lines = readRawLines();
  const items: WishlistItem[] = [];
  lines.forEach((raw, idx) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    items.push({keyword: trimmed, line: idx + 1});
  });
  return {path: filePath, items};
}

export function addWishlistItem(rawKeyword: string): {path: string; items: WishlistItem[]; added: boolean} {
  const keyword = rawKeyword.replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!keyword) {
    throw new Error('请输入有效的「歌名 歌手」关键词');
  }
  if (keyword.startsWith('#')) {
    throw new Error('关键词不能以 # 开头');
  }

  fs.mkdirSync(MUSIC_DIR, {recursive: true});
  const filePath = getWishlistPath();
  const existing = readWishlist().items;
  const duplicate = existing.some((item) => item.keyword.toLowerCase() === keyword.toLowerCase());
  if (duplicate) {
    return {path: filePath, items: existing, added: false};
  }

  const currentContent = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : '';
  const needsNewline = currentContent.length > 0 && !currentContent.endsWith('\n');
  fs.appendFileSync(filePath, `${needsNewline ? '\n' : ''}${keyword}\n`, 'utf-8');
  return {...readWishlist(), added: true};
}

export function removeWishlistItem(rawKeyword: string): {path: string; items: WishlistItem[]; removed: boolean} {
  const target = rawKeyword.trim().toLowerCase();
  if (!target) {
    throw new Error('缺少要移除的关键词');
  }
  const filePath = getWishlistPath();
  if (!fs.existsSync(filePath)) {
    return {path: filePath, items: [], removed: false};
  }

  const lines = readRawLines();
  let removed = false;
  const nextLines = lines.filter((raw) => {
    const trimmed = raw.trim();
    if (trimmed && !trimmed.startsWith('#') && trimmed.toLowerCase() === target) {
      removed = true;
      return false;
    }
    return true;
  });

  if (removed) {
    fs.writeFileSync(filePath, `${nextLines.join('\n').replace(/\n+$/, '')}\n`, 'utf-8');
  }
  return {...readWishlist(), removed};
}

function parseCandidatesFromOutput(stdout: string, stderr: string): {
  candidates: WishlistCandidate[];
  lines: string[];
} {
  const combined = `${stdout}\n${stderr}`;
  const lines = combined
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .filter(Boolean);

  const candidates: WishlistCandidate[] = [];
  const candidateRe = /^\s*\[(\d+)\]\s+(\S+)\s+(.+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.*)$/;
  for (const line of lines) {
    const m = line.match(candidateRe);
    if (!m) continue;
    candidates.push({
      index: Number(m[1]),
      source: m[2],
      title: m[3].trim(),
      format: m[4].trim(),
      size: m[5].trim(),
      duration: m[6].trim(),
    });
  }
  return {candidates, lines};
}

export async function searchWishlistCandidates(rawKeyword: string): Promise<WishlistSearchResult> {
  const keyword = rawKeyword.replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!keyword) {
    throw new Error('请输入搜索关键词');
  }

  // 1. Fast concurrent Node-native search (Kuwo + Bilibili + YouTube + Audius)
  const fastResult = await fastSearchMusicCandidates(keyword);
  if (fastResult.candidates.length > 0) {
    return fastResult;
  }

  // 2. Optional fallback to Python fetch-music.py if available on host
  const fetchBin = getFetchBin();
  if (!fetchBin || !fs.existsSync(fetchBin)) {
    return fastResult;
  }

  const pythonBin = getPythonBin();
  const cookieDir = getActiveCookieDir();
  try {
    const execRes = await execFileAsync(
      pythonBin,
      [fetchBin, '-k', keyword, '-o', MUSIC_DIR, '--cookies', cookieDir, '-l'],
      {
        timeout: 20000,
        maxBuffer: 2 * 1024 * 1024,
        env: {...process.env, PYTHONUNBUFFERED: '1'},
      }
    );
    const {candidates, lines} = parseCandidatesFromOutput(execRes.stdout || '', execRes.stderr || '');
    if (candidates.length > 0) {
      return {keyword, candidates, logs: lines.slice(-30)};
    }
  } catch {
    // Ignore python fallback failure if fast search already ran
  }

  return fastResult;
}

function findBestTrackForKeyword(tracks: Track[], keyword: string, beforeIds?: Set<string>): Track | undefined {
  const newTracks = beforeIds ? tracks.filter((t) => !beforeIds.has(t.id)) : [];
  const pool = newTracks.length > 0 ? newTracks : tracks;
  if (pool.length === 0) return undefined;
  const tokens = keyword
    .toLowerCase()
    .split(/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
  let best: Track | undefined;
  let bestScore = -1;
  for (const t of pool) {
    const hay = `${t.title || ''} ${t.artist || ''} ${t.album || ''}`.toLowerCase();
    let score = 0;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 10;
    }
    if (!beforeIds || !beforeIds.has(t.id)) score += 5;
    if (score > bestScore) {
      bestScore = score;
      best = t;
    }
  }
  return bestScore > 0 ? best : newTracks[0];
}

export async function fetchSingleWishlistTrack(
  rawKeyword: string,
  force = false,
  candidateHint?: {source?: string; url?: string; title?: string; artist?: string; coverUrl?: string}
): Promise<{
  ok: boolean;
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
  const lockKey = keyword.toLowerCase();
  if (inFlightKeywords.has(lockKey)) {
    throw new Error(`「${keyword}」正在抓取中，请稍候`);
  }

  inFlightKeywords.add(lockKey);
  try {
    // 1. Fast Node-native direct fetch (0 Python startup overhead, instant single-file indexing)
    const fastRes = await fastFetchSingleTrack(keyword, {force, candidate: candidateHint});
    if (fastRes.ok) {
      return {
        ok: true,
        keyword: fastRes.keyword,
        skippedExisting: fastRes.skippedExisting,
        message: fastRes.message,
        logs: fastRes.logs,
        tracks: fastRes.tracks,
        matchedTrack: fastRes.matchedTrack,
      };
    }

    // 2. Fallback to Python fetch-music.py if available on host
    const fetchBin = getFetchBin();
    if (!fastRes.fallbackToPython || !fetchBin || !fs.existsSync(fetchBin)) {
      return {
        ok: false,
        keyword,
        skippedExisting: false,
        message: fastRes.message,
        logs: fastRes.logs,
        tracks: fastRes.tracks,
      };
    }

    const pythonBin = getPythonBin();
    const cookieDir = getActiveCookieDir();
    fs.mkdirSync(MUSIC_DIR, {recursive: true});
    const beforeIds = new Set(getServerLibraryTracks().map((t) => t.id));
    const args = [fetchBin, '-k', keyword, '-o', MUSIC_DIR, '--cookies', cookieDir];
    if (force) args.push('--force');

    try {
      const res = await execFileAsync(pythonBin, args, {
        timeout: 90000,
        maxBuffer: 4 * 1024 * 1024,
        env: {...process.env, PYTHONUNBUFFERED: '1'},
      });
      const logs = `${res.stdout || ''}\n${res.stderr || ''}`
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .slice(-25);
      const skippedExisting = logs.some(
        (l) => l.includes('已存在，跳过') || l.includes('已存在（按文件名匹配）')
      );
      const tracks = await scanServerLibrary();
      const matchedTrack = findBestTrackForKeyword(tracks, keyword, beforeIds);
      return {
        ok: true,
        keyword,
        skippedExisting,
        message: skippedExisting ? `曲库中已存在「${keyword}」，已自动刷新索引` : `「${keyword}」抓取完成并已入库`,
        logs: [...fastRes.logs, ...logs].slice(-30),
        tracks,
        matchedTrack,
      };
    } catch (rawErr) {
      const err = rawErr as {stderr?: string; message?: string};
      const stderrTail = (err.stderr || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)
        .slice(-1)[0];
      const noPythonDeps = stderrTail && /ModuleNotFoundError|No module named/i.test(stderrTail);
      return {
        ok: false,
        keyword,
        skippedExisting: false,
        message: noPythonDeps ? fastRes.message : stderrTail?.replace(/^\[fetch\]\s*/, '') || fastRes.message,
        logs: fastRes.logs,
        tracks: getServerLibraryTracks(),
      };
    }
  } finally {
    inFlightKeywords.delete(lockKey);
  }
}

function appendSyncLogs(line: string) {
  const trimmed = line.trimEnd();
  if (!trimmed) return;
  syncState.logs.push(trimmed);
  if (syncState.logs.length > MAX_LOG_LINES) {
    syncState.logs.shift();
  }
}

export function getWishlistSyncStatus(): SyncStatus {
  return {
    ...syncState,
    logs: [...syncState.logs],
  };
}

function isKeywordAlreadyInLibrary(keyword: string, tracks: Track[], manifest: Record<string, {file?: string}>): boolean {
  const rec = manifest[keyword];
  if (rec?.file && fs.existsSync(path.join(MUSIC_DIR, rec.file))) {
    return true;
  }
  const tokens = keyword
    .toLowerCase()
    .split(/[\s;,，、|*/\\]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) return false;
  return tracks.some((t) => {
    const hay = `${t.title || ''} ${t.artist || ''} ${t.sourceId || ''}`.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
}

export function startWishlistSync(options: {all?: boolean} = {}): {
  started: boolean;
  status: SyncStatus;
} {
  if (syncState.running) {
    return {started: false, status: getWishlistSyncStatus()};
  }

  const mode: SyncMode = options.all ? 'all' : 'incremental';
  const items = readWishlist().items;

  syncState.running = true;
  syncState.mode = mode;
  syncState.startedAt = Date.now();
  syncState.finishedAt = null;
  syncState.exitCode = null;
  syncState.logs = [
    `[${new Date().toLocaleTimeString()}] 启动高速并发同步（${SYNC_CONCURRENCY} 线程 · ${
      mode === 'all' ? '全部重抓' : '增量：只抓新增'
    }，共 ${items.length} 首）`,
  ];

  void (async () => {
    let added = 0;
    let skipped = 0;
    let failed = 0;

    try {
      const currentTracks = getServerLibraryTracks();
      const manifest = readFetchManifest();
      const pending: string[] = [];

      for (const item of items) {
        if (mode === 'incremental' && isKeywordAlreadyInLibrary(item.keyword, currentTracks, manifest)) {
          skipped += 1;
        } else {
          pending.push(item.keyword);
        }
      }

      if (skipped > 0) {
        appendSyncLogs(`[${new Date().toLocaleTimeString()}] 离线比对完成：已存在 ${skipped} 首直接跳过，待抓 ${pending.length} 首`);
      }

      let cursor = 0;
      const runWorker = async () => {
        while (cursor < pending.length) {
          const idx = cursor++;
          const kw = pending[idx];
          appendSyncLogs(`[${new Date().toLocaleTimeString()}] 处理: ${kw}`);
          try {
            let res = await fetchSingleWishlistTrack(kw, mode === 'all');
            if (!res.ok) {
              // Brief retry once on transient upstream glitch
              await new Promise((r) => setTimeout(r, 800));
              res = await fetchSingleWishlistTrack(kw, mode === 'all');
            }
            if (res.ok) {
              if (res.skippedExisting) {
                skipped += 1;
                appendSyncLogs(`   ↳ 跳过（已存在）: ${kw}`);
              } else {
                added += 1;
                appendSyncLogs(`   ↳ 完成: ${res.message}`);
              }
            } else {
              failed += 1;
              appendSyncLogs(`   ↳ 失败: ${kw} (${res.message})`);
            }
          } catch (err) {
            failed += 1;
            appendSyncLogs(`   ↳ 失败: ${kw} (${err instanceof Error ? err.message : '异常'})`);
          }
        }
      };

      const workerCount = Math.min(SYNC_CONCURRENCY, Math.max(1, pending.length));
      await Promise.all(Array.from({length: workerCount}, () => runWorker()));

      await scanServerLibrary().catch(() => {});
      syncState.exitCode = failed > 0 && added === 0 ? 1 : 0;
      appendSyncLogs(
        `[${new Date().toLocaleTimeString()}] 本轮结束: 新增 ${added} 首，跳过 ${skipped} 首，失败 ${failed} 首`
      );
    } catch (err) {
      syncState.exitCode = 1;
      appendSyncLogs(`同步异常: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      syncState.running = false;
      syncState.finishedAt = Date.now();
    }
  })();

  return {started: true, status: getWishlistSyncStatus()};
}

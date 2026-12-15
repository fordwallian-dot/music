import {execFile, spawn} from 'child_process';
import fs from 'fs';
import path from 'path';
import {promisify} from 'util';
import type {Track} from '../src/types/music.ts';
import {getServerLibraryTracks, MUSIC_DIR, scanServerLibrary} from './storage.ts';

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

function getSyncBin(): string {
  return resolveFirstExisting([
    process.env.SYNC_BIN,
    '/opt/vinypulse/deploy/sync-music.sh',
    path.resolve(process.cwd(), 'deploy', 'sync-music.sh'),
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
const SEARCH_CACHE_TTL_MS = 60_000;

export interface WishlistItem {
  keyword: string;
  line: number;
}

export interface WishlistCandidate {
  index: number;
  source: string;
  title: string;
  format: string;
  size: string;
  duration: string;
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

const searchCache = new Map<string, {expiresAt: number; result: WishlistSearchResult}>();
let singleFetchInFlight = false;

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

  const cacheKey = keyword.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }

  const fetchBin = getFetchBin();
  if (!fetchBin || !fs.existsSync(fetchBin)) {
    throw new Error(`未找到抓歌脚本: ${fetchBin || 'deploy/fetch-music.py'}`);
  }
  const pythonBin = getPythonBin();

  let stdout = '';
  let stderr = '';
  let exitCode = 0;

  try {
    const execRes = await execFileAsync(pythonBin, [fetchBin, '-k', keyword, '-o', MUSIC_DIR, '-l'], {
      timeout: 30000,
      maxBuffer: 2 * 1024 * 1024,
      env: {...process.env, PYTHONUNBUFFERED: '1'},
    });
    stdout = execRes.stdout || '';
    stderr = execRes.stderr || '';
  } catch (rawErr) {
    const err = rawErr as {
      code?: number | string;
      killed?: boolean;
      signal?: string;
      stdout?: string;
      stderr?: string;
      message?: string;
    };
    stdout = err.stdout || '';
    stderr = err.stderr || '';
    exitCode = typeof err.code === 'number' ? err.code : 1;

    if (err.killed || err.signal === 'SIGTERM') {
      throw new Error('音源响应超时（已限制 30 秒），请稍后重试或简化关键词');
    }

    // 3 = 无候选，5 = 关键词未命中相关性门槛：属于正常"无结果"而非程序崩溃
    if (exitCode !== 3 && exitCode !== 5) {
      const hint =
        stderr
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-2)
          .join(' ') || err.message || '抓歌检索失败';
      throw new Error(hint);
    }
  }

  const {candidates, lines} = parseCandidatesFromOutput(stdout, stderr);
  let message: string | undefined;
  if (candidates.length === 0) {
    message =
      exitCode === 5
        ? '搜索到的音源与关键词匹配度不足，建议换用「歌名 歌手」格式重试'
        : '暂未搜到可用音源，可尝试精简关键词或直接加入心愿单稍后同步';
  }

  const result: WishlistSearchResult = {
    keyword,
    candidates,
    logs: lines.slice(-30),
    message,
  };
  searchCache.set(cacheKey, {expiresAt: Date.now() + SEARCH_CACHE_TTL_MS, result});
  return result;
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

export async function fetchSingleWishlistTrack(rawKeyword: string, force = false): Promise<{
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
  if (syncState.running || singleFetchInFlight) {
    throw new Error('当前已有抓歌任务正在运行，请稍候完成后再试');
  }

  const fetchBin = getFetchBin();
  if (!fetchBin || !fs.existsSync(fetchBin)) {
    throw new Error(`未找到抓歌脚本: ${fetchBin || 'deploy/fetch-music.py'}`);
  }
  const pythonBin = getPythonBin();
  fs.mkdirSync(MUSIC_DIR, {recursive: true});

  const beforeIds = new Set(getServerLibraryTracks().map((t) => t.id));
  singleFetchInFlight = true;
  try {
    const args = [fetchBin, '-k', keyword, '-o', MUSIC_DIR];
    if (force) args.push('--force');

    let stdout = '';
    let stderr = '';
    try {
      const res = await execFileAsync(pythonBin, args, {
        timeout: 120000,
        maxBuffer: 4 * 1024 * 1024,
        env: {...process.env, PYTHONUNBUFFERED: '1'},
      });
      stdout = res.stdout || '';
      stderr = res.stderr || '';
    } catch (rawErr) {
      const err = rawErr as {
        code?: number;
        killed?: boolean;
        stdout?: string;
        stderr?: string;
        message?: string;
      };
      stdout = err.stdout || '';
      stderr = err.stderr || '';
      const combinedLogs = `${stdout}\n${stderr}`
        .split(/\r?\n/)
        .map((l) => l.trimEnd())
        .filter(Boolean)
        .slice(-25);

      if (err.killed) {
        return {
          ok: false,
          keyword,
          skippedExisting: false,
          message: '单曲抓取超时（超过 120 秒），请稍后重试或改用后台同步',
          logs: combinedLogs,
          tracks: [],
        };
      }
      const errLine =
        stderr
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(-1)[0] || err.message || '抓取失败';
      return {
        ok: false,
        keyword,
        skippedExisting: false,
        message: errLine.replace(/^\[fetch\]\s*/, ''),
        logs: combinedLogs,
        tracks: [],
      };
    }

    const logs = `${stdout}\n${stderr}`
      .split(/\r?\n/)
      .map((l) => l.trimEnd())
      .filter(Boolean)
      .slice(-25);
    const skippedExisting = logs.some((l) => l.includes('已存在，跳过') || l.includes('已存在（按文件名匹配）'));
    const tracks = await scanServerLibrary();
    const matchedTrack = findBestTrackForKeyword(tracks, keyword, beforeIds);
    return {
      ok: true,
      keyword,
      skippedExisting,
      message: skippedExisting ? `曲库中已存在「${keyword}」，已自动刷新索引` : `「${keyword}」抓取完成并已入库`,
      logs,
      tracks,
      matchedTrack,
    };
  } finally {
    singleFetchInFlight = false;
  }
}

function appendSyncLogs(chunk: string) {
  const lines = chunk.replace(/\r/g, '\n').split('\n');
  for (const line of lines) {
    const trimmed = line.trimEnd();
    if (!trimmed) continue;
    syncState.logs.push(trimmed);
    if (syncState.logs.length > MAX_LOG_LINES) {
      syncState.logs.shift();
    }
  }
}

export function getWishlistSyncStatus(): SyncStatus {
  return {
    ...syncState,
    logs: [...syncState.logs],
  };
}

export function startWishlistSync(options: {all?: boolean} = {}): {
  started: boolean;
  status: SyncStatus;
} {
  if (syncState.running) {
    return {started: false, status: getWishlistSyncStatus()};
  }
  const syncBin = getSyncBin();
  if (!syncBin || !fs.existsSync(syncBin)) {
    throw new Error(`未找到同步脚本: ${syncBin || 'deploy/sync-music.sh'}`);
  }
  const fetchBin = getFetchBin();

  // 默认增量：脚本内部先离线比对清单，跳过已下载的曲目，只抓新增。
  // 传 all=true 则忽略已下载记录全部重抓（覆盖原文件）。
  const mode: SyncMode = options.all ? 'all' : 'incremental';
  const args = mode === 'all' ? ['--all'] : ['--incremental'];

  syncState.running = true;
  syncState.mode = mode;
  syncState.startedAt = Date.now();
  syncState.finishedAt = null;
  syncState.exitCode = null;
  syncState.logs = [
    `[${new Date().toLocaleTimeString()}] 开始执行同步任务（${mode === 'all' ? '全部重抓' : '增量：只抓新增'}）...`,
  ];

  const child = spawn(syncBin, args, {
    env: {
      ...process.env,
      MUSIC_DIR,
      FETCH_BIN: fetchBin,
      SYNC_ALL: mode === 'all' ? '1' : '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stdout.on('data', (buf: Buffer) => appendSyncLogs(buf.toString('utf-8')));
  child.stderr.on('data', (buf: Buffer) => appendSyncLogs(buf.toString('utf-8')));

  child.on('error', (err) => {
    appendSyncLogs(`执行失败: ${err.message}`);
    syncState.running = false;
    syncState.finishedAt = Date.now();
    syncState.exitCode = 1;
  });

  child.on('close', (code) => {
    syncState.running = false;
    syncState.finishedAt = Date.now();
    syncState.exitCode = code ?? 0;
    appendSyncLogs(`[${new Date().toLocaleTimeString()}] 同步结束 (exit=${syncState.exitCode})`);
    void scanServerLibrary().catch(() => {});
  });

  return {started: true, status: getWishlistSyncStatus()};
}

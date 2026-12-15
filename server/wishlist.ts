import {execFile, spawn} from 'child_process';
import fs from 'fs';
import path from 'path';
import {promisify} from 'util';
import {MUSIC_DIR, scanServerLibrary} from './storage.ts';

const execFileAsync = promisify(execFile);

const FETCH_BIN = process.env.FETCH_BIN || '/opt/vinypulse/deploy/fetch-music.py';
const SYNC_BIN = process.env.SYNC_BIN || '/opt/vinypulse/deploy/sync-music.sh';
const MAX_LOG_LINES = 200;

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

export async function searchWishlistCandidates(rawKeyword: string): Promise<{
  keyword: string;
  candidates: WishlistCandidate[];
  logs: string[];
}> {
  const keyword = rawKeyword.replace(/[\r\n]+/g, ' ').trim();
  if (!keyword) {
    throw new Error('请输入搜索关键词');
  }
  if (!fs.existsSync(FETCH_BIN)) {
    throw new Error(`未找到抓歌脚本: ${FETCH_BIN}`);
  }

  const {stdout, stderr} = await execFileAsync(FETCH_BIN, ['-k', keyword, '-l'], {
    timeout: 60000,
    maxBuffer: 2 * 1024 * 1024,
  });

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

  return {keyword, candidates, logs: lines.slice(-30)};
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
  if (!fs.existsSync(SYNC_BIN)) {
    throw new Error(`未找到同步脚本: ${SYNC_BIN}`);
  }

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

  const child = spawn(SYNC_BIN, args, {
    env: {
      ...process.env,
      MUSIC_DIR,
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

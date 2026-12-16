import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import {parseFile} from 'music-metadata';
import type {
  ListeningProfile,
  Playlist,
  PlaylistImportEntry,
  SyncedLyricsResult,
  Track,
} from '../src/types/music.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'library-db.json');
export const MUSIC_DIR = process.env.MUSIC_DIR
  ? path.resolve(process.env.MUSIC_DIR)
  : path.resolve(process.cwd(), 'media_library');

export const DEFAULT_PLAYLIST_CATEGORIES = [
  '8090经典歌曲',
  '网络流行',
  '摇滚',
  '经典英文歌曲',
  '流行榜单',
  '民谣治愈',
  '车载精选',
  '运动健身',
  '轻音乐',
];

const AUDIO_EXTENSIONS = new Set([
  '.flac',
  '.wav',
  '.alac',
  '.m4a',
  '.aac',
  '.ogg',
  '.opus',
  '.mp3',
]);

interface ServerDbState {
  playlists: Playlist[];
  profile: ListeningProfile;
  customLyrics?: Record<string, SyncedLyricsResult>;
  trackCategories?: Record<string, string>;
  playlistCategories?: string[];
}

interface CachedServerFile {
  track: Track;
  filePath: string;
  mimeType: string;
  coverData?: Buffer;
  coverMime?: string;
}

const serverFiles = new Map<string, CachedServerFile>();
const fileMetaCache = new Map<string, {mtimeMs: number; size: number; item: CachedServerFile}>();

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, {recursive: true});
  }
  if (!fs.existsSync(MUSIC_DIR)) {
    fs.mkdirSync(MUSIC_DIR, {recursive: true});
  }
}

function getDefaultDb(): ServerDbState {
  const now = Date.now();
  return {
    playlists: [
      {
        id: 'favorites',
        name: '我喜欢的音乐',
        description: '收藏的心动旋律与无损珍藏',
        trackIds: [],
        tracksSnapshot: [],
        createdAt: now,
        updatedAt: now,
        isSystem: true,
      },
      {
        id: 'late-night-vinyl',
        name: '深夜黑胶电台',
        description: '适合独处与深夜聆听的温暖律动',
        trackIds: [],
        tracksSnapshot: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    profile: {
      totalPlays: 0,
      likedTrackIds: [],
      genreWeights: {},
      artistWeights: {},
      recentTrackIds: [],
    },
  };
}

export function loadDb(): ServerDbState {
  ensureDirs();
  if (!fs.existsSync(DB_PATH)) {
    const initial = getDefaultDb();
    fs.writeFileSync(DB_PATH, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<ServerDbState>;
    const fallback = getDefaultDb();
    return {
      playlists: Array.isArray(parsed.playlists) && parsed.playlists.length > 0 ? parsed.playlists : fallback.playlists,
      profile: parsed.profile
        ? {
            totalPlays: parsed.profile.totalPlays || 0,
            likedTrackIds: parsed.profile.likedTrackIds || [],
            genreWeights: parsed.profile.genreWeights || {},
            artistWeights: parsed.profile.artistWeights || {},
            recentTrackIds: parsed.profile.recentTrackIds || [],
          }
        : fallback.profile,
      customLyrics: parsed.customLyrics || {},
      trackCategories: parsed.trackCategories || {},
      playlistCategories: Array.isArray(parsed.playlistCategories)
        ? parsed.playlistCategories
        : [...DEFAULT_PLAYLIST_CATEGORIES],
    };
  } catch {
    return getDefaultDb();
  }
}

export function saveDb(db: ServerDbState): void {
  ensureDirs();
  fs.writeFileSync(DB_PATH, JSON.stringify(db, null, 2), 'utf-8');
}

function getMimeType(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.flac':
      return 'audio/flac';
    case '.wav':
      return 'audio/wav';
    case '.ogg':
      return 'audio/ogg';
    case '.opus':
      return 'audio/opus';
    case '.m4a':
    case '.alac':
    case '.aac':
      return 'audio/mp4';
    default:
      return 'audio/mpeg';
  }
}

function getImageMime(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    default:
      return 'image/jpeg';
  }
}

function findCompanionCover(filePath: string, fallbackTitle: string): {data: Buffer; mime: string} | null {
  const dir = path.dirname(filePath);
  const candidates = [
    `${fallbackTitle}.jpg`,
    `${fallbackTitle}.jpeg`,
    `${fallbackTitle}.png`,
    `${fallbackTitle}.webp`,
    'cover.jpg',
    'cover.jpeg',
    'cover.png',
    'folder.jpg',
    'folder.png',
    'album.jpg',
  ];
  for (const name of candidates) {
    const candidatePath = path.join(dir, name);
    if (fs.existsSync(candidatePath)) {
      try {
        const stat = fs.statSync(candidatePath);
        if (stat.isFile() && stat.size > 0 && stat.size <= 10 * 1024 * 1024) {
          return {
            data: fs.readFileSync(candidatePath),
            mime: getImageMime(path.extname(name)),
          };
        }
      } catch {
        // Ignore unreadable cover file
      }
    }
  }
  return null;
}

function walkAudioFiles(dir: string, visited = new Set<string>()): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  try {
    const real = fs.realpathSync(dir);
    if (visited.has(real)) return results;
    visited.add(real);
  } catch {
    return results;
  }
  const entries = fs.readdirSync(dir, {withFileTypes: true});
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkAudioFiles(fullPath, visited));
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (AUDIO_EXTENSIONS.has(ext)) {
        results.push(fullPath);
      }
    } else if (entry.isSymbolicLink()) {
      try {
        const st = fs.statSync(fullPath);
        if (st.isDirectory()) {
          results.push(...walkAudioFiles(fullPath, visited));
        } else if (st.isFile()) {
          const ext = path.extname(entry.name).toLowerCase();
          if (AUDIO_EXTENSIONS.has(ext)) {
            results.push(fullPath);
          }
        }
      } catch {
        // Ignore broken symlinks
      }
    }
  }
  return results;
}

let activeScanPromise: Promise<Track[]> | null = null;
let lastScannedAt = 0;

async function parseSingleServerFile(filePath: string): Promise<CachedServerFile | null> {
  const stat = fs.statSync(filePath);
  if (stat.size === 0) return null;

  const prev = fileMetaCache.get(filePath);
  if (prev && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
    // Also check if companion cover or lrc appeared after initial audio write
    if (!prev.item.coverData) {
      const ext = path.extname(filePath);
      const fallbackTitle = path.basename(filePath, ext);
      const companionCover = findCompanionCover(filePath, fallbackTitle);
      if (companionCover) {
        prev.item.coverData = companionCover.data;
        prev.item.coverMime = companionCover.mime;
        prev.item.track.artwork = `/api/cover/server/${prev.item.track.id}`;
      }
    }
    return prev.item;
  }

  const relPath = path.relative(MUSIC_DIR, filePath);
  const id = 'srv_' + crypto.createHash('sha1').update(relPath).digest('hex').slice(0, 14);
  const ext = path.extname(filePath);
  const fallbackTitle = path.basename(filePath, ext);

  const meta = await parseFile(filePath, {skipCovers: false, duration: true});
  const common = meta.common;
  const format = meta.format;

  const codec = (format.codec || ext.replace('.', '')).toUpperCase();
  const isLossless =
    Boolean(format.lossless) ||
    ['FLAC', 'WAV', 'PCM', 'ALAC'].some((k) => codec.includes(k) || ext.toLowerCase().includes(k.toLowerCase()));

  let coverData: Buffer | undefined;
  let coverMime: string | undefined;
  if (common.picture && common.picture.length > 0) {
    const pic = common.picture[0];
    coverData = Buffer.from(pic.data);
    coverMime = pic.format || 'image/jpeg';
  } else {
    const companionCover = findCompanionCover(filePath, fallbackTitle);
    if (companionCover) {
      coverData = companionCover.data;
      coverMime = companionCover.mime;
    }
  }

  let embeddedLyrics: string | undefined;
  if (common.lyrics && common.lyrics.length > 0) {
    const firstLyric = common.lyrics[0] as unknown;
    if (typeof firstLyric === 'string') {
      embeddedLyrics = firstLyric;
    } else if (firstLyric && typeof firstLyric === 'object' && 'text' in firstLyric) {
      embeddedLyrics = String((firstLyric as {text?: string}).text || '');
    }
  }
  if (!embeddedLyrics) {
    const companionLrc = path.join(path.dirname(filePath), `${fallbackTitle}.lrc`);
    if (fs.existsSync(companionLrc)) {
      embeddedLyrics = fs.readFileSync(companionLrc, 'utf-8');
    }
  }

  // Fallback title/artist parsing from "Artist - Title" filename when tags are missing
  let parsedArtist = common.artist || common.albumArtist || '';
  let parsedTitle = common.title || '';
  if (!parsedTitle) {
    const dashIdx = fallbackTitle.indexOf(' - ');
    if (dashIdx > 0) {
      if (!parsedArtist) parsedArtist = fallbackTitle.slice(0, dashIdx).trim();
      parsedTitle = fallbackTitle.slice(dashIdx + 3).trim();
    } else {
      parsedTitle = fallbackTitle;
    }
  }

  const track: Track = {
    id,
    source: 'server',
    sourceId: relPath,
    title: parsedTitle || fallbackTitle,
    artist: parsedArtist || '未知艺术家',
    album: common.album || '个人云端曲库',
    duration: Math.round(format.duration || 0),
    genre: (common.genres && common.genres[0]) || 'Hi-Fi 无损',
    artwork: coverData ? `/api/cover/server/${id}` : undefined,
    streamUrl: `/api/stream/server/${id}`,
    format: ext.replace('.', '').toUpperCase() || codec,
    sampleRate: format.sampleRate,
    bitsPerSample: format.bitsPerSample,
    bitrate: format.bitrate ? Math.round(format.bitrate) : undefined,
    lossless: isLossless,
    fileSize: stat.size,
    embeddedLyrics,
    addedAt: stat.mtimeMs,
  };

  const cachedItem: CachedServerFile = {
    track,
    filePath,
    mimeType: getMimeType(ext),
    coverData,
    coverMime,
  };
  fileMetaCache.set(filePath, {mtimeMs: stat.mtimeMs, size: stat.size, item: cachedItem});
  return cachedItem;
}

export async function indexSingleServerFile(filePath: string): Promise<Track | null> {
  try {
    ensureDirs();
    const resolved = path.resolve(filePath);
    if (!resolved.startsWith(MUSIC_DIR + path.sep) || !fs.existsSync(resolved)) {
      return null;
    }
    const item = await parseSingleServerFile(resolved);
    if (!item) return null;
    serverFiles.set(item.track.id, item);
    lastScannedAt = Date.now();
    const categories = loadDb().trackCategories || {};
    const cat = categories[item.track.id];
    return cat ? {...item.track, category: cat} : item.track;
  } catch {
    return null;
  }
}

async function performScanServerLibrary(): Promise<Track[]> {
  ensureDirs();
  const files = walkAudioFiles(MUSIC_DIR);
  const nextMap = new Map<string, CachedServerFile>();
  const activePaths = new Set(files);

  for (const cachedPath of fileMetaCache.keys()) {
    if (!activePaths.has(cachedPath)) {
      fileMetaCache.delete(cachedPath);
    }
  }

  for (const filePath of files) {
    try {
      const cachedItem = await parseSingleServerFile(filePath);
      if (cachedItem) {
        nextMap.set(cachedItem.track.id, cachedItem);
      }
    } catch {
      // Skip unreadable or partially written audio file
    }
  }

  serverFiles.clear();
  for (const [k, v] of nextMap.entries()) {
    serverFiles.set(k, v);
  }
  lastScannedAt = Date.now();

  try {
    const db = loadDb();
    if (!db.trackCategories) db.trackCategories = {};
    const libraryTracks = getServerLibraryTracks();
    let changed = false;
    for (const pl of db.playlists) {
      if (reconcilePlaylistEntriesWithLibrary(pl, libraryTracks, db.trackCategories)) {
        changed = true;
      }
    }
    if (changed) {
      saveDb(db);
    }
  } catch {
    // Ignore DB reconciliation error during scan
  }

  return getServerLibraryTracks();
}

export async function scanServerLibrary(): Promise<Track[]> {
  if (activeScanPromise) {
    return activeScanPromise;
  }
  activeScanPromise = performScanServerLibrary().finally(() => {
    activeScanPromise = null;
  });
  return activeScanPromise;
}

export function getLastScannedAt(): number {
  return lastScannedAt;
}

let activeWatcher: fs.FSWatcher | null = null;
let watchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

export function watchMusicDir(): void {
  ensureDirs();
  if (activeWatcher) return;

  const scheduleRescan = (_eventType: string, filename: string | null) => {
    if (filename) {
      const lower = filename.toLowerCase();
      if (lower.endsWith('.tmp') || lower.endsWith('.part') || lower.endsWith('.crdownload')) {
        return;
      }
    }
    if (watchDebounceTimer) {
      clearTimeout(watchDebounceTimer);
    }
    watchDebounceTimer = setTimeout(() => {
      void scanServerLibrary();
    }, 1500);
  };

  try {
    activeWatcher = fs.watch(MUSIC_DIR, {recursive: true}, scheduleRescan);
    activeWatcher.on('error', () => {
      activeWatcher = null;
    });
  } catch {
    try {
      activeWatcher = fs.watch(MUSIC_DIR, scheduleRescan);
      activeWatcher.on('error', () => {
        activeWatcher = null;
      });
    } catch {
      // Directory watching unavailable in this environment; manual/API scan still works
    }
  }
}

export function getServerLibraryTracks(): Track[] {
  const categories = loadDb().trackCategories || {};
  return Array.from(serverFiles.values())
    .map((item) => {
      const cat = categories[item.track.id];
      return cat ? {...item.track, category: cat} : item.track;
    })
    .sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
}

export function setTrackCategory(trackId: string, rawCategory: string): Record<string, string> {
  const db = loadDb();
  if (!db.trackCategories) {
    db.trackCategories = {};
  }
  const cat = rawCategory.trim();
  if (!cat || cat === 'auto') {
    delete db.trackCategories[trackId];
  } else {
    db.trackCategories[trackId] = cat;
  }
  saveDb(db);
  return db.trackCategories;
}

export function getPlaylistCategories(): string[] {
  const db = loadDb();
  const merged = new Set<string>([
    ...DEFAULT_PLAYLIST_CATEGORIES,
    ...(db.playlistCategories || []),
  ]);
  for (const pl of db.playlists) {
    const c = (pl.category || '').trim();
    if (c && c !== '未分类') merged.add(c);
  }
  return Array.from(merged);
}

export function addPlaylistCategory(rawName: string): string[] {
  const name = rawName.trim();
  if (!name || name === '全部' || name === '未分类') {
    throw new Error('请输入有效的分类名称');
  }
  const db = loadDb();
  const list = new Set<string>([...DEFAULT_PLAYLIST_CATEGORIES, ...(db.playlistCategories || [])]);
  list.add(name);
  db.playlistCategories = Array.from(list);
  saveDb(db);
  return getPlaylistCategories();
}

export function deletePlaylistCategory(rawName: string): {categories: string[]; playlists: Playlist[]} {
  const name = rawName.trim();
  const db = loadDb();
  db.playlistCategories = (db.playlistCategories || DEFAULT_PLAYLIST_CATEGORIES).filter((c) => c !== name);
  for (const pl of db.playlists) {
    if ((pl.category || '').trim() === name) {
      pl.category = undefined;
      pl.updatedAt = Date.now();
    }
  }
  saveDb(db);
  return {categories: getPlaylistCategories(), playlists: db.playlists};
}

function normalizeMatchText(raw: string): string {
  return (raw || '')
    .toLowerCase()
    .replace(/[\s\-_·・,，.。()（）\[\]【】'"!！?？&/+、]/g, '');
}

export function readFetchManifest(): Record<string, {file?: string; title?: string; artist?: string; ext?: string; bytes?: number; source?: string; fetchedAt?: number}> {
  const manifestPath = path.join(MUSIC_DIR, '.fetch-manifest.json');
  if (!fs.existsSync(manifestPath)) return {};
  try {
    const data = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function writeFetchManifestEntry(
  keyword: string,
  entry: {file: string; title: string; artist: string; source: string; ext: string; bytes: number; fetchedAt?: number}
): void {
  ensureDirs();
  const manifestPath = path.join(MUSIC_DIR, '.fetch-manifest.json');
  const current = readFetchManifest();
  current[keyword] = {
    ...entry,
    fetchedAt: entry.fetchedAt || Math.floor(Date.now() / 1000),
  };
  const tmpPath = manifestPath + '.tmp';
  fs.writeFileSync(tmpPath, JSON.stringify(current, null, 2), 'utf-8');
  fs.renameSync(tmpPath, manifestPath);
}

export function matchLibraryTrackForEntry(
  entry: Pick<PlaylistImportEntry, 'keyword' | 'title' | 'artist'>,
  serverTracks: Track[],
  manifest?: Record<string, {file?: string; title?: string; artist?: string}>
): Track | null {
  const mf = manifest || readFetchManifest();
  const kwRecord = mf[entry.keyword];
  if (kwRecord?.file) {
    const byFile = serverTracks.find((t) => path.basename(t.sourceId) === kwRecord.file);
    if (byFile) return byFile;
  }

  const titleN = normalizeMatchText(entry.title);
  const artistN = normalizeMatchText(entry.artist);
  if (!titleN) return null;

  for (const t of serverTracks) {
    const tTitle = normalizeMatchText(t.title);
    const tArtist = normalizeMatchText(t.artist);
    const tFile = normalizeMatchText(t.sourceId);
    const titleHit = tTitle === titleN || tTitle.includes(titleN) || titleN.includes(tTitle);
    if (!titleHit) continue;
    if (!artistN) return t;
    const artistTokens = entry.artist
      .split(/[/、,&，\s]+/)
      .map((s) => normalizeMatchText(s))
      .filter((s) => s.length >= 2);
    const artistHit =
      tArtist.includes(artistN) ||
      artistN.includes(tArtist) ||
      artistTokens.some((tok) => tArtist.includes(tok) || tFile.includes(tok));
    if (artistHit) return t;
  }
  return null;
}

export function reconcilePlaylistEntriesWithLibrary(
  playlist: Playlist,
  serverTracks: Track[],
  trackCategories?: Record<string, string>
): boolean {
  if (!playlist.pendingEntries || playlist.pendingEntries.length === 0) return false;
  const manifest = readFetchManifest();
  let changed = false;

  for (const entry of playlist.pendingEntries) {
    const matched = matchLibraryTrackForEntry(entry, serverTracks, manifest);
    if (!matched) continue;

    if (entry.status !== 'downloaded' || entry.matchedTrackId !== matched.id) {
      entry.status = 'downloaded';
      entry.matchedTrackId = matched.id;
      delete entry.error;
      changed = true;
    }
    if (!playlist.trackIds.includes(matched.id)) {
      playlist.trackIds.push(matched.id);
      changed = true;
    }
    const snap = playlist.tracksSnapshot || [];
    if (!snap.some((t) => t.id === matched.id)) {
      playlist.tracksSnapshot = [...snap, matched];
      changed = true;
    }
    if (trackCategories && playlist.category && playlist.category !== '未分类') {
      if (!trackCategories[matched.id]) {
        trackCategories[matched.id] = playlist.category;
        changed = true;
      }
    }
  }
  if (changed) {
    playlist.updatedAt = Date.now();
  }
  return changed;
}

export function getServerFileById(id: string): CachedServerFile | undefined {
  return serverFiles.get(id);
}

export function deleteServerTracks(rawIds: string[]): {
  deletedIds: string[];
  deletedCount: number;
  tracks: Track[];
  playlists: Playlist[];
  profile: ListeningProfile;
} {
  const uniqueIds = Array.from(
    new Set(
      (rawIds || [])
        .map((id) => (typeof id === 'string' ? id.trim() : ''))
        .filter((id) => /^srv_[a-f0-9]+$/i.test(id) || /^[A-Za-z0-9_-]{3,64}$/.test(id))
    )
  );
  if (uniqueIds.length === 0) {
    throw new Error('缺少有效的曲库曲目 ID');
  }

  ensureDirs();
  const deletedIds: string[] = [];
  const deletedBasenames = new Set<string>();
  const resolvedMusicRoot = path.resolve(MUSIC_DIR);

  for (const id of uniqueIds) {
    const cached = serverFiles.get(id);
    if (!cached) continue;

    const resolvedFile = path.resolve(cached.filePath);
    if (!resolvedFile.startsWith(resolvedMusicRoot + path.sep)) {
      throw new Error('拒绝删除曲库目录以外的文件');
    }

    const baseName = path.basename(resolvedFile);
    const stem = resolvedFile.slice(0, resolvedFile.length - path.extname(resolvedFile).length);
    deletedBasenames.add(baseName);

    try {
      if (fs.existsSync(resolvedFile)) {
        fs.unlinkSync(resolvedFile);
      }
    } catch (err) {
      throw new Error(`删除音频文件失败: ${err instanceof Error ? err.message : String(err)}`);
    }

    // Safely remove matching companion sidecar files (.lrc, cover images) inside MUSIC_DIR
    for (const sidecarExt of ['.lrc', '.jpg', '.jpeg', '.png', '.webp']) {
      const sidecarPath = path.resolve(stem + sidecarExt);
      if (sidecarPath.startsWith(resolvedMusicRoot + path.sep) && fs.existsSync(sidecarPath)) {
        try {
          fs.unlinkSync(sidecarPath);
        } catch {
          // Ignore non-fatal companion cleanup error
        }
      }
    }

    fileMetaCache.delete(cached.filePath);
    fileMetaCache.delete(resolvedFile);
    serverFiles.delete(id);
    deletedIds.push(id);
  }

  // Clean .fetch-manifest.json entries pointing to deleted files
  if (deletedBasenames.size > 0) {
    const manifestPath = path.join(MUSIC_DIR, '.fetch-manifest.json');
    const manifest = readFetchManifest();
    let manifestChanged = false;
    for (const [kw, entry] of Object.entries(manifest)) {
      if (entry?.file && deletedBasenames.has(entry.file)) {
        delete manifest[kw];
        manifestChanged = true;
      }
    }
    if (manifestChanged) {
      const tmpPath = manifestPath + '.tmp';
      fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2), 'utf-8');
      fs.renameSync(tmpPath, manifestPath);
    }
  }

  // Clean playlist, profile, category, and custom lyrics references
  const deletedSet = new Set(deletedIds);
  const db = loadDb();
  if (deletedSet.size > 0) {
    const now = Date.now();
    for (const pl of db.playlists) {
      const hadTrack = pl.trackIds.some((tid) => deletedSet.has(tid));
      const hadSnap = (pl.tracksSnapshot || []).some((t) => deletedSet.has(t.id));
      let hadEntry = false;
      if (pl.pendingEntries) {
        for (const entry of pl.pendingEntries) {
          if (entry.matchedTrackId && deletedSet.has(entry.matchedTrackId)) {
            entry.status = 'pending';
            delete entry.matchedTrackId;
            delete entry.error;
            hadEntry = true;
          }
        }
      }
      if (hadTrack || hadSnap || hadEntry) {
        pl.trackIds = pl.trackIds.filter((tid) => !deletedSet.has(tid));
        pl.tracksSnapshot = (pl.tracksSnapshot || []).filter((t) => !deletedSet.has(t.id));
        pl.updatedAt = now;
      }
    }

    db.profile.likedTrackIds = db.profile.likedTrackIds.filter((tid) => !deletedSet.has(tid));
    db.profile.recentTrackIds = db.profile.recentTrackIds.filter((tid) => !deletedSet.has(tid));

    if (db.trackCategories) {
      for (const tid of deletedSet) {
        delete db.trackCategories[tid];
      }
    }
    if (db.customLyrics) {
      for (const tid of deletedSet) {
        delete db.customLyrics[tid];
      }
    }
    saveDb(db);
  }

  lastScannedAt = Date.now();
  return {
    deletedIds,
    deletedCount: deletedIds.length,
    tracks: getServerLibraryTracks(),
    playlists: db.playlists,
    profile: db.profile,
  };
}

export function deleteServerTrack(trackId: string) {
  const result = deleteServerTracks([trackId]);
  if (result.deletedCount === 0) {
    throw new Error('未在服务器曲库中找到该曲目');
  }
  return result;
}

export async function saveUploadedAudio(rawFilename: string, buffer: Buffer): Promise<Track | null> {
  ensureDirs();
  const safeBase = path.basename(rawFilename).replace(/[^\w.\-\u4e00-\u9fa5 ()[\]]+/g, '_');
  const ext = path.extname(safeBase).toLowerCase();
  if (!AUDIO_EXTENSIONS.has(ext)) {
    throw new Error('不支持的音频格式，请上传 FLAC、WAV、ALAC、OGG、OPUS、AAC 或 MP3 文件');
  }
  const destPath = path.join(MUSIC_DIR, safeBase);
  fs.writeFileSync(destPath, buffer);
  const indexed = await indexSingleServerFile(destPath);
  if (indexed) return indexed;
  const tracks = await scanServerLibrary();
  return tracks.find((t) => t.sourceId === safeBase) || tracks[0] || null;
}

export function recordListenEvent(track: Partial<Track>, completed: boolean, skipped: boolean): ListeningProfile {
  const db = loadDb();
  const profile = db.profile;
  const delta = skipped ? -0.5 : completed ? 2.5 : 1.0;

  if (!skipped) {
    profile.totalPlays += 1;
  }

  if (track.genre) {
    const g = track.genre.trim();
    if (g) {
      profile.genreWeights[g] = Math.max(0, Number(((profile.genreWeights[g] || 0) + delta).toFixed(2)));
    }
  }

  if (track.artist && track.artist !== '未知艺术家') {
    const a = track.artist.trim();
    if (a) {
      profile.artistWeights[a] = Math.max(0, Number(((profile.artistWeights[a] || 0) + delta).toFixed(2)));
    }
  }

  if (track.id) {
    profile.recentTrackIds = [track.id, ...profile.recentTrackIds.filter((id) => id !== track.id)].slice(0, 40);
  }

  saveDb(db);
  return profile;
}

export function toggleLikeTrack(track: Track): {liked: boolean; profile: ListeningProfile; playlists: Playlist[]} {
  const db = loadDb();
  const profile = db.profile;
  const exists = profile.likedTrackIds.includes(track.id);
  let liked = false;

  const fav = db.playlists.find((p) => p.id === 'favorites');

  if (exists) {
    profile.likedTrackIds = profile.likedTrackIds.filter((id) => id !== track.id);
    if (fav) {
      fav.trackIds = fav.trackIds.filter((id) => id !== track.id);
      fav.tracksSnapshot = (fav.tracksSnapshot || []).filter((t) => t.id !== track.id);
      fav.updatedAt = Date.now();
    }
    liked = false;
  } else {
    profile.likedTrackIds.unshift(track.id);
    if (track.genre) {
      profile.genreWeights[track.genre] = (profile.genreWeights[track.genre] || 0) + 3;
    }
    if (track.artist) {
      profile.artistWeights[track.artist] = (profile.artistWeights[track.artist] || 0) + 3;
    }
    if (fav) {
      if (!fav.trackIds.includes(track.id)) {
        fav.trackIds.unshift(track.id);
      }
      const existingSnap = fav.tracksSnapshot || [];
      fav.tracksSnapshot = [track, ...existingSnap.filter((t) => t.id !== track.id)];
      fav.updatedAt = Date.now();
    }
    liked = true;
  }

  saveDb(db);
  return {liked, profile, playlists: db.playlists};
}

export function getCustomLyrics(trackId: string): SyncedLyricsResult | null {
  if (!trackId) return null;
  const db = loadDb();
  return db.customLyrics?.[trackId] || null;
}

export function saveCustomLyrics(trackId: string, lyrics: SyncedLyricsResult): SyncedLyricsResult {
  const db = loadDb();
  if (!db.customLyrics) db.customLyrics = {};
  db.customLyrics[trackId] = lyrics;
  saveDb(db);
  return lyrics;
}


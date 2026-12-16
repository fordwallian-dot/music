import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import {Readable} from 'stream';
import {
  buildPersonalizedRecommendations,
  fetchAudiusTrending,
  fetchSyncedLyrics,
  parseLrcLines,
  rankAndFilterSearchTracks,
  searchArchiveLossless,
  searchAudiusTracks,
  searchLyricCandidates,
} from './server/musicSources.ts';
import {
  addPlaylistCategory,
  deletePlaylistCategory,
  deleteServerTrack,
  deleteServerTracks,
  getCustomLyrics,
  getLastScannedAt,
  getPlaylistCategories,
  getServerFileById,
  getServerLibraryTracks,
  loadDb,
  MUSIC_DIR,
  recordListenEvent,
  saveCustomLyrics,
  saveDb,
  saveUploadedAudio,
  scanServerLibrary,
  setTrackCategory,
  toggleLikeTrack,
  watchMusicDir,
} from './server/storage.ts';
import {
  addEntryToPlaylist,
  createImportedPlaylist,
  deletePlaylistEntry,
  fetchSinglePlaylistEntry,
  getExternalPlatformTags,
  getExternalPlaylistFetchStatus,
  getHotExternalPlaylists,
  parseExternalPlaylistInput,
  searchExternalPlaylists,
  startPlaylistFetchJob,
  stopExternalPlaylistFetchJob,
} from './server/externalPlaylists.ts';
import {
  extractBearerToken,
  fetchMyYouTubePlaylistDetail,
  fetchMyYouTubePlaylists,
  YouTubeApiError,
} from './server/youtubeApi.ts';
import {
  addWishlistItem,
  fetchSingleWishlistTrack,
  getWishlistSyncStatus,
  readWishlist,
  removeWishlistItem,
  searchWishlistCandidates,
  startWishlistSync,
} from './server/wishlist.ts';
import {clearFastSearchCache} from './server/fastMusicFetch.ts';
import {
  activatePlatformAccount,
  deletePlatformAccount,
  listPlatformAccounts,
  pollBilibiliQrLogin,
  startBilibiliQrLogin,
  upsertPlatformAccount,
  verifyPlatformAccount,
} from './server/platformAccounts.ts';
import type {
  ExternalPlaylistPlatform,
  ExternalPlaylistSearchPlatform,
  ExternalPlaylistTrackDraft,
  PlatformAccountType,
  Playlist,
  SyncedLyricsResult,
  Track,
} from './src/types/music.ts';

const PORT = Number(process.env.PORT) || 3000;

async function proxyRemoteAudio(
  targetUrl: string,
  req: express.Request,
  res: express.Response
): Promise<void> {
  try {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent': 'VinyPulse/1.0',
    };
    if (req.headers.range) {
      upstreamHeaders['Range'] = req.headers.range;
    }

    const upstream = await fetch(targetUrl, {
      headers: upstreamHeaders,
      redirect: 'follow',
      signal: AbortSignal.timeout(25000),
    });

    if (!upstream.ok && upstream.status !== 206) {
      res.status(upstream.status).json({error: `音频流获取失败 (${upstream.status})`});
      return;
    }

    res.status(upstream.status);
    const forwardHeaders = ['content-type', 'content-length', 'content-range', 'accept-ranges'];
    for (const h of forwardHeaders) {
      const val = upstream.headers.get(h);
      if (val) res.setHeader(h, val);
    }
    if (!upstream.headers.get('accept-ranges')) {
      res.setHeader('Accept-Ranges', 'bytes');
    }
    res.setHeader('Cache-Control', 'public, max-age=86400');

    if (!upstream.body) {
      res.end();
      return;
    }

    const nodeStream = Readable.fromWeb(upstream.body as unknown as import('stream/web').ReadableStream);
    nodeStream.on('error', () => {
      if (!res.headersSent) res.status(502);
      res.end();
    });
    nodeStream.pipe(res);
  } catch (err) {
    if (!res.headersSent) {
      res.status(502).json({error: '音频流代理请求失败', detail: String(err)});
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({limit: '2mb'}));

  // Initial scan of personal cloud media directory + live directory watcher
  await scanServerLibrary();
  watchMusicDir();

  app.get('/api/app/version', (_req, res) => {
    const versionFile = path.join(process.cwd(), 'public', 'downloads', 'version.json');
    if (!fs.existsSync(versionFile)) {
      res.status(404).json({error: '暂无版本信息'});
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(versionFile);
  });

  app.get('/downloads/vinypulse-latest.apk', (_req, res) => {
    const apkFile = path.join(process.cwd(), 'public', 'downloads', 'vinypulse-latest.apk');
    if (!fs.existsSync(apkFile)) {
      res.status(404).send('APK not found');
      return;
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="VinyPulse-v1.0.0.apk"');
    res.sendFile(apkFile);
  });

  app.get('/api/health', (_req, res) => {
    res.json({status: 'ok', musicDir: MUSIC_DIR, scannedAt: getLastScannedAt()});
  });

  // 1. Discover free open-source music (Audius + Internet Archive lossless)
  app.get('/api/discover', async (req, res) => {
    const genre = typeof req.query.genre === 'string' ? req.query.genre : undefined;
    const [audiusTracks, archiveTracks] = await Promise.all([
      fetchAudiusTrending(genre, 18),
      genre && genre !== '全部' && genre !== 'All'
        ? searchArchiveLossless(genre, 4)
        : searchArchiveLossless('ambient piano jazz', 4),
    ]);
    const serverTracks = getServerLibraryTracks();
    res.json({
      audius: audiusTracks,
      archive: archiveTracks,
      server: serverTracks,
    });
  });

  // 2. Unified search across Audius, Internet Archive FLAC, and Server Library
  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    const rawMode = typeof req.query.mode === 'string' ? req.query.mode : 'all';
    const mode: 'all' | 'artist' | 'title' =
      rawMode === 'artist' || rawMode === 'title' ? rawMode : 'all';

    if (!q) {
      res.json({tracks: []});
      return;
    }

    const serverPool = getServerLibraryTracks();
    const [audiusMatches, archiveMatches] = await Promise.all([
      searchAudiusTracks(q, 40),
      searchArchiveLossless(q, 8),
    ]);

    const combined = [...serverPool, ...audiusMatches, ...archiveMatches];
    const filtered = rankAndFilterSearchTracks(combined, q, mode);

    res.json({
      tracks: filtered,
      mode,
    });
  });

  // 3. Proxy Audius stream with Range support
  app.get('/api/stream/audius/:id', async (req, res) => {
    const trackId = req.params.id;
    if (!/^[A-Za-z0-9_-]+$/.test(trackId)) {
      res.status(400).json({error: 'Invalid Audius track ID'});
      return;
    }
    const streamEndpoint = `https://api.audius.co/v1/tracks/${encodeURIComponent(trackId)}/stream`;
    await proxyRemoteAudio(streamEndpoint, req, res);
  });

  // 4. Proxy Internet Archive stream (strict host validation)
  app.get('/api/stream/archive', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== 'https:' || (!parsed.hostname.endsWith('.archive.org') && parsed.hostname !== 'archive.org')) {
        res.status(403).json({error: 'Disallowed stream host'});
        return;
      }
      await proxyRemoteAudio(parsed.toString(), req, res);
    } catch {
      res.status(400).json({error: 'Invalid archive URL'});
    }
  });

  // 5. LRCLIB synced lyrics endpoint (with custom bound lyrics check)
  app.get('/api/lyrics', async (req, res) => {
    const trackId = typeof req.query.trackId === 'string' ? req.query.trackId : '';
    const title = typeof req.query.title === 'string' ? req.query.title : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist : '';
    const album = typeof req.query.album === 'string' ? req.query.album : undefined;
    const duration = typeof req.query.duration === 'string' ? Number(req.query.duration) : undefined;

    if (trackId) {
      const saved = getCustomLyrics(trackId);
      if (saved) {
        res.json(saved);
        return;
      }
    }

    if (!title) {
      res.status(400).json({error: 'Missing title'});
      return;
    }
    const result = await fetchSyncedLyrics(trackId, title, artist, album, duration);
    res.json(result);
  });

  app.get('/api/lyrics/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      res.json({candidates: []});
      return;
    }
    const candidates = await searchLyricCandidates(q);
    res.json({candidates});
  });

  app.post('/api/lyrics/bind', (req, res) => {
    const trackId = typeof req.body?.trackId === 'string' ? req.body.trackId : '';
    const syncedLyrics = typeof req.body?.syncedLyrics === 'string' ? req.body.syncedLyrics : null;
    const plainLyrics = typeof req.body?.plainLyrics === 'string' ? req.body.plainLyrics : null;
    if (!trackId) {
      res.status(400).json({error: 'Missing trackId'});
      return;
    }
    const lines = parseLrcLines(syncedLyrics || plainLyrics);
    const result: SyncedLyricsResult = {
      trackId,
      source: 'custom',
      instrumental: false,
      syncedLyrics: lines.length > 0 ? syncedLyrics || plainLyrics : null,
      plainLyrics: plainLyrics || syncedLyrics,
      lines,
    };
    saveCustomLyrics(trackId, result);
    res.json({lyrics: result});
  });

  // 6. Server-side lossless library scan, upload, cover & Range streaming
  app.get('/api/server-library', async (req, res) => {
    const shouldRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
    const tracks = shouldRefresh ? await scanServerLibrary() : getServerLibraryTracks();
    res.json({
      musicDir: MUSIC_DIR,
      scannedAt: getLastScannedAt(),
      tracks,
    });
  });

  app.post('/api/server-library/category', (req, res) => {
    const trackId = typeof req.body?.trackId === 'string' ? req.body.trackId.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    if (!trackId) {
      res.status(400).json({error: '缺少 trackId'});
      return;
    }
    const trackCategories = setTrackCategory(trackId, category);
    res.json({trackCategories, tracks: getServerLibraryTracks()});
  });

  app.post('/api/server-library/scan', async (_req, res) => {
    const tracks = await scanServerLibrary();
    res.json({musicDir: MUSIC_DIR, scannedAt: getLastScannedAt(), tracks});
  });

  app.post(
    '/api/server-library/upload',
    express.raw({type: '*/*', limit: '150mb'}),
    async (req, res) => {
      try {
        const rawNameHeader = req.headers['x-file-name'];
        const decodedName = typeof rawNameHeader === 'string' ? decodeURIComponent(rawNameHeader) : `upload_${Date.now()}.mp3`;
        if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
          res.status(400).json({error: '未接收到有效的音频文件数据'});
          return;
        }
        const track = await saveUploadedAudio(decodedName, req.body);
        res.json({track, tracks: getServerLibraryTracks()});
      } catch (err) {
        res.status(400).json({error: err instanceof Error ? err.message : '上传音频失败'});
      }
    }
  );

  app.delete('/api/server-library/:id', (req, res) => {
    try {
      const result = deleteServerTrack(req.params.id);
      clearFastSearchCache();
      res.json(result);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '删除曲库歌曲失败';
      const status = msg.includes('未在服务器曲库中找到') ? 404 : 400;
      res.status(status).json({error: msg});
    }
  });

  app.post('/api/server-library/delete-batch', (req, res) => {
    try {
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((id: unknown): id is string => typeof id === 'string')
        : [];
      const result = deleteServerTracks(ids);
      clearFastSearchCache();
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '批量删除曲库歌曲失败'});
    }
  });

  // 6.5 Wishlist management & sync
  app.get('/api/wishlist', (_req, res) => {
    try {
      res.json(readWishlist());
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '读取心愿单失败'});
    }
  });

  app.post('/api/wishlist', (req, res) => {
    try {
      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword : '';
      res.json(addWishlistItem(keyword));
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '添加心愿单失败'});
    }
  });

  app.delete('/api/wishlist', (req, res) => {
    try {
      const keyword =
        typeof req.body?.keyword === 'string'
          ? req.body.keyword
          : typeof req.query.keyword === 'string'
            ? req.query.keyword
            : '';
      res.json(removeWishlistItem(keyword));
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '移除心愿单失败'});
    }
  });

  app.get('/api/wishlist/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : '';
      const result = await searchWishlistCandidates(q);
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '搜索候选失败'});
    }
  });

  app.post('/api/wishlist/fetch-one', async (req, res) => {
    try {
      const keyword = typeof req.body?.keyword === 'string' ? req.body.keyword : '';
      const force = req.body?.force === true;
      const rawCand = req.body?.candidate;
      const candidate =
        rawCand && typeof rawCand === 'object'
          ? {
              source: typeof rawCand.source === 'string' ? rawCand.source : undefined,
              url: typeof rawCand.url === 'string' ? rawCand.url : undefined,
              title: typeof rawCand.title === 'string' ? rawCand.title : undefined,
              artist: typeof rawCand.artist === 'string' ? rawCand.artist : undefined,
              coverUrl: typeof rawCand.coverUrl === 'string' ? rawCand.coverUrl : undefined,
            }
          : undefined;
      const result = await fetchSingleWishlistTrack(keyword, force, candidate);
      if (!result.ok) {
        res.status(422).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({ok: false, error: err instanceof Error ? err.message : '单曲抓取失败'});
    }
  });

  app.post('/api/wishlist/sync', (req, res) => {
    try {
      // body.all=true -> 全部重抓；默认只同步新增
      res.json(startWishlistSync({all: req.body?.all === true}));
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '启动同步失败'});
    }
  });

  app.get('/api/wishlist/sync/status', (_req, res) => {
    res.json(getWishlistSyncStatus());
  });

  // 6.6 Platform Accounts & Cookies (YouTube / Bilibili multi-account switching)
  app.get('/api/platform-accounts', (_req, res) => {
    try {
      res.json(listPlatformAccounts());
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '读取平台账号失败'});
    }
  });

  app.post('/api/platform-accounts', async (req, res) => {
    try {
      const platform = req.body?.platform as PlatformAccountType;
      if (platform !== 'bilibili' && platform !== 'youtube') {
        res.status(400).json({error: '平台仅支持 bilibili 或 youtube'});
        return;
      }
      const result = await upsertPlatformAccount({
        id: typeof req.body?.id === 'string' ? req.body.id : undefined,
        platform,
        label: typeof req.body?.label === 'string' ? req.body.label : undefined,
        username: typeof req.body?.username === 'string' ? req.body.username : undefined,
        password: typeof req.body?.password === 'string' ? req.body.password : undefined,
        cookiesInput: typeof req.body?.cookiesInput === 'string' ? req.body.cookiesInput : undefined,
        setActive: req.body?.setActive !== false,
      });
      clearFastSearchCache();
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '保存平台账号失败'});
    }
  });

  app.post('/api/platform-accounts/bilibili/qr/start', async (_req, res) => {
    try {
      const session = await startBilibiliQrLogin();
      res.json(session);
    } catch (err) {
      res.status(502).json({error: err instanceof Error ? err.message : '生成 B站登录二维码失败'});
    }
  });

  app.get('/api/platform-accounts/bilibili/qr/poll', async (req, res) => {
    try {
      const key = typeof req.query.key === 'string' ? req.query.key.trim() : '';
      const label = typeof req.query.label === 'string' ? req.query.label.trim() : undefined;
      const result = await pollBilibiliQrLogin(key, label);
      if (result.status === 'success') {
        clearFastSearchCache();
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '轮询 B站扫码状态失败'});
    }
  });

  app.post('/api/platform-accounts/:id/activate', (req, res) => {
    try {
      const result = activatePlatformAccount(req.params.id);
      clearFastSearchCache();
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '切换账号失败'});
    }
  });

  app.post('/api/platform-accounts/:id/verify', async (req, res) => {
    try {
      const result = await verifyPlatformAccount(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '校验账号失败'});
    }
  });

  app.delete('/api/platform-accounts/:id', (req, res) => {
    try {
      const result = deletePlatformAccount(req.params.id);
      clearFastSearchCache();
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '删除账号失败'});
    }
  });

  // 6.7 Google OAuth YouTube Private Playlists Sync (Bearer token passed per request, never persisted)
  app.get('/api/youtube/my-playlists', async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({error: '请先使用 Google 账号登录并授予 YouTube 访问权限', code: 'UNAUTHORIZED'});
      return;
    }
    try {
      const data = await fetchMyYouTubePlaylists(token);
      res.json(data);
    } catch (err) {
      if (err instanceof YouTubeApiError) {
        res.status(err.status).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({error: err instanceof Error ? err.message : '读取 YouTube 私人歌单失败'});
    }
  });

  app.get('/api/youtube/playlist-items', async (req, res) => {
    const token = extractBearerToken(req.headers.authorization);
    if (!token) {
      res.status(401).json({error: '请先使用 Google 账号登录并授予 YouTube 访问权限', code: 'UNAUTHORIZED'});
      return;
    }
    const playlistId = typeof req.query.playlistId === 'string' ? req.query.playlistId.trim() : '';
    if (!playlistId) {
      res.status(400).json({error: '缺少 playlistId 参数', code: 'MISSING_PLAYLIST_ID'});
      return;
    }
    try {
      const detail = await fetchMyYouTubePlaylistDetail(token, playlistId);
      res.json({detail});
    } catch (err) {
      if (err instanceof YouTubeApiError) {
        res.status(err.status).json({error: err.message, code: err.code});
        return;
      }
      res.status(500).json({error: err instanceof Error ? err.message : '读取 YouTube 歌单曲目失败'});
    }
  });

  app.get('/api/cover/server/:id', (req, res) => {
    const entry = getServerFileById(req.params.id);
    if (!entry || !entry.coverData) {
      res.status(404).end();
      return;
    }
    res.setHeader('Content-Type', entry.coverMime || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(entry.coverData);
  });

  const handleServerStream = (req: express.Request, res: express.Response) => {
    const entry = getServerFileById(req.params.id);
    if (!entry || !fs.existsSync(entry.filePath)) {
      res.status(404).json({error: '音频文件不存在'});
      return;
    }

    const stat = fs.statSync(entry.filePath);
    const fileSize = stat.size;
    if (fileSize === 0) {
      res.status(404).json({error: '音频文件为空'});
      return;
    }

    const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}"`;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', entry.mimeType);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('ETag', etag);
    res.setHeader('Last-Modified', stat.mtime.toUTCString());

    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/i.exec(range.trim());
      if (!match) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const startStr = match[1];
      const endStr = match[2];
      let start: number;
      let end: number;

      if (startStr === '' && endStr !== '') {
        // Suffix byte range: bytes=-500
        const suffix = Number(endStr);
        if (!Number.isFinite(suffix) || suffix <= 0) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        start = Math.max(0, fileSize - suffix);
        end = fileSize - 1;
      } else if (startStr !== '') {
        start = Number(startStr);
        end = endStr !== '' ? Math.min(Number(endStr), fileSize - 1) : fileSize - 1;
      } else {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= fileSize || end < start) {
        res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
        return;
      }

      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Content-Length', String(chunkSize));

      if (req.method === 'HEAD') {
        res.end();
        return;
      }

      const stream = fs.createReadStream(entry.filePath, {start, end});
      stream.on('error', () => {
        if (!res.headersSent) res.status(500);
        res.end();
      });
      res.on('close', () => {
        if (!stream.destroyed) stream.destroy();
      });
      stream.pipe(res);
      return;
    }

    res.status(200);
    res.setHeader('Content-Length', String(fileSize));
    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(entry.filePath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500);
      res.end();
    });
    res.on('close', () => {
      if (!stream.destroyed) stream.destroy();
    });
    stream.pipe(res);
  };

  app.route('/api/stream/server/:id').head(handleServerStream).get(handleServerStream);

  // 7. Playlists CRUD, Categories & External Playlist Import / Fetch
  app.get('/api/playlists', (_req, res) => {
    const db = loadDb();
    res.json({
      playlists: db.playlists,
      profile: db.profile,
      categories: getPlaylistCategories(),
    });
  });

  app.get('/api/playlist-categories', (_req, res) => {
    res.json({categories: getPlaylistCategories()});
  });

  app.post('/api/playlist-categories', (req, res) => {
    try {
      const name = typeof req.body?.name === 'string' ? req.body.name : '';
      const categories = addPlaylistCategory(name);
      res.json({categories});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '添加分类失败'});
    }
  });

  app.delete('/api/playlist-categories', (req, res) => {
    const name =
      typeof req.body?.name === 'string'
        ? req.body.name
        : typeof req.query.name === 'string'
          ? req.query.name
          : '';
    if (!name.trim()) {
      res.status(400).json({error: '缺少分类名称'});
      return;
    }
    const result = deletePlaylistCategory(name);
    res.json(result);
  });

  app.post('/api/playlists', (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const description = typeof req.body?.description === 'string' ? req.body.description.trim() : '';
    const category = typeof req.body?.category === 'string' ? req.body.category.trim() : '';
    if (!name) {
      res.status(400).json({error: '歌单名称不能为空'});
      return;
    }
    if (category && category !== '未分类') {
      try {
        addPlaylistCategory(category);
      } catch {
        // ignore invalid custom category name
      }
    }
    const db = loadDb();
    const now = Date.now();
    const playlist: Playlist = {
      id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      description: description || '个人自建精选歌单',
      category: category || '流行榜单',
      sourcePlatform: 'manual',
      trackIds: [],
      tracksSnapshot: [],
      createdAt: now,
      updatedAt: now,
    };
    db.playlists.push(playlist);
    saveDb(db);
    res.json({playlist, playlists: db.playlists, categories: getPlaylistCategories()});
  });

  app.patch('/api/playlists/:id', (req, res) => {
    const db = loadDb();
    const target = db.playlists.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({error: '歌单不存在'});
      return;
    }
    if (typeof req.body?.name === 'string' && req.body.name.trim()) {
      target.name = req.body.name.trim();
    }
    if (typeof req.body?.description === 'string') {
      target.description = req.body.description.trim();
    }
    if (typeof req.body?.category === 'string') {
      const nextCategory = req.body.category.trim();
      target.category = nextCategory || undefined;
      if (nextCategory && nextCategory !== '未分类') {
        if (!db.playlistCategories) db.playlistCategories = [];
        if (!db.playlistCategories.includes(nextCategory)) {
          db.playlistCategories.push(nextCategory);
        }
        if (req.body?.applyToTracks !== false) {
          if (!db.trackCategories) db.trackCategories = {};
          for (const tid of target.trackIds) {
            db.trackCategories[tid] = nextCategory;
          }
        }
      }
    }
    target.updatedAt = Date.now();
    saveDb(db);
    res.json({
      playlist: target,
      playlists: db.playlists,
      categories: getPlaylistCategories(),
      tracks: getServerLibraryTracks(),
    });
  });

  app.delete('/api/playlists/:id', (req, res) => {
    const db = loadDb();
    const target = db.playlists.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({error: '歌单不存在'});
      return;
    }
    if (target.isSystem) {
      res.status(400).json({error: '系统默认歌单不可删除'});
      return;
    }
    db.playlists = db.playlists.filter((p) => p.id !== req.params.id);
    saveDb(db);
    res.json({playlists: db.playlists, categories: getPlaylistCategories()});
  });

  app.post('/api/playlists/:id/tracks', (req, res) => {
    const track = req.body?.track as Track | undefined;
    if (!track || !track.id) {
      res.status(400).json({error: '无效的曲目数据'});
      return;
    }
    const db = loadDb();
    const target = db.playlists.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({error: '歌单不存在'});
      return;
    }
    if (!target.trackIds.includes(track.id)) {
      target.trackIds.push(track.id);
    }
    const snap = target.tracksSnapshot || [];
    target.tracksSnapshot = [...snap.filter((t) => t.id !== track.id), track];
    target.updatedAt = Date.now();
    saveDb(db);
    res.json({playlist: target, playlists: db.playlists});
  });

  app.delete('/api/playlists/:id/tracks/:trackId', (req, res) => {
    const db = loadDb();
    const target = db.playlists.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({error: '歌单不存在'});
      return;
    }
    target.trackIds = target.trackIds.filter((id) => id !== req.params.trackId);
    target.tracksSnapshot = (target.tracksSnapshot || []).filter((t) => t.id !== req.params.trackId);
    target.updatedAt = Date.now();
    saveDb(db);
    res.json({playlist: target, playlists: db.playlists});
  });

  app.post('/api/playlists/:id/entries', (req, res) => {
    try {
      const result = addEntryToPlaylist(req.params.id, {
        keyword: typeof req.body?.keyword === 'string' ? req.body.keyword : '',
        title: typeof req.body?.title === 'string' ? req.body.title : undefined,
        artist: typeof req.body?.artist === 'string' ? req.body.artist : undefined,
        sourceUrl: typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '添加歌曲到歌单失败'});
    }
  });

  app.delete('/api/playlists/:id/entries/:entryId', (req, res) => {
    try {
      const result = deletePlaylistEntry(req.params.id, req.params.entryId);
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '移除待抓取曲目失败'});
    }
  });

  const ALLOWED_SEARCH_PLATFORMS = new Set<ExternalPlaylistSearchPlatform>([
    'all',
    'netease',
    'qq',
    'kugou',
    'kuwo',
  ]);

  app.get('/api/external-playlists/tags', async (req, res) => {
    try {
      const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform : 'all';
      const platform: ExternalPlaylistSearchPlatform = ALLOWED_SEARCH_PLATFORMS.has(
        rawPlatform as ExternalPlaylistSearchPlatform
      )
        ? (rawPlatform as ExternalPlaylistSearchPlatform)
        : 'all';
      const tags = await getExternalPlatformTags(platform);
      res.json({tags});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '获取平台分类标签失败'});
    }
  });

  app.get('/api/external-playlists/toplists', async (req, res) => {
    try {
      const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform : 'all';
      const platform: ExternalPlaylistSearchPlatform = ALLOWED_SEARCH_PLATFORMS.has(
        rawPlatform as ExternalPlaylistSearchPlatform
      )
        ? (rawPlatform as ExternalPlaylistSearchPlatform)
        : 'all';
      const tagId = typeof req.query.tagId === 'string' ? req.query.tagId.trim() : '';
      const tag = typeof req.query.tag === 'string' ? req.query.tag.trim() : '';
      const items = await getHotExternalPlaylists(platform, tagId, tag);
      res.json({items});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '获取热门榜单失败'});
    }
  });

  app.get('/api/external-playlists/search', async (req, res) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform : 'all';
      const platform: ExternalPlaylistSearchPlatform = ALLOWED_SEARCH_PLATFORMS.has(
        rawPlatform as ExternalPlaylistSearchPlatform
      )
        ? (rawPlatform as ExternalPlaylistSearchPlatform)
        : 'all';
      if (!q) {
        res.json({items: []});
        return;
      }
      const items = await searchExternalPlaylists(q, platform);
      res.json({items});
    } catch (err) {
      res.status(500).json({error: err instanceof Error ? err.message : '搜索外部歌单失败'});
    }
  });

  app.post('/api/external-playlists/parse', async (req, res) => {
    try {
      const input = typeof req.body?.input === 'string' ? req.body.input : '';
      const platform = typeof req.body?.platform === 'string'
        ? (req.body.platform as ExternalPlaylistPlatform)
        : undefined;
      const detail = await parseExternalPlaylistInput(input, platform);
      res.json({detail});
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '解析歌单失败'});
    }
  });

  app.post('/api/external-playlists/import', (req, res) => {
    try {
      const tracks = Array.isArray(req.body?.tracks)
        ? (req.body.tracks as ExternalPlaylistTrackDraft[])
        : [];
      const result = createImportedPlaylist({
        name: typeof req.body?.name === 'string' ? req.body.name : '',
        description: typeof req.body?.description === 'string' ? req.body.description : '',
        category: typeof req.body?.category === 'string' ? req.body.category : '',
        coverUrl: typeof req.body?.coverUrl === 'string' ? req.body.coverUrl : undefined,
        sourcePlatform: typeof req.body?.sourcePlatform === 'string'
          ? (req.body.sourcePlatform as ExternalPlaylistPlatform)
          : 'manual',
        sourcePlaylistId: typeof req.body?.sourcePlaylistId === 'string' ? req.body.sourcePlaylistId : undefined,
        sourceUrl: typeof req.body?.sourceUrl === 'string' ? req.body.sourceUrl : undefined,
        tracks,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '导入歌单失败'});
    }
  });

  app.post('/api/playlists/:id/fetch-missing', (req, res) => {
    try {
      const includeFailed = req.body?.includeFailed === true;
      const result = startPlaylistFetchJob({
        playlistId: req.params.id,
        includeFailed,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '启动歌单抓取失败'});
    }
  });

  app.post('/api/playlists/:id/fetch-entry', async (req, res) => {
    try {
      const entryId = typeof req.body?.entryId === 'string' ? req.body.entryId : '';
      if (!entryId) {
        res.status(400).json({ok: false, error: '缺少 entryId'});
        return;
      }
      const result = await fetchSinglePlaylistEntry(req.params.id, entryId);
      if (!result.ok) {
        res.status(422).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      res.status(400).json({ok: false, error: err instanceof Error ? err.message : '单曲抓取失败'});
    }
  });

  app.post('/api/playlists/:id/sync-wishlist', (req, res) => {
    const db = loadDb();
    const target = db.playlists.find((p) => p.id === req.params.id);
    if (!target) {
      res.status(404).json({error: '歌单不存在'});
      return;
    }
    const missing = (target.pendingEntries || []).filter((e) => e.status !== 'downloaded');
    let addedCount = 0;
    for (const entry of missing) {
      try {
        const resAdd = addWishlistItem(entry.keyword);
        if (resAdd.added) addedCount += 1;
      } catch {
        // skip invalid keyword
      }
    }
    res.json({addedCount, totalMissing: missing.length});
  });

  app.post('/api/external-playlists/fetch-category', (req, res) => {
    try {
      const category = typeof req.body?.category === 'string' ? req.body.category : '';
      const includeFailed = req.body?.includeFailed === true;
      const result = startPlaylistFetchJob({category, includeFailed});
      res.json(result);
    } catch (err) {
      res.status(400).json({error: err instanceof Error ? err.message : '启动分类抓歌失败'});
    }
  });

  app.get('/api/external-playlists/fetch/status', (_req, res) => {
    res.json(getExternalPlaylistFetchStatus());
  });

  app.post('/api/external-playlists/fetch/stop', (_req, res) => {
    res.json(stopExternalPlaylistFetchJob());
  });

  // 8. Listening profile & personalized recommendations
  app.post('/api/events/listen', (req, res) => {
    const track = (req.body?.track || {}) as Partial<Track>;
    const completed = Boolean(req.body?.completed);
    const skipped = Boolean(req.body?.skipped);
    const profile = recordListenEvent(track, completed, skipped);
    res.json({profile});
  });

  app.post('/api/profile/like', (req, res) => {
    const track = req.body?.track as Track | undefined;
    if (!track || !track.id) {
      res.status(400).json({error: '无效曲目'});
      return;
    }
    const result = toggleLikeTrack(track);
    res.json(result);
  });

  app.get('/api/recommendations', async (_req, res) => {
    const db = loadDb();
    const topGenre = Object.entries(db.profile.genreWeights).sort((a, b) => b[1] - a[1])[0]?.[0];
    const [audiusPool, trendingPool] = await Promise.all([
      topGenre ? searchAudiusTracks(topGenre, 12) : Promise.resolve([]),
      fetchAudiusTrending(undefined, 14),
    ]);
    const serverPool = getServerLibraryTracks();
    const dedup = new Map<string, Track>();
    for (const t of [...serverPool, ...audiusPool, ...trendingPool]) {
      if (!dedup.has(t.id)) dedup.set(t.id, t);
    }
    const recommendations = buildPersonalizedRecommendations(db.profile, Array.from(dedup.values()), 12);
    res.json({recommendations, profile: db.profile});
  });

  const httpServer = http.createServer(app);

  // Vite dev middleware vs production static serve
  if (process.env.NODE_ENV !== 'production') {
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  const noop = () => {};
  return {
    data: {},
    accept: noop,
    acceptExports: noop,
    dispose: noop,
    prune: noop,
    invalidate: noop,
    decline: noop,
    on: noop,
    off: noop,
    send: noop,
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || (url[0] !== '.' && url[0] !== '/')) return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });

    const {createServer: createViteServer} = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use('/api', (_req, res) => {
      res.status(404).json({error: 'API endpoint not found'});
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`VinyPulse server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

import {execFile} from 'child_process';
import fs from 'fs';
import {promisify} from 'util';
import type {
  ExternalPlatformTag,
  ExternalPlaylistDetail,
  ExternalPlaylistPlatform,
  ExternalPlaylistSearchItem,
  ExternalPlaylistSearchPlatform,
  ExternalPlaylistTrackDraft,
  Playlist,
  PlaylistFetchStatus,
  PlaylistImportEntry,
  Track,
} from '../src/types/music.ts';
import {
  addPlaylistCategory,
  getServerLibraryTracks,
  loadDb,
  matchLibraryTrackForEntry,
  reconcilePlaylistEntriesWithLibrary,
  saveDb,
  scanServerLibrary,
} from './storage.ts';
import {getActiveCookieFile} from './platformAccounts.ts';
import {fetchSingleWishlistTrack} from './wishlist.ts';

const execFileAsync = promisify(execFile);

const MAX_LOG_LINES = 200;
const PLAYLIST_FETCH_CONCURRENCY = 3;

let dbWriteChain: Promise<unknown> = Promise.resolve();
function withDbWriteLock<T>(fn: () => T): Promise<T> {
  const next = dbWriteChain.then(fn, fn);
  dbWriteChain = next.catch(() => {});
  return next;
}

const fetchStatus: PlaylistFetchStatus = {
  running: false,
  stopRequested: false,
  scope: null,
  targetPlaylistId: null,
  targetPlaylistName: null,
  targetCategory: null,
  currentTrackKeyword: null,
  completedCount: 0,
  totalCount: 0,
  successCount: 0,
  skippedCount: 0,
  failedCount: 0,
  startedAt: null,
  finishedAt: null,
  logs: [],
};

function appendFetchLog(line: string) {
  const clean = line.trimEnd();
  if (!clean) return;
  fetchStatus.logs.push(clean);
  if (fetchStatus.logs.length > MAX_LOG_LINES) {
    fetchStatus.logs.shift();
  }
}

export function getExternalPlaylistFetchStatus(): PlaylistFetchStatus {
  return {
    ...fetchStatus,
    logs: [...fetchStatus.logs],
  };
}

export function stopExternalPlaylistFetchJob(): PlaylistFetchStatus {
  if (fetchStatus.running) {
    fetchStatus.stopRequested = true;
    appendFetchLog('[歌单抓取] 收到停止请求，将在当前曲目处理完成后停止...');
  }
  return getExternalPlaylistFetchStatus();
}

function decodeHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\u00a0/g, ' ')
    .trim();
}

/**
 * Safely converts Kuwo's single-quoted JS object literal response into valid JSON without eval().
 */
function parseLooseJsObject<T = Record<string, unknown>>(raw: string): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    // Convert single-quoted JS literal strings to valid JSON strings
    let out = '';
    let i = 0;
    let inSingle = false;
    let inDouble = false;
    while (i < raw.length) {
      const ch = raw[i];
      const next = raw[i + 1];
      if (inSingle) {
        if (ch === '\\' && next !== undefined) {
          if (next === "'") {
            out += "'";
          } else if (next === '"') {
            out += '\\"';
          } else {
            out += ch + next;
          }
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
        if (ch === '"') {
          inDouble = false;
        }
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

async function fetchTextWithTimeout(
  url: string,
  options: RequestInit & {timeoutMs?: number} = {}
): Promise<string> {
  const {timeoutMs = 10000, ...rest} = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {...rest, signal: controller.signal});
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonWithTimeout<T>(
  url: string,
  options: RequestInit & {timeoutMs?: number} = {}
): Promise<T> {
  const text = await fetchTextWithTimeout(url, options);
  return parseLooseJsObject<T>(text);
}

function buildTrackKeyword(title: string, artist: string): string {
  const cleanTitle = decodeHtmlEntities(title)
    .replace(/\s*\((?:feat\.|ft\.|live|remix|dj版)[^)]*\)/gi, '')
    .trim();
  const primaryArtist = decodeHtmlEntities(artist)
    .split(/[/、,&，]+/)[0]
    ?.trim();
  return [cleanTitle, primaryArtist].filter(Boolean).join(' ');
}

export function suggestCategoryFromPlaylist(
  name: string,
  tags: string[],
  tracks: Array<{title: string; artist: string}>
): string {
  const text = `${name} ${tags.join(' ')}`;
  if (/摇滚|rock|punk|metal|beyond|乐队|livehouse/i.test(text)) return '摇滚';
  if (/80|90|怀旧|老歌|经典|港台|黄金年代|岁月/i.test(text)) return '8090经典歌曲';
  if (/英文|欧美|english|billboard|pop\s*hits/i.test(text)) return '经典英文歌曲';
  if (/车载|公路|驾驶|开车|dj|电音|夜店/i.test(text)) return '车载精选';
  if (/运动|健身|跑步|燃脂|workout|running/i.test(text)) return '运动健身';
  if (/民谣|治愈|木吉他|民谣诗人|赵雷|李志|房东的猫/i.test(text)) return '民谣治愈';
  if (/纯音乐|轻音乐|钢琴|助眠|学习|bgm|ambient|lofi/i.test(text)) return '轻音乐';
  if (/抖音|网红|网络|热歌|神曲|古风|国风/i.test(text)) return '网络流行';

  // Fallback heuristic based on track languages
  if (tracks.length > 0) {
    const englishCount = tracks.filter(
      (t) => !/[\u4e00-\u9fa5]/.test(t.title) && /[a-zA-Z]{2,}/.test(t.title)
    ).length;
    if (englishCount / tracks.length >= 0.6) return '经典英文歌曲';
  }
  return '流行榜单';
}

export async function searchExternalPlaylists(
  rawQuery: string,
  platform: ExternalPlaylistSearchPlatform = 'all'
): Promise<ExternalPlaylistSearchItem[]> {
  const q = rawQuery.trim();
  if (!q) return [];

  const tasks: Array<Promise<ExternalPlaylistSearchItem[]>> = [];

  if (platform === 'all' || platform === 'netease') {
    tasks.push(
      (async () => {
        try {
          const url = `https://music.163.com/api/cloudsearch/pc?s=${encodeURIComponent(
            q
          )}&type=1000&limit=${platform === 'netease' ? 15 : 8}&offset=0`;
          const data = await fetchJsonWithTimeout<{
            result?: {
              playlists?: Array<{
                id?: number | string;
                name?: string;
                coverImgUrl?: string;
                trackCount?: number;
                description?: string;
                creator?: {nickname?: string};
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'},
            timeoutMs: 7500,
          });
          const list = data?.result?.playlists || [];
          return list
            .filter((item) => item.id && item.name)
            .map((item) => ({
              id: String(item.id),
              platform: 'netease' as const,
              name: decodeHtmlEntities(item.name || ''),
              creator: decodeHtmlEntities(item.creator?.nickname || '网易云用户'),
              coverUrl: item.coverImgUrl?.replace(/^http:/, 'https:'),
              trackCount: Number(item.trackCount || 0),
              description: decodeHtmlEntities(item.description || ''),
              url: `https://music.163.com/#/playlist?id=${item.id}`,
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'qq') {
    tasks.push(
      (async () => {
        try {
          const url = `https://c.y.qq.com/soso/fcgi-bin/client_music_search_songlist?remoteplace=txt.yqq.playlist&page_no=0&num_per_page=${
            platform === 'qq' ? 15 : 8
          }&query=${encodeURIComponent(q)}&format=json`;
          const data = await fetchJsonWithTimeout<{
            data?: {
              list?: Array<{
                dissid?: string | number;
                dissname?: string;
                imgurl?: string;
                song_count?: number;
                introduction?: string;
                creator?: {name?: string};
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/'},
            timeoutMs: 7500,
          });
          const list = data?.data?.list || [];
          return list
            .filter((item) => item.dissid && item.dissname)
            .map((item) => ({
              id: String(item.dissid),
              platform: 'qq' as const,
              name: decodeHtmlEntities(item.dissname || ''),
              creator: decodeHtmlEntities(item.creator?.name || 'QQ音乐用户'),
              coverUrl: item.imgurl?.replace(/^http:/, 'https:'),
              trackCount: Number(item.song_count || 0),
              description: decodeHtmlEntities(item.introduction || ''),
              url: `https://y.qq.com/n/ryqq/playlist/${item.dissid}`,
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'kugou') {
    tasks.push(
      (async () => {
        try {
          const url = `http://mobilecdnbj.kugou.com/api/v3/search/special?format=json&keyword=${encodeURIComponent(
            q
          )}&page=1&pagesize=${platform === 'kugou' ? 15 : 8}`;
          const data = await fetchJsonWithTimeout<{
            data?: {
              info?: Array<{
                specialid?: number | string;
                specialname?: string;
                imgurl?: string;
                songcount?: number;
                intro?: string;
                nickname?: string;
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'},
            timeoutMs: 7500,
          });
          const list = data?.data?.info || [];
          return list
            .filter((item) => item.specialid && item.specialname)
            .map((item) => ({
              id: String(item.specialid),
              platform: 'kugou' as const,
              name: decodeHtmlEntities(item.specialname || ''),
              creator: decodeHtmlEntities(item.nickname || '酷狗音乐'),
              coverUrl: item.imgurl?.replace('{size}', '400').replace(/^http:/, 'https:'),
              trackCount: Number(item.songcount || 0),
              description: decodeHtmlEntities(item.intro || ''),
              url: `https://www.kugou.com/yy/special/single/${item.specialid}.html`,
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'kuwo') {
    tasks.push(
      (async () => {
        try {
          const url = `http://search.kuwo.cn/r.s?all=${encodeURIComponent(
            q
          )}&ft=playlist&itemset=web_2013&client=kt&pn=0&rn=${
            platform === 'kuwo' ? 15 : 8
          }&rformat=json&encoding=utf8`;
          const data = await fetchJsonWithTimeout<{
            abslist?: Array<{
              playlistid?: string | number;
              name?: string;
              pic?: string;
              songnum?: string | number;
              intro?: string;
              uname?: string;
            }>;
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kuwo.cn/'},
            timeoutMs: 7500,
          });
          const list = data?.abslist || [];
          return list
            .filter((item) => item.playlistid && item.name)
            .map((item) => ({
              id: String(item.playlistid),
              platform: 'kuwo' as const,
              name: decodeHtmlEntities(item.name || ''),
              creator: decodeHtmlEntities(item.uname || '酷我音乐'),
              coverUrl: item.pic?.replace(/^http:/, 'https:'),
              trackCount: Number(item.songnum || 0),
              description: decodeHtmlEntities(item.intro || ''),
              url: `https://www.kuwo.cn/playlist_detail/${item.playlistid}`,
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  const results = await Promise.all(tasks);
  if (platform !== 'all') {
    return results.flat();
  }
  // Interleave across domestic platforms so top results reflect all sources evenly
  const interleaved: ExternalPlaylistSearchItem[] = [];
  const maxLen = Math.max(0, ...results.map((r) => r.length));
  for (let i = 0; i < maxLen; i++) {
    for (const group of results) {
      if (group[i]) interleaved.push(group[i]);
    }
  }
  return interleaved;
}

const TAG_CACHE_TTL_MS = 10 * 60_000;
const platformTagCache = new Map<
  ExternalPlaylistSearchPlatform,
  {expiresAt: number; tags: ExternalPlatformTag[]}
>();

async function fetchSinglePlatformTags(
  platform: Exclude<ExternalPlaylistSearchPlatform, 'all'>
): Promise<ExternalPlatformTag[]> {
  if (platform === 'netease') {
    const [hqRes, catRes] = await Promise.allSettled([
      fetchJsonWithTimeout<{tags?: Array<{name?: string; category?: number}>}>(
        'https://music.163.com/api/playlist/highquality/tags',
        {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'}, timeoutMs: 6500}
      ),
      fetchJsonWithTimeout<{sub?: Array<{name?: string; hot?: boolean; category?: number}>}>(
        'https://music.163.com/api/playlist/catalogue',
        {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'}, timeoutMs: 6500}
      ),
    ]);
    const list: ExternalPlatformTag[] = [{id: '__hot__', name: '官方榜单'}];
    const seen = new Set<string>(['官方榜单', '全部']);
    if (catRes.status === 'fulfilled') {
      for (const s of (catRes.value?.sub || []).filter((item) => item.hot)) {
        const name = decodeHtmlEntities(s.name || '');
        if (name && !seen.has(name)) {
          seen.add(name);
          list.push({id: name, name});
        }
      }
    }
    if (hqRes.status === 'fulfilled') {
      for (const t of hqRes.value?.tags || []) {
        const name = decodeHtmlEntities(t.name || '');
        if (name && !seen.has(name)) {
          seen.add(name);
          list.push({id: name, name});
        }
      }
    }
    return list.slice(0, 14);
  }

  if (platform === 'qq') {
    const data = await fetchJsonWithTimeout<{
      data?: {
        categories?: Array<{
          categoryGroupName?: string;
          items?: Array<{categoryId?: number; categoryName?: string}>;
        }>;
      };
    }>(
      'https://c.y.qq.com/splcloud/fcgi-bin/fcg_get_diss_tag_conf.fcg?g_tk=5381&format=json&inCharset=utf8&outCharset=utf-8&platform=yqq.json',
      {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/'}, timeoutMs: 6500}
    );
    const list: ExternalPlatformTag[] = [{id: '__hot__', name: '热门推荐'}];
    const seen = new Set<string>(['全部', '热门推荐']);
    const groups = data?.data?.categories || [];
    // Interleave across groups (语种, 流派, 主题, 心情, 场景) so top tags are diverse
    const validGroups = groups.filter((g) => g.categoryGroupName !== '热门');
    const maxItems = Math.max(0, ...validGroups.map((g) => g.items?.length || 0));
    for (let i = 0; i < maxItems && list.length < 14; i++) {
      for (const g of validGroups) {
        const item = g.items?.[i];
        if (!item?.categoryId || !item.categoryName) continue;
        const name = decodeHtmlEntities(item.categoryName);
        if (!name || seen.has(name)) continue;
        seen.add(name);
        list.push({
          id: String(item.categoryId),
          name,
          group: g.categoryGroupName,
        });
        if (list.length >= 14) break;
      }
    }
    return list;
  }

  if (platform === 'kugou') {
    const [recRes, topRes] = await Promise.allSettled([
      fetchJsonWithTimeout<{data?: {info?: Array<{id?: number | string; name?: string}>}}>(
        'http://mobilecdnbj.kugou.com/api/v3/tag/recommend?showtype=3&apiver=2&plat=0',
        {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'}, timeoutMs: 6500}
      ),
      fetchJsonWithTimeout<{data?: {info?: Array<{id?: number | string; name?: string}>}}>(
        'http://mobilecdnbj.kugou.com/api/v3/tag/list?pid=0&apiver=2&plat=0',
        {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'}, timeoutMs: 6500}
      ),
    ]);
    const list: ExternalPlatformTag[] = [{id: '__hot__', name: '猜你喜欢'}];
    const seen = new Set<string>(['猜你喜欢', '专区', '长音频']);
    if (recRes.status === 'fulfilled') {
      for (const item of recRes.value?.data?.info || []) {
        const name = decodeHtmlEntities(item.name || '');
        if (item.id && name && !seen.has(name)) {
          seen.add(name);
          list.push({id: String(item.id), name, group: '推荐'});
        }
      }
    }
    if (topRes.status === 'fulfilled') {
      for (const item of topRes.value?.data?.info || []) {
        const name = decodeHtmlEntities(item.name || '');
        if (name && !seen.has(name)) {
          seen.add(name);
          list.push({id: `kw:${name}`, name, group: '分类'});
        }
      }
    }
    return list.slice(0, 12);
  }

  // kuwo
  const data = await fetchJsonWithTimeout<{
    data?: Array<{
      name?: string;
      data?: Array<{id?: string | number; name?: string; digest?: string}>;
    }>;
  }>('http://wapi.kuwo.cn/api/pc/classify/playlist/getTagList', {
    headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kuwo.cn/'},
    timeoutMs: 6500,
  });
  const list: ExternalPlatformTag[] = [{id: '__hot__', name: '热门推荐'}];
  const seen = new Set<string>(['热门推荐']);
  const groups = (data?.data || []).filter((g) => g.name !== '专区');
  const maxItems = Math.max(0, ...groups.map((g) => g.data?.length || 0));
  for (let i = 0; i < maxItems && list.length < 14; i++) {
    for (const g of groups) {
      const item = g.data?.[i];
      if (!item?.id || !item.name || item.digest === '43') continue;
      const name = decodeHtmlEntities(item.name);
      if (!name || seen.has(name)) continue;
      seen.add(name);
      list.push({id: String(item.id), name, group: g.name});
      if (list.length >= 14) break;
    }
  }
  return list;
}

export async function getExternalPlatformTags(
  platform: ExternalPlaylistSearchPlatform = 'all'
): Promise<ExternalPlatformTag[]> {
  const cached = platformTagCache.get(platform);
  if (cached && cached.expiresAt > Date.now() && cached.tags.length > 1) {
    return cached.tags;
  }

  let tags: ExternalPlatformTag[];
  if (platform === 'all') {
    const perPlatform = await Promise.all([
      fetchSinglePlatformTags('netease').catch(() => []),
      fetchSinglePlatformTags('qq').catch(() => []),
      fetchSinglePlatformTags('kugou').catch(() => []),
      fetchSinglePlatformTags('kuwo').catch(() => []),
    ]);
    const merged: ExternalPlatformTag[] = [{id: '__hot__', name: '热门榜单'}];
    const seen = new Set<string>(['热门榜单', '官方榜单', '热门推荐', '猜你喜欢']);
    const maxLen = Math.max(0, ...perPlatform.map((arr) => arr.length));
    for (let i = 1; i < maxLen && merged.length < 14; i++) {
      for (const arr of perPlatform) {
        const t = arr[i];
        if (!t || seen.has(t.name)) continue;
        seen.add(t.name);
        merged.push({id: `kw:${t.name}`, name: t.name});
        if (merged.length >= 14) break;
      }
    }
    tags = merged;
  } else {
    try {
      tags = await fetchSinglePlatformTags(platform);
    } catch {
      tags = [{id: '__hot__', name: '热门榜单'}];
    }
  }

  platformTagCache.set(platform, {expiresAt: Date.now() + TAG_CACHE_TTL_MS, tags});
  return tags;
}

export async function getHotExternalPlaylists(
  platform: ExternalPlaylistSearchPlatform = 'all',
  rawTagId = '',
  rawTagName = ''
): Promise<ExternalPlaylistSearchItem[]> {
  const tagId = rawTagId.trim();
  const tagName = rawTagName.trim();
  const isHot = !tagId || tagId === '__hot__' || tagName === '热门榜单' || tagName === '官方榜单' || tagName === '热门推荐' || tagName === '猜你喜欢';
  const limitPerPlatform = platform === 'all' ? 6 : 16;
  const tasks: Array<Promise<ExternalPlaylistSearchItem[]>> = [];

  if (platform === 'all' || platform === 'netease') {
    tasks.push(
      (async (): Promise<ExternalPlaylistSearchItem[]> => {
        try {
          if (isHot) {
            const data = await fetchJsonWithTimeout<{
              list?: Array<{
                id?: number;
                name?: string;
                coverImgUrl?: string;
                description?: string;
                trackCount?: number;
                updateFrequency?: string;
              }>;
            }>('https://music.163.com/api/toplist', {
              headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'},
              timeoutMs: 7500,
            });
            return (data?.list || []).slice(0, limitPerPlatform).map((item) => ({
              id: String(item.id),
              platform: 'netease' as const,
              name: decodeHtmlEntities(item.name || ''),
              creator: item.updateFrequency || '网易云官方榜',
              coverUrl: item.coverImgUrl?.replace(/^http:/, 'https:'),
              trackCount: Number(item.trackCount || 0),
              description: decodeHtmlEntities(item.description || ''),
              url: `https://music.163.com/#/playlist?id=${item.id}`,
              tag: '官方榜单',
            }));
          }

          const neCat = tagName || tagId.replace(/^kw:/, '');
          const catData = await fetchJsonWithTimeout<{
            playlists?: Array<{
              id?: number;
              name?: string;
              coverImgUrl?: string;
              description?: string;
              trackCount?: number;
              creator?: {nickname?: string};
            }>;
          }>(
            `https://music.163.com/api/playlist/list?cat=${encodeURIComponent(
              neCat
            )}&order=hot&limit=${limitPerPlatform}&offset=0`,
            {
              headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'},
              timeoutMs: 7500,
            }
          );
          const rows = (catData?.playlists || []).slice(0, limitPerPlatform);
          if (rows.length === 0) {
            return (await searchExternalPlaylists(neCat, 'netease')).slice(0, limitPerPlatform);
          }
          return rows.map((item) => ({
            id: String(item.id),
            platform: 'netease' as const,
            name: decodeHtmlEntities(item.name || ''),
            creator: decodeHtmlEntities(item.creator?.nickname || '网易云精选'),
            coverUrl: item.coverImgUrl?.replace(/^http:/, 'https:'),
            trackCount: Number(item.trackCount || 0),
            description: decodeHtmlEntities(item.description || ''),
            url: `https://music.163.com/#/playlist?id=${item.id}`,
            tag: neCat,
          }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'qq') {
    tasks.push(
      (async (): Promise<ExternalPlaylistSearchItem[]> => {
        try {
          let qqCategoryId: string | null = isHot ? '10000000' : /^\d+$/.test(tagId) ? tagId : null;
          if (!qqCategoryId && tagName) {
            const qqTags = await fetchSinglePlatformTags('qq').catch(() => []);
            const matched = qqTags.find((t) => t.name === tagName && /^\d+$/.test(t.id));
            if (matched) qqCategoryId = matched.id;
          }
          if (!qqCategoryId && tagName) {
            return (await searchExternalPlaylists(tagName, 'qq')).slice(0, limitPerPlatform);
          }
          const url = `https://c.y.qq.com/splcloud/fcgi-bin/fcg_get_diss_by_tag.fcg?picmid=1&rnd=0.5&g_tk=5381&loginUin=0&hostUin=0&format=json&inCharset=utf8&outCharset=utf-8&notice=0&platform=yqq.json&needNewCode=0&categoryId=${
            qqCategoryId || '10000000'
          }&sortId=5&sin=0&ein=${limitPerPlatform - 1}`;
          const data = await fetchJsonWithTimeout<{
            data?: {
              list?: Array<{
                dissid?: string | number;
                dissname?: string;
                imgurl?: string;
                introduction?: string;
                listennum?: number;
                creator?: {name?: string};
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/'},
            timeoutMs: 7500,
          });
          return (data?.data?.list || [])
            .filter((item) => item.dissid && item.dissname)
            .slice(0, limitPerPlatform)
            .map((item) => ({
              id: String(item.dissid),
              platform: 'qq' as const,
              name: decodeHtmlEntities(item.dissname || ''),
              creator: decodeHtmlEntities(item.creator?.name || 'QQ音乐官方歌单'),
              coverUrl: item.imgurl?.replace(/^http:/, 'https:'),
              trackCount: 0,
              description: decodeHtmlEntities(item.introduction || ''),
              url: `https://y.qq.com/n/ryqq/playlist/${item.dissid}`,
              tag: tagName || '热门精选',
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'kugou') {
    tasks.push(
      (async (): Promise<ExternalPlaylistSearchItem[]> => {
        try {
          if (!isHot) {
            if (/^\d+$/.test(tagId)) {
              const byTag = await fetchJsonWithTimeout<{
                data?: {
                  info?: Array<{
                    specialid?: number | string;
                    specialname?: string;
                    imgurl?: string;
                    songcount?: number;
                    intro?: string;
                    nickname?: string;
                  }>;
                };
              }>(
                `http://mobilecdnbj.kugou.com/api/v3/tag/specialList?tagid=${encodeURIComponent(
                  tagId
                )}&plat=0&page=1&pagesize=${limitPerPlatform}`,
                {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'}, timeoutMs: 7500}
              );
              const tagList = (byTag?.data?.info || []).filter((i) => i.specialid && i.specialname);
              if (tagList.length > 0) {
                return tagList.slice(0, limitPerPlatform).map((item) => ({
                  id: String(item.specialid),
                  platform: 'kugou' as const,
                  name: decodeHtmlEntities(item.specialname || ''),
                  creator: decodeHtmlEntities(item.nickname || '酷狗精选'),
                  coverUrl: item.imgurl?.replace('{size}', '400').replace(/^http:/, 'https:'),
                  trackCount: Number(item.songcount || 0),
                  description: decodeHtmlEntities(item.intro || ''),
                  url: `https://www.kugou.com/yy/special/single/${item.specialid}.html`,
                  tag: tagName || '精选',
                }));
              }
            }
            const kw = tagName || tagId.replace(/^kw:/, '');
            if (kw) {
              return (await searchExternalPlaylists(kw, 'kugou')).slice(0, limitPerPlatform);
            }
          }

          const url =
            'http://mobilecdnbj.kugou.com/api/v5/special/recommend?recommend_expire=0&sign=52186982747e1404d426fa3f2a1e8ee4&plat=0&uid=0&version=9108&page=1&area_code=1&appid=1005&mid=286974383886022203545511837994020015101&_t=1545746286';
          const data = await fetchJsonWithTimeout<{
            data?: {
              list?: Array<{
                specialid?: number | string;
                specialname?: string;
                imgurl?: string;
                songcount?: number;
                intro?: string;
                nickname?: string;
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'},
            timeoutMs: 7500,
          });
          return (data?.data?.list || [])
            .filter((item) => item.specialid && item.specialname)
            .slice(0, limitPerPlatform)
            .map((item) => ({
              id: String(item.specialid),
              platform: 'kugou' as const,
              name: decodeHtmlEntities(item.specialname || ''),
              creator: decodeHtmlEntities(item.nickname || '酷狗精选'),
              coverUrl: item.imgurl?.replace('{size}', '400').replace(/^http:/, 'https:'),
              trackCount: Number(item.songcount || 0),
              description: decodeHtmlEntities(item.intro || ''),
              url: `https://www.kugou.com/yy/special/single/${item.specialid}.html`,
              tag: '热门推荐',
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  if (platform === 'all' || platform === 'kuwo') {
    tasks.push(
      (async (): Promise<ExternalPlaylistSearchItem[]> => {
        try {
          if (!isHot) {
            let kuwoTagId: string | null = /^\d+$/.test(tagId) ? tagId : null;
            if (!kuwoTagId && tagName) {
              const kwTags = await fetchSinglePlatformTags('kuwo').catch(() => []);
              const matched = kwTags.find((t) => t.name === tagName && /^\d+$/.test(t.id));
              if (matched) kuwoTagId = matched.id;
            }
            if (kuwoTagId) {
              const byTag = await fetchJsonWithTimeout<{
                data?: {
                  data?: Array<{
                    id?: string | number;
                    name?: string;
                    img?: string;
                    total?: string | number;
                    info?: string;
                    uname?: string;
                  }>;
                };
              }>(
                `http://wapi.kuwo.cn/api/pc/classify/playlist/getTagPlayList?id=${encodeURIComponent(
                  kuwoTagId
                )}&pn=1&rn=${limitPerPlatform}`,
                {headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kuwo.cn/'}, timeoutMs: 7500}
              );
              const tagList = (byTag?.data?.data || []).filter((i) => i.id && i.name);
              if (tagList.length > 0) {
                return tagList.slice(0, limitPerPlatform).map((item) => ({
                  id: String(item.id),
                  platform: 'kuwo' as const,
                  name: decodeHtmlEntities(item.name || ''),
                  creator: decodeHtmlEntities(item.uname || '酷我精选'),
                  coverUrl: item.img?.replace(/^http:/, 'https:'),
                  trackCount: Number(item.total || 0),
                  description: decodeHtmlEntities(item.info || ''),
                  url: `https://www.kuwo.cn/playlist_detail/${item.id}`,
                  tag: tagName || '精选',
                }));
              }
            }
            const kw = tagName || tagId.replace(/^kw:/, '');
            if (kw) {
              return (await searchExternalPlaylists(kw, 'kuwo')).slice(0, limitPerPlatform);
            }
          }

          const url = `http://wapi.kuwo.cn/api/pc/classify/playlist/getRcmPlayList?pn=1&rn=${limitPerPlatform}&order=hot`;
          const data = await fetchJsonWithTimeout<{
            data?: {
              data?: Array<{
                id?: string | number;
                name?: string;
                img?: string;
                total?: string | number;
                info?: string;
                uname?: string;
              }>;
            };
          }>(url, {
            headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kuwo.cn/'},
            timeoutMs: 7500,
          });
          return (data?.data?.data || [])
            .filter((item) => item.id && item.name)
            .slice(0, limitPerPlatform)
            .map((item) => ({
              id: String(item.id),
              platform: 'kuwo' as const,
              name: decodeHtmlEntities(item.name || ''),
              creator: decodeHtmlEntities(item.uname || '酷我精选'),
              coverUrl: item.img?.replace(/^http:/, 'https:'),
              trackCount: Number(item.total || 0),
              description: decodeHtmlEntities(item.info || ''),
              url: `https://www.kuwo.cn/playlist_detail/${item.id}`,
              tag: '热门推荐',
            }));
        } catch {
          return [];
        }
      })()
    );
  }

  const results = await Promise.all(tasks);
  if (platform !== 'all') {
    return results.flat();
  }
  const interleaved: ExternalPlaylistSearchItem[] = [];
  const maxLen = Math.max(0, ...results.map((r) => r.length));
  for (let i = 0; i < maxLen; i++) {
    for (const group of results) {
      if (group[i]) interleaved.push(group[i]);
    }
  }
  return interleaved;
}

async function resolveRedirectUrl(rawUrl: string): Promise<string> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7000);
    try {
      const res = await fetch(rawUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: {'User-Agent': 'Mozilla/5.0'},
        signal: controller.signal,
      });
      return res.url || rawUrl;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return rawUrl;
  }
}

async function fetchNeteasePlaylistDetail(playlistId: string, sourceUrl?: string): Promise<ExternalPlaylistDetail> {
  const detailUrl = `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}&n=200`;
  const detail = await fetchJsonWithTimeout<{
    code?: number;
    playlist?: {
      id?: number;
      name?: string;
      description?: string;
      coverImgUrl?: string;
      tags?: string[];
      trackIds?: Array<{id: number}>;
      tracks?: Array<{
        name?: string;
        dt?: number;
        ar?: Array<{name?: string}>;
        artists?: Array<{name?: string}>;
        al?: {name?: string};
        album?: {name?: string};
      }>;
    };
  }>(detailUrl, {
    headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://music.163.com/'},
    timeoutMs: 10000,
  });

  const pl = detail?.playlist;
  if (!pl || !pl.name) {
    throw new Error('未能获取到该网易云歌单，请确认歌单是否为公开状态');
  }

  let rawSongs = pl.tracks || [];
  const allIds = (pl.trackIds || []).map((t) => t.id).filter(Boolean);

  // /api/v6/playlist/detail often caps embedded `tracks` at 10 when unauthenticated; resolve all IDs via v3/song/detail
  if (allIds.length > rawSongs.length) {
    const resolved: typeof rawSongs = [];
    const targetIds = allIds.slice(0, 250);
    for (let i = 0; i < targetIds.length; i += 100) {
      const chunk = targetIds.slice(i, i + 100);
      const body = new URLSearchParams({
        c: JSON.stringify(chunk.map((id) => ({id}))),
      });
      try {
        const songRes = await fetchJsonWithTimeout<{songs?: typeof rawSongs}>(
          'https://music.163.com/api/v3/song/detail',
          {
            method: 'POST',
            headers: {
              'User-Agent': 'Mozilla/5.0',
              Referer: 'https://music.163.com/',
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            body: body.toString(),
            timeoutMs: 10000,
          }
        );
        if (Array.isArray(songRes?.songs)) {
          resolved.push(...songRes.songs);
        }
      } catch {
        // fallback to embedded tracks if chunk fails
      }
    }
    if (resolved.length > rawSongs.length) {
      rawSongs = resolved;
    }
  }

  const tracks: ExternalPlaylistTrackDraft[] = rawSongs
    .map((s) => {
      const title = decodeHtmlEntities(s.name || '');
      const artistList = s.ar || s.artists || [];
      const artist = decodeHtmlEntities(
        artistList
          .map((a) => a.name)
          .filter(Boolean)
          .join(' / ') || '未知歌手'
      );
      const album = decodeHtmlEntities(s.al?.name || s.album?.name || '');
      const duration = s.dt ? Math.round(s.dt / 1000) : undefined;
      return {
        title,
        artist,
        album,
        duration,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(pl.name);
  const tags = Array.isArray(pl.tags) ? pl.tags : [];
  return {
    platform: 'netease',
    sourcePlaylistId: String(pl.id || playlistId),
    sourceUrl: sourceUrl || `https://music.163.com/#/playlist?id=${playlistId}`,
    name,
    description: decodeHtmlEntities(pl.description || '来自网易云音乐导入歌单').slice(0, 240),
    coverUrl: pl.coverImgUrl?.replace(/^http:/, 'https:'),
    tags,
    suggestedCategory: suggestCategoryFromPlaylist(name, tags, tracks),
    tracks,
  };
}

async function fetchQqPlaylistDetail(disstid: string, sourceUrl?: string): Promise<ExternalPlaylistDetail> {
  const url = `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${encodeURIComponent(
    disstid
  )}&format=json`;
  const data = await fetchJsonWithTimeout<{
    code?: number;
    cdlist?: Array<{
      disstid?: string;
      dissname?: string;
      desc?: string;
      logo?: string;
      tags?: Array<{name?: string}>;
      songlist?: Array<{
        name?: string;
        songname?: string;
        interval?: number;
        singer?: Array<{name?: string}>;
        album?: {name?: string};
        albumname?: string;
      }>;
    }>;
  }>(url, {
    headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://y.qq.com/'},
    timeoutMs: 10000,
  });

  const cd = data?.cdlist?.[0];
  if (!cd || !cd.dissname) {
    throw new Error('未能获取到该 QQ 音乐歌单，请确认歌单 ID 或链接是否正确');
  }

  const tracks: ExternalPlaylistTrackDraft[] = (cd.songlist || [])
    .slice(0, 250)
    .map((s) => {
      const title = decodeHtmlEntities(s.name || s.songname || '');
      const artist = decodeHtmlEntities(
        (s.singer || [])
          .map((sg) => sg.name)
          .filter(Boolean)
          .join(' / ') || '未知歌手'
      );
      const album = decodeHtmlEntities(s.album?.name || s.albumname || '');
      return {
        title,
        artist,
        album,
        duration: typeof s.interval === 'number' && s.interval > 0 ? s.interval : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(cd.dissname);
  const tags = (cd.tags || []).map((t) => decodeHtmlEntities(t.name || '')).filter(Boolean);
  return {
    platform: 'qq',
    sourcePlaylistId: String(cd.disstid || disstid),
    sourceUrl: sourceUrl || `https://y.qq.com/n/ryqq/playlist/${disstid}`,
    name,
    description: decodeHtmlEntities(cd.desc || '来自 QQ 音乐导入歌单').slice(0, 240),
    coverUrl: cd.logo?.replace(/^http:/, 'https:'),
    tags,
    suggestedCategory: suggestCategoryFromPlaylist(name, tags, tracks),
    tracks,
  };
}

async function fetchKuwoPlaylistDetail(pid: string, sourceUrl?: string): Promise<ExternalPlaylistDetail> {
  const url = `http://nplserver.kuwo.cn/pl.svc?op=getlistinfo&pid=${encodeURIComponent(
    pid
  )}&pn=0&rn=200&encode=utf8&keyset=pl2012&identity=kuwo&pcmp4=1&vipver=MUSIC_9.0.5.0_W1&newver=1`;
  const data = await fetchJsonWithTimeout<{
    id?: string | number;
    title?: string;
    info?: string;
    pic?: string;
    tag?: string;
    musiclist?: Array<{
      name?: string;
      artist?: string;
      album?: string;
      duration?: string | number;
      FSONGNAME?: string;
      FARTIST?: string;
    }>;
  }>(url, {
    headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kuwo.cn/'},
    timeoutMs: 10000,
  });

  if (!data || !data.title) {
    throw new Error('未能获取到该酷我歌单');
  }

  const tracks: ExternalPlaylistTrackDraft[] = (data.musiclist || [])
    .map((m) => {
      const title = decodeHtmlEntities(m.name || m.FSONGNAME || '');
      const artist = decodeHtmlEntities((m.artist || m.FARTIST || '未知歌手').replace(/&/g, ' / '));
      const album = decodeHtmlEntities(m.album || '');
      const dur = Number(m.duration || 0);
      return {
        title,
        artist,
        album,
        duration: Number.isFinite(dur) && dur > 0 ? dur : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(data.title);
  const tags = decodeHtmlEntities(data.tag || '')
    .split(/[,，/\s]+/)
    .filter(Boolean);

  return {
    platform: 'kuwo',
    sourcePlaylistId: String(data.id || pid),
    sourceUrl: sourceUrl || `https://www.kuwo.cn/playlist_detail/${pid}`,
    name,
    description: decodeHtmlEntities(data.info || '来自酷我音乐导入歌单').slice(0, 240),
    coverUrl: data.pic?.replace(/^http:/, 'https:'),
    tags,
    suggestedCategory: suggestCategoryFromPlaylist(name, tags, tracks),
    tracks,
  };
}

async function fetchKugouPlaylistDetail(
  specialId: string,
  sourceUrl?: string
): Promise<ExternalPlaylistDetail> {
  const [infoRes, songRes] = await Promise.all([
    fetchJsonWithTimeout<{
      data?: {
        specialid?: number | string;
        specialname?: string;
        intro?: string;
        imgurl?: string;
        tags?: Array<{tagname?: string}>;
      };
    }>(`http://mobilecdnbj.kugou.com/api/v3/special/info?specialid=${encodeURIComponent(specialId)}`, {
      headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'},
      timeoutMs: 10000,
    }),
    fetchJsonWithTimeout<{
      data?: {
        info?: Array<{
          filename?: string;
          duration?: number;
          remark?: string;
        }>;
      };
    }>(
      `http://mobilecdnbj.kugou.com/api/v3/special/song?specialid=${encodeURIComponent(
        specialId
      )}&page=1&pagesize=200`,
      {
        headers: {'User-Agent': 'Mozilla/5.0', Referer: 'https://www.kugou.com/'},
        timeoutMs: 10000,
      }
    ),
  ]);

  const info = infoRes?.data;
  const list = songRes?.data?.info || [];
  if (!info?.specialname && list.length === 0) {
    throw new Error('未能获取到该酷狗歌单，请确认歌单 ID 或链接是否正确');
  }

  const tracks: ExternalPlaylistTrackDraft[] = list
    .map((item) => {
      const rawName = decodeHtmlEntities(item.filename || '');
      let artist = '未知歌手';
      let title = rawName;
      const dashIdx = rawName.indexOf(' - ');
      if (dashIdx > 0) {
        artist = rawName.slice(0, dashIdx).trim();
        title = rawName.slice(dashIdx + 3).trim();
      }
      return {
        title,
        artist: artist || '未知歌手',
        duration: typeof item.duration === 'number' && item.duration > 0 ? item.duration : undefined,
        keyword: buildTrackKeyword(title, artist === '未知歌手' ? '' : artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(info?.specialname || `酷狗歌单 ${specialId}`);
  const tags = (info?.tags || []).map((t) => decodeHtmlEntities(t.tagname || '')).filter(Boolean);
  return {
    platform: 'kugou',
    sourcePlaylistId: String(info?.specialid || specialId),
    sourceUrl: sourceUrl || `https://www.kugou.com/yy/special/single/${specialId}.html`,
    name,
    description: decodeHtmlEntities(info?.intro || '来自酷狗音乐导入歌单').slice(0, 240),
    coverUrl: info?.imgurl?.replace('{size}', '400').replace(/^http:/, 'https:'),
    tags,
    suggestedCategory: suggestCategoryFromPlaylist(name, tags, tracks),
    tracks,
  };
}

async function fetchDeezerPlaylistDetail(
  playlistId: string,
  sourceUrl?: string
): Promise<ExternalPlaylistDetail> {
  const data = await fetchJsonWithTimeout<{
    id?: number | string;
    title?: string;
    description?: string;
    picture_big?: string;
    picture_medium?: string;
    link?: string;
    error?: {message?: string};
    tracks?: {
      data?: Array<{
        title?: string;
        duration?: number;
        artist?: {name?: string};
        album?: {title?: string};
      }>;
    };
  }>(`https://api.deezer.com/playlist/${encodeURIComponent(playlistId)}`, {
    timeoutMs: 10000,
  });

  if (data?.error || !data?.title) {
    throw new Error(data?.error?.message || '未能获取到该 Deezer 歌单');
  }

  const tracks: ExternalPlaylistTrackDraft[] = (data.tracks?.data || [])
    .slice(0, 250)
    .map((t) => {
      const title = decodeHtmlEntities(t.title || '');
      const artist = decodeHtmlEntities(t.artist?.name || '未知歌手');
      const album = decodeHtmlEntities(t.album?.title || '');
      return {
        title,
        artist,
        album,
        duration: typeof t.duration === 'number' && t.duration > 0 ? t.duration : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(data.title);
  return {
    platform: 'deezer',
    sourcePlaylistId: String(data.id || playlistId),
    sourceUrl: sourceUrl || data.link || `https://www.deezer.com/playlist/${playlistId}`,
    name,
    description: decodeHtmlEntities(data.description || '来自 Deezer 导入歌单').slice(0, 240),
    coverUrl: (data.picture_big || data.picture_medium)?.replace(/^http:/, 'https:'),
    tags: [],
    suggestedCategory: suggestCategoryFromPlaylist(name, [], tracks),
    tracks,
  };
}

async function fetchAudiusPlaylistDetail(
  idOrUrl: string,
  sourceUrl?: string
): Promise<ExternalPlaylistDetail> {
  let playlistId = idOrUrl.trim();
  let meta:
    | {
        id?: string;
        playlist_name?: string;
        description?: string;
        permalink?: string;
        artwork?: {'480x480'?: string; '150x150'?: string};
      }
    | undefined;

  if (/^https?:\/\//i.test(playlistId)) {
    const resolved = await fetchJsonWithTimeout<{
      data?:
        | {
            id?: string;
            playlist_name?: string;
            description?: string;
            permalink?: string;
            artwork?: {'480x480'?: string; '150x150'?: string};
          }
        | Array<{
            id?: string;
            playlist_name?: string;
            description?: string;
            permalink?: string;
            artwork?: {'480x480'?: string; '150x150'?: string};
          }>;
    }>(`https://discoveryprovider.audius.co/v1/resolve?url=${encodeURIComponent(playlistId)}`, {
      timeoutMs: 10000,
    });
    const resolvedItem = Array.isArray(resolved?.data) ? resolved.data[0] : resolved?.data;
    if (!resolvedItem?.id) {
      throw new Error('未能从该 Audius 链接解析到歌单');
    }
    meta = resolvedItem;
    playlistId = resolvedItem.id;
  } else {
    const infoRes = await fetchJsonWithTimeout<{
      data?: Array<{
        id?: string;
        playlist_name?: string;
        description?: string;
        permalink?: string;
        artwork?: {'480x480'?: string; '150x150'?: string};
      }>;
    }>(`https://discoveryprovider.audius.co/v1/playlists/${encodeURIComponent(playlistId)}`, {
      timeoutMs: 10000,
    });
    meta = infoRes?.data?.[0];
  }

  const tracksRes = await fetchJsonWithTimeout<{
    data?: Array<{
      title?: string;
      duration?: number;
      genre?: string;
      user?: {name?: string};
    }>;
  }>(`https://discoveryprovider.audius.co/v1/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    timeoutMs: 10000,
  });

  const rawTracks = tracksRes?.data || [];
  if (!meta?.playlist_name && rawTracks.length === 0) {
    throw new Error('未能获取到该 Audius 歌单曲目');
  }

  const tracks: ExternalPlaylistTrackDraft[] = rawTracks
    .slice(0, 200)
    .map((t) => {
      const title = decodeHtmlEntities(t.title || '');
      const artist = decodeHtmlEntities(t.user?.name || 'Audius 创作者');
      return {
        title,
        artist,
        duration: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration) : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(meta?.playlist_name || `Audius 歌单 ${playlistId}`);
  const tags = rawTracks
    .map((t) => t.genre || '')
    .filter(Boolean)
    .slice(0, 5);
  return {
    platform: 'audius',
    sourcePlaylistId: String(meta?.id || playlistId),
    sourceUrl:
      sourceUrl ||
      (meta?.permalink ? `https://audius.co${meta.permalink}` : `https://audius.co/playlist/${playlistId}`),
    name,
    description: decodeHtmlEntities(meta?.description || '来自 Audius 独立音乐歌单').slice(0, 240),
    coverUrl: meta?.artwork?.['480x480'] || meta?.artwork?.['150x150'],
    tags,
    suggestedCategory: suggestCategoryFromPlaylist(name, tags, tracks),
    tracks,
  };
}

async function fetchSpotifyPlaylistDetail(
  playlistId: string,
  sourceUrl?: string
): Promise<ExternalPlaylistDetail> {
  const html = await fetchTextWithTimeout(
    `https://open.spotify.com/embed/playlist/${encodeURIComponent(playlistId)}`,
    {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      },
      timeoutMs: 12000,
    }
  );

  const nextMatch = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!nextMatch) {
    throw new Error('未能解析该 Spotify 歌单，请确认链接是否为公开歌单');
  }

  const nextData = JSON.parse(nextMatch[1]) as {
    props?: {
      pageProps?: {
        state?: {
          data?: {
            entity?: {
              name?: string;
              title?: string;
              subtitle?: string;
              coverArt?: {sources?: Array<{url?: string}>};
              visualIdentity?: {image?: Array<{url?: string}>};
              trackList?: Array<{
                title?: string;
                subtitle?: string;
                duration?: number;
              }>;
            };
          };
        };
      };
    };
  };

  const entity = nextData?.props?.pageProps?.state?.data?.entity;
  const list = entity?.trackList || [];
  if (!entity || list.length === 0) {
    throw new Error('未能从该 Spotify 歌单提取到曲目');
  }

  const tracks: ExternalPlaylistTrackDraft[] = list
    .map((t) => {
      const title = decodeHtmlEntities(t.title || '');
      const artist = decodeHtmlEntities((t.subtitle || '未知歌手').replace(/,\s*/g, ' / '));
      return {
        title,
        artist,
        duration: typeof t.duration === 'number' && t.duration > 0 ? Math.round(t.duration / 1000) : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(entity.name || entity.title || `Spotify 歌单 ${playlistId}`);
  const images = entity.visualIdentity?.image || [];
  const coverUrl =
    images[images.length - 1]?.url || entity.coverArt?.sources?.[0]?.url || undefined;

  return {
    platform: 'spotify',
    sourcePlaylistId: playlistId,
    sourceUrl: sourceUrl || `https://open.spotify.com/playlist/${playlistId}`,
    name,
    description: decodeHtmlEntities(entity.subtitle || '来自 Spotify 公开歌单').slice(0, 240),
    coverUrl,
    tags: [],
    suggestedCategory: suggestCategoryFromPlaylist(name, [], tracks),
    tracks,
  };
}

async function fetchAppleMusicPlaylistDetail(url: string): Promise<ExternalPlaylistDetail> {
  const html = await fetchTextWithTimeout(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    },
    timeoutMs: 12000,
  });

  const ldMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/);
  const ld = ldMatch
    ? (JSON.parse(ldMatch[1]) as {
        name?: string;
        description?: string;
        track?: Array<{name?: string}>;
      })
    : undefined;

  const serMatch = html.match(/<script type="application\/json" id="serialized-server-data">([\s\S]*?)<\/script>/);
  const tracks: ExternalPlaylistTrackDraft[] = [];
  const seen = new Set<string>();

  if (serMatch) {
    try {
      const serObj = JSON.parse(serMatch[1]) as unknown;
      const walk = (node: unknown) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) {
          for (const item of node) walk(item);
          return;
        }
        const rec = node as Record<string, unknown>;
        if (typeof rec.title === 'string' && typeof rec.artistName === 'string') {
          const title = decodeHtmlEntities(rec.title);
          const artist = decodeHtmlEntities(rec.artistName);
          const dedupeKey = `${title}::${artist}`.toLowerCase();
          if (title && !seen.has(dedupeKey)) {
            seen.add(dedupeKey);
            const durMs = typeof rec.duration === 'number' ? rec.duration : 0;
            tracks.push({
              title,
              artist: artist || '未知歌手',
              duration: durMs > 0 ? Math.round(durMs / 1000) : undefined,
              keyword: buildTrackKeyword(title, artist),
            });
          }
        }
        for (const val of Object.values(rec)) {
          walk(val);
        }
      };
      walk(serObj);
    } catch {
      // fall back to LD track names below
    }
  }

  if (tracks.length === 0 && Array.isArray(ld?.track)) {
    for (const item of ld.track) {
      const title = decodeHtmlEntities(item.name || '');
      if (!title) continue;
      tracks.push({
        title,
        artist: '未知歌手',
        keyword: title,
      });
    }
  }

  if (tracks.length === 0) {
    throw new Error('未能从该 Apple Music 链接提取到曲目，请确认链接为公开歌单');
  }

  const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/)?.[1];
  const ogImg = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  const idMatch = url.match(/(pl\.[a-zA-Z0-9-]+)/);
  const name = decodeHtmlEntities(ld?.name || ogTitle || 'Apple Music 歌单').replace(/\s*-\s*Apple Music.*$/i, '');

  return {
    platform: 'apple',
    sourcePlaylistId: idMatch?.[1] || `am_${Date.now()}`,
    sourceUrl: url,
    name,
    description: decodeHtmlEntities(ld?.description || '来自 Apple Music 精选歌单').slice(0, 240),
    coverUrl: ogImg,
    tags: [],
    suggestedCategory: suggestCategoryFromPlaylist(name, [], tracks.slice(0, 200)),
    tracks: tracks.slice(0, 200),
  };
}

function findYtDlpBinary(): string | null {
  const candidates = ['/opt/music-dl/venv/bin/yt-dlp', '/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp'];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return null;
}

async function fetchYtDlpPlaylistDetail(
  url: string,
  platform: 'youtube' | 'bilibili'
): Promise<ExternalPlaylistDetail> {
  const bin = findYtDlpBinary();
  if (!bin) {
    throw new Error('当前环境未安装 yt-dlp，暂无法直接解析 YouTube / B站合集链接');
  }
  const args = ['--flat-playlist', '-J', '--no-warnings'];
  const cookieFile = getActiveCookieFile(platform);
  if (cookieFile) {
    args.push('--cookies', cookieFile);
  }
  args.push(url);
  const {stdout} = await execFileAsync(bin, args, {
    timeout: 25000,
    maxBuffer: 4 * 1024 * 1024,
  });
  const parsed = JSON.parse(stdout) as {
    id?: string;
    title?: string;
    description?: string;
    thumbnails?: Array<{url?: string}>;
    entries?: Array<{title?: string; uploader?: string; channel?: string; artist?: string; duration?: number}>;
  };
  const entries = parsed.entries || [];
  if (entries.length === 0) {
    throw new Error('未在该视频合集/播单中识别到曲目');
  }
  const tracks: ExternalPlaylistTrackDraft[] = entries
    .slice(0, 200)
    .map((e) => {
      const title = decodeHtmlEntities(e.title || '');
      const artist = decodeHtmlEntities(e.artist || e.uploader || e.channel || '未知歌手');
      return {
        title,
        artist,
        duration: typeof e.duration === 'number' ? Math.round(e.duration) : undefined,
        keyword: buildTrackKeyword(title, artist),
      };
    })
    .filter((t) => t.title);

  const name = decodeHtmlEntities(parsed.title || `${platform === 'youtube' ? 'YouTube' : 'B站'} 合集歌单`);
  const coverUrl = parsed.thumbnails?.[parsed.thumbnails.length - 1]?.url;
  return {
    platform,
    sourcePlaylistId: String(parsed.id || Date.now()),
    sourceUrl: url,
    name,
    description: decodeHtmlEntities(parsed.description || '').slice(0, 240),
    coverUrl,
    tags: [],
    suggestedCategory: suggestCategoryFromPlaylist(name, [], tracks),
    tracks,
  };
}

function parsePlainTextPlaylist(rawText: string): ExternalPlaylistDetail {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));

  if (lines.length === 0) {
    throw new Error('请输入平台歌单链接，或粘贴每行一首歌曲的清单文本');
  }

  const tracks: ExternalPlaylistTrackDraft[] = [];
  for (const rawLine of lines.slice(0, 300)) {
    const cleaned = rawLine.replace(/^\s*\d+[.、)\]]\s*/, '').trim();
    if (!cleaned) continue;
    let title = cleaned;
    let artist = '';
    const sepMatch = cleaned.match(/^(.+?)\s+[-—–|｜/]\s+(.+)$/);
    if (sepMatch) {
      title = sepMatch[1].trim();
      artist = sepMatch[2].trim();
    } else if (cleaned.includes(' - ')) {
      const idx = cleaned.indexOf(' - ');
      title = cleaned.slice(0, idx).trim();
      artist = cleaned.slice(idx + 3).trim();
    }
    tracks.push({
      title,
      artist: artist || '未知歌手',
      keyword: artist ? `${title} ${artist}` : cleaned,
    });
  }

  if (tracks.length === 0) {
    throw new Error('未能从文本中识别出有效曲目');
  }

  const firstName = `自定义导入歌单（${tracks.length} 首）`;
  return {
    platform: 'text',
    sourcePlaylistId: `text_${Date.now()}`,
    name: firstName,
    description: '由文本清单批量导入的歌单',
    tags: [],
    suggestedCategory: suggestCategoryFromPlaylist(firstName, [], tracks),
    tracks,
  };
}

export async function parseExternalPlaylistInput(
  rawInput: string,
  platformHint?: ExternalPlaylistPlatform
): Promise<ExternalPlaylistDetail> {
  const input = rawInput.trim();
  if (!input) {
    throw new Error('请输入外部歌单链接、歌单 ID 或歌曲清单');
  }

  // Extract first http(s) URL from pasted share text
  const urlMatch = input.match(/https?:\/\/[^\s"'<>]+/i);
  let targetUrl = urlMatch ? urlMatch[0] : '';

  if (
    targetUrl &&
    /(?:163cn\.tv|c6\.y\.qq\.com|b23\.tv|t\.cn|dwz\.cn|t\d*\.kugou\.com|spotify\.link|dzr\.page\.link)/i.test(
      targetUrl
    )
  ) {
    targetUrl = await resolveRedirectUrl(targetUrl);
  }

  // 1. Netease URL or explicit hint
  if (
    /music\.163\.com|163\.com\/.*playlist/i.test(targetUrl) ||
    (platformHint === 'netease' && /^\d{5,}$/.test(input))
  ) {
    const idMatch =
      targetUrl.match(/[?&]id=(\d+)/) ||
      targetUrl.match(/\/playlist\/(\d+)/) ||
      input.match(/(\d{5,})/);
    if (!idMatch) throw new Error('未能从链接中识别网易云歌单 ID');
    return fetchNeteasePlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 2. QQ Music URL or explicit hint
  if (/y\.qq\.com/i.test(targetUrl) || (platformHint === 'qq' && /^\d{5,}$/.test(input))) {
    const idMatch =
      targetUrl.match(/\/playlist\/(\d+)/) ||
      targetUrl.match(/[?&](?:id|disstid)=(\d+)/) ||
      input.match(/(\d{5,})/);
    if (!idMatch) throw new Error('未能从链接中识别 QQ 音乐歌单 ID');
    return fetchQqPlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 3. Kugou URL or explicit hint
  if (/kugou\.com/i.test(targetUrl) || (platformHint === 'kugou' && /^\d{4,}$/.test(input))) {
    const idMatch =
      targetUrl.match(/special\/single\/(\d+)/i) ||
      targetUrl.match(/[?&]specialid=(\d+)/i) ||
      targetUrl.match(/\/(\d{5,})\.html/i) ||
      input.match(/(\d{4,})/);
    if (!idMatch) throw new Error('未能从链接中识别酷狗歌单 ID');
    return fetchKugouPlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 4. Kuwo URL or explicit hint
  if (/kuwo\.cn/i.test(targetUrl) || (platformHint === 'kuwo' && /^\d{5,}$/.test(input))) {
    const idMatch =
      targetUrl.match(/playlist_detail\/(\d+)/) ||
      targetUrl.match(/[?&]pid=(\d+)/) ||
      input.match(/(\d{5,})/);
    if (!idMatch) throw new Error('未能从链接中识别酷我歌单 ID');
    return fetchKuwoPlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 5. Spotify URL / URI / ID
  const spotifyUriMatch = input.match(/^spotify:playlist:([a-zA-Z0-9]+)$/i);
  if (/open\.spotify\.com\/playlist\//i.test(targetUrl) || spotifyUriMatch || platformHint === 'spotify') {
    const idMatch =
      targetUrl.match(/open\.spotify\.com\/(?:embed\/)?playlist\/([a-zA-Z0-9]+)/i) ||
      spotifyUriMatch ||
      input.match(/^([a-zA-Z0-9]{15,30})$/);
    if (!idMatch) throw new Error('未能从链接中识别 Spotify 歌单 ID');
    return fetchSpotifyPlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 6. Apple Music URL
  if (/music\.apple\.com\/.*\/playlist\//i.test(targetUrl)) {
    return fetchAppleMusicPlaylistDetail(targetUrl);
  }

  // 7. Deezer URL or explicit hint
  if (/deezer\.com\/(?:[a-z]{2}\/)?playlist\//i.test(targetUrl) || (platformHint === 'deezer' && /^\d{5,}$/.test(input))) {
    const idMatch = targetUrl.match(/playlist\/(\d+)/i) || input.match(/(\d{5,})/);
    if (!idMatch) throw new Error('未能从链接中识别 Deezer 歌单 ID');
    return fetchDeezerPlaylistDetail(idMatch[1], targetUrl || undefined);
  }

  // 8. Audius URL or explicit hint
  if (/audius\.co\//i.test(targetUrl) || platformHint === 'audius') {
    const directIdMatch = targetUrl.match(/audius\.co\/playlist\/([a-zA-Z0-9]{4,12})(?:[/?#]|$)/i);
    if (directIdMatch) {
      return fetchAudiusPlaylistDetail(directIdMatch[1], targetUrl);
    }
    const bareIdMatch = input.match(/^([a-zA-Z0-9]{4,12})$/);
    return fetchAudiusPlaylistDetail(targetUrl || bareIdMatch?.[1] || input, targetUrl || undefined);
  }

  // 9. YouTube / Bilibili URL
  if (/youtube\.com|youtu\.be|music\.youtube\.com/i.test(targetUrl)) {
    return fetchYtDlpPlaylistDetail(targetUrl, 'youtube');
  }
  if (/bilibili\.com/i.test(targetUrl)) {
    return fetchYtDlpPlaylistDetail(targetUrl, 'bilibili');
  }

  // 10. Bare numeric ID without platform hint: try Netease -> QQ -> Kuwo -> Kugou -> Deezer
  if (/^\d{6,14}$/.test(input)) {
    for (const fn of [
      () => fetchNeteasePlaylistDetail(input),
      () => fetchQqPlaylistDetail(input),
      () => fetchKuwoPlaylistDetail(input),
      () => fetchKugouPlaylistDetail(input),
      () => fetchDeezerPlaylistDetail(input),
    ]) {
      try {
        return await fn();
      } catch {
        // try next
      }
    }
    throw new Error('未能按该纯数字 ID 匹配到公开歌单，建议粘贴完整歌单链接或指定平台');
  }

  // 11. Plain-text multi-line playlist fallback
  if (targetUrl && !input.includes('\n')) {
    throw new Error(
      '暂不支持该域名链接；目前支持网易云、QQ音乐、酷狗、酷我、Spotify、Apple Music、Deezer、Audius、YouTube/B站，或直接粘贴歌曲列表文本'
    );
  }
  return parsePlainTextPlaylist(input);
}

export function createImportedPlaylist(params: {
  name: string;
  description?: string;
  category?: string;
  coverUrl?: string;
  sourcePlatform?: ExternalPlaylistPlatform;
  sourcePlaylistId?: string;
  sourceUrl?: string;
  tracks: ExternalPlaylistTrackDraft[];
}): {playlist: Playlist; playlists: Playlist[]; categories: string[]; matchedCount: number} {
  const name = (params.name || '').trim();
  if (!name) {
    throw new Error('歌单名称不能为空');
  }

  const category = (params.category || '').trim() || '流行榜单';
  if (category && category !== '未分类') {
    addPlaylistCategory(category);
  }

  const db = loadDb();
  if (!db.trackCategories) db.trackCategories = {};
  const serverTracks = getServerLibraryTracks();
  const now = Date.now();

  const deduped = new Map<string, ExternalPlaylistTrackDraft>();
  for (const t of params.tracks || []) {
    const kw = (t.keyword || `${t.title} ${t.artist}`).trim();
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (!deduped.has(key)) {
      deduped.set(key, {
        title: (t.title || kw).trim(),
        artist: (t.artist || '未知歌手').trim(),
        album: t.album?.trim(),
        duration: t.duration,
        keyword: kw,
        sourceUrl: typeof t.sourceUrl === 'string' && t.sourceUrl.trim() ? t.sourceUrl.trim() : undefined,
      });
    }
  }

  const entries: PlaylistImportEntry[] = Array.from(deduped.values()).map((item, idx) => ({
    id: `ent_${now}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
    keyword: item.keyword,
    title: item.title,
    artist: item.artist,
    album: item.album,
    duration: item.duration,
    sourceUrl: item.sourceUrl,
    status: 'pending',
  }));

  const playlist: Playlist = {
    id: `pl_${now}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    description: (params.description || '').trim() || '从外部平台导入的歌单',
    category,
    coverUrl: params.coverUrl,
    sourcePlatform: params.sourcePlatform || 'manual',
    sourcePlaylistId: params.sourcePlaylistId,
    sourceUrl: params.sourceUrl,
    pendingEntries: entries,
    trackIds: [],
    tracksSnapshot: [],
    createdAt: now,
    updatedAt: now,
  };

  reconcilePlaylistEntriesWithLibrary(playlist, serverTracks, db.trackCategories);

  db.playlists.push(playlist);
  saveDb(db);

  const matchedCount = entries.filter((e) => e.status === 'downloaded').length;
  return {
    playlist,
    playlists: db.playlists,
    categories: Array.from(
      new Set([
        ...(db.playlistCategories || []),
        ...db.playlists.map((p) => p.category || '').filter(Boolean),
      ])
    ),
    matchedCount,
  };
}

function linkTrackIntoDbPlaylist(
  playlistId: string,
  entryId: string,
  matchedTrack: Track
): Playlist | null {
  const db = loadDb();
  if (!db.trackCategories) db.trackCategories = {};
  const target = db.playlists.find((p) => p.id === playlistId);
  if (!target) return null;

  if (target.pendingEntries) {
    const entry = target.pendingEntries.find((e) => e.id === entryId);
    if (entry) {
      entry.status = 'downloaded';
      entry.matchedTrackId = matchedTrack.id;
      delete entry.error;
    }
  }
  if (!target.trackIds.includes(matchedTrack.id)) {
    target.trackIds.push(matchedTrack.id);
  }
  const snap = target.tracksSnapshot || [];
  if (!snap.some((t) => t.id === matchedTrack.id)) {
    target.tracksSnapshot = [...snap, matchedTrack];
  }
  if (target.category && target.category !== '未分类') {
    db.trackCategories[matchedTrack.id] = target.category;
  }
  target.updatedAt = Date.now();
  saveDb(db);
  return target;
}

function markEntryFailedInDb(playlistId: string, entryId: string, errorMessage: string): void {
  const db = loadDb();
  const target = db.playlists.find((p) => p.id === playlistId);
  if (!target || !target.pendingEntries) return;
  const entry = target.pendingEntries.find((e) => e.id === entryId);
  if (entry) {
    entry.status = 'failed';
    entry.error = errorMessage;
    target.updatedAt = Date.now();
    saveDb(db);
  }
}

export function addEntryToPlaylist(
  playlistId: string,
  params: {keyword: string; title?: string; artist?: string; sourceUrl?: string}
): {playlist: Playlist; playlists: Playlist[]; matchedTrack?: Track; alreadyInPlaylist?: boolean} {
  const rawKeyword = (params.keyword || '').replace(/[\r\n]+/g, ' ').trim().replace(/\s+/g, ' ');
  if (!rawKeyword) {
    throw new Error('请输入要添加的歌曲关键词或「歌名 歌手」');
  }

  let parsedTitle = (params.title || '').trim();
  let parsedArtist = (params.artist || '').trim();
  if (!parsedTitle) {
    const sep = rawKeyword.match(/^(.+?)\s+[-—–]\s+(.+)$/);
    if (sep) {
      parsedTitle = sep[1].trim();
      if (!parsedArtist) parsedArtist = sep[2].trim();
    } else {
      parsedTitle = rawKeyword;
    }
  }
  if (!parsedArtist) parsedArtist = '未知歌手';

  const db = loadDb();
  if (!db.trackCategories) db.trackCategories = {};
  const target = db.playlists.find((p) => p.id === playlistId);
  if (!target) {
    throw new Error('歌单不存在');
  }

  if (!target.pendingEntries) {
    target.pendingEntries = [];
  }

  const normalizedKw = rawKeyword.toLowerCase();
  const duplicateEntry = target.pendingEntries.find(
    (e) => e.keyword.trim().toLowerCase() === normalizedKw
  );
  if (duplicateEntry && duplicateEntry.status === 'downloaded') {
    return {playlist: target, playlists: db.playlists, alreadyInPlaylist: true};
  }

  const now = Date.now();
  const serverTracks = getServerLibraryTracks();
  const entry: PlaylistImportEntry = duplicateEntry || {
    id: `ent_${now}_${Math.random().toString(36).slice(2, 7)}`,
    keyword: rawKeyword,
    title: parsedTitle,
    artist: parsedArtist,
    sourceUrl: params.sourceUrl?.trim() || undefined,
    status: 'pending',
  };

  if (!duplicateEntry) {
    target.pendingEntries.unshift(entry);
  } else if (duplicateEntry.status === 'failed') {
    duplicateEntry.status = 'pending';
    delete duplicateEntry.error;
  }

  const matched = matchLibraryTrackForEntry(entry, serverTracks);
  if (matched) {
    entry.status = 'downloaded';
    entry.matchedTrackId = matched.id;
    delete entry.error;
    if (!target.trackIds.includes(matched.id)) {
      target.trackIds.push(matched.id);
    }
    const snap = target.tracksSnapshot || [];
    if (!snap.some((t) => t.id === matched.id)) {
      target.tracksSnapshot = [...snap, matched];
    }
    if (target.category && target.category !== '未分类' && !db.trackCategories[matched.id]) {
      db.trackCategories[matched.id] = target.category;
    }
  }

  target.updatedAt = now;
  saveDb(db);
  return {
    playlist: target,
    playlists: db.playlists,
    matchedTrack: matched || undefined,
  };
}

export function deletePlaylistEntry(
  playlistId: string,
  entryId: string
): {playlist: Playlist; playlists: Playlist[]} {
  const db = loadDb();
  const target = db.playlists.find((p) => p.id === playlistId);
  if (!target) {
    throw new Error('歌单不存在');
  }
  const entries = target.pendingEntries || [];
  const existing = entries.find((e) => e.id === entryId);
  if (!existing) {
    throw new Error('未找到该待抓取条目');
  }
  target.pendingEntries = entries.filter((e) => e.id !== entryId);
  if (existing.matchedTrackId) {
    target.trackIds = target.trackIds.filter((id) => id !== existing.matchedTrackId);
    target.tracksSnapshot = (target.tracksSnapshot || []).filter(
      (t) => t.id !== existing.matchedTrackId
    );
  }
  target.updatedAt = Date.now();
  saveDb(db);
  return {playlist: target, playlists: db.playlists};
}

async function fetchPlaylistEntryWithFallback(entry: PlaylistImportEntry) {
  if (entry.sourceUrl && /youtube\.com|youtu\.be/i.test(entry.sourceUrl) && getActiveCookieFile('youtube')) {
    try {
      const directRes = await fetchSingleWishlistTrack(entry.keyword, false, {
        source: 'youtube',
        url: entry.sourceUrl,
        title: entry.title,
        artist: entry.artist,
      });
      if (directRes.ok) return directRes;
    } catch {
      // Fallback to multi-source keyword search below
    }
  }
  return fetchSingleWishlistTrack(entry.keyword, false);
}

export async function fetchSinglePlaylistEntry(
  playlistId: string,
  entryId: string
): Promise<{
  ok: boolean;
  message: string;
  playlist: Playlist | null;
  playlists: Playlist[];
  tracks: Track[];
}> {
  if (fetchStatus.running) {
    throw new Error('当前已有歌单批量抓取任务正在运行，请稍候完成后再试');
  }
  const db = loadDb();
  const target = db.playlists.find((p) => p.id === playlistId);
  if (!target) {
    throw new Error('歌单不存在');
  }
  const entry = (target.pendingEntries || []).find((e) => e.id === entryId);
  if (!entry) {
    throw new Error('曲目条目不存在');
  }

  // First check if already in server library
  const existingTracks = getServerLibraryTracks();
  const existingMatch = matchLibraryTrackForEntry(entry, existingTracks);
  if (existingMatch) {
    const updated = linkTrackIntoDbPlaylist(playlistId, entryId, existingMatch);
    const nextDb = loadDb();
    return {
      ok: true,
      message: `曲库中已存在「${existingMatch.title}」，已直接关联到歌单`,
      playlist: updated,
      playlists: nextDb.playlists,
      tracks: getServerLibraryTracks(),
    };
  }

  const res = await fetchPlaylistEntryWithFallback(entry);
  if (!res.ok) {
    markEntryFailedInDb(playlistId, entryId, res.message);
    const nextDb = loadDb();
    return {
      ok: false,
      message: res.message,
      playlist: nextDb.playlists.find((p) => p.id === playlistId) || null,
      playlists: nextDb.playlists,
      tracks: getServerLibraryTracks(),
    };
  }

  const refreshedTracks = res.matchedTrack ? res.tracks : await scanServerLibrary();
  const matched = res.matchedTrack || matchLibraryTrackForEntry(entry, refreshedTracks);
  if (matched) {
    await withDbWriteLock(() => linkTrackIntoDbPlaylist(playlistId, entryId, matched));
  } else {
    await withDbWriteLock(() => {
      const nextDb = loadDb();
      const pl = nextDb.playlists.find((p) => p.id === playlistId);
      if (pl) {
        reconcilePlaylistEntriesWithLibrary(pl, refreshedTracks, nextDb.trackCategories);
        saveDb(nextDb);
      }
    });
  }

  const finalDb = loadDb();
  return {
    ok: true,
    message: res.message,
    playlist: finalDb.playlists.find((p) => p.id === playlistId) || null,
    playlists: finalDb.playlists,
    tracks: getServerLibraryTracks(),
  };
}

export function startPlaylistFetchJob(options: {
  playlistId?: string;
  category?: string;
  includeFailed?: boolean;
}): {started: boolean; status: PlaylistFetchStatus} {
  if (fetchStatus.running) {
    return {started: false, status: getExternalPlaylistFetchStatus()};
  }

  const db = loadDb();
  let targets: Playlist[] = [];
  let scope: PlaylistFetchStatus['scope'] = null;
  let targetPlaylistName: string | null = null;
  let targetCategory: string | null = null;

  if (options.playlistId) {
    const pl = db.playlists.find((p) => p.id === options.playlistId);
    if (!pl) throw new Error('目标歌单不存在');
    targets = [pl];
    scope = 'playlist';
    targetPlaylistName = pl.name;
    targetCategory = pl.category || null;
  } else if (options.category) {
    targetCategory = options.category.trim();
    targets = db.playlists.filter((p) => (p.category || '未分类') === targetCategory);
    scope = 'category';
  } else {
    throw new Error('请指定要抓取的歌单或分类');
  }

  const queue: Array<{playlistId: string; playlistName: string; entry: PlaylistImportEntry}> = [];
  for (const pl of targets) {
    for (const entry of pl.pendingEntries || []) {
      if (entry.status === 'pending' || (options.includeFailed && entry.status === 'failed')) {
        queue.push({playlistId: pl.id, playlistName: pl.name, entry});
      }
    }
  }

  if (queue.length === 0) {
    fetchStatus.running = false;
    fetchStatus.stopRequested = false;
    fetchStatus.scope = scope;
    fetchStatus.targetPlaylistId = options.playlistId || null;
    fetchStatus.targetPlaylistName = targetPlaylistName;
    fetchStatus.targetCategory = targetCategory;
    fetchStatus.currentTrackKeyword = null;
    fetchStatus.completedCount = 0;
    fetchStatus.totalCount = 0;
    fetchStatus.successCount = 0;
    fetchStatus.skippedCount = 0;
    fetchStatus.failedCount = 0;
    fetchStatus.startedAt = Date.now();
    fetchStatus.finishedAt = Date.now();
    fetchStatus.logs = ['[歌单抓取] 所选歌单中的曲目已全部在云端曲库中，无需重复抓取'];
    return {started: false, status: getExternalPlaylistFetchStatus()};
  }

  fetchStatus.running = true;
  fetchStatus.stopRequested = false;
  fetchStatus.scope = scope;
  fetchStatus.targetPlaylistId = options.playlistId || null;
  fetchStatus.targetPlaylistName = targetPlaylistName;
  fetchStatus.targetCategory = targetCategory;
  fetchStatus.currentTrackKeyword = null;
  fetchStatus.completedCount = 0;
  fetchStatus.totalCount = queue.length;
  fetchStatus.successCount = 0;
  fetchStatus.skippedCount = 0;
  fetchStatus.failedCount = 0;
  fetchStatus.startedAt = Date.now();
  fetchStatus.finishedAt = null;
  fetchStatus.logs = [
    `[歌单抓取] 启动 ${PLAYLIST_FETCH_CONCURRENCY} 线程并发抓取（${
      scope === 'playlist' ? `歌单：${targetPlaylistName}` : `分类：${targetCategory}`
    }，共 ${queue.length} 首待抓曲目）`,
  ];

  void (async () => {
    try {
      let cursor = 0;
      const runWorker = async () => {
        while (cursor < queue.length) {
          if (fetchStatus.stopRequested) {
            break;
          }
          const idx = cursor++;
          const item = queue[idx];
          fetchStatus.currentTrackKeyword = item.entry.keyword;
          appendFetchLog(
            `[${idx + 1}/${queue.length}] 「${item.playlistName}」→ ${item.entry.keyword}`
          );

          const currentTracks = getServerLibraryTracks();
          const existingMatch = matchLibraryTrackForEntry(item.entry, currentTracks);
          if (existingMatch) {
            await withDbWriteLock(() => linkTrackIntoDbPlaylist(item.playlistId, item.entry.id, existingMatch));
            fetchStatus.skippedCount += 1;
            fetchStatus.completedCount += 1;
            appendFetchLog(`   ↳ 曲库已存在，已自动关联：${existingMatch.title}`);
            continue;
          }

          try {
            const res = await fetchPlaylistEntryWithFallback(item.entry);
            if (res.ok) {
              const matched = res.matchedTrack || matchLibraryTrackForEntry(item.entry, res.tracks);
              if (matched) {
                await withDbWriteLock(() => linkTrackIntoDbPlaylist(item.playlistId, item.entry.id, matched));
              }
              if (res.skippedExisting) {
                fetchStatus.skippedCount += 1;
                appendFetchLog(`   ↳ 已存在并关联：${item.entry.keyword}`);
              } else {
                fetchStatus.successCount += 1;
                appendFetchLog(`   ↳ 抓取成功并已入库分类`);
              }
            } else {
              fetchStatus.failedCount += 1;
              await withDbWriteLock(() => markEntryFailedInDb(item.playlistId, item.entry.id, res.message));
              appendFetchLog(`   ↳ 抓取失败：${res.message}`);
            }
          } catch (err) {
            fetchStatus.failedCount += 1;
            const msg = err instanceof Error ? err.message : '抓取异常';
            await withDbWriteLock(() => markEntryFailedInDb(item.playlistId, item.entry.id, msg));
            appendFetchLog(`   ↳ 抓取异常：${msg}`);
          }

          fetchStatus.completedCount += 1;
        }
      };

      const workerCount = Math.min(PLAYLIST_FETCH_CONCURRENCY, Math.max(1, queue.length));
      await Promise.all(Array.from({length: workerCount}, () => runWorker()));
      if (fetchStatus.stopRequested) {
        appendFetchLog('[歌单抓取] 已按请求中止后续抓取');
      }
    } finally {
      fetchStatus.running = false;
      fetchStatus.currentTrackKeyword = null;
      fetchStatus.finishedAt = Date.now();
      appendFetchLog(
        `[歌单抓取] 结束：新下载 ${fetchStatus.successCount} 首，已有跳过 ${fetchStatus.skippedCount} 首，失败 ${fetchStatus.failedCount} 首`
      );
      await scanServerLibrary().catch(() => {});
    }
  })();

  return {started: true, status: getExternalPlaylistFetchStatus()};
}

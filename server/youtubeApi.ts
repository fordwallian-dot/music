import type {ExternalPlaylistDetail, ExternalPlaylistTrackDraft} from '../src/types/music.ts';
import {suggestCategoryFromPlaylist} from './externalPlaylists.ts';

export class YouTubeApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status = 500, code = 'YOUTUBE_API_ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface YouTubePrivatePlaylistSummary {
  id: string;
  title: string;
  description: string;
  itemCount: number;
  privacyStatus: 'private' | 'unlisted' | 'public';
  coverUrl?: string;
  isLikesPlaylist?: boolean;
}

export function extractBearerToken(authHeader?: string): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = /^Bearer\s+([A-Za-z0-9._\-~+/]+=*)$/i.exec(authHeader.trim());
  if (!match) return null;
  const token = match[1];
  if (!token || token.length > 4096) return null;
  return token;
}

function cleanYouTubeTitleAndArtist(
  rawTitle: string,
  channelTitle?: string
): {title: string; artist: string; keyword: string} {
  let cleaned = (rawTitle || '')
    .replace(
      /\s*[\[(（【]\s*(?:official\s*(?:music\s*)?video|official\s*audio|official\s*mv|music\s*video|lyric\s*video|lyrics?|audio|mv|hd|4k|hq|live\s*performance|完整版|高清版|官方版|歌词版)\s*[\])）】]/gi,
      ''
    )
    .replace(/\s*\|\s*(?:official\s*.*|4k|hd|mv)$/gi, '')
    .trim();

  if (!cleaned) cleaned = (rawTitle || '').trim();

  let artist = (channelTitle || '')
    .replace(/\s*-\s*Topic$/i, '')
    .replace(/VEVO$/i, '')
    .trim();
  let title = cleaned;

  const sepMatch = /^(.{1,60}?)\s+[-—–]\s+(.+)$/.exec(cleaned);
  if (sepMatch) {
    artist = sepMatch[1].trim();
    title = sepMatch[2].trim();
  }

  const finalArtist = artist || 'YouTube';
  const keyword = [title, finalArtist !== 'YouTube' ? finalArtist : ''].filter(Boolean).join(' ');
  return {title, artist: finalArtist, keyword: keyword || title};
}

async function callYouTubeJson<T>(url: string, accessToken: string): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });

  if (res.status === 401) {
    throw new YouTubeApiError('Google 授权已过期或无效，请重新使用 Google 账号登录', 401, 'UNAUTHORIZED');
  }

  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = JSON.parse(text) as Record<string, unknown>;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const errObj = parsed?.error as
      | {
          message?: string;
          errors?: Array<{reason?: string; message?: string}>;
        }
      | undefined;
    const reason = errObj?.errors?.[0]?.reason || '';
    const apiMessage = errObj?.message || `YouTube API 返回 HTTP ${res.status}`;

    if (res.status === 403) {
      if (reason === 'accessNotConfigured' || /has not been used|disabled/i.test(apiMessage)) {
        throw new YouTubeApiError(
          '当前 Google Cloud 项目尚未启用「YouTube Data API v3」，请在 Google Cloud 控制台启用该 API 后重试',
          403,
          'API_NOT_ENABLED'
        );
      }
      if (reason === 'insufficientPermissions' || /insufficient.*scope/i.test(apiMessage)) {
        throw new YouTubeApiError(
          '当前 Google 登录未授予 YouTube 只读权限，请重新点击登录并勾选允许查看 YouTube 账号信息',
          403,
          'INSUFFICIENT_SCOPE'
        );
      }
      throw new YouTubeApiError(`YouTube 接口拒绝访问：${apiMessage}`, 403, 'FORBIDDEN');
    }

    if (res.status === 404) {
      throw new YouTubeApiError('未找到该 YouTube 歌单或已被设为不可访问', 404, 'NOT_FOUND');
    }

    throw new YouTubeApiError(apiMessage, res.status >= 400 ? res.status : 500, 'YOUTUBE_API_ERROR');
  }

  return (parsed || {}) as T;
}

export async function fetchMyYouTubePlaylists(accessToken: string): Promise<{
  channelTitle: string;
  channelAvatar?: string;
  playlists: YouTubePrivatePlaylistSummary[];
}> {
  const [channelData, playlistData] = await Promise.all([
    callYouTubeJson<{
      items?: Array<{
        snippet?: {title?: string; thumbnails?: {default?: {url?: string}; medium?: {url?: string}}};
        contentDetails?: {relatedPlaylists?: {likes?: string}};
      }>;
    }>('https://www.googleapis.com/youtube/v3/channels?part=snippet,contentDetails&mine=true', accessToken),
    callYouTubeJson<{
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          description?: string;
          thumbnails?: {
            high?: {url?: string};
            medium?: {url?: string};
            default?: {url?: string};
          };
        };
        contentDetails?: {itemCount?: number};
        status?: {privacyStatus?: 'private' | 'unlisted' | 'public'};
      }>;
    }>(
      'https://www.googleapis.com/youtube/v3/playlists?part=snippet,contentDetails,status&mine=true&maxResults=50',
      accessToken
    ),
  ]);

  const channel = channelData.items?.[0];
  const channelTitle = channel?.snippet?.title || '我的 YouTube 频道';
  const channelAvatar =
    channel?.snippet?.thumbnails?.medium?.url || channel?.snippet?.thumbnails?.default?.url;
  const likesId = channel?.contentDetails?.relatedPlaylists?.likes;

  const playlists: YouTubePrivatePlaylistSummary[] = (playlistData.items || [])
    .filter((pl) => pl.id && pl.snippet?.title)
    .map((pl) => ({
      id: String(pl.id),
      title: String(pl.snippet?.title || '未命名歌单'),
      description: String(pl.snippet?.description || ''),
      itemCount: Number(pl.contentDetails?.itemCount || 0),
      privacyStatus: pl.status?.privacyStatus || 'private',
      coverUrl:
        pl.snippet?.thumbnails?.high?.url ||
        pl.snippet?.thumbnails?.medium?.url ||
        pl.snippet?.thumbnails?.default?.url,
    }));

  if (likesId && !playlists.some((p) => p.id === likesId)) {
    playlists.unshift({
      id: likesId,
      title: '我赞过的视频 / 音乐 (Liked)',
      description: 'YouTube 账号中点赞收藏的视频与音乐',
      itemCount: 0,
      privacyStatus: 'private',
      coverUrl: playlists[0]?.coverUrl || channelAvatar,
      isLikesPlaylist: true,
    });
  }

  return {
    channelTitle,
    channelAvatar,
    playlists,
  };
}

export async function fetchMyYouTubePlaylistDetail(
  accessToken: string,
  playlistId: string
): Promise<ExternalPlaylistDetail> {
  const cleanId = (playlistId || '').trim();
  if (!/^[A-Za-z0-9_-]{2,128}$/.test(cleanId)) {
    throw new YouTubeApiError('无效的 YouTube 歌单 ID', 400, 'INVALID_PLAYLIST_ID');
  }

  let playlistName = 'YouTube 私人歌单';
  let playlistDesc = '通过 Google 账号同步的 YouTube 私人歌单';
  let coverUrl: string | undefined;

  try {
    const meta = await callYouTubeJson<{
      items?: Array<{
        snippet?: {
          title?: string;
          description?: string;
          thumbnails?: {high?: {url?: string}; medium?: {url?: string}; default?: {url?: string}};
        };
      }>;
    }>(
      `https://www.googleapis.com/youtube/v3/playlists?part=snippet&id=${encodeURIComponent(cleanId)}`,
      accessToken
    );
    const first = meta.items?.[0];
    if (first?.snippet?.title) {
      playlistName = first.snippet.title;
      playlistDesc = first.snippet.description || playlistDesc;
      coverUrl =
        first.snippet.thumbnails?.high?.url ||
        first.snippet.thumbnails?.medium?.url ||
        first.snippet.thumbnails?.default?.url;
    } else if (/^LL/i.test(cleanId)) {
      playlistName = 'YouTube 赞过的音乐';
    }
  } catch {
    if (/^LL/i.test(cleanId)) {
      playlistName = 'YouTube 赞过的音乐';
    }
  }

  const tracks: ExternalPlaylistTrackDraft[] = [];
  let pageToken = '';
  for (let page = 0; page < 4; page++) {
    const qs = new URLSearchParams({
      part: 'snippet,contentDetails',
      playlistId: cleanId,
      maxResults: '50',
    });
    if (pageToken) qs.set('pageToken', pageToken);

    const data = await callYouTubeJson<{
      nextPageToken?: string;
      items?: Array<{
        snippet?: {
          title?: string;
          videoOwnerChannelTitle?: string;
          channelTitle?: string;
          thumbnails?: {medium?: {url?: string}; default?: {url?: string}};
          resourceId?: {videoId?: string};
        };
        contentDetails?: {videoId?: string};
      }>;
    }>(`https://www.googleapis.com/youtube/v3/playlistItems?${qs.toString()}`, accessToken);

    for (const item of data.items || []) {
      const rawTitle = (item.snippet?.title || '').trim();
      if (!rawTitle || rawTitle === 'Private video' || rawTitle === 'Deleted video') continue;
      if (!coverUrl) {
        coverUrl = item.snippet?.thumbnails?.medium?.url || item.snippet?.thumbnails?.default?.url;
      }
      const parsed = cleanYouTubeTitleAndArtist(
        rawTitle,
        item.snippet?.videoOwnerChannelTitle || item.snippet?.channelTitle
      );
      const videoId = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
      tracks.push({
        title: parsed.title,
        artist: parsed.artist,
        album: playlistName,
        keyword: parsed.keyword,
        sourceUrl: videoId ? `https://www.youtube.com/watch?v=${videoId}` : undefined,
      });
    }

    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }

  if (tracks.length === 0) {
    throw new YouTubeApiError('该 YouTube 歌单暂无可读取的视频曲目', 404, 'EMPTY_PLAYLIST');
  }

  return {
    platform: 'youtube',
    sourcePlaylistId: cleanId,
    sourceUrl: `https://www.youtube.com/playlist?list=${cleanId}`,
    name: playlistName,
    description: playlistDesc.slice(0, 240),
    coverUrl,
    tags: ['YouTube', '私人歌单'],
    suggestedCategory: suggestCategoryFromPlaylist(playlistName, [], tracks),
    tracks,
  };
}

import type {ListeningProfile, LyricLine, SyncedLyricsResult, Track} from '../src/types/music.ts';

const AUDIUS_BASE = 'https://api.audius.co/v1';
const LRCLIB_BASE = 'https://lrclib.net/api';
const ARCHIVE_SEARCH_URL = 'https://archive.org/advancedsearch.php';

interface AudiusRawTrack {
  id: string;
  title?: string;
  duration?: number;
  genre?: string;
  mood?: string;
  orig_filename?: string;
  artwork?: {
    '150x150'?: string;
    '480x480'?: string;
    '1000x1000'?: string;
  };
  user?: {
    name?: string;
    handle?: string;
  };
}

function mapAudiusTrack(raw: AudiusRawTrack): Track {
  const artwork =
    raw.artwork?.['480x480'] || raw.artwork?.['1000x1000'] || raw.artwork?.['150x150'] || undefined;
  const origExt = raw.orig_filename?.split('.').pop()?.toUpperCase();
  const isLosslessOrig = origExt === 'FLAC' || origExt === 'WAV' || origExt === 'AIFF';

  return {
    id: `aud_${raw.id}`,
    source: 'audius',
    sourceId: raw.id,
    title: raw.title || 'Untitled Track',
    artist: raw.user?.name || raw.user?.handle || 'Independent Artist',
    album: raw.mood ? `${raw.mood} Sessions` : 'Audius Open Catalog',
    duration: Math.round(raw.duration || 0),
    genre: raw.genre || 'Electronic',
    artwork,
    streamUrl: `/api/stream/audius/${encodeURIComponent(raw.id)}`,
    format: isLosslessOrig ? `${origExt} (Stream)` : 'MP3 320k',
    bitrate: 320000,
    lossless: false,
  };
}

export async function fetchAudiusTrending(genre?: string, limit = 18): Promise<Track[]> {
  try {
    const params = new URLSearchParams({
      limit: String(limit),
      time: 'week',
    });
    if (genre && genre !== '全部' && genre !== 'All') {
      params.set('genre', genre);
    }
    const res = await fetch(`${AUDIUS_BASE}/tracks/trending?${params.toString()}`, {
      headers: {Accept: 'application/json'},
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as {data?: AudiusRawTrack[]};
    return (json.data || []).filter((t) => t.id && (t.duration || 0) > 15).map(mapAudiusTrack);
  } catch {
    return [];
  }
}

export async function searchAudiusTracks(query: string, limit = 40): Promise<Track[]> {
  const q = query.trim();
  if (!q) return [];

  try {
    const trackParams = new URLSearchParams({
      query: q,
      limit: String(limit),
    });

    const userParams = new URLSearchParams({
      query: q,
      limit: '5',
    });

    const [trackRes, userRes] = await Promise.all([
      fetch(`${AUDIUS_BASE}/tracks/search?${trackParams.toString()}`, {
        headers: {Accept: 'application/json'},
        signal: AbortSignal.timeout(8000),
      }),
      fetch(`${AUDIUS_BASE}/users/search?${userParams.toString()}`, {
        headers: {Accept: 'application/json'},
        signal: AbortSignal.timeout(6000),
      }).catch(() => null),
    ]);

    const dedup = new Map<string, Track>();

    if (userRes && userRes.ok) {
      const userJson = (await userRes.json()) as {
        data?: Array<{id: string; name?: string; handle?: string}>;
      };
      const qLower = q.toLowerCase();
      const matchedUsers = (userJson.data || []).filter(
        (u) =>
          (u.name || '').toLowerCase().includes(qLower) ||
          (u.handle || '').toLowerCase().includes(qLower)
      );

      await Promise.all(
        matchedUsers.slice(0, 3).map(async (u) => {
          try {
            const uTracksRes = await fetch(
              `${AUDIUS_BASE}/users/${encodeURIComponent(u.id)}/tracks?limit=30`,
              {
                headers: {Accept: 'application/json'},
                signal: AbortSignal.timeout(6000),
              }
            );
            if (uTracksRes.ok) {
              const uTracksJson = (await uTracksRes.json()) as {data?: AudiusRawTrack[]};
              for (const raw of uTracksJson.data || []) {
                if (raw.id && (raw.duration || 0) > 10) {
                  const mapped = mapAudiusTrack(raw);
                  dedup.set(mapped.id, mapped);
                }
              }
            }
          } catch {
            // Ignore single user fetch failure
          }
        })
      );
    }

    if (trackRes.ok) {
      const json = (await trackRes.json()) as {data?: AudiusRawTrack[]};
      for (const raw of json.data || []) {
        if (raw.id && (raw.duration || 0) > 10) {
          const mapped = mapAudiusTrack(raw);
          if (!dedup.has(mapped.id)) dedup.set(mapped.id, mapped);
        }
      }
    }

    return Array.from(dedup.values());
  } catch {
    return [];
  }
}

export function rankAndFilterSearchTracks(
  tracks: Track[],
  query: string,
  mode: 'all' | 'artist' | 'title' = 'all'
): Track[] {
  const qLower = query.trim().toLowerCase();
  if (!qLower) return tracks;

  const scored: Array<{track: Track; score: number}> = [];

  for (const t of tracks) {
    const titleL = (t.title || '').toLowerCase();
    const artistL = (t.artist || '').toLowerCase();
    const albumL = (t.album || '').toLowerCase();

    const exactArtist = artistL === qLower;
    const artistHit = artistL.includes(qLower);
    // Many community uploads format title as "Artist - Song Title"
    const titleArtistPrefixHit =
      titleL.includes(`${qLower} -`) ||
      titleL.includes(`${qLower}-`) ||
      titleL.startsWith(qLower);
    const titleHit = titleL.includes(qLower);
    const albumHit = albumL.includes(qLower);

    if (mode === 'artist' && !artistHit && !titleArtistPrefixHit) {
      continue;
    }
    if (mode === 'title' && !titleHit) {
      continue;
    }
    if (mode === 'all' && !artistHit && !titleHit && !albumHit) {
      // Drop false-positive tag/description matches from unrelated artists
      continue;
    }

    let score = 0;
    if (t.source === 'server' || t.source === 'local') score += 20;
    if (exactArtist) score += 120;
    else if (artistHit) score += 90;
    if (titleArtistPrefixHit) score += 65;
    if (titleHit) score += 45;
    if (albumHit) score += 15;

    scored.push({track: t, score});
  }

  return scored.sort((a, b) => b.score - a.score).map((item) => item.track);
}

interface ArchiveSearchDoc {
  identifier: string;
  title?: string | string[];
  creator?: string | string[];
}

interface ArchiveMetadataFile {
  name: string;
  format?: string;
  length?: string;
  size?: string;
  title?: string;
}

export async function searchArchiveLossless(query: string, limit = 6): Promise<Track[]> {
  try {
    const qTerm = query.trim() || 'ambient instrumental';
    const q = `mediatype:audio AND (format:Flac OR format:"VBR MP3") AND (${qTerm})`;
    const params = new URLSearchParams({
      q,
      output: 'json',
      rows: String(limit),
    });
    params.append('fl[]', 'identifier');
    params.append('fl[]', 'title');
    params.append('fl[]', 'creator');

    const res = await fetch(`${ARCHIVE_SEARCH_URL}?${params.toString()}`, {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {response?: {docs?: ArchiveSearchDoc[]}};
    const docs = data.response?.docs || [];

    const resolved = await Promise.all(
      docs.slice(0, 4).map(async (doc): Promise<Track | null> => {
        try {
          const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`, {
            signal: AbortSignal.timeout(6000),
          });
          if (!metaRes.ok) return null;
          const metaJson = (await metaRes.json()) as {files?: ArchiveMetadataFile[]};
          const files = metaJson.files || [];

          const flacFile = files.find((f) => f.name.toLowerCase().endsWith('.flac'));
          const mp3File = files.find((f) => f.name.toLowerCase().endsWith('.mp3'));
          const chosen = flacFile || mp3File;
          if (!chosen) return null;

          const rawTitle = Array.isArray(doc.title) ? doc.title[0] : doc.title;
          const rawCreator = Array.isArray(doc.creator) ? doc.creator[0] : doc.creator;
          const isFlac = chosen.name.toLowerCase().endsWith('.flac');
          const duration = chosen.length ? Math.round(parseFloat(chosen.length) || 0) : 0;
          const targetUrl = `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${chosen.name
            .split('/')
            .map(encodeURIComponent)
            .join('/')}`;

          return {
            id: `arc_${doc.identifier}_${chosen.name.slice(0, 12).replace(/\W/g, '')}`,
            source: 'archive',
            sourceId: doc.identifier,
            title: chosen.title || rawTitle || doc.identifier,
            artist: rawCreator || 'Internet Archive Open Audio',
            album: rawTitle || 'Public Domain Archive',
            duration,
            genre: isFlac ? 'Archive Lossless' : 'Public Domain',
            artwork: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
            streamUrl: `/api/stream/archive?url=${encodeURIComponent(targetUrl)}`,
            format: isFlac ? 'FLAC' : 'MP3',
            sampleRate: isFlac ? 44100 : undefined,
            bitsPerSample: isFlac ? 16 : undefined,
            lossless: isFlac,
            fileSize: chosen.size ? Number(chosen.size) : undefined,
          };
        } catch {
          return null;
        }
      })
    );

    return resolved.filter((t): t is Track => t !== null);
  } catch {
    return [];
  }
}

export function parseLrcLines(lrcText: string | null | undefined): LyricLine[] {
  if (!lrcText) return [];
  const lines: LyricLine[] = [];
  const rows = lrcText.split(/\r?\n/);
  const timeRegex = /\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const row of rows) {
    const matches = [...row.matchAll(timeRegex)];
    if (matches.length === 0) continue;
    const text = row.replace(timeRegex, '').trim();
    if (!text) continue;

    for (const m of matches) {
      const mins = parseInt(m[1], 10);
      const secs = parseInt(m[2], 10);
      const msRaw = m[3] || '0';
      const ms = msRaw.length === 3 ? parseInt(msRaw, 10) : msRaw.length === 2 ? parseInt(msRaw, 10) * 10 : parseInt(msRaw, 10) * 100;
      const timeMs = mins * 60000 + secs * 1000 + ms;
      lines.push({timeMs, text});
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

interface LrclibResponse {
  id?: number;
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const PLACEHOLDER_ARTISTS = new Set([
  '未知艺术家',
  '本地曲库',
  'Independent Artist',
  'Unknown Artist',
  'Internet Archive Open Audio',
]);

const PLACEHOLDER_ALBUMS = new Set([
  '个人云端曲库',
  '本地设备扫描',
  'Audius Open Catalog',
  'Public Domain Archive',
]);

function normalizeTrackQuery(rawTitle: string, rawArtist: string, rawAlbum?: string) {
  let title = rawTitle
    .replace(/^\d{1,3}[\s._-]+(?=\S)/, '') // leading track numbers like "01. "
    .replace(/\.(flac|wav|mp3|m4a|aac|ogg|opus|alac)$/i, '')
    .replace(/\[[^\]]*(flac|wav|mp3|hi-res|24bit|remaster|live|official|mv|hq| lossless)[^\]]*\]/gi, '')
    .replace(/\([^)]*(remaster|live|official|audio|video|lyric|ver\.|version|feat\.|ft\.|radio edit)[^)]*\)/gi, '')
    .replace(/\s+(feat\.|ft\.|featuring)\s+.+$/i, '')
    .replace(/\s+/g, ' ')
    .trim();

  let artist = PLACEHOLDER_ARTISTS.has(rawArtist.trim()) ? '' : rawArtist.trim();
  artist = artist.replace(/\s+(feat\.|ft\.|featuring)\s+.+$/i, '').trim();

  // If artist is empty and title looks like "Artist - Title", split it
  if (!artist && title.includes(' - ')) {
    const parts = title.split(' - ');
    if (parts.length >= 2 && parts[0].trim().length > 0 && parts[1].trim().length > 0) {
      artist = parts[0].trim();
      title = parts.slice(1).join(' - ').trim();
    }
  }

  const album = rawAlbum && !PLACEHOLDER_ALBUMS.has(rawAlbum.trim()) && !rawAlbum.endsWith('Sessions')
    ? rawAlbum.trim()
    : undefined;

  return {
    title: title || rawTitle.trim(),
    artist,
    album,
  };
}

function pickBestCandidate(
  items: LrclibResponse[],
  cleanedArtist: string,
  duration?: number
): LrclibResponse | undefined {
  if (!items || items.length === 0) return undefined;
  const lowerArtist = cleanedArtist.toLowerCase();

  let bestItem = items[0];
  let bestScore = -1;

  for (const item of items) {
    if (!item.syncedLyrics && !item.plainLyrics && !item.instrumental) continue;
    let score = 0;
    if (item.syncedLyrics) score += 50;
    else if (item.plainLyrics) score += 15;

    if (lowerArtist && item.artistName) {
      const candArtist = item.artistName.toLowerCase();
      if (candArtist === lowerArtist) score += 30;
      else if (candArtist.includes(lowerArtist) || lowerArtist.includes(candArtist)) score += 18;
    }

    if (duration && duration > 0 && typeof item.duration === 'number') {
      const diff = Math.abs(item.duration - duration);
      if (diff <= 3) score += 25;
      else if (diff <= 8) score += 12;
    }

    if (score > bestScore) {
      bestScore = score;
      bestItem = item;
    }
  }
  return bestItem;
}

export async function searchLyricCandidates(query: string) {
  const headers = {
    'User-Agent': 'VinyPulse/1.0 (https://vinypulse.local)',
    Accept: 'application/json',
  };
  try {
    const searchParams = new URLSearchParams({q: query.trim()});
    const res = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
      headers,
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const arr = (await res.json()) as LrclibResponse[];
    return arr
      .filter((item) => item.syncedLyrics || item.plainLyrics)
      .slice(0, 12)
      .map((item, idx) => ({
        id: item.id || idx,
        trackName: item.trackName || query,
        artistName: item.artistName || '未知艺人',
        albumName: item.albumName || '',
        duration: Math.round(item.duration || 0),
        instrumental: Boolean(item.instrumental),
        hasSynced: Boolean(item.syncedLyrics),
        syncedLyrics: item.syncedLyrics || null,
        plainLyrics: item.plainLyrics || null,
      }))
      .sort((a, b) => Number(b.hasSynced) - Number(a.hasSynced));
  } catch {
    return [];
  }
}

export async function fetchSyncedLyrics(
  trackId: string,
  trackName: string,
  artistName: string,
  albumName?: string,
  duration?: number
): Promise<SyncedLyricsResult> {
  const headers = {
    'User-Agent': 'VinyPulse/1.0 (https://vinypulse.local)',
    Accept: 'application/json',
  };

  const {title, artist, album} = normalizeTrackQuery(trackName, artistName, albumName);

  try {
    // Stage 1: Exact match via /api/get when we have a real artist
    if (artist) {
      const getParams = new URLSearchParams({
        track_name: title,
        artist_name: artist,
      });
      if (album) getParams.set('album_name', album);
      if (duration && duration > 0) getParams.set('duration', String(Math.round(duration)));

      const exactRes = await fetch(`${LRCLIB_BASE}/get?${getParams.toString()}`, {
        headers,
        signal: AbortSignal.timeout(5000),
      });

      if (exactRes.ok) {
        const data = (await exactRes.json()) as LrclibResponse;
        if (data.syncedLyrics || data.plainLyrics || data.instrumental) {
          return {
            trackId,
            source: 'lrclib',
            instrumental: Boolean(data.instrumental),
            syncedLyrics: data.syncedLyrics || null,
            plainLyrics: data.plainLyrics || null,
            lines: parseLrcLines(data.syncedLyrics),
          };
        }
      }
    }

    // Stage 2: Fuzzy search with cleaned title + artist
    const queries = artist ? [`${title} ${artist}`, title] : [title];
    for (const q of queries) {
      const searchParams = new URLSearchParams({q});
      const searchRes = await fetch(`${LRCLIB_BASE}/search?${searchParams.toString()}`, {
        headers,
        signal: AbortSignal.timeout(5000),
      });
      if (searchRes.ok) {
        const arr = (await searchRes.json()) as LrclibResponse[];
        const best = pickBestCandidate(arr, artist, duration);
        if (best && (best.syncedLyrics || best.plainLyrics || best.instrumental)) {
          return {
            trackId,
            source: 'lrclib',
            instrumental: Boolean(best.instrumental),
            syncedLyrics: best.syncedLyrics || null,
            plainLyrics: best.plainLyrics || null,
            lines: parseLrcLines(best.syncedLyrics),
          };
        }
      }
    }

    // Stage 3: Fallback to Lyrics.ovh for plain lyrics when LRCLIB has no record
    if (artist) {
      const ovhRes = await fetch(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
        {signal: AbortSignal.timeout(3500)}
      );
      if (ovhRes.ok) {
        const ovhJson = (await ovhRes.json()) as {lyrics?: string};
        if (ovhJson.lyrics && ovhJson.lyrics.trim()) {
          return {
            trackId,
            source: 'lrclib',
            instrumental: false,
            syncedLyrics: null,
            plainLyrics: ovhJson.lyrics.trim(),
            lines: [],
          };
        }
      }
    }
  } catch {
    // Ignore transient network errors
  }

  return {
    trackId,
    source: 'none',
    instrumental: false,
    syncedLyrics: null,
    plainLyrics: null,
    lines: [],
  };
}

export function buildPersonalizedRecommendations(
  profile: ListeningProfile,
  candidates: Track[],
  limit = 12
): Track[] {
  const topGenres = Object.entries(profile.genreWeights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([g]) => g);

  const scored = candidates.map((track) => {
    let score = 1;
    let reason = '开源编辑精选 · Hi-Fi 音质适配';

    const gWeight = profile.genreWeights[track.genre] || 0;
    const aWeight = profile.artistWeights[track.artist] || 0;

    if (aWeight > 0) {
      score += aWeight * 2.2;
      reason = `因为你常听 ${track.artist}`;
    } else if (gWeight > 0) {
      score += gWeight * 1.6;
      reason = `契合你偏好的「${track.genre}」流派`;
    } else if (track.lossless) {
      score += 1.4;
      reason = '无损母带级音质推荐';
    } else if (topGenres.length > 0) {
      reason = `探索与「${topGenres[0]}」相似的听觉氛围`;
    }

    if (profile.recentTrackIds.includes(track.id)) {
      score -= 0.4;
    }

    return {
      track: {
        ...track,
        matchReason: reason,
      },
      score,
    };
  });

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((item) => item.track);
}

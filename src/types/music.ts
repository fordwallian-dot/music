export type TrackSource = 'audius' | 'archive' | 'server' | 'local';

export type PlayMode = 'sequence' | 'repeat-all' | 'repeat-one' | 'shuffle';

export interface Track {
  id: string;
  source: TrackSource;
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  duration: number; // seconds
  genre: string;
  artwork?: string;
  streamUrl: string;
  format: string; // e.g., 'FLAC', 'WAV', 'MP3', 'AAC', 'OGG'
  sampleRate?: number; // Hz e.g. 96000, 44100
  bitsPerSample?: number; // e.g. 24, 16
  bitrate?: number; // bps
  lossless: boolean;
  fileSize?: number;
  embeddedLyrics?: string;
  matchReason?: string;
  addedAt?: number;
  category?: string;
}

export interface LyricLine {
  timeMs: number;
  text: string;
}

export interface SyncedLyricsResult {
  trackId: string;
  source: 'embedded' | 'lrclib' | 'custom' | 'none';
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  lines: LyricLine[];
}

export interface LyricCandidate {
  id: number;
  trackName: string;
  artistName: string;
  albumName: string;
  duration: number;
  instrumental: boolean;
  hasSynced: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
}

export type ExternalPlaylistPlatform =
  | 'manual'
  | 'netease'
  | 'qq'
  | 'kugou'
  | 'kuwo'
  | 'spotify'
  | 'apple'
  | 'deezer'
  | 'audius'
  | 'youtube'
  | 'bilibili'
  | 'text';

export type ExternalPlaylistSearchPlatform =
  | 'all'
  | 'netease'
  | 'qq'
  | 'kugou'
  | 'kuwo';

export interface PlaylistImportEntry {
  id: string;
  keyword: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  status: 'pending' | 'downloaded' | 'failed';
  matchedTrackId?: string;
  sourceUrl?: string;
  error?: string;
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  category?: string;
  coverUrl?: string;
  sourcePlatform?: ExternalPlaylistPlatform;
  sourcePlaylistId?: string;
  sourceUrl?: string;
  pendingEntries?: PlaylistImportEntry[];
  trackIds: string[];
  tracksSnapshot?: Track[];
  createdAt: number;
  updatedAt: number;
  isSystem?: boolean;
}

export interface ExternalPlaylistSearchItem {
  id: string;
  platform: 'netease' | 'qq' | 'kugou' | 'kuwo';
  name: string;
  creator?: string;
  coverUrl?: string;
  trackCount: number;
  description?: string;
  url: string;
  tag?: string;
}

export interface ExternalPlatformTag {
  id: string;
  name: string;
  group?: string;
}

export interface ExternalPlaylistTrackDraft {
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  keyword: string;
  sourceUrl?: string;
}

export interface ExternalPlaylistDetail {
  platform: Exclude<ExternalPlaylistPlatform, 'manual'>;
  sourcePlaylistId: string;
  sourceUrl?: string;
  name: string;
  description: string;
  coverUrl?: string;
  tags: string[];
  suggestedCategory: string;
  tracks: ExternalPlaylistTrackDraft[];
}

export interface PlaylistFetchStatus {
  running: boolean;
  stopRequested: boolean;
  scope: 'playlist' | 'category' | 'single' | null;
  targetPlaylistId: string | null;
  targetPlaylistName: string | null;
  targetCategory: string | null;
  currentTrackKeyword: string | null;
  completedCount: number;
  totalCount: number;
  successCount: number;
  skippedCount: number;
  failedCount: number;
  startedAt: number | null;
  finishedAt: number | null;
  logs: string[];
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

export type PlatformAccountType = 'bilibili' | 'youtube';

export interface PlatformAccountPublic {
  id: string;
  platform: PlatformAccountType;
  label: string;
  username: string;
  hasPassword: boolean;
  authMethod: 'qrcode' | 'cookie' | 'credentials';
  cookieCount: number;
  domains: string[];
  isActive: boolean;
  lastVerifiedOk?: boolean;
  lastVerifiedMessage?: string;
  lastVerifiedAt?: number;
  createdAt: number;
  updatedAt: number;
}

export interface OfflineTrackRecord {
  id: string;
  track: Track;
  audioBlob: Blob;
  artworkDataUrl?: string;
  lyrics?: SyncedLyricsResult;
  cachedAt: number;
  sizeBytes: number;
}

export interface ListeningProfile {
  totalPlays: number;
  likedTrackIds: string[];
  genreWeights: Record<string, number>;
  artistWeights: Record<string, number>;
  recentTrackIds: string[];
}

export interface EQPreset {
  id: string;
  name: string;
  gains: number[]; // 10 bands: 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
}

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

export interface Playlist {
  id: string;
  name: string;
  description: string;
  coverUrl?: string;
  trackIds: string[];
  tracksSnapshot?: Track[];
  createdAt: number;
  updatedAt: number;
  isSystem?: boolean;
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

import {openDB, type DBSchema, type IDBPDatabase} from 'idb';
import type {OfflineTrackRecord, SyncedLyricsResult, Track} from '../types/music';

interface VinyPulseDB extends DBSchema {
  offlineTracks: {
    key: string;
    value: OfflineTrackRecord;
    indexes: {'by-cached': number};
  };
  localScannedTracks: {
    key: string;
    value: OfflineTrackRecord;
    indexes: {'by-cached': number};
  };
  customLyrics: {
    key: string;
    value: SyncedLyricsResult;
  };
}

const DB_NAME = 'vinypulse-offline-db';
const DB_VERSION = 2;

let dbPromise: Promise<IDBPDatabase<VinyPulseDB>> | null = null;

function getDb() {
  if (!dbPromise) {
    dbPromise = openDB<VinyPulseDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('offlineTracks')) {
          const store = db.createObjectStore('offlineTracks', {keyPath: 'id'});
          store.createIndex('by-cached', 'cachedAt');
        }
        if (!db.objectStoreNames.contains('localScannedTracks')) {
          const store = db.createObjectStore('localScannedTracks', {keyPath: 'id'});
          store.createIndex('by-cached', 'cachedAt');
        }
        if (!db.objectStoreNames.contains('customLyrics')) {
          db.createObjectStore('customLyrics', {keyPath: 'trackId'});
        }
      },
    });
  }
  return dbPromise;
}

async function fetchImageAsDataUrl(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:')) return url;
  try {
    const res = await fetch(url);
    if (!res.ok) return undefined;
    const blob = await res.blob();
    return await new Promise((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
      reader.onerror = () => resolve(undefined);
      reader.readAsDataURL(blob);
    });
  } catch {
    return undefined;
  }
}

export async function downloadTrackOffline(
  track: Track,
  lyrics: SyncedLyricsResult | undefined,
  onProgress?: (percent: number) => void
): Promise<OfflineTrackRecord> {
  const response = await fetch(track.streamUrl);
  if (!response.ok) {
    throw new Error(`下载失败 (${response.status})`);
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  const contentType = response.headers.get('content-type') || 'audio/mpeg';

  let audioBlob: Blob;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    while (true) {
      const {done, value} = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.byteLength;
        if (contentLength > 0 && onProgress) {
          onProgress(Math.min(99, Math.round((received / contentLength) * 100)));
        }
      }
    }
    const blobParts: BlobPart[] = chunks.map((chunk) => {
      const copy = new Uint8Array(chunk.byteLength);
      copy.set(chunk);
      return copy.buffer;
    });
    audioBlob = new Blob(blobParts, {type: contentType});
  } else {
    audioBlob = await response.blob();
  }

  onProgress?.(100);
  const artworkDataUrl = await fetchImageAsDataUrl(track.artwork);

  const record: OfflineTrackRecord = {
    id: track.id,
    track: {
      ...track,
      artwork: artworkDataUrl || track.artwork,
    },
    audioBlob,
    artworkDataUrl,
    lyrics,
    cachedAt: Date.now(),
    sizeBytes: audioBlob.size,
  };

  const db = await getDb();
  await db.put('offlineTracks', record);
  return record;
}

export async function getAllOfflineTracks(): Promise<OfflineTrackRecord[]> {
  const db = await getDb();
  const list = await db.getAll('offlineTracks');
  return list.sort((a, b) => b.cachedAt - a.cachedAt);
}

export async function getOfflineTrack(id: string): Promise<OfflineTrackRecord | undefined> {
  const db = await getDb();
  const offline = await db.get('offlineTracks', id);
  if (offline) return offline;
  return await db.get('localScannedTracks', id);
}

export async function removeOfflineTrack(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('offlineTracks', id);
}

export async function saveLocalScannedRecord(record: OfflineTrackRecord): Promise<void> {
  const db = await getDb();
  await db.put('localScannedTracks', record);
}

export async function getAllLocalScannedRecords(): Promise<OfflineTrackRecord[]> {
  const db = await getDb();
  const list = await db.getAll('localScannedTracks');
  return list.sort((a, b) => b.cachedAt - a.cachedAt);
}

export async function removeLocalScannedRecord(id: string): Promise<void> {
  const db = await getDb();
  await db.delete('localScannedTracks', id);
}

export async function saveCustomLyricsOffline(lyrics: SyncedLyricsResult): Promise<void> {
  const db = await getDb();
  await db.put('customLyrics', lyrics);
  const offline = await db.get('offlineTracks', lyrics.trackId);
  if (offline) {
    offline.lyrics = lyrics;
    await db.put('offlineTracks', offline);
  }
  const local = await db.get('localScannedTracks', lyrics.trackId);
  if (local) {
    local.lyrics = lyrics;
    await db.put('localScannedTracks', local);
  }
}

export async function getCustomLyricsOffline(trackId: string): Promise<SyncedLyricsResult | undefined> {
  const db = await getDb();
  return await db.get('customLyrics', trackId);
}


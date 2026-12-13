import {parseBlob} from 'music-metadata';
import type {LyricLine, OfflineTrackRecord, SyncedLyricsResult, Track} from '../types/music';
import {saveLocalScannedRecord} from './offlineDb';

const SUPPORTED_EXT = /\.(flac|wav|alac|m4a|aac|ogg|opus|mp3)$/i;

export function parseLrcText(lrcText: string | null | undefined): LyricLine[] {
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
      const ms =
        msRaw.length === 3
          ? parseInt(msRaw, 10)
          : msRaw.length === 2
          ? parseInt(msRaw, 10) * 10
          : parseInt(msRaw, 10) * 100;
      lines.push({timeMs: mins * 60000 + secs * 1000 + ms, text});
    }
  }
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

function uint8ToDataUrl(data: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < data.length; i += chunkSize) {
    binary += String.fromCharCode(...data.subarray(i, i + chunkSize));
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function computeFileId(file: File): Promise<string> {
  const seed = `${file.name}_${file.size}_${file.lastModified}`;
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return `loc_${(hash >>> 0).toString(16)}`;
}

export async function scanLocalAudioFiles(
  fileList: FileList | File[],
  onItemScanned?: (done: number, total: number, currentName: string) => void
): Promise<OfflineTrackRecord[]> {
  const allFiles = Array.from(fileList);
  const audioFiles = allFiles.filter((f) => SUPPORTED_EXT.test(f.name) || f.type.startsWith('audio/'));
  const lrcMap = new Map<string, string>();
  for (const f of allFiles) {
    if (f.name.toLowerCase().endsWith('.lrc')) {
      const stem = f.name.replace(/\.lrc$/i, '').toLowerCase();
      lrcMap.set(stem, await f.text());
    }
  }
  const results: OfflineTrackRecord[] = [];

  for (let i = 0; i < audioFiles.length; i++) {
    const file = audioFiles[i];
    onItemScanned?.(i + 1, audioFiles.length, file.name);

    try {
      const id = await computeFileId(file);
      const ext = file.name.split('.').pop()?.toUpperCase() || 'AUDIO';
      const baseTitle = file.name.replace(/\.[^/.]+$/, '');

      let title = baseTitle;
      let artist = '本地曲库';
      let album = '本地设备扫描';
      let duration = 0;
      let genre = '本地无损';
      let sampleRate: number | undefined;
      let bitsPerSample: number | undefined;
      let bitrate: number | undefined;
      let lossless = ['FLAC', 'WAV', 'ALAC'].includes(ext);
      let artworkDataUrl: string | undefined;
      let embeddedLyricsText: string | undefined;

      try {
        const meta = await parseBlob(file, {duration: true, skipCovers: false});
        if (meta.common.title) title = meta.common.title;
        if (meta.common.artist || meta.common.albumArtist) {
          artist = meta.common.artist || meta.common.albumArtist || artist;
        }
        if (meta.common.album) album = meta.common.album;
        if (meta.common.genres && meta.common.genres[0]) genre = meta.common.genres[0];
        if (meta.format.duration) duration = Math.round(meta.format.duration);
        if (meta.format.sampleRate) sampleRate = meta.format.sampleRate;
        if (meta.format.bitsPerSample) bitsPerSample = meta.format.bitsPerSample;
        if (meta.format.bitrate) bitrate = Math.round(meta.format.bitrate);
        if (typeof meta.format.lossless === 'boolean') lossless = meta.format.lossless;

        if (meta.common.picture && meta.common.picture.length > 0) {
          const pic = meta.common.picture[0];
          artworkDataUrl = uint8ToDataUrl(pic.data, pic.format || 'image/jpeg');
        }

        if (meta.common.lyrics && meta.common.lyrics.length > 0) {
          const lyr = meta.common.lyrics[0] as unknown;
          if (typeof lyr === 'string') embeddedLyricsText = lyr;
          else if (lyr && typeof lyr === 'object' && 'text' in lyr) {
            embeddedLyricsText = String((lyr as {text?: string}).text || '');
          }
        }
      } catch {
        // Fallback to Audio element duration probe if metadata block is non-standard
      }

      if (!embeddedLyricsText) {
        const companionLrc = lrcMap.get(baseTitle.toLowerCase());
        if (companionLrc) embeddedLyricsText = companionLrc;
      }

      const track: Track = {
        id,
        source: 'local',
        sourceId: file.name,
        title,
        artist,
        album,
        duration,
        genre,
        artwork: artworkDataUrl,
        streamUrl: `indexeddb://${id}`,
        format: ext,
        sampleRate,
        bitsPerSample,
        bitrate,
        lossless,
        fileSize: file.size,
        embeddedLyrics: embeddedLyricsText,
        addedAt: Date.now(),
      };

      const parsedLrc = parseLrcText(embeddedLyricsText);
      const lyrics: SyncedLyricsResult | undefined = embeddedLyricsText
        ? {
            trackId: id,
            source: 'embedded',
            instrumental: false,
            syncedLyrics: parsedLrc.length > 0 ? embeddedLyricsText : null,
            plainLyrics: embeddedLyricsText,
            lines: parsedLrc,
          }
        : undefined;

      const record: OfflineTrackRecord = {
        id,
        track,
        audioBlob: file,
        artworkDataUrl,
        lyrics,
        cachedAt: Date.now(),
        sizeBytes: file.size,
      };

      await saveLocalScannedRecord(record);
      results.push(record);
    } catch {
      // Continue scanning next file
    }
  }

  return results;
}

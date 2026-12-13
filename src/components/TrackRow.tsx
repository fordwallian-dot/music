import React from 'react';
import {CheckCircle2, Download, Heart, ListPlus, Loader2, Play, Pause, Trash2} from 'lucide-react';
import type {Track} from '../types/music';
import {CoverArt} from './CoverArt';

interface TrackRowProps {
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  isOfflineCached: boolean;
  downloadProgress?: number;
  onPlay: (track: Track) => void;
  onToggleLike: (track: Track) => void;
  onDownloadOffline: (track: Track) => void;
  onAddToPlaylist: (track: Track) => void;
  onRemoveFromView?: (track: Track) => void;
  removeLabel?: string;
}

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatAudioSpec(track: Track): string {
  const parts: string[] = [track.format || 'AUDIO'];
  if (track.bitsPerSample && track.sampleRate) {
    const khz = Number((track.sampleRate / 1000).toFixed(1));
    parts.push(`${track.bitsPerSample}bit/${khz}kHz`);
  } else if (track.sampleRate) {
    const khz = Number((track.sampleRate / 1000).toFixed(1));
    parts.push(`${khz}kHz`);
  }
  if (track.duration > 0) {
    parts.push(formatDuration(track.duration));
  }
  return parts.join(' · ');
}

export const TrackRow: React.FC<TrackRowProps> = ({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  isOfflineCached,
  downloadProgress,
  onPlay,
  onToggleLike,
  onDownloadOffline,
  onAddToPlaylist,
  onRemoveFromView,
  removeLabel = '移除',
}) => {
  const isDownloading = typeof downloadProgress === 'number' && downloadProgress >= 0 && downloadProgress < 100;

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2 rounded-xl transition-colors border-b border-white/[0.04] last:border-b-0 ${
        isCurrent ? 'bg-white/[0.07]' : 'hover:bg-white/[0.04]'
      }`}
    >
      {/* Index / Play trigger */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        aria-label={isCurrent && isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`}
        className="min-w-[44px] min-h-[44px] flex items-center justify-center shrink-0 cursor-pointer"
      >
        <div className="relative w-11 h-11 rounded-lg overflow-hidden shrink-0">
          <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="sm" />
          <div
            className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-white fill-white" />
            ) : (
              <Play className="w-4 h-4 text-white fill-white ml-0.5" />
            )}
          </div>
        </div>
      </button>

      {/* Main Title, Artist & Unboxed Audio Metadata */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        className="flex-1 min-w-0 text-left py-1 cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className="text-sm font-medium truncate"
            style={{color: isCurrent ? 'var(--accent-dynamic)' : '#F4F4F6'}}
          >
            {track.title}
          </span>
        </div>
        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#8E8E9E] truncate">
          <span className="truncate">{track.artist}</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono-num shrink-0">{formatAudioSpec(track)}</span>
          {track.lossless && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#E5A93C] shrink-0">无损</span>
            </>
          )}
        </div>
      </button>

      {/* Track index on desktop */}
      <span className="hidden xl:inline-block w-8 text-right text-xs font-mono-num text-[#686878] shrink-0">
        {String(index + 1).padStart(2, '0')}
      </span>

      {/* Touch-friendly 44x44 action buttons */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? '取消喜欢' : '添加到我喜欢'}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-white transition-colors cursor-pointer"
        >
          <Heart
            className="w-4 h-4"
            style={isLiked ? {color: 'var(--accent-dynamic)', fill: 'var(--accent-dynamic)'} : undefined}
          />
        </button>

        {track.source !== 'local' && (
          <button
            type="button"
            onClick={() => onDownloadOffline(track)}
            disabled={isDownloading || isOfflineCached}
            aria-label={isOfflineCached ? '已离线缓存' : '离线下载'}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-white disabled:opacity-90 transition-colors cursor-pointer"
          >
            {isDownloading ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[#E5A93C]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {downloadProgress}%
              </span>
            ) : isOfflineCached ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onAddToPlaylist(track)}
          aria-label="添加到歌单"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-white transition-colors cursor-pointer"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {onRemoveFromView && (
          <button
            type="button"
            onClick={() => onRemoveFromView(track)}
            aria-label={removeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-rose-400 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};

import React, {useEffect, useRef, useState} from 'react';
import {
  CheckCircle2,
  Download,
  Heart,
  ListEnd,
  ListPlus,
  ListStart,
  Loader2,
  MoreHorizontal,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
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
  onPlayNext?: (track: Track) => void;
  onAddToQueue?: (track: Track) => void;
  onRemoveFromView?: (track: Track) => void;
  removeLabel?: string;
  resolvedCategory?: string;
  categoryOptions?: readonly string[];
  onChangeCategory?: (track: Track, category: string) => void;
}

export function formatDuration(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${String(secs).padStart(2, '0')}`;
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
  onPlayNext,
  onAddToQueue,
  onRemoveFromView,
  removeLabel = '移除',
  resolvedCategory,
  categoryOptions,
  onChangeCategory,
}) => {
  const isDownloading = typeof downloadProgress === 'number' && downloadProgress >= 0 && downloadProgress < 100;
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <div
      className={`group flex items-center gap-3 px-2 sm:px-4 py-1.5 rounded-md transition-colors ${
        isCurrent ? 'bg-white/[0.1]' : 'hover:bg-white/[0.08]'
      }`}
    >
      {/* Column 1: Spotify Track Number -> Play/Pause on Hover / Green Equalizer Bars when Playing */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        aria-label={isCurrent && isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`}
        className="hidden sm:flex w-8 min-h-[44px] items-center justify-center shrink-0 cursor-pointer"
      >
        {isCurrent && isPlaying ? (
          <>
            <span className="flex items-end gap-[2px] h-3.5 group-hover:hidden" aria-hidden="true">
              <span className="w-[3px] h-full bg-[#1ED760] rounded-xs eq-bar-1" />
              <span className="w-[3px] h-full bg-[#1ED760] rounded-xs eq-bar-2" />
              <span className="w-[3px] h-full bg-[#1ED760] rounded-xs eq-bar-3" />
            </span>
            <Pause className="w-4 h-4 text-[#1ED760] fill-[#1ED760] hidden group-hover:block" />
          </>
        ) : (
          <>
            <span
              className={`text-sm font-mono-num group-hover:hidden ${
                isCurrent ? 'text-[#1ED760] font-semibold' : 'text-[#B3B3B3]'
              }`}
            >
              {index + 1}
            </span>
            <Play className="w-4 h-4 text-white fill-white hidden group-hover:block" />
          </>
        )}
      </button>

      {/* Column 2: Cover + Title + Artist (and inline spec on mobile) */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        className="flex-1 min-w-0 flex items-center gap-3 text-left py-1 cursor-pointer"
      >
        <div className="relative w-10 h-10 rounded overflow-hidden shrink-0">
          <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="sm" />
          <div
            className={`sm:hidden absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
              isCurrent ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {isCurrent && isPlaying ? (
              <Pause className="w-4 h-4 text-[#1ED760] fill-[#1ED760]" />
            ) : (
              <Play className="w-4 h-4 text-white fill-white ml-0.5" />
            )}
          </div>
        </div>

        <div className="min-w-0 flex-1">
          <p
            className={`text-sm font-medium truncate ${
              isCurrent ? 'text-[#1ED760]' : 'text-white'
            }`}
          >
            {track.title}
          </p>
          <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
            <span>{track.artist}</span>
            <span className="md:hidden"> · {formatAudioSpec(track)}</span>
            {track.lossless && <span className="md:hidden text-[#1ED760]"> · 无损</span>}
          </p>
        </div>
      </button>

      {/* Column 3: Album & Lossless Spec (Desktop) */}
      <div className="hidden md:flex flex-col min-w-0 w-48 lg:w-64 pr-2">
        <span className="text-xs text-[#B3B3B3] truncate">{track.album}</span>
        <span className="text-[11px] font-mono-num text-[#7C7C7C] truncate">
          {formatAudioSpec(track)}
          {track.lossless ? ' · 无损' : ''}
        </span>
      </div>

      {/* Column 4: Touch-friendly Actions + Duration */}
      <div className="flex items-center shrink-0">
        {onChangeCategory && categoryOptions && (
          <select
            value={track.category || ''}
            onChange={(e) => onChangeCategory(track, e.target.value)}
            onClick={(e) => e.stopPropagation()}
            aria-label="设置歌曲分类"
            title={`当前分类：${resolvedCategory || '自动'}`}
            className="inline-block mr-0.5 sm:mr-1 max-w-[76px] sm:max-w-none rounded-full bg-white/[0.08] hover:bg-white/[0.16] border border-white/10 px-1.5 sm:px-2.5 py-1 text-[10px] sm:text-[11px] text-[#D4D4D4] focus:outline-none focus:border-[#1ED760] cursor-pointer"
          >
            <option value="" className="bg-[#282828] text-white">
              {resolvedCategory ? `自动(${resolvedCategory})` : '自动分类'}
            </option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat} className="bg-[#282828] text-white">
                {cat}
              </option>
            ))}
          </select>
        )}

        {onPlayNext && (
          <button
            type="button"
            onClick={() => onPlayNext(track)}
            aria-label="下一首播放"
            title="下一首播放"
            className="hidden sm:flex min-w-[38px] min-h-[44px] items-center justify-center text-[#B3B3B3] hover:text-[#1ED760] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-colors cursor-pointer"
          >
            <ListStart className="w-4 h-4" />
          </button>
        )}

        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? '取消喜欢' : '添加到我喜欢的音乐'}
          className={`min-w-[40px] sm:min-w-[44px] min-h-[44px] flex items-center justify-center transition-colors cursor-pointer ${
            isLiked
              ? 'text-[#1ED760] opacity-100'
              : 'text-[#B3B3B3] hover:text-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100'
          }`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#1ED760]' : ''}`} />
        </button>

        {track.source !== 'local' && (
          <button
            type="button"
            onClick={() => onDownloadOffline(track)}
            disabled={isDownloading || isOfflineCached}
            aria-label={isOfflineCached ? '已离线缓存' : '离线下载'}
            className={`hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center transition-colors cursor-pointer ${
              isOfflineCached || isDownloading
                ? 'opacity-100'
                : 'text-[#B3B3B3] hover:text-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            {isDownloading ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[#1ED760]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {downloadProgress}%
              </span>
            ) : isOfflineCached ? (
              <CheckCircle2 className="w-4 h-4 text-[#1ED760]" />
            ) : (
              <Download className="w-4 h-4" />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={() => onAddToPlaylist(track)}
          aria-label="添加到歌单"
          className="hidden sm:flex min-w-[44px] min-h-[44px] items-center justify-center text-[#B3B3B3] hover:text-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-colors cursor-pointer"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {(onPlayNext || onAddToQueue || track.source !== 'local') && (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
              aria-label="更多曲目操作"
              title="队列与更多操作"
              className="min-w-[40px] min-h-[44px] flex items-center justify-center text-[#B3B3B3] hover:text-white sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-10 z-30 w-44 rounded-xl bg-[#282828] border border-white/10 shadow-2xl py-1.5 text-xs"
              >
                {onPlayNext && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onPlayNext(track);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-white hover:bg-white/10 cursor-pointer"
                  >
                    <ListStart className="w-4 h-4 text-[#1ED760]" />
                    <span>下一首播放</span>
                  </button>
                )}
                {onAddToQueue && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onAddToQueue(track);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-white hover:bg-white/10 cursor-pointer"
                  >
                    <ListEnd className="w-4 h-4 text-[#B3B3B3]" />
                    <span>加入播放队列</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onAddToPlaylist(track);
                  }}
                  className="sm:hidden w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-white hover:bg-white/10 cursor-pointer"
                >
                  <ListPlus className="w-4 h-4 text-[#B3B3B3]" />
                  <span>添加到歌单</span>
                </button>
                {track.source !== 'local' && !isOfflineCached && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDownloadOffline(track);
                    }}
                    className="sm:hidden w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-white hover:bg-white/10 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#B3B3B3]" />
                    <span>离线缓存</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        {onRemoveFromView && (
          <button
            type="button"
            onClick={() => onRemoveFromView(track)}
            aria-label={removeLabel}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#B3B3B3] hover:text-rose-400 sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-colors cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        )}

        <span className="hidden sm:inline-block w-12 text-right text-xs font-mono-num text-[#B3B3B3] pr-1">
          {track.duration > 0 ? formatDuration(track.duration) : '--:--'}
        </span>
      </div>
    </div>
  );
};

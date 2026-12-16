import React, {useEffect, useRef, useState} from 'react';
import {
  Check,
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
  selectable?: boolean;
  selected?: boolean;
  onToggleSelect?: (track: Track) => void;
  /** 窄卡片场景：隐藏桌面端专辑/规格列，给标题留出空间 */
  compact?: boolean;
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

function isHiResTrack(track: Track): boolean {
  return Boolean(track.lossless || /flac|wav|ape|dsf|dff/i.test(track.format || ''));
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
  selectable = false,
  selected = false,
  onToggleSelect,
  compact = false,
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
      className={`group flex items-center gap-2 sm:gap-3 px-2 sm:px-3 py-1.5 rounded-2xl transition-colors ${
        selected
          ? 'bg-[var(--vp-soft)] ring-1 ring-[var(--vp-primary)]/40'
          : isCurrent
            ? 'bg-[var(--vp-soft)]'
            : 'hover:bg-[var(--vp-surface-2)]'
      }`}
    >
      {selectable && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleSelect?.(track);
          }}
          aria-label={selected ? `取消选择 ${track.title}` : `选择 ${track.title}`}
          className="w-7 min-h-[44px] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <span
            className="w-4 h-4 rounded flex items-center justify-center transition-colors"
            style={
              selected
                ? {background: 'var(--vp-primary)', border: '1px solid var(--vp-primary)', color: '#fff'}
                : {border: '1px solid var(--vp-text-3)', background: 'transparent'}
            }
          >
            {selected && <Check className="w-3 h-3 stroke-[3]" />}
          </span>
        </button>
      )}
      {/* 桌面端序号 / 播放状态 */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        aria-label={isCurrent && isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`}
        className="hidden md:flex w-7 min-h-[44px] items-center justify-center shrink-0 cursor-pointer"
      >
        {isCurrent && isPlaying ? (
          <>
            <span className="flex items-end gap-[2px] h-3.5 group-hover:hidden" aria-hidden="true">
              <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-1" />
              <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-2" />
              <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-3" />
            </span>
            <Pause className="w-4 h-4 text-[var(--vp-primary)] fill-[var(--vp-primary)] hidden group-hover:block" />
          </>
        ) : (
          <>
            <span
              className={`text-xs font-mono-num group-hover:hidden ${
                isCurrent ? 'text-[var(--vp-primary)] font-semibold' : 'text-[var(--vp-text-3)]'
              }`}
            >
              {index + 1}
            </span>
            <Play className="w-4 h-4 text-[var(--vp-primary)] fill-[var(--vp-primary)] hidden group-hover:block" />
          </>
        )}
      </button>

      {/* 封面 + 标题 + 歌手 */}
      <button
        type="button"
        onClick={() => onPlay(track)}
        className="flex-1 min-w-0 flex items-center gap-3 text-left py-0.5 cursor-pointer"
      >
        <div className="relative w-[52px] h-[52px] rounded-[14px] overflow-hidden shrink-0 shadow-sm">
          <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="sm" />
          {isCurrent && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
              {isPlaying ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
            </span>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <p
              className={`text-[15px] font-medium leading-[1.35] truncate ${
                isCurrent ? 'text-[var(--vp-primary)]' : 'text-[var(--vp-text)]'
              }`}
            >
              {track.title}
            </p>
            {isHiResTrack(track) && <span className="vp-badge-sq">SQ</span>}
          </div>
          <p className="text-xs leading-[1.4] text-[var(--vp-text-2)] truncate mt-0.5">
            <span>{track.artist}</span>
            <span className="md:hidden"> · {formatAudioSpec(track)}</span>
          </p>
        </div>
      </button>

      {/* 专辑与音频规格（桌面端） */}
      {!compact && (
        <div className="hidden lg:flex flex-col min-w-0 w-44 xl:w-56 pr-2">
          <span className="text-xs text-[var(--vp-text-2)] truncate">{track.album}</span>
          <span className="text-[11px] font-mono-num text-[var(--vp-text-3)] truncate">
            {formatAudioSpec(track)}
          </span>
        </div>
      )}

      {/* 操作区 */}
      <div className="flex items-center shrink-0">
        {onChangeCategory && categoryOptions && (
          <select
            value={track.category || ''}
            onChange={(e) => onChangeCategory(track, e.target.value)}
            onClick={(e) => e.stopPropagation()}
            aria-label="设置歌曲分类"
            title={`当前分类：${resolvedCategory || '自动'}`}
            className="hidden md:inline-block mr-1 max-w-[104px] rounded-full bg-[var(--vp-surface-2)] hover:bg-[var(--vp-surface-3)] border border-[var(--vp-border)] px-2.5 py-1 text-[11px] text-[var(--vp-text-2)] focus:outline-none focus:border-[var(--vp-primary)] cursor-pointer"
          >
            <option value="" style={{background: 'var(--vp-surface)', color: 'var(--vp-text)'}}>
              {resolvedCategory ? `自动(${resolvedCategory})` : '自动分类'}
            </option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat} style={{background: 'var(--vp-surface)', color: 'var(--vp-text)'}}>
                {cat}
              </option>
            ))}
          </select>
        )}

        {onPlayNext && !compact && (
          <button
            type="button"
            onClick={() => onPlayNext(track)}
            aria-label="下一首播放"
            title="下一首播放"
            className="hidden sm:flex min-w-[36px] min-h-[44px] items-center justify-center text-[var(--vp-text-3)] hover:text-[var(--vp-primary)] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <ListStart className="w-4 h-4" />
          </button>
        )}

        {!compact && (
          <button
            type="button"
            onClick={() => onToggleLike(track)}
            aria-label={isLiked ? '取消喜欢' : '添加到我喜欢的音乐'}
            className={`min-w-[38px] sm:min-w-[42px] min-h-[44px] hidden sm:flex items-center justify-center transition-colors cursor-pointer ${
              isLiked
                ? 'text-[var(--vp-primary)] opacity-100'
                : 'text-[var(--vp-text-3)] hover:text-[var(--vp-primary)] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            <Heart className={`w-[18px] h-[18px] ${isLiked ? 'fill-current' : ''}`} />
          </button>
        )}

        {!compact && track.source !== 'local' && (
          <button
            type="button"
            onClick={() => onDownloadOffline(track)}
            disabled={isDownloading || isOfflineCached}
            aria-label={isOfflineCached ? '已离线缓存' : '离线下载'}
            className={`hidden sm:flex min-w-[42px] min-h-[44px] items-center justify-center transition-colors cursor-pointer ${
              isOfflineCached || isDownloading
                ? 'opacity-100'
                : 'text-[var(--vp-text-3)] hover:text-[var(--vp-primary)] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100'
            }`}
          >
            {isDownloading ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono-num text-[var(--vp-primary)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {downloadProgress}%
              </span>
            ) : isOfflineCached ? (
              <CheckCircle2 className="w-[18px] h-[18px] text-[var(--vp-accent)]" />
            ) : (
              <Download className="w-[18px] h-[18px]" />
            )}
          </button>
        )}

        {!compact && (
          <button
            type="button"
            onClick={() => onAddToPlaylist(track)}
            aria-label="添加到歌单"
            className="hidden sm:flex min-w-[42px] min-h-[44px] items-center justify-center text-[var(--vp-text-3)] hover:text-[var(--vp-primary)] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <ListPlus className="w-[18px] h-[18px]" />
          </button>
        )}

        {onRemoveFromView && (
          <button
            type="button"
            onClick={() => onRemoveFromView(track)}
            aria-label={removeLabel}
            title={removeLabel}
            className="hidden sm:flex min-w-[42px] min-h-[44px] items-center justify-center text-[var(--vp-text-3)] hover:text-[var(--vp-danger)] sm:opacity-0 sm:group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <Trash2 className="w-[18px] h-[18px]" />
          </button>
        )}

        <span className="block w-[44px] sm:w-[52px] text-right text-xs font-mono-num text-[var(--vp-text-2)] pr-1">
          {track.duration > 0 ? formatDuration(track.duration) : '--:--'}
        </span>

        {(onPlayNext || onAddToQueue || track.source !== 'local' || onRemoveFromView) && (
          <div ref={menuRef} className="relative">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((v) => !v);
              }}
              aria-label="更多曲目操作"
              title="队列与更多操作"
              className="min-w-[36px] min-h-[44px] flex items-center justify-center text-[var(--vp-text-3)] hover:text-[var(--vp-primary)] transition-colors cursor-pointer"
            >
              <MoreHorizontal className="w-[18px] h-[18px]" />
            </button>

            {menuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-10 z-30 w-44 rounded-2xl py-1.5 text-xs shadow-xl border border-[var(--vp-border)]"
                style={{background: 'var(--vp-surface)', boxShadow: 'var(--vp-shadow-lg)'}}
              >
                {onPlayNext && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onPlayNext(track);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-text)] hover:bg-[var(--vp-surface-2)] cursor-pointer"
                  >
                    <ListStart className="w-4 h-4 vp-pt" />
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
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-text)] hover:bg-[var(--vp-surface-2)] cursor-pointer"
                  >
                    <ListEnd className="w-4 h-4 vp-t3" />
                    <span>加入播放队列</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleLike(track);
                  }}
                  className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-text)] hover:bg-[var(--vp-surface-2)] cursor-pointer ${compact ? '' : 'sm:hidden'}`}
                >
                  <Heart className={`w-4 h-4 vp-pt ${isLiked ? 'fill-current' : ''}`} />
                  <span>{isLiked ? '取消喜欢' : '喜欢'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onAddToPlaylist(track);
                  }}
                  className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-text)] hover:bg-[var(--vp-surface-2)] cursor-pointer ${compact ? '' : 'sm:hidden'}`}
                >
                  <ListPlus className="w-4 h-4 vp-t3" />
                  <span>添加到歌单</span>
                </button>
                {track.source !== 'local' && !isOfflineCached && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onDownloadOffline(track);
                    }}
                    className={`w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-text)] hover:bg-[var(--vp-surface-2)] cursor-pointer ${compact ? '' : 'sm:hidden'}`}
                  >
                    <Download className="w-4 h-4 vp-t3" />
                    <span>离线缓存</span>
                  </button>
                )}
                {onRemoveFromView && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onRemoveFromView(track);
                    }}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[var(--vp-danger)] hover:bg-[var(--vp-surface-2)] cursor-pointer border-t border-[var(--vp-border)] mt-1"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>{removeLabel}</span>
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

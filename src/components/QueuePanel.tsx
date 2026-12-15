import React from 'react';
import {
  ArrowUpToLine,
  ChevronDown,
  ChevronUp,
  ListMusic,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  Trash2,
  X,
} from 'lucide-react';
import type {PlayMode, Track} from '../types/music';
import {CoverArt} from './CoverArt';
import {formatAudioSpec, formatDuration} from './TrackRow';

interface QueuePanelProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  playMode: PlayMode;
  manualQueue: Track[];
  upcomingContextTracks: Track[];
  contextLabel: string;
  onTogglePlay: () => void;
  onCyclePlayMode: () => void;
  onPlayManual: (track: Track, index: number) => void;
  onPlayContext: (track: Track) => void;
  onMoveManual: (index: number, delta: -1 | 1) => void;
  onRemoveManual: (index: number) => void;
  onClearManual: () => void;
  onPromoteToNext: (track: Track) => void;
  onRemoveContextTrack: (trackId: string) => void;
  onClearUpcoming: () => void;
}

const PLAY_MODE_META: Record<PlayMode, {label: string; Icon: React.FC<{className?: string}>}> = {
  'repeat-all': {label: '列表循环', Icon: Repeat},
  'repeat-one': {label: '单曲循环', Icon: Repeat1},
  shuffle: {label: '随机播放', Icon: Shuffle},
  sequence: {label: '顺序播放', Icon: ListMusic},
};

export const QueuePanel: React.FC<QueuePanelProps> = ({
  currentTrack,
  isPlaying,
  playMode,
  manualQueue,
  upcomingContextTracks,
  contextLabel,
  onTogglePlay,
  onCyclePlayMode,
  onPlayManual,
  onPlayContext,
  onMoveManual,
  onRemoveManual,
  onClearManual,
  onPromoteToNext,
  onRemoveContextTrack,
  onClearUpcoming,
}) => {
  const {label: modeLabel, Icon: ModeIcon} = PLAY_MODE_META[playMode];
  const totalUpcoming = manualQueue.length + upcomingContextTracks.length;

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* 概览与播放模式 */}
      <div className="flex items-center justify-between gap-2 px-1 pb-3">
        <span className="text-xs font-medium vp-t2">待播 {totalUpcoming} 首</span>
        <button type="button" onClick={onCyclePlayMode} className="vp-chip">
          <ModeIcon className="w-3.5 h-3.5 vp-pt" />
          <span>{modeLabel}</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto space-y-5 pr-0.5">
        {/* 正在播放 */}
        <section className="space-y-2">
          <p className="text-xs font-semibold vp-t2 px-1">正在播放</p>
          {currentTrack ? (
            <div
              className="flex items-center gap-3 p-2.5 rounded-2xl"
              style={{background: 'var(--vp-soft)', border: '1px solid color-mix(in srgb, var(--vp-primary) 20%, var(--vp-border))'}}
            >
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={isPlaying ? '暂停当前歌曲' : '播放当前歌曲'}
                className="relative w-12 h-12 rounded-[14px] overflow-hidden shrink-0 cursor-pointer group"
              >
                <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full" size="sm" />
                <span className="absolute inset-0 bg-black/45 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  {isPlaying ? (
                    <Pause className="w-4 h-4 text-white fill-white" />
                  ) : (
                    <Play className="w-4 h-4 text-white fill-white ml-0.5" />
                  )}
                </span>
              </button>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold vp-pt truncate">{currentTrack.title}</p>
                <p className="text-xs vp-t2 truncate">
                  {currentTrack.artist} · {formatAudioSpec(currentTrack)}
                </p>
              </div>
              {isPlaying && (
                <span className="flex items-end gap-[2px] h-3.5 pr-1 shrink-0" aria-hidden="true">
                  <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-1" />
                  <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-2" />
                  <span className="w-[3px] h-full bg-[var(--vp-primary)] rounded-xs eq-bar-3" />
                </span>
              )}
            </div>
          ) : (
            <div className="rounded-2xl px-3 py-4 text-center text-xs vp-t3" style={{background: 'var(--vp-surface-2)'}}>
              当前暂无播放曲目
            </div>
          )}
        </section>

        {/* 插队队列 */}
        {manualQueue.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <p className="text-xs font-semibold vp-t1">优先播放（插队）</p>
                <span
                  className="px-1.5 py-0.5 rounded-md vp-pt text-[10px] font-mono-num font-bold"
                  style={{background: 'var(--vp-soft)'}}
                >
                  {manualQueue.length}
                </span>
              </div>
              <button type="button" onClick={onClearManual} className="text-[11px] font-semibold vp-t2 hover:text-[var(--vp-primary)] cursor-pointer">
                清空插队
              </button>
            </div>
            <div className="space-y-1">
              {manualQueue.map((t, idx) => (
                <div
                  key={`manual_${t.id}_${idx}`}
                  className="group flex items-center gap-2 px-2 py-1.5 rounded-2xl transition-colors hover:bg-[var(--vp-surface-2)]"
                  style={{background: 'var(--vp-surface-2)'}}
                >
                  <button
                    type="button"
                    onClick={() => onPlayManual(t, idx)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0">
                      <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold vp-t1 truncate">{t.title}</p>
                      <p className="text-[11px] vp-t2 truncate">{t.artist}</p>
                    </div>
                  </button>
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onMoveManual(idx, -1)}
                      aria-label="上移"
                      title="上移"
                      className="w-7 h-7 flex items-center justify-center vp-t3 hover:text-[var(--vp-primary)] disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === manualQueue.length - 1}
                      onClick={() => onMoveManual(idx, 1)}
                      aria-label="下移"
                      title="下移"
                      className="w-7 h-7 flex items-center justify-center vp-t3 hover:text-[var(--vp-primary)] disabled:opacity-25 cursor-pointer"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveManual(idx)}
                      aria-label="移出优先队列"
                      title="移出队列"
                      className="w-7 h-7 flex items-center justify-center vp-t3 hover:text-[var(--vp-danger)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 后续待播 */}
        <section className="space-y-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <p className="text-xs font-semibold vp-t2 truncate">
              {playMode === 'shuffle' ? `随机待播 · ${contextLabel}` : `接下来来自「${contextLabel}」`}
            </p>
            {upcomingContextTracks.length > 0 && (
              <button
                type="button"
                onClick={onClearUpcoming}
                className="inline-flex items-center gap-1 text-[11px] font-semibold vp-t2 hover:text-[var(--vp-primary)] shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" />
                <span>清空待播</span>
              </button>
            )}
          </div>

          {upcomingContextTracks.length === 0 ? (
            <div className="rounded-2xl px-3 py-8 text-center space-y-1" style={{background: 'var(--vp-surface-2)'}}>
              <p className="text-xs font-medium vp-t2">暂无后续待播曲目</p>
              <p className="text-[11px] vp-t3">可在任意歌曲右侧菜单点击「下一首播放」随时插队</p>
            </div>
          ) : (
            <div className="space-y-0.5">
              {upcomingContextTracks.map((t, idx) => (
                <div
                  key={`ctx_${t.id}_${idx}`}
                  className="group flex items-center gap-2 px-2 py-1.5 rounded-2xl hover:bg-[var(--vp-surface-2)] transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => onPlayContext(t)}
                    className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span className="w-4 text-[11px] font-mono-num vp-t3 text-center shrink-0">{idx + 1}</span>
                    <div className="w-10 h-10 rounded-xl overflow-hidden shrink-0">
                      <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold vp-t1 truncate">{t.title}</p>
                      <p className="text-[11px] vp-t2 truncate">
                        {t.artist}
                        {t.duration > 0 ? ` · ${formatDuration(t.duration)}` : ''}
                      </p>
                    </div>
                  </button>
                  <div className="flex items-center shrink-0">
                    <button
                      type="button"
                      onClick={() => onPromoteToNext(t)}
                      aria-label="移至下一首播放"
                      title="设为下一首播放"
                      className="w-7 h-7 flex items-center justify-center vp-t3 hover:text-[var(--vp-primary)] cursor-pointer"
                    >
                      <ArrowUpToLine className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveContextTrack(t.id)}
                      aria-label="从待播列表移除"
                      title="移出待播"
                      className="w-7 h-7 flex items-center justify-center vp-t3 hover:text-[var(--vp-danger)] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

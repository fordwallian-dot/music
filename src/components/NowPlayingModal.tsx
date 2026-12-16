import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Disc3,
  Download,
  FileText,
  Heart,
  ListMusic,
  Loader2,
  Mic2,
  Moon,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Search,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Volume2,
  X,
} from 'lucide-react';
import {audioEngine} from '../services/audioEngine';
import {parseLrcText} from '../services/localScanner';
import type {LyricCandidate, PlayMode, SyncedLyricsResult, Track} from '../types/music';
import {CoverArt} from './CoverArt';
import {EqualizerPanel} from './EqualizerPanel';
import {formatSleepCountdown, type SleepTimerMode} from './SleepTimerModal';
import {formatAudioSpec, formatDuration} from './TrackRow';

interface NowPlayingModalProps {
  open: boolean;
  initialTab?: 'cover' | 'lyrics' | 'eq';
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playMode: PlayMode;
  isLiked: boolean;
  isOfflineCached: boolean;
  downloadProgress?: number;
  lyrics: SyncedLyricsResult | null;
  lyricsLoading: boolean;
  eqGains: number[];
  eqPresetId: string;
  sleepTimerMode?: SleepTimerMode;
  sleepTimerRemainingSec?: number;
  onClose: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onCyclePlayMode: () => void;
  onToggleLike: (track: Track) => void;
  onDownloadOffline: (track: Track) => void;
  onSelectEqPreset: (presetId: string, gains: number[]) => void;
  onChangeEqBand: (idx: number, val: number) => void;
  onOpenQueue: () => void;
  onOpenSleepTimer?: () => void;
  onBindCustomLyrics: (trackId: string, syncedLyrics: string | null, plainLyrics: string | null) => Promise<void>;
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  open,
  initialTab = 'cover',
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  playMode,
  isLiked,
  isOfflineCached,
  downloadProgress,
  lyrics,
  lyricsLoading,
  eqGains,
  eqPresetId,
  sleepTimerMode = 'off',
  sleepTimerRemainingSec = 0,
  onClose,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onCyclePlayMode,
  onToggleLike,
  onDownloadOffline,
  onSelectEqPreset,
  onChangeEqBand,
  onOpenQueue,
  onOpenSleepTimer,
  onBindCustomLyrics,
}) => {
  const [mobileTab, setMobileTab] = useState<'cover' | 'lyrics' | 'eq'>(initialTab);
  const [artStyle, setArtStyle] = useState<'cover' | 'vinyl'>('vinyl');
  const [lyricOffsetMs, setLyricOffsetMs] = useState(0);
  const [userScrolling, setUserScrolling] = useState(false);
  const [matcherOpen, setMatcherOpen] = useState(false);
  const [matcherTab, setMatcherTab] = useState<'search' | 'paste'>('search');
  const [lyricQuery, setLyricQuery] = useState('');
  const [candidates, setCandidates] = useState<LyricCandidate[]>([]);
  const [searchingLyrics, setSearchingLyrics] = useState(false);
  const [customLrcInput, setCustomLrcInput] = useState('');

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const scrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (open) {
      setMobileTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (matcherOpen) {
          setMatcherOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, matcherOpen, onClose]);

  useEffect(() => {
    setLyricOffsetMs(0);
    setUserScrolling(false);
    setMatcherOpen(false);
    setCandidates([]);
    setCustomLrcInput('');
    if (track) {
      const cleaned = track.title
        .replace(/^\d{1,3}[\s._-]+(?=\S)/, '')
        .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
        .trim();
      setLyricQuery(cleaned || track.title);
    }
  }, [track?.id]);

  // 实时频谱可视化（DPR 适配 + 主题渐变）
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    const barCount = 36;
    const smoothed = new Float32Array(barCount).fill(0.08);

    const readBarPalette = () => {
      if (typeof window === 'undefined') return {primary: '#7c3aed', accent: '#22c7a7'};
      const styles = getComputedStyle(document.documentElement);
      return {
        primary: styles.getPropertyValue('--vp-primary').trim() || '#7c3aed',
        accent:
          styles.getPropertyValue('--accent-dynamic').trim() ||
          styles.getPropertyValue('--vp-accent').trim() ||
          '#22c7a7',
      };
    };

    let palette = readBarPalette();
    const observer =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            palette = readBarPalette();
          })
        : null;
    observer?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'style'],
    });

    const render = (ts: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const cssW = canvas.clientWidth || 320;
        const cssH = canvas.clientHeight || 36;
        const targetW = Math.floor(cssW * dpr);
        const targetH = Math.floor(cssH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, cssW, cssH);

          const data = audioEngine.getFrequencyData();
          let sum = 0;
          if (data) {
            for (let i = 0; i < Math.min(barCount, data.length); i++) sum += data[i];
          }
          const hasLiveSignal = isPlaying && sum > 0;
          const nowSec = ts * 0.001;

          const gap = 3;
          const barWidth = Math.max(2, (cssW - gap * (barCount - 1)) / barCount);
          const grad = ctx.createLinearGradient(0, 0, cssW, 0);
          grad.addColorStop(0, palette.primary);
          grad.addColorStop(1, palette.accent);
          ctx.fillStyle = grad;

          for (let i = 0; i < barCount; i++) {
            let target = 0.08;
            if (hasLiveSignal && data) {
              target = Math.max(0.08, (data[i % data.length] || 0) / 255);
            } else if (isPlaying) {
              target =
                0.14 +
                0.45 *
                  Math.abs(Math.sin(nowSec * 3.4 + i * 0.35)) *
                  Math.abs(Math.cos(nowSec * 1.8 - i * 0.17));
            }
            smoothed[i] += (target - smoothed[i]) * (isPlaying ? 0.28 : 0.1);
            const norm = smoothed[i];
            const barH = Math.max(3, norm * cssH);
            const x = i * (barWidth + gap);
            const y = cssH - barH;

            ctx.globalAlpha = isPlaying ? 0.36 + norm * 0.6 : 0.2;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, 2.5);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(rafId);
      observer?.disconnect();
    };
  }, [open, isPlaying]);

  const activeLineIndex = useMemo(() => {
    if (!lyrics || lyrics.lines.length === 0) return -1;
    const adjustedMs = currentTime * 1000 + lyricOffsetMs;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (lyrics.lines[i].timeMs <= adjustedMs) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, currentTime, lyricOffsetMs]);

  useEffect(() => {
    if (!open || userScrolling || activeLineIndex < 0) return;
    activeLineRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'center',
    });
  }, [activeLineIndex, open, userScrolling, mobileTab]);

  if (!open || !track) return null;

  const isDownloading =
    typeof downloadProgress === 'number' && downloadProgress >= 0 && downloadProgress < 100;

  const handleManualScroll = () => {
    setUserScrolling(true);
    if (scrollTimerRef.current) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      setUserScrolling(false);
    }, 3200);
  };

  const handleSearchLyrics = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!lyricQuery.trim()) return;
    setSearchingLyrics(true);
    try {
      const res = await fetch(`/api/lyrics/search?q=${encodeURIComponent(lyricQuery.trim())}`);
      if (res.ok) {
        const data = (await res.json()) as {candidates: LyricCandidate[]};
        setCandidates(data.candidates || []);
      }
    } finally {
      setSearchingLyrics(false);
    }
  };

  const openMatcherAndSearch = () => {
    setMatcherOpen(true);
    setMatcherTab('search');
    if (candidates.length === 0 && lyricQuery.trim()) {
      void handleSearchLyrics();
    }
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const handleClosePanelOrStage = () => {
    const isNarrow = typeof window !== 'undefined' && window.innerWidth < 1024;
    if (isNarrow && initialTab === 'cover' && mobileTab !== 'cover') {
      setMobileTab('cover');
    } else {
      onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col overflow-hidden vp-sheet-enter"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        color: 'var(--vp-text)',
        background:
          'linear-gradient(180deg, color-mix(in srgb, var(--accent-dynamic) 32%, var(--vp-bg)) 0%, var(--vp-bg) 50%, var(--vp-surface) 100%)',
      }}
    >
      {/* 顶部栏 */}
      <div className="relative z-10 flex items-center justify-between px-3 sm:px-8 h-14 shrink-0 gap-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="收起播放器"
          title="收起播放器"
          className="vp-icon-btn"
        >
          <ChevronDown className="w-7 h-7" />
        </button>

        <div className="text-center min-w-0 flex-1 px-2">
          <p className="text-[11px] font-semibold vp-t2 truncate">正在播放来自「{track.album}」</p>
          <p className="text-[11px] font-mono-num vp-t3 truncate">{formatAudioSpec(track)}</p>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {onOpenSleepTimer && (
            <button
              type="button"
              onClick={onOpenSleepTimer}
              aria-label="定时关闭"
              title="定时关闭"
              className={`min-w-[44px] min-h-[44px] px-2 rounded-full flex items-center justify-center gap-1 hover:bg-[var(--vp-soft)] cursor-pointer ${
                sleepTimerMode !== 'off' ? 'vp-pt' : 'vp-t2'
              }`}
            >
              <Moon className="w-4 h-4 shrink-0" />
              {sleepTimerMode !== 'off' && (
                <span className="text-[10px] font-mono-num font-bold whitespace-nowrap">
                  {sleepTimerMode === 'end-of-track'
                    ? '本首'
                    : formatSleepCountdown(sleepTimerRemainingSec)}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenQueue}
            aria-label="打开播放队列"
            title="播放队列"
            className="vp-icon-btn"
          >
            <ListMusic className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭全屏播放页"
            title="关闭"
            className="vp-icon-btn"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* 移动端 Tab 切换 */}
      <div className="relative z-10 flex lg:hidden items-center justify-center gap-2 px-4 pt-1 pb-2 shrink-0">
        {(
          [
            {id: 'cover', label: '正在播放'},
            {id: 'lyrics', label: '歌词'},
            {id: 'eq', label: '均衡器'},
          ] as const
        ).map((tab) => {
          const active = mobileTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileTab(tab.id)}
              className={`vp-chip ${active ? 'vp-chip-active' : ''}`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 主内容区 */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-5 sm:px-10 py-3 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* 左：黑胶唱盘 / 封面 + 歌曲信息 */}
        <div
          className={`lg:col-span-5 flex-col items-center justify-center gap-5 ${
            mobileTab === 'cover' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="relative w-[min(68vw,300px)] sm:w-80 lg:w-full lg:max-w-[340px] aspect-square flex items-center justify-center">
            {artStyle === 'vinyl' ? (
              <div
                className={`relative w-full h-full rounded-full flex items-center justify-center shadow-2xl border border-[var(--vp-border)] animate-vinyl-spin ${
                  !isPlaying ? 'vinyl-paused' : ''
                }`}
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, #17131f 0px, #17131f 3px, #262036 4px, #120f1c 6px)',
                }}
              >
                <div className="relative w-[58%] h-[58%] rounded-full overflow-hidden border-[6px] border-black/50 shadow-lg">
                  <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="xl" />
                  <div className="absolute inset-0 m-auto w-4 h-4 rounded-full bg-black border border-white/25" />
                </div>
              </div>
            ) : (
              <div className="w-full h-full rounded-[24px] overflow-hidden shadow-2xl border border-[var(--vp-border)]">
                <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="xl" />
              </div>
            )}

            <button
              type="button"
              onClick={() => setArtStyle((s) => (s === 'vinyl' ? 'cover' : 'vinyl'))}
              title={artStyle === 'vinyl' ? '切换专辑封面' : '切换黑胶唱盘'}
              className="absolute bottom-2 right-2 vp-chip vp-glass"
            >
              <Disc3 className="w-3.5 h-3.5 vp-pt" />
              <span>{artStyle === 'vinyl' ? '封面模式' : '黑胶模式'}</span>
            </button>
          </div>

          <div className="w-full max-w-[360px] space-y-2">
            <div className="flex items-center justify-center gap-3 text-center">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-semibold vp-t1 truncate">{track.title}</h2>
                <p className="mt-0.5 text-sm vp-t2 truncate">{track.artist}</p>
              </div>
              <button
                type="button"
                onClick={() => onToggleLike(track)}
                aria-label="喜欢"
                className={`vp-icon-btn shrink-0 ${isLiked ? 'vp-pt' : ''}`}
              >
                <Heart className={`w-[22px] h-[22px] ${isLiked ? 'fill-current' : ''}`} />
              </button>
            </div>

            <canvas ref={canvasRef} className="w-full h-9 opacity-90" />
          </div>
        </div>

        {/* 右：歌词 / 均衡器 */}
        <div
          className={`lg:col-span-7 h-full min-h-[280px] max-h-[54vh] lg:max-h-[64vh] flex-col ${
            mobileTab === 'lyrics' || mobileTab === 'eq' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* 顶部工具栏 */}
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileTab('lyrics')}
                className={`vp-chip ${mobileTab !== 'eq' ? 'vp-chip-active' : ''}`}
              >
                <Mic2 className="w-3.5 h-3.5" />
                <span>歌词</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('eq')}
                className={`vp-chip ${mobileTab === 'eq' ? 'vp-chip-active' : ''}`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>均衡器</span>
              </button>
            </div>

            {mobileTab !== 'eq' && (
              <div className="flex items-center gap-1.5 ml-auto text-xs">
                {lyrics && lyrics.lines.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v - 500)}
                      className="vp-chip min-h-[30px] px-2.5 font-mono-num"
                    >
                      -0.5s
                    </button>
                    <span className="font-mono-num w-12 text-center vp-t2">
                      {lyricOffsetMs === 0 ? '同步' : `${lyricOffsetMs > 0 ? '+' : ''}${(lyricOffsetMs / 1000).toFixed(1)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v + 500)}
                      className="vp-chip min-h-[30px] px-2.5 font-mono-num"
                    >
                      +0.5s
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => (matcherOpen ? setMatcherOpen(false) : openMatcherAndSearch())}
                  className="vp-chip min-h-[30px] px-3.5"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{matcherOpen ? '返回歌词' : '匹配歌词'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClosePanelOrStage}
                  aria-label="关闭歌词视图"
                  title="关闭歌词"
                  className="vp-icon-btn w-8 h-8"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>

          {mobileTab === 'eq' ? (
            <div className="my-auto overflow-y-auto pr-0.5">
              <EqualizerPanel
                gains={eqGains}
                activePresetId={eqPresetId}
                onSelectPreset={onSelectEqPreset}
                onChangeBand={onChangeEqBand}
                onClose={handleClosePanelOrStage}
                closeLabel="关闭均衡器"
              />
            </div>
          ) : matcherOpen ? (
            <div className="flex-1 min-h-0 flex flex-col rounded-[20px] p-4 space-y-3 shadow-lg vp-card">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMatcherTab('search')}
                    className={`vp-chip ${matcherTab === 'search' ? 'vp-chip-active' : ''}`}
                  >
                    搜词匹配 (LRCLIB)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatcherTab('paste')}
                    className={`vp-chip ${matcherTab === 'paste' ? 'vp-chip-active' : ''}`}
                  >
                    导入 .lrc / 粘贴
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMatcherOpen(false)}
                  aria-label="关闭歌词匹配"
                  className="vp-icon-btn w-8 h-8"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {matcherTab === 'search' ? (
                <>
                  <form onSubmit={handleSearchLyrics} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={lyricQuery}
                      onChange={(e) => setLyricQuery(e.target.value)}
                      placeholder="输入歌名或歌手关键词重新匹配..."
                      className="vp-input flex-1 rounded-full min-h-[42px] text-xs"
                    />
                    <button
                      type="submit"
                      disabled={searchingLyrics}
                      className="vp-btn vp-btn-primary vp-btn-sm rounded-full shrink-0"
                    >
                      {searchingLyrics ? '搜索中...' : '搜索'}
                    </button>
                  </form>

                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                    {searchingLyrics ? (
                      <div className="py-10 flex items-center justify-center gap-2 text-xs vp-t2">
                        <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                        <span>正在搜索候选歌词...</span>
                      </div>
                    ) : candidates.length === 0 ? (
                      <div className="py-8 text-center text-xs vp-t2 space-y-1.5">
                        <p>未搜到匹配歌词，可尝试精简关键词（仅填歌名）</p>
                        <p>纯音乐或冷门独立单曲也可切换到右侧导入本地 .lrc</p>
                      </div>
                    ) : (
                      candidates.map((cand) => (
                        <button
                          key={cand.id}
                          type="button"
                          onClick={async () => {
                            await onBindCustomLyrics(track.id, cand.syncedLyrics, cand.plainLyrics);
                            setMatcherOpen(false);
                          }}
                          className="w-full flex items-center justify-between gap-3 p-3 rounded-2xl text-left transition-colors cursor-pointer hover:border-[var(--vp-primary)] border border-[var(--vp-border)]"
                          style={{background: 'var(--vp-surface-2)'}}
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold vp-t1 truncate">{cand.trackName}</p>
                            <p className="text-[11px] vp-t2 truncate mt-0.5">
                              {cand.artistName}
                              {cand.albumName ? ` · ${cand.albumName}` : ''}
                              {cand.duration > 0 ? ` · ${formatDuration(cand.duration)}` : ''}
                            </p>
                          </div>
                          <span className={`text-[11px] font-semibold shrink-0 ${cand.hasSynced ? 'vp-pt' : 'vp-t3'}`}>
                            {cand.hasSynced ? '时间轴同步' : '纯文本'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col gap-3">
                  <label
                    className="flex items-center justify-center gap-2 h-11 rounded-2xl border border-dashed border-[var(--vp-border)] hover:border-[var(--vp-primary)] text-xs font-semibold vp-t1 cursor-pointer"
                    style={{background: 'var(--vp-surface-2)'}}
                  >
                    <FileText className="w-4 h-4 vp-pt" />
                    <span>选择本地 .lrc / .txt 歌词文件</span>
                    <input
                      type="file"
                      accept=".lrc,.txt,text/plain"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          const content = await file.text();
                          setCustomLrcInput(content);
                        }
                      }}
                    />
                  </label>
                  <textarea
                    value={customLrcInput}
                    onChange={(e) => setCustomLrcInput(e.target.value)}
                    placeholder="粘贴 LRC 时间轴歌词（例如 [00:12.34]第一句歌词）或纯文本歌词..."
                    className="flex-1 min-h-[120px] rounded-2xl p-3 text-xs font-mono-num vp-t1 placeholder:text-[var(--vp-text-3)] focus:outline-none focus:border-[var(--vp-primary)] resize-none border border-[var(--vp-border)]"
                    style={{background: 'var(--vp-surface-2)'}}
                  />
                  <button
                    type="button"
                    disabled={!customLrcInput.trim()}
                    onClick={async () => {
                      const raw = customLrcInput.trim();
                      const hasLrc = parseLrcText(raw).length > 0;
                      await onBindCustomLyrics(track.id, hasLrc ? raw : null, raw);
                      setMatcherOpen(false);
                    }}
                    className="vp-btn vp-btn-primary"
                  >
                    应用并永久保存此歌词
                  </button>
                </div>
              )}
            </div>
          ) : (
            <div
              ref={lyricsContainerRef}
              onWheel={handleManualScroll}
              onTouchMove={handleManualScroll}
              className="relative flex-1 overflow-y-auto px-2 py-8 space-y-4 mask-fade"
            >
              {lyricsLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-sm vp-t2">
                  <Loader2 className="w-5 h-5 animate-spin vp-pt" />
                  <span>正在匹配同步歌词...</span>
                </div>
              ) : lyrics && lyrics.lines.length > 0 ? (
                lyrics.lines.map((line, idx) => {
                  const isActive = idx === activeLineIndex;
                  const isPast = idx < activeLineIndex;
                  return (
                    <button
                      key={`${line.timeMs}_${idx}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => {
                        onSeek(line.timeMs / 1000);
                        setUserScrolling(false);
                      }}
                      className={`block w-full text-left transition-all duration-200 cursor-pointer rounded-xl px-2 py-1 ${
                        isActive
                          ? 'text-2xl sm:text-3xl font-semibold vp-t1'
                          : isPast
                          ? 'text-lg sm:text-xl font-medium vp-t3'
                          : 'text-lg sm:text-xl font-medium vp-t2'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })
              ) : lyrics?.plainLyrics ? (
                <div className="whitespace-pre-line text-base sm:text-lg font-medium leading-9 vp-t1">
                  {lyrics.plainLyrics}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-sm vp-t2">
                  <p>{lyrics?.instrumental ? '纯音乐演奏曲目，请静心聆听' : '看起来我们还没有这首歌的歌词'}</p>
                  <button type="button" onClick={openMatcherAndSearch} className="vp-btn vp-btn-primary vp-btn-sm">
                    <Search className="w-3.5 h-3.5" />
                    <span>手动匹配 / 导入 .lrc</span>
                  </button>
                </div>
              )}

              {userScrolling && lyrics && lyrics.lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUserScrolling(false)}
                  className="sticky bottom-2 float-right vp-chip vp-chip-active"
                >
                  回到当前句
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 底部播放控制 */}
      <div className="relative z-10 max-w-3xl w-full mx-auto px-5 sm:px-8 pb-4 pt-2 shrink-0">
        {/* 进度条 */}
        <div className="space-y-1.5">
          <div className="relative flex items-center h-5 group">
            <div className="w-full h-1.5 rounded-full overflow-hidden" style={{background: 'var(--vp-surface-3)'}}>
              <div
                className="h-full rounded-full"
                style={{width: `${progressPct}%`, background: 'var(--vp-btn-grad)'}}
              />
            </div>
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.1}
              value={Math.min(currentTime, duration > 0 ? duration : 100)}
              onChange={(e) => onSeek(parseFloat(e.target.value))}
              aria-label="播放进度"
              className="absolute inset-0 w-full opacity-0 cursor-pointer"
            />
          </div>
          <div className="flex items-center justify-between text-[11px] font-mono-num vp-t2">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {/* 主控制行 */}
        <div className="mt-1 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCyclePlayMode}
            aria-label="切换播放模式"
            className="vp-icon-btn"
            style={playMode !== 'sequence' ? {color: 'var(--vp-primary)'} : undefined}
          >
            {playMode === 'repeat-one' ? (
              <Repeat1 className="w-5 h-5" />
            ) : playMode === 'shuffle' ? (
              <Shuffle className="w-5 h-5" />
            ) : (
              <Repeat className={`w-5 h-5 ${playMode === 'repeat-all' ? 'vp-pt' : ''}`} />
            )}
          </button>

          <div className="flex items-center gap-4 sm:gap-8">
            <button
              type="button"
              onClick={onPrev}
              aria-label="上一曲"
              className="vp-icon-btn"
            >
              <SkipBack className="w-7 h-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="vp-btn vp-btn-primary vp-btn-circle-lg"
            >
              {isPlaying ? (
                <Pause className="w-7 h-7 fill-current" />
              ) : (
                <Play className="w-7 h-7 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="下一曲"
              className="vp-icon-btn"
            >
              <SkipForward className="w-7 h-7 fill-current" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            {track.source !== 'local' ? (
              <button
                type="button"
                onClick={() => onDownloadOffline(track)}
                disabled={isDownloading || isOfflineCached}
                aria-label="离线下载"
                className={`vp-icon-btn ${isOfflineCached ? 'vp-at' : ''}`}
              >
                {isDownloading ? (
                  <Loader2 className="w-5 h-5 animate-spin vp-pt" />
                ) : isOfflineCached ? (
                  <CheckCircle2 className="w-5 h-5" />
                ) : (
                  <Download className="w-5 h-5" />
                )}
              </button>
            ) : (
              <div className="w-[42px]" />
            )}
          </div>
        </div>

        {/* 底部功能行：收藏 / 下载 / 歌词 / 队列 */}
        <div className="mt-1 grid grid-cols-4 gap-2">
          <button
            type="button"
            onClick={() => onToggleLike(track)}
            className="flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer"
            aria-label="收藏"
          >
            <Heart className={`w-5 h-5 ${isLiked ? 'vp-pt fill-[var(--vp-primary)]' : 'vp-t2'}`} />
            <span className={`text-[10px] font-medium ${isLiked ? 'vp-pt' : 'vp-t2'}`}>收藏</span>
          </button>
          <button
            type="button"
            onClick={() => onDownloadOffline(track)}
            disabled={isDownloading || isOfflineCached}
            className="flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer disabled:opacity-60"
            aria-label="离线下载"
          >
            <Download className={`w-5 h-5 ${isOfflineCached ? 'vp-at' : 'vp-t2'}`} />
            <span className={`text-[10px] font-medium ${isOfflineCached ? 'vp-at' : 'vp-t2'}`}>
              {isDownloading ? `${downloadProgress}%` : isOfflineCached ? '已下载' : '下载'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileTab('lyrics')}
            className="flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer"
            aria-label="歌词"
          >
            <Mic2 className={`w-5 h-5 ${mobileTab === 'lyrics' ? 'vp-pt' : 'vp-t2'}`} />
            <span className={`text-[10px] font-medium ${mobileTab === 'lyrics' ? 'vp-pt' : 'vp-t2'}`}>歌词</span>
          </button>
          <button
            type="button"
            onClick={onOpenQueue}
            className="flex flex-col items-center justify-center gap-1 min-h-[48px] cursor-pointer"
            aria-label="播放队列"
          >
            <ListMusic className="w-5 h-5 vp-t2" />
            <span className="text-[10px] font-medium vp-t2">队列</span>
          </button>
        </div>

        {/* 桌面端音量 */}
        <div className="hidden sm:flex items-center justify-center gap-3 mt-1.5">
          <Volume2 className="w-4 h-4 vp-t3" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            aria-label="音量调节"
            className="w-36 vp-range cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
};

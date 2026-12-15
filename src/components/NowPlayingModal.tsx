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
  const [artStyle, setArtStyle] = useState<'cover' | 'vinyl'>('cover');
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

  // Real-time Web Audio frequency spectrum visualizer
  useEffect(() => {
    if (!open) return;
    let rafId = 0;

    const render = () => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const width = canvas.width;
          const height = canvas.height;
          ctx.clearRect(0, 0, width, height);

          const data = audioEngine.getFrequencyData();
          const barCount = 36;
          const gap = 3;
          const barWidth = (width - gap * (barCount - 1)) / barCount;

          for (let i = 0; i < barCount; i++) {
            const rawVal = data ? data[i] || 0 : 0;
            const norm = isPlaying ? Math.max(0.08, rawVal / 255) : 0.08;
            const barH = Math.max(3, norm * height);
            const x = i * (barWidth + gap);
            const y = height - barH;

            ctx.fillStyle = '#1ED760';
            ctx.globalAlpha = isPlaying ? 0.35 + norm * 0.65 : 0.2;
            ctx.beginPath();
            ctx.roundRect(x, y, barWidth, barH, 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
        }
      }
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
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
      className="fixed inset-0 z-50 flex flex-col bg-[#121212] overflow-hidden"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        background:
          'linear-gradient(180deg, rgba(var(--accent-rgb), 0.48) 0%, rgba(18, 18, 18, 0.96) 58%, #000000 100%)',
      }}
    >
      {/* Spotify Mobile & Desktop Header */}
      <div className="relative z-10 flex items-center justify-between px-3 sm:px-8 h-14 shrink-0 gap-2">
        <button
          type="button"
          onClick={onClose}
          aria-label="收起播放器"
          title="收起播放器"
          className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
        >
          <ChevronDown className="w-7 h-7" />
        </button>

        <div className="text-center min-w-0 flex-1 px-2">
          <p className="text-[11px] font-semibold text-white/75 truncate">
            正在播放来自「{track.album}」
          </p>
          <p className="text-[11px] font-mono-num text-white/55 truncate">{formatAudioSpec(track)}</p>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          {onOpenSleepTimer && (
            <button
              type="button"
              onClick={onOpenSleepTimer}
              aria-label="定时关闭"
              title="定时关闭"
              className={`min-w-[44px] min-h-[44px] px-2 rounded-full flex items-center justify-center gap-1 hover:bg-white/10 cursor-pointer ${
                sleepTimerMode !== 'off' ? 'text-[#1ED760]' : 'text-white/90 hover:text-white'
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
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-white/90 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <ListMusic className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭全屏播放页"
            title="关闭"
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center bg-black/25 hover:bg-black/45 text-white/90 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Mobile Tab Switcher */}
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
              className={`min-h-[36px] px-4 py-1.5 rounded-full text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-white text-black' : 'bg-black/30 text-white/80 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Main Content Stage */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-5 sm:px-10 py-3 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Spotify Square Cover (or optional Vinyl toggle) + Track Metadata */}
        <div
          className={`lg:col-span-5 flex-col items-center lg:items-start justify-center gap-5 ${
            mobileTab === 'cover' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="relative w-64 h-64 sm:w-80 sm:h-80 lg:w-full lg:max-w-[360px] aspect-square flex items-center justify-center">
            {artStyle === 'cover' ? (
              <div className="w-full h-full rounded-xl overflow-hidden shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
                <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="xl" />
              </div>
            ) : (
              <div
                className={`relative w-60 h-60 sm:w-72 sm:h-72 rounded-full flex items-center justify-center shadow-2xl border border-white/15 animate-vinyl-spin ${
                  !isPlaying ? 'vinyl-paused' : ''
                }`}
                style={{
                  background:
                    'repeating-radial-gradient(circle at center, #141419 0px, #141419 3px, #1B1B22 4px, #121217 6px)',
                }}
              >
                <div className="relative w-32 h-32 sm:w-40 sm:h-40 rounded-full overflow-hidden border-4 border-black shadow-lg">
                  <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="xl" />
                  <div className="absolute inset-0 m-auto w-4 h-4 rounded-full bg-black border border-white/25" />
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setArtStyle((s) => (s === 'cover' ? 'vinyl' : 'cover'))}
              title={artStyle === 'cover' ? '切换黑胶唱盘' : '切换专辑封面'}
              className="absolute bottom-3 right-3 min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-black/70 hover:bg-black/90 text-xs font-semibold text-white backdrop-blur-md cursor-pointer"
            >
              <Disc3 className="w-3.5 h-3.5 text-[#1ED760]" />
              <span>{artStyle === 'cover' ? '黑胶模式' : '封面模式'}</span>
            </button>
          </div>

          <div className="w-full max-w-[360px] space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-extrabold text-white truncate">{track.title}</h2>
                <p className="mt-0.5 text-sm text-[#B3B3B3] truncate">{track.artist}</p>
              </div>
              <div className="flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label="喜欢"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
                >
                  <Heart
                    className={`w-6 h-6 ${isLiked ? 'text-[#1ED760] fill-[#1ED760]' : ''}`}
                  />
                </button>
              </div>
            </div>

            <canvas ref={canvasRef} width={320} height={32} className="w-full h-8 opacity-85" />
          </div>
        </div>

        {/* Right: Spotify Bold Lyrics Canvas or EQ */}
        <div
          className={`lg:col-span-7 h-full min-h-[280px] max-h-[54vh] lg:max-h-[64vh] flex-col ${
            mobileTab === 'lyrics' || mobileTab === 'eq' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Switcher & Lyrics Toolbar */}
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileTab('lyrics')}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  mobileTab !== 'eq' ? 'bg-white text-black' : 'bg-black/30 text-white/80 hover:text-white'
                }`}
              >
                <Mic2 className="w-3.5 h-3.5" />
                <span>歌词</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('eq')}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  mobileTab === 'eq' ? 'bg-white text-black' : 'bg-black/30 text-white/80 hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>均衡器</span>
              </button>
            </div>

            {mobileTab !== 'eq' && (
              <div className="flex items-center gap-1.5 ml-auto text-xs text-white/80">
                {lyrics && lyrics.lines.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v - 500)}
                      className="px-2.5 py-1 rounded-full bg-black/35 hover:bg-black/55 font-mono-num cursor-pointer"
                    >
                      -0.5s
                    </button>
                    <span className="font-mono-num w-12 text-center">
                      {lyricOffsetMs === 0 ? '同步' : `${lyricOffsetMs > 0 ? '+' : ''}${(lyricOffsetMs / 1000).toFixed(1)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v + 500)}
                      className="px-2.5 py-1 rounded-full bg-black/35 hover:bg-black/55 font-mono-num cursor-pointer"
                    >
                      +0.5s
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => (matcherOpen ? setMatcherOpen(false) : openMatcherAndSearch())}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/40 hover:bg-black/65 text-white font-semibold whitespace-nowrap cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{matcherOpen ? '返回歌词' : '匹配歌词'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleClosePanelOrStage}
                  aria-label="关闭歌词视图"
                  title="关闭歌词"
                  className="min-w-[32px] min-h-[32px] rounded-full bg-black/40 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer shrink-0"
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
            <div className="flex-1 min-h-0 flex flex-col rounded-xl bg-[#181818]/95 p-4 space-y-3 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setMatcherTab('search')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      matcherTab === 'search' ? 'bg-white text-black' : 'bg-[#282828] text-white/80'
                    }`}
                  >
                    搜词匹配 (LRCLIB)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatcherTab('paste')}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold cursor-pointer ${
                      matcherTab === 'paste' ? 'bg-white text-black' : 'bg-[#282828] text-white/80'
                    }`}
                  >
                    导入 .lrc / 粘贴
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMatcherOpen(false)}
                  aria-label="关闭歌词匹配"
                  className="w-8 h-8 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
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
                      className="flex-1 h-10 rounded-full bg-[#2A2A2A] px-4 text-xs text-white placeholder:text-[#9A9A9A] focus:outline-none focus:ring-2 focus:ring-white/60"
                    />
                    <button
                      type="submit"
                      disabled={searchingLyrics}
                      className="h-10 px-5 rounded-full bg-[#1ED760] text-black text-xs font-bold whitespace-nowrap cursor-pointer"
                    >
                      {searchingLyrics ? '搜索中...' : '搜索'}
                    </button>
                  </form>

                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                    {searchingLyrics ? (
                      <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#B3B3B3]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#1ED760]" />
                        <span>正在搜索候选歌词...</span>
                      </div>
                    ) : candidates.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#B3B3B3] space-y-1.5">
                        <p>未搜到匹配歌词，可尝试精简关键词（仅填歌名）</p>
                        <p>纯音乐或冷门独立单曲也可切换右侧导入本地 .lrc</p>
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
                          className="w-full flex items-center justify-between gap-3 p-3 rounded-lg bg-[#242424] hover:bg-[#303030] text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{cand.trackName}</p>
                            <p className="text-[11px] text-[#B3B3B3] truncate mt-0.5">
                              {cand.artistName}
                              {cand.albumName ? ` · ${cand.albumName}` : ''}
                              {cand.duration > 0 ? ` · ${formatDuration(cand.duration)}` : ''}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] font-semibold shrink-0 ${
                              cand.hasSynced ? 'text-[#1ED760]' : 'text-[#B3B3B3]'
                            }`}
                          >
                            {cand.hasSynced ? '时间轴同步' : '纯文本'}
                          </span>
                        </button>
                      ))
                    )}
                  </div>
                </>
              ) : (
                <div className="flex-1 flex flex-col gap-3">
                  <label className="flex items-center justify-center gap-2 h-10 rounded-lg border border-dashed border-white/25 bg-[#242424] hover:border-white/50 text-xs font-semibold text-white cursor-pointer">
                    <FileText className="w-4 h-4 text-[#1ED760]" />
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
                    className="flex-1 min-h-[120px] rounded-lg bg-[#242424] p-3 text-xs font-mono-num text-white placeholder:text-[#8E8E8E] focus:outline-none focus:ring-2 focus:ring-white/40 resize-none"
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
                    className="h-10 rounded-full bg-[#1ED760] text-black text-xs font-bold disabled:opacity-40 cursor-pointer"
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
              className="relative flex-1 overflow-y-auto px-2 py-8 space-y-5 mask-fade"
            >
              {lyricsLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-white/80">
                  <Loader2 className="w-5 h-5 animate-spin text-[#1ED760]" />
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
                      className={`block w-full text-left transition-all duration-200 cursor-pointer rounded-lg px-2 py-1 hover:text-white ${
                        isActive
                          ? 'text-2xl sm:text-3xl font-extrabold text-white'
                          : isPast
                          ? 'text-lg sm:text-xl font-bold text-white/40'
                          : 'text-lg sm:text-xl font-bold text-white/65'
                      }`}
                    >
                      {line.text}
                    </button>
                  );
                })
              ) : lyrics?.plainLyrics ? (
                <div className="whitespace-pre-line text-base sm:text-lg font-semibold leading-9 text-white/85">
                  {lyrics.plainLyrics}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-sm text-white/75">
                  <p>{lyrics?.instrumental ? '纯音乐演奏曲目，请静心聆听' : '看起来我们还没有这首歌的歌词'}</p>
                  <button
                    type="button"
                    onClick={openMatcherAndSearch}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>手动匹配 / 导入 .lrc</span>
                  </button>
                </div>
              )}

              {userScrolling && lyrics && lyrics.lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUserScrolling(false)}
                  className="sticky bottom-2 float-right px-4 py-1.5 rounded-full bg-white text-black text-xs font-bold shadow-lg cursor-pointer"
                >
                  回到当前句
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Spotify Bottom Transport Controls */}
      <div className="relative z-10 max-w-4xl w-full mx-auto px-5 sm:px-8 pb-6 pt-2 shrink-0">
        {/* Progress Bar */}
        <div className="space-y-1.5">
          <div className="relative flex items-center h-4 group">
            <div className="w-full h-1 rounded-full bg-white/25 overflow-hidden">
              <div
                className="h-full bg-white group-hover:bg-[#1ED760] transition-colors"
                style={{width: `${progressPct}%`}}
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
          <div className="flex items-center justify-between text-[11px] font-mono-num text-white/70">
            <span>{formatDuration(currentTime)}</span>
            <span>{formatDuration(duration)}</span>
          </div>
        </div>

        {/* Main Transport Row */}
        <div className="mt-2 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCyclePlayMode}
            aria-label="切换播放模式"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
          >
            {playMode === 'repeat-one' ? (
              <Repeat1 className="w-5 h-5 text-[#1ED760]" />
            ) : playMode === 'shuffle' ? (
              <Shuffle className="w-5 h-5 text-[#1ED760]" />
            ) : (
              <Repeat
                className={`w-5 h-5 ${playMode === 'repeat-all' ? 'text-[#1ED760]' : ''}`}
              />
            )}
          </button>

          <div className="flex items-center gap-5 sm:gap-8">
            <button
              type="button"
              onClick={onPrev}
              aria-label="上一曲"
              className="min-w-[48px] min-h-[48px] flex items-center justify-center text-white hover:opacity-80 cursor-pointer"
            >
              <SkipBack className="w-7 h-7 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="w-16 h-16 rounded-full bg-white text-black flex items-center justify-center shadow-xl transition-transform hover:scale-105 active:scale-95 cursor-pointer"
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
              className="min-w-[48px] min-h-[48px] flex items-center justify-center text-white hover:opacity-80 cursor-pointer"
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
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white/80 hover:text-white cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#1ED760]" />
                ) : isOfflineCached ? (
                  <CheckCircle2 className="w-5 h-5 text-[#1ED760]" />
                ) : (
                  <Download className="w-5 h-5" />
                )}
              </button>
            ) : (
              <div className="w-[44px]" />
            )}
          </div>
        </div>

        {/* Desktop Volume Row */}
        <div className="hidden sm:flex items-center justify-center gap-3 mt-2">
          <Volume2 className="w-4 h-4 text-white/70" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            aria-label="音量调节"
            className="w-36 h-1 accent-[#1ED760] cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
};

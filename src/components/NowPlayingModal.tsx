import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  Heart,
  ListMusic,
  Loader2,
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
import {formatAudioSpec, formatDuration} from './TrackRow';

interface NowPlayingModalProps {
  open: boolean;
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
  onBindCustomLyrics: (trackId: string, syncedLyrics: string | null, plainLyrics: string | null) => Promise<void>;
}

export const NowPlayingModal: React.FC<NowPlayingModalProps> = ({
  open,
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
  onBindCustomLyrics,
}) => {
  const [mobileTab, setMobileTab] = useState<'vinyl' | 'lyrics' | 'eq'>('vinyl');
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
          const accent = getComputedStyle(document.documentElement)
            .getPropertyValue('--accent-dynamic')
            .trim() || '#E5A93C';

          for (let i = 0; i < barCount; i++) {
            const rawVal = data ? data[i] || 0 : 0;
            const norm = isPlaying ? Math.max(0.08, rawVal / 255) : 0.08;
            const barH = Math.max(3, norm * height);
            const x = i * (barWidth + gap);
            const y = height - barH;

            ctx.fillStyle = accent;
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

  // Binary / linear match for active synced lyric line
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

  // Smooth auto-scroll when active line advances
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

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0A0A0E] overflow-hidden">
      {/* Dynamic ambient radial glow extracted from album cover */}
      <div
        className="pointer-events-none absolute inset-0 transition-all duration-700"
        style={{
          background:
            'radial-gradient(circle at 25% 25%, rgba(var(--accent-rgb), 0.24), transparent 55%), radial-gradient(circle at 80% 75%, rgba(var(--accent-rgb), 0.12), transparent 50%)',
        }}
      />

      {/* Top Bar */}
      <div className="relative z-10 flex items-center justify-between px-4 sm:px-8 h-14 shrink-0 border-b border-white/[0.06]">
        <button
          type="button"
          onClick={onClose}
          aria-label="收起播放器"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#B4B4C2] hover:text-white cursor-pointer"
        >
          <ChevronDown className="w-6 h-6" />
        </button>

        <div className="text-center min-w-0 px-3">
          <p className="text-xs font-medium text-[#A2A2B2] truncate">{track.album}</p>
          <p className="text-[11px] font-mono-num text-[#686878] truncate">{formatAudioSpec(track)}</p>
        </div>

        <button
          type="button"
          onClick={onOpenQueue}
          aria-label="打开播放队列"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#B4B4C2] hover:text-white cursor-pointer"
        >
          <ListMusic className="w-5 h-5" />
        </button>
      </div>

      {/* Mobile Tab Switcher (Vinyl | Lyrics | EQ) */}
      <div className="relative z-10 flex lg:hidden items-center justify-center gap-2 px-4 pt-3 shrink-0">
        {(['vinyl', 'lyrics', 'eq'] as const).map((tab) => {
          const labels = {vinyl: '黑胶唱盘', lyrics: '同步歌词', eq: '均衡调音'};
          const active = mobileTab === tab;
          return (
            <button
              key={tab}
              type="button"
              onClick={() => setMobileTab(tab)}
              className={`min-h-[38px] px-4 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active ? 'bg-white/12 text-white' : 'text-[#8E8E9E] hover:text-white'
              }`}
            >
              {labels[tab]}
            </button>
          );
        })}
      </div>

      {/* Main Content Stage */}
      <div className="relative z-10 flex-1 min-h-0 max-w-6xl w-full mx-auto px-4 sm:px-8 py-4 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left: Vinyl Turntable + Spectrum */}
        <div
          className={`lg:col-span-6 flex-col items-center justify-center gap-6 ${
            mobileTab === 'vinyl' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          <div className="relative w-64 h-64 sm:w-80 sm:h-80 flex items-center justify-center">
            {/* Tonearm needle */}
            <div
              className="pointer-events-none absolute -top-3 right-2 sm:right-4 z-20 origin-top-right transition-transform duration-500 ease-out"
              style={{
                transform: isPlaying ? 'rotate(22deg)' : 'rotate(2deg)',
              }}
            >
              <div className="w-3.5 h-3.5 rounded-full bg-[#D4D4DC] border-2 border-[#0A0A0E] ml-auto" />
              <div className="w-1 h-24 sm:h-28 bg-gradient-to-b from-[#D4D4DC] to-[#7C7C8C] rounded-full ml-1.5 -mt-1 origin-top -rotate-12" />
            </div>

            {/* Spinning Vinyl Record */}
            <div
              className={`relative w-60 h-60 sm:w-72 sm:h-72 rounded-full flex items-center justify-center shadow-2xl border border-white/10 animate-vinyl-spin ${
                !isPlaying ? 'vinyl-paused' : ''
              }`}
              style={{
                background:
                  'repeating-radial-gradient(circle at center, #141419 0px, #141419 3px, #1B1B22 4px, #121217 6px)',
              }}
            >
              {/* Gloss reflection */}
              <div
                className="pointer-events-none absolute inset-0 rounded-full opacity-25"
                style={{
                  background:
                    'conic-gradient(from 40deg, transparent 0deg, rgba(255,255,255,0.25) 35deg, transparent 70deg, transparent 180deg, rgba(255,255,255,0.2) 215deg, transparent 250deg)',
                }}
              />
              {/* Center Album Art Label */}
              <div className="relative w-32 h-32 sm:w-40 sm:h-40 rounded-full overflow-hidden border-4 border-[#0A0A0E] shadow-lg">
                <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="xl" />
                <div className="absolute inset-0 m-auto w-4 h-4 rounded-full bg-[#0A0A0E] border border-white/25" />
              </div>
            </div>
          </div>

          {/* Spectrum Visualizer */}
          <div className="w-full max-w-xs flex flex-col items-center gap-3">
            <canvas ref={canvasRef} width={320} height={42} className="w-full h-10" />
            <div className="text-center w-full">
              <h2 className="text-xl sm:text-2xl font-semibold text-white truncate">{track.title}</h2>
              <p className="mt-1 text-sm text-[#A2A2B2] truncate">{track.artist}</p>
            </div>
          </div>
        </div>

        {/* Right: Synced Lyrics or EQ */}
        <div
          className={`lg:col-span-6 h-full min-h-[280px] max-h-[52vh] lg:max-h-[60vh] flex-col ${
            mobileTab === 'lyrics' || mobileTab === 'eq' ? 'flex' : 'hidden lg:flex'
          }`}
        >
          {/* Switcher & Lyrics Toolbar */}
          <div className="flex items-center justify-between gap-2 mb-3 shrink-0">
            <div className="hidden lg:flex items-center gap-2">
              <button
                type="button"
                onClick={() => setMobileTab('lyrics')}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mobileTab !== 'eq' ? 'bg-white/12 text-white' : 'text-[#8E8E9E] hover:text-white'
                }`}
              >
                逐行同步歌词
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('eq')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  mobileTab === 'eq' ? 'bg-white/12 text-white' : 'text-[#8E8E9E] hover:text-white'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                十段均衡器
              </button>
            </div>

            {mobileTab !== 'eq' && (
              <div className="flex items-center gap-1.5 ml-auto text-xs text-[#8E8E9E]">
                {lyrics && lyrics.lines.length > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v - 500)}
                      className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.1] font-mono-num cursor-pointer"
                    >
                      -0.5s
                    </button>
                    <span className="font-mono-num w-12 text-center">
                      {lyricOffsetMs === 0 ? '同步' : `${lyricOffsetMs > 0 ? '+' : ''}${(lyricOffsetMs / 1000).toFixed(1)}s`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLyricOffsetMs((v) => v + 500)}
                      className="px-2 py-1 rounded bg-white/[0.05] hover:bg-white/[0.1] font-mono-num cursor-pointer"
                    >
                      +0.5s
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => (matcherOpen ? setMatcherOpen(false) : openMatcherAndSearch())}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] text-white whitespace-nowrap cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{matcherOpen ? '返回歌词' : '匹配歌词'}</span>
                </button>
              </div>
            )}
          </div>

          {mobileTab === 'eq' ? (
            <div className="my-auto">
              <EqualizerPanel
                gains={eqGains}
                activePresetId={eqPresetId}
                onSelectPreset={onSelectEqPreset}
                onChangeBand={onChangeEqBand}
              />
            </div>
          ) : matcherOpen ? (
            <div className="flex-1 min-h-0 flex flex-col rounded-2xl border border-white/10 bg-[#14141A]/90 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMatcherTab('search')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      matcherTab === 'search' ? 'bg-white text-[#0A0A0E]' : 'bg-white/[0.05] text-[#A2A2B2]'
                    }`}
                  >
                    搜词匹配 (LRCLIB)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatcherTab('paste')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                      matcherTab === 'paste' ? 'bg-white text-[#0A0A0E]' : 'bg-white/[0.05] text-[#A2A2B2]'
                    }`}
                  >
                    导入 .lrc / 粘贴
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setMatcherOpen(false)}
                  aria-label="关闭歌词匹配"
                  className="w-8 h-8 flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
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
                      className="flex-1 h-10 rounded-xl bg-[#0A0A0E] border border-white/10 px-3 text-xs text-white focus:outline-none focus:border-[#E5A93C]"
                    />
                    <button
                      type="submit"
                      disabled={searchingLyrics}
                      className="h-10 px-4 rounded-xl text-xs font-semibold text-[#0A0A0E] whitespace-nowrap cursor-pointer"
                      style={{backgroundColor: 'var(--accent-dynamic)'}}
                    >
                      {searchingLyrics ? '搜索中...' : '搜索'}
                    </button>
                  </form>

                  <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
                    {searchingLyrics ? (
                      <div className="py-10 flex items-center justify-center gap-2 text-xs text-[#8E8E9E]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#E5A93C]" />
                        <span>正在搜索候选歌词...</span>
                      </div>
                    ) : candidates.length === 0 ? (
                      <div className="py-8 text-center text-xs text-[#7C7C8C] space-y-1.5">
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
                          className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-[#0A0A0E] hover:bg-white/[0.06] border border-white/[0.06] text-left transition-colors cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-white truncate">{cand.trackName}</p>
                            <p className="text-[11px] text-[#8E8E9E] truncate mt-0.5">
                              {cand.artistName}
                              {cand.albumName ? ` · ${cand.albumName}` : ''}
                              {cand.duration > 0 ? ` · ${formatDuration(cand.duration)}` : ''}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] shrink-0 ${
                              cand.hasSynced ? 'text-[#E5A93C]' : 'text-[#7C7C8C]'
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
                  <label className="flex items-center justify-center gap-2 h-10 rounded-xl border border-dashed border-white/20 bg-[#0A0A0E] hover:border-white/40 text-xs text-white cursor-pointer">
                    <FileText className="w-4 h-4 text-[#E5A93C]" />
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
                    className="flex-1 min-h-[120px] rounded-xl bg-[#0A0A0E] border border-white/10 p-3 text-xs font-mono-num text-white focus:outline-none focus:border-[#E5A93C] resize-none"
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
                    className="h-10 rounded-xl text-xs font-semibold text-[#0A0A0E] disabled:opacity-40 cursor-pointer"
                    style={{backgroundColor: 'var(--accent-dynamic)'}}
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
              className="relative flex-1 overflow-y-auto px-2 py-10 space-y-4 mask-fade"
            >
              {lyricsLoading ? (
                <div className="h-full flex flex-col items-center justify-center gap-2 text-sm text-[#8E8E9E]">
                  <Loader2 className="w-5 h-5 animate-spin text-[#E5A93C]" />
                  <span>正在智能清洗歌名并匹配同步歌词...</span>
                </div>
              ) : lyrics && lyrics.lines.length > 0 ? (
                lyrics.lines.map((line, idx) => {
                  const isActive = idx === activeLineIndex;
                  return (
                    <button
                      key={`${line.timeMs}_${idx}`}
                      ref={isActive ? activeLineRef : null}
                      type="button"
                      onClick={() => {
                        onSeek(line.timeMs / 1000);
                        setUserScrolling(false);
                      }}
                      className={`block w-full text-left transition-all duration-300 cursor-pointer rounded-lg px-2 py-1 hover:bg-white/[0.04] ${
                        isActive
                          ? 'text-xl sm:text-2xl font-semibold text-white scale-[1.01] origin-left'
                          : 'text-base sm:text-lg text-[#7C7C8C] hover:text-[#B4B4C2]'
                      }`}
                      style={isActive ? {color: 'var(--accent-dynamic)'} : undefined}
                    >
                      {line.text}
                    </button>
                  );
                })
              ) : lyrics?.plainLyrics ? (
                <div className="whitespace-pre-line text-sm sm:text-base leading-8 text-[#B4B4C2]">
                  {lyrics.plainLyrics}
                </div>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3 text-sm text-[#7C7C8C]">
                  <p>{lyrics?.instrumental ? '纯音乐 / 器乐演奏，敬请聆听' : '暂未自动匹配到该曲目的歌词'}</p>
                  <p className="text-xs text-[#585866]">
                    独立纯音乐或带后缀文件名可尝试手动调整关键词搜词或导入本地 .lrc
                  </p>
                  <button
                    type="button"
                    onClick={openMatcherAndSearch}
                    className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white cursor-pointer"
                  >
                    <Search className="w-3.5 h-3.5" />
                    <span>手动搜索匹配 / 导入 .lrc</span>
                  </button>
                </div>
              )}

              {userScrolling && lyrics && lyrics.lines.length > 0 && (
                <button
                  type="button"
                  onClick={() => setUserScrolling(false)}
                  className="sticky bottom-2 float-right px-3 py-1.5 rounded-lg bg-[#1C1C24] border border-white/10 text-xs text-white shadow-lg cursor-pointer"
                >
                  恢复歌词同步
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Transport Controls */}
      <div className="relative z-10 max-w-4xl w-full mx-auto px-4 sm:px-8 pb-6 pt-2 shrink-0">
        {/* Progress Bar */}
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono-num text-[#8E8E9E] w-11 text-right">
            {formatDuration(currentTime)}
          </span>
          <input
            type="range"
            min={0}
            max={duration > 0 ? duration : 100}
            step={0.1}
            value={Math.min(currentTime, duration > 0 ? duration : 100)}
            onChange={(e) => onSeek(parseFloat(e.target.value))}
            aria-label="播放进度"
            className="flex-1 h-1.5 accent-[#E5A93C] cursor-pointer"
          />
          <span className="text-xs font-mono-num text-[#8E8E9E] w-11">
            {formatDuration(duration)}
          </span>
        </div>

        {/* Main Transport Row */}
        <div className="mt-4 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onCyclePlayMode}
            aria-label="切换播放模式"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A2A2B2] hover:text-white cursor-pointer"
          >
            {playMode === 'repeat-one' ? (
              <Repeat1 className="w-5 h-5 text-[#E5A93C]" />
            ) : playMode === 'shuffle' ? (
              <Shuffle className="w-5 h-5 text-[#E5A93C]" />
            ) : (
              <Repeat
                className={`w-5 h-5 ${playMode === 'repeat-all' ? 'text-[#E5A93C]' : ''}`}
              />
            )}
          </button>

          <div className="flex items-center gap-4 sm:gap-7">
            <button
              type="button"
              onClick={onPrev}
              aria-label="上一曲"
              className="min-w-[48px] min-h-[48px] flex items-center justify-center text-white hover:opacity-80 cursor-pointer"
            >
              <SkipBack className="w-6 h-6 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="w-14 h-14 rounded-full flex items-center justify-center text-[#0A0A0E] shadow-xl transition-transform active:scale-95 cursor-pointer"
              style={{backgroundColor: 'var(--accent-dynamic)'}}
            >
              {isPlaying ? (
                <Pause className="w-6 h-6 fill-current" />
              ) : (
                <Play className="w-6 h-6 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="下一曲"
              className="min-w-[48px] min-h-[48px] flex items-center justify-center text-white hover:opacity-80 cursor-pointer"
            >
              <SkipForward className="w-6 h-6 fill-current" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onToggleLike(track)}
              aria-label="喜欢"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A2A2B2] hover:text-white cursor-pointer"
            >
              <Heart
                className="w-5 h-5"
                style={isLiked ? {color: 'var(--accent-dynamic)', fill: 'var(--accent-dynamic)'} : undefined}
              />
            </button>

            {track.source !== 'local' && (
              <button
                type="button"
                onClick={() => onDownloadOffline(track)}
                disabled={isDownloading || isOfflineCached}
                aria-label="离线下载"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#A2A2B2] hover:text-white cursor-pointer"
              >
                {isDownloading ? (
                  <Loader2 className="w-5 h-5 animate-spin text-[#E5A93C]" />
                ) : isOfflineCached ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : (
                  <Download className="w-5 h-5" />
                )}
              </button>
            )}
          </div>
        </div>

        {/* Desktop Volume Row */}
        <div className="hidden sm:flex items-center justify-center gap-3 mt-3">
          <Volume2 className="w-4 h-4 text-[#7C7C8C]" />
          <input
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={volume}
            onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
            aria-label="音量调节"
            className="w-36 h-1 accent-white/80 cursor-pointer"
          />
        </div>
      </div>
    </div>
  );
};

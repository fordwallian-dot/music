import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  FolderSearch,
  HardDriveDownload,
  Heart,
  History,
  Home,
  Info,
  LayoutGrid,
  Library,
  List,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
  Music2,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Server,
  Settings,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Smartphone,
  Trash2,
  User,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import {AuthDemoModal, type AuthDemoMode} from './components/AuthDemoModal';
import {CoverArt} from './components/CoverArt';
import {EqualizerPanel} from './components/EqualizerPanel';
import {NowPlayingModal} from './components/NowPlayingModal';
import {
  AddToPlaylistModal,
  CreatePlaylistModal,
  LocalScanModal,
} from './components/PlaylistModals';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QueuePanel} from './components/QueuePanel';
import {
  formatSleepCountdown,
  type SleepTimerMode,
  SleepTimerModal,
} from './components/SleepTimerModal';
import {ThemePicker} from './components/ThemePicker';
import {formatDuration, TrackRow} from './components/TrackRow';
import {WishlistModal} from './components/WishlistModal';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {audioEngine, EQ_PRESETS} from './services/audioEngine';
import {extractAccentColor} from './services/colorExtractor';
import {parseLrcText, scanLocalAudioFiles} from './services/localScanner';
import {
  downloadTrackOffline,
  getAllLocalScannedRecords,
  getAllOfflineTracks,
  getCustomLyricsOffline,
  getOfflineTrack,
  removeLocalScannedRecord,
  removeOfflineTrack,
  saveCustomLyricsOffline,
} from './services/offlineDb';
import {applyTheme, getInitialTheme, THEMES, type ThemeId} from './theme';
import type {
  ListeningProfile,
  OfflineTrackRecord,
  Playlist,
  PlayMode,
  SyncedLyricsResult,
  Track,
} from './types/music';

import coverMidnight from './assets/images/cover_midnight_vinyl_1797132168604.jpg';
import coverAnalog from './assets/images/cover_analog_drift_1797132166952.jpg';
import coverAcoustic from './assets/images/cover_acoustic_dawn_1797132167716.jpg';
import heroVinyl from './assets/images/hero_vinyl_studio_1797132168313.jpg';

type NavTab = 'discover' | 'search' | 'library' | 'playlists' | 'offline' | 'mine';
type MobileLibFilter = 'all' | 'playlists' | 'artists' | 'albums' | 'downloaded';

const TRACK_CATEGORIES = ['8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲', '流行榜单'] as const;
const GENRE_FILTERS = ['全部', '个人专辑', '8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲', '流行榜单', '推荐电台', '红心收藏', '无损 FLAC'];

const ROCK_RE = /rock|punk|metal|beyond|许巍|汪峰|朴树|痛仰|黑豹|唐朝|窦唯|伍佰|谢天笑|新裤子|逃跑计划|草东|万能青年旅店|摇滚/i;
const WEB_POP_RE = /许嵩|汪苏泷|徐良|本兮|单色凌|阿悄|庄心妍|陈雪凝|海来阿木|大欢|小阿枫|任然|王贰浪|网络|抖音|热歌/i;
const CLASSIC_8090_RE = /周杰伦|林俊杰|陈奕迅|王菲|张学友|刘德华|五月天|孙燕姿|蔡依林|梁静茹|陶喆|王力宏|张韶涵|莫文蔚|张宇|任贤齐|刀郎|李宗盛|罗大佑|谭咏麟|张国荣|梅艳芳|齐秦|经典|怀旧/i;

const PLAY_MODE_LABELS: Record<PlayMode, string> = {
  'repeat-all': '列表循环',
  'repeat-one': '单曲循环',
  shuffle: '随机播放',
  sequence: '顺序播放',
};

function classifyTrack(track: Track): string {
  if (track.category) return track.category;
  const text = `${track.genre || ''} ${track.artist || ''} ${track.title || ''} ${track.album || ''}`;
  if (ROCK_RE.test(text)) return '摇滚';
  if (!/[\u4e00-\u9fa5]/.test(track.title || '') && /[a-zA-Z]{2,}/.test(track.title || '')) {
    return '经典英文歌曲';
  }
  if (WEB_POP_RE.test(text)) return '网络流行';
  if (CLASSIC_8090_RE.test(text)) return '8090经典歌曲';
  return '流行榜单';
}

const CURATED_MIXES = [
  {
    id: 'mix_classic',
    title: '8090 电台',
    subtitle: '怀旧金曲 · 青春回忆',
    genre: '8090经典歌曲',
    cover: coverMidnight,
  },
  {
    id: 'mix_pop',
    title: '热歌榜单',
    subtitle: '曲库热播 · 精选排行',
    genre: '流行榜单',
    cover: coverAnalog,
  },
  {
    id: 'mix_radio',
    title: '推荐电台',
    subtitle: '私人 FM · 随机漫游',
    genre: '推荐电台',
    cover: coverAcoustic,
  },
];

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(1)} MB`;
}

function getTimeGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 6) return '夜深了';
  if (hour < 12) return '早上好';
  if (hour < 18) return '下午好';
  return '晚上好';
}

function getTrackSourceLabel(track: Track): string {
  switch (track.source) {
    case 'server':
      return '已入库 · 云曲库';
    case 'local':
      return '已入库 · 本机扫描';
    case 'audius':
      return '公开源 · Audius';
    case 'archive':
      return '公开源 · Internet Archive';
    default:
      return '曲库';
  }
}

function getNativeBridge(): {checkForUpdate?: () => void} | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}).VinyPulseNative;
}

interface SettingRowProps {
  Icon: React.ComponentType<{className?: string}>;
  label: string;
  value?: string;
  onClick?: () => void;
  showChevron?: boolean;
}

function SettingRow({Icon, label, value, onClick, showChevron = true}: SettingRowProps) {
  const rowClass = 'w-full flex items-center gap-3 px-4 min-h-[54px] py-2.5 text-left border-b last:border-b-0';
  const rowStyle = {borderColor: 'var(--vp-border)'};
  const inner = (
    <>
      <span
        className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 vp-pt"
        style={{background: 'var(--vp-soft)'}}
      >
        <Icon className="w-[18px] h-[18px]" />
      </span>
      <span className="flex-1 min-w-0 text-sm font-medium vp-t1 truncate">{label}</span>
      {value && <span className="text-xs vp-t2 truncate max-w-[140px] shrink-0">{value}</span>}
      {showChevron && <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />}
    </>
  );

  if (!onClick) {
    return (
      <div className={rowClass} style={rowStyle}>
        {inner}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className={`${rowClass} transition-colors cursor-pointer hover:bg-[var(--vp-surface-2)]`}
      style={rowStyle}
    >
      {inner}
    </button>
  );
}

export default function App() {
  const isOnline = useOnlineStatus();
  const nativeBridge = getNativeBridge();

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [theme, setTheme] = useState<ThemeId>(() => getInitialTheme());
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthDemoMode>('login');
  const [selectedGenre, setSelectedGenre] = useState('全部');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'all' | 'artist' | 'title'>('all');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'local' | 'server'>('all');
  const [rightDockTab, setRightDockTab] = useState<'now' | 'queue'>('now');

  // Catalog & Data state
  const [audiusTracks, setAudiusTracks] = useState<Track[]>([]);
  const [archiveTracks, setArchiveTracks] = useState<Track[]>([]);
  const [serverTracks, setServerTracks] = useState<Track[]>([]);
  const [localRecords, setLocalRecords] = useState<OfflineTrackRecord[]>([]);
  const [offlineRecords, setOfflineRecords] = useState<OfflineTrackRecord[]>([]);
  const [recommendations, setRecommendations] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<string>('favorites');
  const [profile, setProfile] = useState<ListeningProfile>({
    totalPlays: 0,
    likedTrackIds: [],
    genreWeights: {},
    artistWeights: {},
    recentTrackIds: [],
  });
  const [musicDir, setMusicDir] = useState('');
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [discoverError, setDiscoverError] = useState(false);

  // Playback & two-tier queue state
  const [manualQueue, setManualQueue] = useState<Track[]>([]);
  const [contextQueue, setContextQueue] = useState<Track[]>([]);
  const [contextLabel, setContextLabel] = useState<string>('曲库列表');
  const [shuffledOrder, setShuffledOrder] = useState<Track[]>([]);
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.88);
  const [playMode, setPlayMode] = useState<PlayMode>('repeat-all');
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  // Lyrics state
  const [lyrics, setLyrics] = useState<SyncedLyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);

  // Equalizer state
  const [eqGains, setEqGains] = useState<number[]>(EQ_PRESETS[0].gains);
  const [eqPresetId, setEqPresetId] = useState<string>('flat');

  // Sleep Timer state
  const [sleepTimerModalOpen, setSleepTimerModalOpen] = useState(false);
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerEndAt, setSleepTimerEndAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState(0);

  // Downloads & Modals
  const [downloadProgressMap, setDownloadProgressMap] = useState<Record<string, number>>({});
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingInitialTab, setNowPlayingInitialTab] = useState<'cover' | 'lyrics' | 'eq'>('cover');
  const [eqModalOpen, setEqModalOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [libraryView, setLibraryView] = useState<'list' | 'grid'>('grid');
  const [mobileLibFilter, setMobileLibFilter] = useState<MobileLibFilter>('all');
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [bannerIdx, setBannerIdx] = useState(0);

  const trackStartTimeRef = useRef<number>(0);
  const playHistoryRef = useRef<Track[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const offlineIdsSet = useMemo(
    () => new Set(offlineRecords.map((r) => r.id)),
    [offlineRecords]
  );

  const localTracks = useMemo(() => localRecords.map((r) => r.track), [localRecords]);
  const offlineTracks = useMemo(() => offlineRecords.map((r) => r.track), [offlineRecords]);
  const likedSet = useMemo(() => new Set(profile.likedTrackIds), [profile.likedTrackIds]);

  const [radioSeed, setRadioSeed] = useState(0);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);

  const albumCollections = useMemo(() => {
    const map = new Map<string, {album: string; artist: string; tracks: Track[]; cover?: string}>();
    for (const track of serverTracks) {
      const rawAlbum = (track.album || '').trim();
      const albumName =
        rawAlbum && rawAlbum !== '未知专辑' && rawAlbum !== 'Unknown Album'
          ? rawAlbum
          : `${(track.artist || '未知歌手').trim()} · 精选集`;
      const existing = map.get(albumName);
      if (existing) {
        existing.tracks.push(track);
      } else {
        map.set(albumName, {
          album: albumName,
          artist: track.artist || '未知歌手',
          tracks: [track],
          cover: track.artwork,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.tracks.length - a.tracks.length);
  }, [serverTracks]);

  const discoverFilteredTracks = useMemo(() => {
    const base = serverTracks;
    if (selectedGenre === '个人专辑') {
      if (selectedAlbum) {
        const found = albumCollections.find((a) => a.album === selectedAlbum);
        return found ? found.tracks : base;
      }
      return base;
    }
    if (
      selectedGenre === '8090经典歌曲' ||
      selectedGenre === '网络流行' ||
      selectedGenre === '摇滚' ||
      selectedGenre === '经典英文歌曲'
    ) {
      return base.filter((t) => classifyTrack(t) === selectedGenre);
    }
    if (selectedGenre === '流行榜单') {
      return [...base].reverse();
    }
    if (selectedGenre === '推荐电台') {
      const copy = [...base];
      for (let i = copy.length - 1; i > 0; i--) {
        const j = (i * 7 + radioSeed * 13 + copy.length) % (i + 1);
        [copy[i], copy[j]] = [copy[j], copy[i]];
      }
      return copy;
    }
    if (selectedGenre === '红心收藏') {
      return base.filter((t) => likedSet.has(t.id));
    }
    if (selectedGenre === '无损 FLAC') {
      return base.filter((t) => /flac|wav|ape|dsf|dff/i.test(t.format || '') || t.lossless);
    }
    return base;
  }, [serverTracks, selectedGenre, selectedAlbum, albumCollections, likedSet, radioSeed]);

  const handleChangeTrackCategory = useCallback(
    async (track: Track, category: string) => {
      try {
        const res = await fetch('/api/server-library/category', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({trackId: track.id, category}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '修改分类失败');
          return;
        }
        if (Array.isArray(data.tracks)) {
          setServerTracks(data.tracks);
        }
        showToast(category ? `已归类到「${category}」` : '已恢复自动分类');
      } catch {
        showToast('修改分类失败');
      }
    },
    [showToast]
  );

  const artistCollections = useMemo(() => {
    const map = new Map<string, Track[]>();
    for (const track of serverTracks) {
      const artistName = (track.artist || '未知歌手').trim();
      const list = map.get(artistName) || [];
      list.push(track);
      map.set(artistName, list);
    }
    return Array.from(map.entries())
      .map(([artist, tracks]) => ({artist, tracks, cover: tracks[0]?.artwork}))
      .sort((a, b) => b.tracks.length - a.tracks.length)
      .slice(0, 10);
  }, [serverTracks]);

  // 顶部分类胶囊属于「具体流派」时，推荐与歌手书架同步过滤
  const isGenreSpecific = useMemo(
    () => ['8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲'].includes(selectedGenre),
    [selectedGenre]
  );

  const shelfRecommendations = useMemo(
    () => (isGenreSpecific ? recommendations.filter((t) => classifyTrack(t) === selectedGenre) : recommendations),
    [isGenreSpecific, recommendations, selectedGenre]
  );

  const shelfArtistCollections = useMemo(() => {
    if (!isGenreSpecific) return artistCollections;
    const map = new Map<string, Track[]>();
    for (const track of serverTracks) {
      if (classifyTrack(track) !== selectedGenre) continue;
      const artistName = (track.artist || '未知歌手').trim();
      const list = map.get(artistName) || [];
      list.push(track);
      map.set(artistName, list);
    }
    return Array.from(map.entries())
      .map(([artist, tracks]) => ({artist, tracks, cover: tracks[0]?.artwork}))
      .sort((a, b) => b.tracks.length - a.tracks.length)
      .slice(0, 10);
  }, [isGenreSpecific, artistCollections, serverTracks, selectedGenre]);

  // 抽屉「最近动态」：优先取真实收听记录，不足 5 首时用曲库补齐
  const recentTracks = useMemo(() => {
    const pool = [...serverTracks, ...recommendations, ...offlineTracks, ...localTracks];
    const byId = new Map(pool.map((t) => [t.id, t]));
    const list: Track[] = [];
    const seen = new Set<string>();
    for (const id of profile.recentTrackIds) {
      const track = byId.get(id);
      if (track && !seen.has(track.id)) {
        seen.add(track.id);
        list.push(track);
      }
      if (list.length >= 5) break;
    }
    if (list.length === 0) {
      list.push(...pool.slice(0, 5));
    }
    return list;
  }, [serverTracks, recommendations, offlineTracks, localTracks, profile.recentTrackIds]);

  // 音乐库：置顶红心 + 全部歌单
  const mobileLibraryItems = useMemo(() => {
    const items: Array<{id: string; name: string; meta: string; cover?: string; isFav?: boolean}> = [];
    const fav = playlists.find((p) => p.id === 'favorites');
    items.push({
      id: 'favorites',
      name: '我喜欢的音乐',
      meta: `歌单 · ${fav?.trackIds.length ?? profile.likedTrackIds.length} 首`,
      isFav: true,
    });
    for (const pl of playlists) {
      if (pl.id === 'favorites') continue;
      items.push({
        id: pl.id,
        name: pl.name,
        meta: `歌单 · ${pl.trackIds.length} 首`,
        cover: pl.tracksSnapshot?.[0]?.artwork,
      });
    }
    return items;
  }, [playlists, profile.likedTrackIds.length]);

  const refreshLocalAndOffline = useCallback(async () => {
    const [locals, offlines] = await Promise.all([
      getAllLocalScannedRecords(),
      getAllOfflineTracks(),
    ]);
    setLocalRecords(locals);
    setOfflineRecords(offlines);
  }, []);

  const loadDiscover = useCallback(async (genre: string) => {
    setDiscoverLoading(true);
    setDiscoverError(false);
    try {
      const params = genre && genre !== '全部' ? `?genre=${encodeURIComponent(genre)}` : '';
      const res = await fetch(`/api/discover${params}`);
      if (res.ok) {
        const data = (await res.json()) as {
          audius: Track[];
          archive: Track[];
          server: Track[];
        };
        setAudiusTracks(data.audius || []);
        setArchiveTracks(data.archive || []);
        setServerTracks(data.server || []);
      } else {
        setDiscoverError(true);
      }
    } catch {
      // Offline mode gracefully uses IndexedDB
      setDiscoverError(true);
    } finally {
      setDiscoverLoading(false);
    }
  }, []);

  const loadPlaylistsAndRecommendations = useCallback(async () => {
    try {
      const [plRes, recRes, srvRes] = await Promise.all([
        fetch('/api/playlists'),
        fetch('/api/recommendations'),
        fetch('/api/server-library'),
      ]);
      if (plRes.ok) {
        const data = (await plRes.json()) as {playlists: Playlist[]; profile: ListeningProfile};
        setPlaylists(data.playlists || []);
        if (data.profile) setProfile(data.profile);
      }
      if (recRes.ok) {
        const recData = (await recRes.json()) as {recommendations: Track[]; profile: ListeningProfile};
        setRecommendations(recData.recommendations || []);
        if (recData.profile) setProfile(recData.profile);
      }
      if (srvRes.ok) {
        const srvData = (await srvRes.json()) as {musicDir: string; tracks: Track[]};
        setMusicDir(srvData.musicDir || '');
        setServerTracks(srvData.tracks || []);
      }
    } catch {
      // Offline fallback
    }
  }, []);

  useEffect(() => {
    void refreshLocalAndOffline();
    void loadDiscover('全部');
    void loadPlaylistsAndRecommendations();
  }, [refreshLocalAndOffline, loadDiscover, loadPlaylistsAndRecommendations]);

  // Dynamic album art color extraction -> CSS custom properties
  useEffect(() => {
    let active = true;
    void extractAccentColor(currentTrack?.artwork).then((color) => {
      if (!active) return;
      document.documentElement.style.setProperty('--accent-dynamic', color.hex);
      document.documentElement.style.setProperty('--accent-rgb', color.rgb);
    });
    return () => {
      active = false;
    };
  }, [currentTrack?.artwork]);

  // 顶部分类胶囊：选中项自动滚入可视区（手机窄屏分类较多时）
  useEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-pill-active="true"]');
    if (!el) return;
    el.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
  }, [selectedGenre, activeTab]);

  const fetchLyricsForTrack = useCallback(async (track: Track): Promise<SyncedLyricsResult | null> => {
    const customSaved = await getCustomLyricsOffline(track.id);
    if (customSaved) {
      return customSaved;
    }

    if (track.embeddedLyrics) {
      const lines = parseLrcText(track.embeddedLyrics);
      return {
        trackId: track.id,
        source: 'embedded',
        instrumental: false,
        syncedLyrics: lines.length > 0 ? track.embeddedLyrics : null,
        plainLyrics: track.embeddedLyrics,
        lines,
      };
    }

    const cached = await getOfflineTrack(track.id);
    if (cached?.lyrics) {
      return cached.lyrics;
    }

    try {
      const params = new URLSearchParams({
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        duration: String(track.duration || 0),
      });
      const res = await fetch(`/api/lyrics?${params.toString()}`);
      if (res.ok) {
        return (await res.json()) as SyncedLyricsResult;
      }
    } catch {
      // Offline or unavailable
    }
    return null;
  }, []);

  const reportListenEvent = useCallback(
    async (track: Track, completed: boolean, skipped: boolean) => {
      try {
        const res = await fetch('/api/events/listen', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({track, completed, skipped}),
        });
        if (res.ok) {
          const data = (await res.json()) as {profile: ListeningProfile};
          if (data.profile) setProfile(data.profile);
        }
      } catch {
        // Ignore offline analytics failure
      }
    },
    []
  );

  const buildShuffledTracks = useCallback((list: Track[], excludeId?: string) => {
    const arr = list.filter((t) => t.id !== excludeId);
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }, []);

  const dedupTracks = useCallback((list: Track[]) => {
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const item of list) {
      if (!item || seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    return out;
  }, []);

  const upcomingContextTracks = useMemo(() => {
    if (contextQueue.length === 0) return [];
    if (playMode === 'shuffle') {
      const remaining = shuffledOrder.filter((t) => t.id !== currentTrack?.id);
      if (remaining.length > 0) return remaining;
      return contextQueue.filter((t) => t.id !== currentTrack?.id);
    }
    if (!currentTrack) return contextQueue;
    const idx = contextQueue.findIndex((t) => t.id === currentTrack.id);
    if (idx === -1) return contextQueue.filter((t) => t.id !== currentTrack.id);
    return contextQueue.slice(idx + 1);
  }, [contextQueue, currentTrack, playMode, shuffledOrder]);

  const playTrack = useCallback(
    async (
      track: Track,
      sourceList?: Track[],
      label?: string,
      options?: {skipHistory?: boolean}
    ) => {
      setPlaybackError(null);

      if (currentTrack && currentTrack.id !== track.id) {
        const elapsed = (Date.now() - trackStartTimeRef.current) / 1000;
        if (elapsed > 2 && elapsed < 20) {
          void reportListenEvent(currentTrack, false, true);
        }
        if (!options?.skipHistory) {
          playHistoryRef.current = [...playHistoryRef.current.slice(-49), currentTrack];
        }
      }

      if (sourceList && sourceList.length > 0) {
        const cleanList = dedupTracks(sourceList);
        setContextQueue(cleanList);
        if (label) setContextLabel(label);
        if (playMode === 'shuffle') {
          setShuffledOrder(buildShuffledTracks(cleanList, track.id));
        } else {
          setShuffledOrder([]);
        }
      } else {
        if (contextQueue.length === 0) {
          setContextQueue([track]);
        }
        if (playMode === 'shuffle') {
          setShuffledOrder((prev) => {
            const filtered = prev.filter((t) => t.id !== track.id);
            return filtered.length > 0 ? filtered : buildShuffledTracks(contextQueue, track.id);
          });
        }
      }

      setCurrentTrack(track);
      setCurrentTime(0);
      setDuration(track.duration || 0);
      trackStartTimeRef.current = Date.now();

      try {
        const cached = await getOfflineTrack(track.id);
        await audioEngine.loadAndPlay(track, cached?.audioBlob);
        setIsPlaying(true);
        void reportListenEvent(track, false, false);
      } catch (err) {
        setIsPlaying(false);
        setPlaybackError(
          err instanceof Error
            ? `播放失败：${err.message}`
            : '当前曲目无法解码或网络连接中断'
        );
      }

      setLyricsLoading(true);
      setLyrics(null);
      const lyr = await fetchLyricsForTrack(track);
      setLyrics(lyr);
      setLyricsLoading(false);
    },
    [
      buildShuffledTracks,
      contextQueue,
      currentTrack,
      dedupTracks,
      fetchLyricsForTrack,
      playMode,
      reportListenEvent,
    ]
  );

  const handlePlayNext = useCallback(
    (track: Track) => {
      setManualQueue((prev) => [track, ...prev.filter((t) => t.id !== track.id)]);
      showToast(`「${track.title}」将作为下一首播放`);
    },
    [showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setManualQueue((prev) => {
        if (prev.some((t) => t.id === track.id)) return prev;
        return [...prev, track];
      });
      showToast(`已将「${track.title}」加入播放队列`);
    },
    [showToast]
  );

  const handleMoveManual = useCallback((index: number, delta: -1 | 1) => {
    setManualQueue((prev) => {
      const target = index + delta;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }, []);

  const handleRemoveManual = useCallback((index: number) => {
    setManualQueue((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  const handlePromoteToNext = useCallback(
    (track: Track) => {
      setShuffledOrder((prev) => prev.filter((t) => t.id !== track.id));
      setManualQueue((prev) => [track, ...prev.filter((t) => t.id !== track.id)]);
      showToast(`已将「${track.title}」置顶为下一首`);
    },
    [showToast]
  );

  const handleRemoveContextTrack = useCallback((trackId: string) => {
    setContextQueue((prev) => prev.filter((t) => t.id !== trackId));
    setShuffledOrder((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const handleClearUpcoming = useCallback(() => {
    setManualQueue([]);
    setShuffledOrder([]);
    setContextQueue(currentTrack ? [currentTrack] : []);
    showToast('已清空后续待播队列');
  }, [currentTrack, showToast]);

  const handleNext = useCallback(
    (isAutoAdvance = false) => {
      if (isAutoAdvance && playMode === 'repeat-one' && currentTrack) {
        audioEngine.seek(0);
        void audioEngine.play();
        return;
      }

      if (manualQueue.length > 0) {
        const [nextManual, ...restManual] = manualQueue;
        setManualQueue(restManual);
        void playTrack(nextManual);
        return;
      }

      if (playMode === 'shuffle') {
        const nextList =
          shuffledOrder.length > 0
            ? shuffledOrder.filter((t) => t.id !== currentTrack?.id)
            : buildShuffledTracks(contextQueue, currentTrack?.id);
        if (nextList.length > 0) {
          const [nextTrack, ...rest] = nextList;
          setShuffledOrder(rest);
          void playTrack(nextTrack);
          return;
        }
      }

      if (upcomingContextTracks.length > 0) {
        void playTrack(upcomingContextTracks[0]);
        return;
      }

      if (playMode === 'repeat-all' && contextQueue.length > 0) {
        void playTrack(contextQueue[0]);
        return;
      }

      setIsPlaying(false);
    },
    [
      buildShuffledTracks,
      contextQueue,
      currentTrack,
      manualQueue,
      playMode,
      playTrack,
      shuffledOrder,
      upcomingContextTracks,
    ]
  );

  const handlePrev = useCallback(() => {
    if (currentTime > 4) {
      audioEngine.seek(0);
      return;
    }
    const prevFromHistory = playHistoryRef.current.pop();
    if (prevFromHistory) {
      void playTrack(prevFromHistory, undefined, undefined, {skipHistory: true});
      return;
    }
    if (contextQueue.length === 0) return;
    const idx = contextQueue.findIndex((t) => t.id === currentTrack?.id);
    const prevIdx = idx > 0 ? idx - 1 : contextQueue.length - 1;
    void playTrack(contextQueue[prevIdx], undefined, undefined, {skipHistory: true});
  }, [contextQueue, currentTime, currentTrack, playTrack]);

  // Sleep Timer countdown tick & auto fade-out pause
  useEffect(() => {
    if (sleepTimerMode !== 'countdown' || !sleepTimerEndAt) return;

    const tick = () => {
      const remMs = sleepTimerEndAt - Date.now();
      if (remMs <= 0) {
        setSleepTimerMode('off');
        setSleepTimerEndAt(null);
        setSleepTimerRemainingSec(0);
        audioEngine.fadeOutAndPause(volume, 1800);
        showToast('定时关闭时间到，已为您暂停播放');
        return;
      }
      setSleepTimerRemainingSec(Math.ceil(remMs / 1000));
    };

    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [sleepTimerMode, sleepTimerEndAt, showToast, volume]);

  const handleSelectSleepMinutes = useCallback(
    (minutes: number) => {
      const endAt = Date.now() + minutes * 60 * 1000;
      setSleepTimerMode('countdown');
      setSleepTimerEndAt(endAt);
      setSleepTimerRemainingSec(minutes * 60);
      showToast(`已开启定时关闭：${minutes} 分钟后暂停播放`);
    },
    [showToast]
  );

  const handleSelectSleepEndOfTrack = useCallback(() => {
    setSleepTimerMode('end-of-track');
    setSleepTimerEndAt(null);
    setSleepTimerRemainingSec(0);
    showToast('已设定：当前歌曲播完后自动暂停');
  }, [showToast]);

  const handleCancelSleepTimer = useCallback(() => {
    setSleepTimerMode('off');
    setSleepTimerEndAt(null);
    setSleepTimerRemainingSec(0);
    showToast('已关闭定时停止');
  }, [showToast]);

  useEffect(() => {
    const el = audioEngine.getElement();

    const onTimeUpdate = () => setCurrentTime(el.currentTime || 0);
    const onLoadedMeta = () => {
      if (Number.isFinite(el.duration) && el.duration > 0) {
        setDuration(el.duration);
      }
    };
    const onPlay = () => setIsPlaying(true);
    const onPause = () => setIsPlaying(false);
    const onEnded = () => {
      if (currentTrack) {
        void reportListenEvent(currentTrack, true, false);
      }
      if (sleepTimerMode === 'end-of-track') {
        setSleepTimerMode('off');
        setSleepTimerEndAt(null);
        setSleepTimerRemainingSec(0);
        setIsPlaying(false);
        showToast('当前歌曲播放完毕，定时关闭已暂停播放');
        return;
      }
      handleNext(true);
    };
    const onError = () => {
      setIsPlaying(false);
      setPlaybackError('音频流加载受阻或格式暂不被当前浏览器支持');
    };

    el.addEventListener('timeupdate', onTimeUpdate);
    el.addEventListener('loadedmetadata', onLoadedMeta);
    el.addEventListener('play', onPlay);
    el.addEventListener('pause', onPause);
    el.addEventListener('ended', onEnded);
    el.addEventListener('error', onError);

    if (currentTrack) {
      audioEngine.updateMediaSession(currentTrack, {
        onPlay: () => void audioEngine.play(),
        onPause: () => audioEngine.pause(),
        onPrev: handlePrev,
        onNext: () => handleNext(false),
        onSeek: (t) => audioEngine.seek(t),
      });
    }

    return () => {
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.removeEventListener('loadedmetadata', onLoadedMeta);
      el.removeEventListener('play', onPlay);
      el.removeEventListener('pause', onPause);
      el.removeEventListener('ended', onEnded);
      el.removeEventListener('error', onError);
    };
  }, [currentTrack, handleNext, handlePrev, reportListenEvent, showToast, sleepTimerMode]);

  const togglePlayPause = useCallback(async () => {
    if (!currentTrack) {
      const first = recommendations[0] || audiusTracks[0] || serverTracks[0] || localTracks[0] || offlineTracks[0];
      const pool = recommendations.length > 0 ? recommendations : audiusTracks.length > 0 ? audiusTracks : serverTracks;
      if (first) await playTrack(first, pool);
      return;
    }
    if (isPlaying) {
      audioEngine.pause();
    } else {
      try {
        await audioEngine.play();
      } catch {
        setPlaybackError('无法继续播放，请检查音频源或网络');
      }
    }
  }, [audiusTracks, currentTrack, isPlaying, localTracks, offlineTracks, playTrack, recommendations, serverTracks]);

  const handleToggleLike = useCallback(
    async (track: Track) => {
      try {
        const res = await fetch('/api/profile/like', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({track}),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            liked: boolean;
            profile: ListeningProfile;
            playlists: Playlist[];
          };
          setProfile(data.profile);
          setPlaylists(data.playlists);
          showToast(data.liked ? `已添加到「我喜欢的音乐」` : `已从「我喜欢的音乐」移除`);
          void loadPlaylistsAndRecommendations();
        }
      } catch {
        showToast('离线状态下暂不支持同步云端喜欢列表');
      }
    },
    [loadPlaylistsAndRecommendations, showToast]
  );

  const handleDownloadOffline = useCallback(
    async (track: Track) => {
      if (offlineIdsSet.has(track.id)) {
        showToast('该曲目已在离线缓存中');
        return;
      }
      setDownloadProgressMap((prev) => ({...prev, [track.id]: 1}));
      try {
        const lyr = await fetchLyricsForTrack(track);
        await downloadTrackOffline(track, lyr || undefined, (pct) => {
          setDownloadProgressMap((prev) => ({...prev, [track.id]: pct}));
        });
        await refreshLocalAndOffline();
        showToast(`「${track.title}」已离线保存，断网也可畅听`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : '离线下载失败');
        setDownloadProgressMap((prev) => {
          const next = {...prev};
          delete next[track.id];
          return next;
        });
      }
    },
    [fetchLyricsForTrack, offlineIdsSet, refreshLocalAndOffline, showToast]
  );

  const runSearch = useCallback(
    async (rawQ: string, mode: 'all' | 'artist' | 'title') => {
      const q = rawQ.trim();
      if (!q) {
        setSearchResults(null);
        return;
      }

      setSearching(true);
      setActiveTab('search');

      const lower = q.toLowerCase();
      const clientMatches = [...localTracks, ...offlineTracks].filter((t) => {
        const titleL = t.title.toLowerCase();
        const artistL = t.artist.toLowerCase();
        const albumL = t.album.toLowerCase();
        if (mode === 'artist') return artistL.includes(lower) || titleL.startsWith(lower);
        if (mode === 'title') return titleL.includes(lower);
        return titleL.includes(lower) || artistL.includes(lower) || albumL.includes(lower);
      });

      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(q)}&mode=${encodeURIComponent(mode)}`
        );
        if (res.ok) {
          const data = (await res.json()) as {tracks: Track[]};
          const dedup = new Map<string, Track>();
          for (const t of [...clientMatches, ...(data.tracks || [])]) {
            if (!dedup.has(t.id)) dedup.set(t.id, t);
          }
          setSearchResults(Array.from(dedup.values()));
        } else {
          setSearchResults(clientMatches);
        }
      } catch {
        setSearchResults(clientMatches);
      } finally {
        setSearching(false);
      }
    },
    [localTracks, offlineTracks]
  );

  const handleSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await runSearch(searchQuery, searchMode);
  };

  const handleScanDeviceFiles = async (files: FileList) => {
    setScanning(true);
    setScanStatus('正在解析本地无损音频标签与内嵌封面...');
    try {
      const records = await scanLocalAudioFiles(files, (done, total, name) => {
        setScanStatus(`正在解码 (${done}/${total}): ${name}`);
      });
      await refreshLocalAndOffline();
      setScanStatus(`扫描完成，成功导入 ${records.length} 首本地曲目`);
      showToast(`已导入 ${records.length} 首本地音乐`);
      setActiveTab('library');
      setLibraryFilter('local');
    } catch {
      setScanStatus('部分音频文件解码失败，请确认格式为 FLAC / WAV / MP3 / AAC / OGG');
    } finally {
      setScanning(false);
    }
  };

  const handleUploadToServer = async (files: FileList) => {
    setScanning(true);
    let uploaded = 0;
    const list = Array.from(files);
    try {
      for (let i = 0; i < list.length; i++) {
        const file = list[i];
        setScanStatus(`正在上传至云服务器 (${i + 1}/${list.length}): ${file.name}`);
        const res = await fetch('/api/server-library/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-file-name': encodeURIComponent(file.name),
          },
          body: file,
        });
        if (res.ok) uploaded++;
      }
      await loadPlaylistsAndRecommendations();
      setScanStatus(`上传完成：已入库 ${uploaded} 首曲目至云服务器`);
      showToast(`已上传 ${uploaded} 首曲目到云服务器`);
      setActiveTab('library');
      setLibraryFilter('server');
    } catch {
      setScanStatus('上传云服务器失败，请检查网络连接');
    } finally {
      setScanning(false);
    }
  };

  const handleRescanServer = async () => {
    setScanning(true);
    setScanStatus('正在重新扫描云服务器媒体目录...');
    try {
      const res = await fetch('/api/server-library/scan', {method: 'POST'});
      if (res.ok) {
        const data = (await res.json()) as {tracks: Track[]; musicDir: string};
        setServerTracks(data.tracks || []);
        setMusicDir(data.musicDir || '');
        setScanStatus(`云服务器扫描完成，共索引 ${data.tracks.length} 首曲目`);
        showToast(`服务器目录已刷新，共 ${data.tracks.length} 首曲目`);
      }
    } catch {
      setScanStatus('无法连接云服务器扫描接口');
      showToast('刷新服务器目录失败');
    } finally {
      setScanning(false);
    }
  };

  const handleCreatePlaylist = async (name: string, description: string) => {
    const res = await fetch('/api/playlists', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name, description}),
    });
    if (res.ok) {
      const data = (await res.json()) as {playlist: Playlist; playlists: Playlist[]};
      setPlaylists(data.playlists);
      setSelectedPlaylistId(data.playlist.id);
      setActiveTab('playlists');
      showToast(`歌单「${name}」已创建`);
    }
  };

  const handleAddTrackToPlaylist = async (playlistId: string, track: Track) => {
    const res = await fetch(`/api/playlists/${playlistId}/tracks`, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({track}),
    });
    if (res.ok) {
      const data = (await res.json()) as {playlists: Playlist[]};
      setPlaylists(data.playlists);
      showToast('已添加到歌单');
    }
  };

  const handleRemoveTrackFromPlaylist = async (playlistId: string, trackId: string) => {
    const res = await fetch(`/api/playlists/${playlistId}/tracks/${encodeURIComponent(trackId)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      const data = (await res.json()) as {playlists: Playlist[]};
      setPlaylists(data.playlists);
      showToast('已从歌单移除');
    }
  };

  const handleDeletePlaylist = async (playlistId: string) => {
    const res = await fetch(`/api/playlists/${playlistId}`, {method: 'DELETE'});
    if (res.ok) {
      const data = (await res.json()) as {playlists: Playlist[]};
      setPlaylists(data.playlists);
      setSelectedPlaylistId('favorites');
      showToast('歌单已删除');
    }
  };

  const activePlaylist = useMemo(
    () => playlists.find((p) => p.id === selectedPlaylistId) || playlists[0] || null,
    [playlists, selectedPlaylistId]
  );

  const activePlaylistTracks = activePlaylist?.tracksSnapshot || [];

  const favoritesPlaylist = useMemo(
    () => playlists.find((p) => p.id === 'favorites') || playlists[0] || null,
    [playlists]
  );

  const displayedLibraryTracks = useMemo(() => {
    if (libraryFilter === 'local') return localTracks;
    if (libraryFilter === 'server') return serverTracks;
    return [...localTracks, ...serverTracks];
  }, [libraryFilter, localTracks, serverTracks]);

  const totalOfflineBytes = useMemo(
    () => offlineRecords.reduce((sum, r) => sum + (r.sizeBytes || 0), 0),
    [offlineRecords]
  );

  const cyclePlayMode = () => {
    const order: PlayMode[] = ['repeat-all', 'repeat-one', 'shuffle', 'sequence'];
    const next = order[(order.indexOf(playMode) + 1) % order.length];
    setPlayMode(next);
    if (next === 'shuffle' && contextQueue.length > 0) {
      setShuffledOrder(buildShuffledTracks(contextQueue, currentTrack?.id));
    }
    showToast(`播放模式：${PLAY_MODE_LABELS[next]}`);
  };

  const openStage = (tab: 'cover' | 'lyrics' | 'eq' = 'cover') => {
    if (!currentTrack && tab === 'eq') {
      setEqModalOpen((v) => !v);
      return;
    }
    if (nowPlayingOpen && nowPlayingInitialTab === tab && tab !== 'cover') {
      setNowPlayingOpen(false);
      return;
    }
    setNowPlayingInitialTab(tab);
    setNowPlayingOpen(true);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  useEffect(() => {
    if (!queueOpen && !eqModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQueueOpen(false);
        setEqModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [queueOpen, eqModalOpen]);

  // Compute next tracks preview for desktop right dock (manual queue + context)
  const upNextTracks = useMemo(() => {
    const combined = [...manualQueue, ...upcomingContextTracks];
    return combined.slice(0, 4);
  }, [manualQueue, upcomingContextTracks]);
  const totalUpcomingCount = manualQueue.length + upcomingContextTracks.length;

  // ===== 派生展示数据 & 通用操作 =====
  const currentThemeMeta = THEMES.find((item) => item.id === theme) || THEMES[0];

  const sleepTimerValue =
    sleepTimerMode === 'off'
      ? '关闭'
      : sleepTimerMode === 'end-of-track'
      ? '本首播完'
      : formatSleepCountdown(sleepTimerRemainingSec);

  const likedCount = favoritesPlaylist?.trackIds.length ?? profile.likedTrackIds.length;

  const handleQueryChange = (value: string) => {
    setSearchQuery(value);
    if (!value.trim()) setSearchResults(null);
  };

  const clearSearch = () => {
    setSearchQuery('');
    setSearchResults(null);
  };

  const goToRecent = () => {
    setActiveTab('discover');
    window.setTimeout(() => {
      document.getElementById('discover-recent')?.scrollIntoView({behavior: 'smooth', block: 'start'});
    }, 90);
  };

  const openPlaylist = (playlistId: string) => {
    setSelectedPlaylistId(playlistId);
    setActiveTab('playlists');
  };

  const handleSelectEqPreset = (id: string, gains: number[]) => {
    setEqPresetId(id);
    setEqGains(gains);
    audioEngine.setEQGains(gains);
  };

  const handleChangeEqBand = (idx: number, val: number) => {
    const next = [...eqGains];
    next[idx] = val;
    setEqGains(next);
    setEqPresetId('custom');
    audioEngine.setEQGains(next);
  };

  const handleBindCustomLyrics = async (
    trackId: string,
    syncedLyrics: string | null,
    plainLyrics: string | null
  ) => {
    const lines = parseLrcText(syncedLyrics || plainLyrics);
    const nextLyrics: SyncedLyricsResult = {
      trackId,
      source: 'custom',
      instrumental: false,
      syncedLyrics: lines.length > 0 ? syncedLyrics || plainLyrics : null,
      plainLyrics: plainLyrics || syncedLyrics,
      lines,
    };
    setLyrics(nextLyrics);
    await saveCustomLyricsOffline(nextLyrics);
    try {
      await fetch('/api/lyrics/bind', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({trackId, syncedLyrics, plainLyrics}),
      });
    } catch {
      // Saved locally in IndexedDB even if offline
    }
    showToast('已更新并保存该曲目的歌词匹配');
  };

  const genreTrackCount = (genre: string) => {
    if (genre === '推荐电台' || genre === '流行榜单') return serverTracks.length;
    return serverTracks.filter((t) => classifyTrack(t) === genre).length;
  };

  // ===== 发现页 Banner 数据（全部来自真实接口数据） =====
  const bannerSlides = useMemo(() => {
    const slides: Array<{
      id: string;
      kind: 'photo' | 'feature';
      eyebrow: string;
      title: string;
      subtitle: string;
      cover: string;
      cta: string;
      onPlay: () => void;
    }> = [];
    const fallbackPool = recommendations.length > 0 ? recommendations : serverTracks;

    slides.push({
      id: 'welcome',
      kind: 'photo',
      eyebrow: 'VINYPULSE · 律动黑胶',
      title: '音乐，让生活更美好',
      subtitle: '发现好歌 · 收藏心动 · 随时离线畅听',
      cover: heroVinyl,
      cta: '立即播放',
      onPlay: () => {
        if (fallbackPool[0]) void playTrack(fallbackPool[0], fallbackPool, '每日推荐');
      },
    });

    const topRec = shelfRecommendations[0] || recommendations[0];
    if (topRec) {
      slides.push({
        id: `rec_${topRec.id}`,
        kind: 'feature',
        eyebrow: '每日推荐',
        title: topRec.title,
        subtitle: `${topRec.artist} · ${topRec.matchReason || topRec.genre || '为你精选'}`,
        cover: topRec.artwork || heroVinyl,
        cta: '立即播放',
        onPlay: () => {
          const list = shelfRecommendations.length > 0 ? shelfRecommendations : recommendations;
          void playTrack(topRec, list, '每日推荐');
        },
      });
    }

    const featuredPlaylist = playlists.find(
      (p) => p.id !== 'favorites' && (p.tracksSnapshot?.length || 0) > 0
    );
    if (featuredPlaylist) {
      const list = featuredPlaylist.tracksSnapshot || [];
      slides.push({
        id: `pl_${featuredPlaylist.id}`,
        kind: 'feature',
        eyebrow: '我的歌单',
        title: featuredPlaylist.name,
        subtitle: `${list.length} 首 · ${featuredPlaylist.description || '私人收藏歌单'}`,
        cover: list[0]?.artwork || heroVinyl,
        cta: '播放歌单',
        onPlay: () => {
          if (list[0]) void playTrack(list[0], list, featuredPlaylist.name);
        },
      });
    }

    return slides;
  }, [playlists, playTrack, recommendations, serverTracks, shelfRecommendations]);

  const bannerSlideCount = bannerSlides.length;
  const activeBannerIdx = bannerSlideCount > 0 ? bannerIdx % bannerSlideCount : 0;

  useEffect(() => {
    if (bannerSlideCount <= 1) return;
    const id = window.setInterval(() => {
      setBannerIdx((prev) => (prev + 1) % bannerSlideCount);
    }, 6000);
    return () => window.clearInterval(id);
  }, [bannerSlideCount]);

  // 搜索页「浏览全部」分类卡片（公开源 + 曲库分类，均对应真实页面/数据）
  const browseCards = [
    {
      title: '个人云服务器曲库',
      gradient: 'linear-gradient(135deg,#0EA5E9,#0E7490)',
      cover: coverAnalog,
      action: () => {
        setLibraryFilter('server');
        setActiveTab('library');
      },
    },
    {
      title: '我的播放列表',
      gradient: 'linear-gradient(135deg,#7C3AED,#4C1D95)',
      cover: coverMidnight,
      action: () => setActiveTab('playlists'),
    },
    {
      title: '离线无损中心',
      gradient: 'linear-gradient(135deg,#10B981,#065F46)',
      cover: coverAcoustic,
      action: () => setActiveTab('offline'),
    },
    {
      title: '个人专辑',
      gradient: 'linear-gradient(135deg,#14B8A6,#115E59)',
      cover: heroVinyl,
      action: () => {
        setSelectedGenre('个人专辑');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '8090经典歌曲',
      gradient: 'linear-gradient(135deg,#F97316,#9A3412)',
      cover: coverMidnight,
      action: () => {
        setSelectedGenre('8090经典歌曲');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '网络流行',
      gradient: 'linear-gradient(135deg,#A855F7,#581C87)',
      cover: coverAnalog,
      action: () => {
        setSelectedGenre('网络流行');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '摇滚',
      gradient: 'linear-gradient(135deg,#EF4444,#7F1D1D)',
      cover: heroVinyl,
      action: () => {
        setSelectedGenre('摇滚');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '经典英文歌曲',
      gradient: 'linear-gradient(135deg,#3B82F6,#1E3A8A)',
      cover: coverAcoustic,
      action: () => {
        setSelectedGenre('经典英文歌曲');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '推荐电台 FM',
      gradient: 'linear-gradient(135deg,#F59E0B,#78350F)',
      cover: coverAnalog,
      action: () => {
        setSelectedGenre('推荐电台');
        setRadioSeed((s) => s + 1);
        setActiveTab('discover');
      },
    },
    {
      title: '心愿单抓歌',
      gradient: 'linear-gradient(135deg,#22C55E,#14532D)',
      cover: coverMidnight,
      action: () => setWishlistModalOpen(true),
    },
  ];

  const renderTrackTableHeader = () => (
    <div className="hidden md:flex items-center gap-3 px-4 py-2 mb-1 text-[11px] font-medium vp-t3 select-none">
      <span className="w-8 text-center">#</span>
      <span className="flex-1 min-w-0">标题</span>
      <span className="hidden lg:block w-44 xl:w-56 pr-2">专辑 / 音质规格</span>
      <span className="w-[188px] text-right pr-8 flex items-center justify-end">
        <Clock3 className="w-3.5 h-3.5" />
      </span>
    </div>
  );

  interface TrackListOpts {
    label: string;
    list?: Track[];
    withHeader?: boolean;
    withCategory?: boolean;
    offset?: number;
    removeLabel?: string;
    canRemove?: (track: Track) => boolean;
    onRemove?: (track: Track) => void | Promise<void>;
    /** 窄卡片场景：不显示桌面端专辑/规格列 */
    compact?: boolean;
  }

  const renderTrackList = (tracks: Track[], opts: TrackListOpts) => (
    <>
      {opts.withHeader && renderTrackTableHeader()}
      <div className="space-y-0.5">
        {tracks.map((track, idx) => {
          const allowRemove = Boolean(opts.onRemove) && (!opts.canRemove || opts.canRemove(track));
          return (
            <TrackRow
              key={track.id}
              track={track}
              index={idx + (opts.offset ?? 0)}
              isCurrent={currentTrack?.id === track.id}
              isPlaying={isPlaying}
              isLiked={likedSet.has(track.id)}
              isOfflineCached={offlineIdsSet.has(track.id)}
              downloadProgress={downloadProgressMap[track.id]}
              onPlay={(t) => void playTrack(t, opts.list ?? tracks, opts.label)}
              onToggleLike={(t) => void handleToggleLike(t)}
              onDownloadOffline={(t) => void handleDownloadOffline(t)}
              onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
              onPlayNext={handlePlayNext}
              onAddToQueue={handleAddToQueue}
              onRemoveFromView={allowRemove ? (t) => void opts.onRemove?.(t) : undefined}
              removeLabel={opts.removeLabel}
              compact={opts.compact}
              resolvedCategory={opts.withCategory ? classifyTrack(track) : undefined}
              categoryOptions={opts.withCategory ? TRACK_CATEGORIES : undefined}
              onChangeCategory={
                opts.withCategory ? (t, cat) => void handleChangeTrackCategory(t, cat) : undefined
              }
            />
          );
        })}
      </div>
    </>
  );

  const navItems: Array<{id: NavTab; label: string; labelLong?: string; Icon: React.ComponentType<{className?: string}>}> = [
    {id: 'discover', label: '发现', Icon: Home},
    {id: 'search', label: '搜索', Icon: Search},
    {id: 'library', label: '音乐库', Icon: Library},
    {id: 'offline', label: '下载与离线', labelLong: '离线', Icon: HardDriveDownload},
    {id: 'mine', label: '我的', Icon: User},
  ];

  const isNavActive = (id: NavTab) => {
    if (id === 'library') return activeTab === 'library' || activeTab === 'playlists';
    return activeTab === id;
  };

  const goToTab = (id: NavTab) => {
    setActiveTab(id);
    if (id === 'discover') {
      window.scrollTo({top: 0, behavior: 'smooth'});
    } else {
      window.scrollTo({top: 0, behavior: 'auto'});
    }
  };

  // ============================================================
  // 渲染
  // ============================================================
  return (
    <div className="vp-app min-h-[100dvh]">
      {/* 离线提示 */}
      {!isOnline && (
        <div
          className="flex items-center justify-center gap-2 px-4 py-1.5 text-[11px] font-medium"
          style={{
            background: 'color-mix(in srgb, var(--vp-danger) 12%, var(--vp-surface))',
            color: 'var(--vp-danger)',
            borderBottom: '1px solid color-mix(in srgb, var(--vp-danger) 24%, transparent)',
          }}
        >
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>离线模式 · 可随时畅听已缓存至本地的音乐与歌词</span>
        </div>
      )}

      {/* ============ 桌面端顶栏 ============ */}
      <header
        className="vp-header hidden md:block"
        style={{borderBottom: '1px solid var(--vp-border)'}}
      >
        <div className="max-w-[1440px] mx-auto px-5 h-[72px] flex items-center gap-4">
          <button
            type="button"
            onClick={() => goToTab('discover')}
            aria-label="VinyPulse 首页"
            className="flex items-center gap-2.5 shrink-0 cursor-pointer"
          >
            <span
              className="w-10 h-10 rounded-[13px] flex items-center justify-center text-white shrink-0"
              style={{
                background: 'var(--vp-btn-grad)',
                boxShadow: '0 6px 16px color-mix(in srgb, var(--vp-primary) 30%, transparent)',
              }}
            >
              <Music2 className="w-5 h-5" />
            </span>
            <span className="text-left">
              <span className="block text-[17px] font-bold leading-tight vp-t1">VinyPulse</span>
              <span className="block text-[10px] vp-t2 leading-tight mt-0.5">律动黑胶 · 让音乐更自由</span>
            </span>
          </button>

          <form
            onSubmit={handleSearchSubmit}
            className="vp-search flex-1 max-w-[420px] min-w-0 ml-2"
          >
            <Search className="w-[18px] h-[18px] vp-t3 shrink-0" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => handleQueryChange(e.target.value)}
              placeholder="搜索歌曲、歌手、专辑..."
              aria-label="搜索歌曲、歌手、专辑"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={clearSearch}
                aria-label="清空搜索"
                className="vp-icon-btn w-8 h-8 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <button
              type="submit"
              className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
              style={{minHeight: '36px', borderRadius: '999px', padding: '0 14px'}}
            >
              搜索
            </button>
          </form>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={() => setThemePickerOpen(true)}
              aria-label="切换主题"
              title={`当前主题：${currentThemeMeta.name}`}
              className="vp-icon-btn vp-icon-btn-soft"
            >
              <Palette className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => setWishlistModalOpen(true)}
              className="vp-btn vp-btn-soft vp-btn-sm"
            >
              <ListMusic className="w-4 h-4 vp-pt" />
              <span>心愿单</span>
            </button>
            <button
              type="button"
              onClick={() => setScanModalOpen(true)}
              className="vp-btn vp-btn-primary vp-btn-sm"
            >
              <FolderSearch className="w-4 h-4" />
              <span>导入音频</span>
            </button>
            <button
              type="button"
              onClick={() => goToTab('mine')}
              aria-label="我的"
              title="我的"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer"
              style={{background: 'var(--vp-btn-grad)'}}
            >
              <User className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* ============ 移动端顶栏 ============ */}
      <header
        className="vp-header md:hidden"
        style={{paddingTop: 'env(safe-area-inset-top, 0px)'}}
      >
        <div className="h-[60px] px-4 flex items-center justify-between gap-3">
          {activeTab === 'playlists' || activeTab === 'offline' ? (
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab(activeTab === 'playlists' ? 'library' : 'mine')}
                aria-label="返回"
                className="vp-icon-btn vp-icon-btn-soft shrink-0"
              >
                <ChevronLeft className="w-5 h-5" />
              </button>
              <h1 className="text-base font-semibold vp-t1 truncate">
                {activeTab === 'playlists' ? '歌单' : '下载与离线'}
              </h1>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => goToTab('discover')}
              aria-label="VinyPulse 首页"
              className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
            >
              <span
                className="w-10 h-10 rounded-[13px] flex items-center justify-center text-white shrink-0"
                style={{
                  background: 'var(--vp-btn-grad)',
                  boxShadow: '0 6px 16px color-mix(in srgb, var(--vp-primary) 30%, transparent)',
                }}
              >
                <Music2 className="w-5 h-5" />
              </span>
              <span className="min-w-0">
                <span className="block text-[17px] font-bold leading-tight vp-t1 truncate">VinyPulse</span>
                <span className="block text-[10px] vp-t2 truncate mt-0.5">律动黑胶 · 让音乐更自由</span>
              </span>
            </button>
          )}

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setThemePickerOpen(true)}
              aria-label="切换主题"
              title={`当前主题：${currentThemeMeta.name}`}
              className="vp-icon-btn vp-icon-btn-soft"
            >
              <Palette className="w-[18px] h-[18px]" />
            </button>
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="打开账号与工具抽屉"
              className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 cursor-pointer active:scale-95 transition-transform"
              style={{background: 'var(--vp-btn-grad)'}}
            >
              <User className="w-[18px] h-[18px]" />
            </button>
          </div>
        </div>
      </header>

      {/* ============ 主体三栏 ============ */}
      <div className="max-w-[1440px] mx-auto md:flex md:items-start md:gap-4 md:px-5">
        {/* 桌面左栏 */}
        <aside className="hidden md:flex md:flex-col w-[224px] shrink-0 sticky top-[72px] h-[calc(100vh-180px)] pt-5 gap-3 overflow-y-auto no-scrollbar">
          <nav className="vp-card p-2 space-y-0.5 shrink-0">
            {navItems.map(({id, label, Icon}) => {
              const active = isNavActive(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => goToTab(id)}
                  className={`w-full flex items-center gap-3 px-3 min-h-[44px] rounded-[14px] text-sm transition-colors cursor-pointer ${
                    active ? 'vp-bg-soft vp-pt font-semibold' : 'vp-t2 font-medium hover:bg-[var(--vp-surface-2)]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="vp-card p-2 space-y-0.5 shrink-0">
            <p className="px-3 pt-2 pb-1.5 text-[11px] font-semibold vp-t3 tracking-wide">我的收藏</p>
            <button
              type="button"
              onClick={() => openPlaylist('favorites')}
              className="w-full flex items-center gap-3 px-3 min-h-[42px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <Heart className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">我喜欢的音乐</span>
              <span className="text-[11px] vp-t3 font-mono-num">{likedCount}</span>
            </button>
            <button
              type="button"
              onClick={goToRecent}
              className="w-full flex items-center gap-3 px-3 min-h-[42px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <History className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">最近播放</span>
            </button>
            <button
              type="button"
              onClick={() => setWishlistModalOpen(true)}
              className="w-full flex items-center gap-3 px-3 min-h-[42px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <ListMusic className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">心愿单抓歌</span>
            </button>
            <button
              type="button"
              onClick={() => setThemePickerOpen(true)}
              className="w-full flex items-center gap-3 px-3 min-h-[42px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <Palette className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">主题选择</span>
              <span className="text-[11px] vp-t3 truncate max-w-[62px]">{currentThemeMeta.name}</span>
            </button>
          </div>

          <div className="vp-card p-2 flex-1 min-h-[140px] flex flex-col">
            <div className="flex items-center justify-between px-2 pt-1.5 pb-1">
              <p className="text-[11px] font-semibold vp-t3 tracking-wide">我的歌单</p>
              <button
                type="button"
                onClick={() => setCreatePlaylistOpen(true)}
                aria-label="新建歌单"
                title="新建歌单"
                className="vp-icon-btn w-7 h-7"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto space-y-0.5 pr-0.5">
              {playlists.length === 0 ? (
                <p className="px-2 py-3 text-[11px] vp-t3">还没有歌单，点击 + 新建</p>
              ) : (
                playlists.map((pl) => {
                  const selected = activeTab === 'playlists' && activePlaylist?.id === pl.id;
                  const isFav = pl.id === 'favorites';
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => openPlaylist(pl.id)}
                      className={`w-full flex items-center gap-2.5 p-1.5 rounded-[14px] text-left transition-colors cursor-pointer ${
                        selected ? 'vp-bg-soft' : 'hover:bg-[var(--vp-surface-2)]'
                      }`}
                    >
                      <span className="w-10 h-10 rounded-[12px] overflow-hidden shrink-0 block">
                        {isFav ? (
                          <span
                            className="w-full h-full flex items-center justify-center text-white"
                            style={{background: 'var(--vp-btn-grad)'}}
                          >
                            <Heart className="w-4 h-4 fill-current" />
                          </span>
                        ) : (
                          <CoverArt
                            src={pl.tracksSnapshot?.[0]?.artwork}
                            alt={pl.name}
                            className="w-full h-full"
                            size="sm"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block text-xs font-medium truncate ${selected ? 'vp-pt' : 'vp-t1'}`}>
                          {pl.name}
                        </span>
                        <span className="block text-[10px] vp-t2 truncate mt-0.5">
                          {pl.trackIds.length} 首歌曲
                        </span>
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </aside>

        {/* 主内容区 */}
        <main className="flex-1 min-w-0">
          <div className="px-4 md:px-0 pt-1 md:pt-5 pb-[220px] md:pb-[132px]">
            {/* ================= 发现 ================= */}
            {activeTab === 'discover' && (
              <div className="space-y-5 sm:space-y-6">
                {/* 移动端搜索入口 */}
                <div className="md:hidden">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('search');
                      window.setTimeout(() => mobileSearchInputRef.current?.focus(), 120);
                    }}
                    aria-label="搜索歌曲、歌手、专辑"
                    className="vp-search w-full text-left cursor-pointer"
                  >
                    <Search className="w-[18px] h-[18px] vp-t3 shrink-0" />
                    <span className="flex-1 text-sm vp-t3 truncate">搜索歌曲、歌手、专辑...</span>
                  </button>
                </div>

                {/* 问候 + 立即播放 */}
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="vp-page-title truncate">{getTimeGreeting()}，本地听众</h1>
                    <p className="mt-0.5 text-xs vp-t2 truncate">在 VinyPulse 发现属于你的声音</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const pool = recommendations.length > 0 ? recommendations : serverTracks;
                      if (pool[0]) void playTrack(pool[0], pool, '每日推荐');
                    }}
                    className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>立即播放</span>
                  </button>
                </div>

                {/* 分类胶囊 */}
                <div className="flex items-center gap-2 overflow-x-auto no-scrollbar -mx-4 px-4 md:mx-0 md:px-0">
                  {GENRE_FILTERS.map((genre) => {
                    const active = selectedGenre === genre;
                    return (
                      <button
                        key={genre}
                        type="button"
                        data-pill-active={active ? 'true' : undefined}
                        onClick={() => {
                          setSelectedGenre(genre);
                          setSelectedAlbum(null);
                          if (genre === '推荐电台') setRadioSeed((s) => s + 1);
                        }}
                        className={`vp-chip ${active ? 'vp-chip-active' : ''}`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>

                {/* 氛围 Banner 轮播 */}
                <div
                  className="relative rounded-[24px] overflow-hidden"
                  style={{aspectRatio: '2.3 / 1', boxShadow: 'var(--vp-shadow-lg)', background: 'var(--vp-surface-3)'}}
                >
                  {bannerSlides.map((slide, index) => {
                    const active = index === activeBannerIdx;
                    return (
                      <div
                        key={slide.id}
                        aria-hidden={!active}
                        className={`absolute inset-0 transition-opacity duration-700 ${
                          active ? 'opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
                        }`}
                      >
                        {slide.kind === 'photo' ? (
                          <>
                            <img
                              src={slide.cover}
                              alt=""
                              className="absolute inset-0 w-full h-full object-cover"
                              loading={index === 0 ? 'eager' : 'lazy'}
                            />
                            <div className="absolute inset-0" style={{background: 'var(--vp-hero-overlay)'}} />
                          </>
                        ) : (
                          <>
                            <div
                              className="absolute inset-0"
                              style={{
                                background:
                                  'linear-gradient(118deg, color-mix(in srgb, var(--vp-primary-deep) 80%, #140d2b) 0%, color-mix(in srgb, var(--vp-primary) 60%, #1a1033) 56%, color-mix(in srgb, var(--vp-accent) 44%, #1a1033) 100%)',
                              }}
                            />
                            <img
                              src={slide.cover}
                              alt=""
                              aria-hidden="true"
                              className="absolute right-[4%] top-1/2 -translate-y-1/2 w-[34%] aspect-square rounded-full object-cover opacity-40 blur-2xl scale-125"
                              loading="lazy"
                            />
                            <div className="absolute right-[7%] sm:right-[8%] top-1/2 -translate-y-1/2 w-[32%] max-w-[220px] aspect-square rounded-[18px] sm:rounded-[24px] overflow-hidden shadow-2xl ring-1 ring-white/25 rotate-[5deg]">
                              <CoverArt
                                src={slide.cover}
                                alt={slide.title}
                                className="w-full h-full"
                                size="lg"
                              />
                            </div>
                          </>
                        )}
                        <div
                          className={`absolute inset-0 flex flex-col justify-center px-5 sm:px-8 ${
                            slide.kind === 'photo'
                              ? 'max-w-[74%] sm:max-w-[62%]'
                              : 'max-w-[64%] sm:max-w-[58%]'
                          }`}
                        >
                          <span className="text-[10px] font-semibold tracking-[0.14em] text-white/80 uppercase truncate">
                            {slide.eyebrow}
                          </span>
                          <h2 className="mt-1.5 text-[21px] sm:text-[30px] font-bold leading-[1.2] text-white line-clamp-2 drop-shadow-sm">
                            {slide.title}
                          </h2>
                          <p className="mt-1.5 text-[11px] sm:text-[13px] text-white/85 line-clamp-1 sm:line-clamp-2">
                            {slide.subtitle}
                          </p>
                          <button
                            type="button"
                            onClick={slide.onPlay}
                            className="mt-3 self-start inline-flex items-center gap-1.5 h-9 sm:h-10 px-3.5 sm:px-4 rounded-full bg-white/95 text-[12px] sm:text-sm font-bold shadow-lg hover:scale-[1.03] active:scale-[0.97] transition-transform cursor-pointer"
                            style={{color: 'var(--vp-primary-deep)'}}
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>{slide.cta}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {bannerSlides.length > 1 && (
                    <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 flex items-center gap-1.5">
                      {bannerSlides.map((slide, index) => (
                        <button
                          key={slide.id}
                          type="button"
                          aria-label={`切换到第 ${index + 1} 张推荐`}
                          onClick={() => setBannerIdx(index)}
                          className={`h-1.5 rounded-full transition-all cursor-pointer ${
                            index === activeBannerIdx ? 'w-4 bg-white' : 'w-1.5 bg-white/55'
                          }`}
                        />
                      ))}
                    </div>
                  )}
                </div>

                {/* 四个快捷入口 */}
                <div className="grid grid-cols-4 gap-2 sm:gap-3">
                  {(
                    [
                      {
                        id: 'wishlist',
                        label: '心愿单抓歌',
                        caption: '一键抓取',
                        Icon: ListMusic,
                        tone: 'primary',
                        run: () => setWishlistModalOpen(true),
                      },
                      {
                        id: 'recent',
                        label: '最近播放',
                        caption: '继续旅程',
                        Icon: History,
                        tone: 'accent',
                        run: goToRecent,
                      },
                      {
                        id: 'downloads',
                        label: '下载管理',
                        caption: '离线畅听',
                        Icon: HardDriveDownload,
                        tone: 'primary',
                        run: () => setActiveTab('offline'),
                      },
                      {
                        id: 'eq',
                        label: '均衡器',
                        caption: '专属音效',
                        Icon: Sliders,
                        tone: 'accent',
                        run: () => openStage('eq'),
                      },
                    ] as const
                  ).map(({id, label, caption, Icon, tone, run}) => (
                    <button
                      key={id}
                      type="button"
                      onClick={run}
                      className="vp-card flex flex-col items-center justify-center text-center gap-1 px-1.5 py-3 cursor-pointer hover:-translate-y-0.5 transition-transform min-h-[96px]"
                    >
                      <span
                        className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0"
                        style={{
                          background:
                            tone === 'primary'
                              ? 'var(--vp-soft)'
                              : 'color-mix(in srgb, var(--vp-accent) 16%, var(--vp-surface))',
                          color: tone === 'primary' ? 'var(--vp-primary)' : 'var(--vp-accent)',
                        }}
                      >
                        <Icon className="w-[18px] h-[18px]" />
                      </span>
                      <span className="text-xs font-semibold vp-t1 leading-tight mt-1">{label}</span>
                      <span className="text-[10px] vp-t3 leading-tight line-clamp-1">{caption}</span>
                    </button>
                  ))}
                </div>

                {/* 推荐歌单 */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="vp-section-title vp-section-bar">推荐歌单</h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('search')}
                      className="inline-flex items-center gap-0.5 text-xs font-medium vp-t2 hover:text-[var(--vp-primary)] cursor-pointer"
                    >
                      更多
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="vp-shelf">
                    {CURATED_MIXES.map((mix) => (
                      <button
                        key={mix.id}
                        type="button"
                        onClick={() => {
                          setSelectedGenre(mix.genre);
                          setSelectedAlbum(null);
                          if (mix.genre === '推荐电台') setRadioSeed((s) => s + 1);
                          window.scrollTo({top: 0, behavior: 'smooth'});
                        }}
                        className="vp-media-card w-[148px] sm:w-[168px] shrink-0"
                      >
                        <div className="vp-cover relative aspect-[4/3] mb-2.5">
                          <img src={mix.cover} alt={mix.title} className="w-full h-full object-cover" />
                          <div
                            className="absolute inset-0"
                            style={{background: 'linear-gradient(180deg, transparent 42%, rgba(15,10,35,0.72) 100%)'}}
                          />
                          <span className="absolute left-2 bottom-2 flex items-center gap-1.5 text-[11px] font-semibold text-white">
                            <span className="w-5 h-5 rounded-full bg-white/95 flex items-center justify-center">
                              <Play
                                className="w-2.5 h-2.5 fill-current"
                                style={{color: 'var(--vp-primary-deep)'}}
                              />
                            </span>
                            {genreTrackCount(mix.genre)} 首
                          </span>
                        </div>
                        <p className="text-sm font-medium vp-t1 truncate">{mix.title}</p>
                        <p className="mt-0.5 text-[11px] vp-t2 truncate">{mix.subtitle}</p>
                      </button>
                    ))}
                  </div>
                </section>

                {/* 最近播放 */}
                <section id="discover-recent" className="space-y-3 scroll-mt-[76px]">
                  <div className="flex items-center justify-between">
                    <h2 className="vp-section-title vp-section-bar">最近播放</h2>
                    <span className="text-[11px] vp-t3">已聆听 {profile.totalPlays} 首</span>
                  </div>
                  {recentTracks.length === 0 ? (
                    <div className="vp-card p-6 text-center text-xs vp-t2">
                      还没有播放记录，点击上方推荐开始聆听
                    </div>
                  ) : (
                    <div className="vp-card p-1.5 sm:p-2">
                      {renderTrackList(recentTracks, {label: '最近播放', list: recentTracks})}
                    </div>
                  )}
                </section>

                {/* 为你打造 · 每日推荐 */}
                {shelfRecommendations.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="vp-section-title vp-section-bar">为你打造 · 每日推荐</h2>
                      <span className="text-[11px] vp-t3 shrink-0">
                        共 {shelfRecommendations.length} 首
                      </span>
                    </div>
                    <div className="vp-shelf">
                      {shelfRecommendations.slice(0, 10).map((track) => {
                        const active = currentTrack?.id === track.id;
                        return (
                          <div
                            key={track.id}
                            onClick={() => void playTrack(track, shelfRecommendations, '每日推荐')}
                            className="vp-media-card w-[142px] sm:w-[162px] shrink-0 group"
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                void playTrack(track, shelfRecommendations, '每日推荐');
                              }
                            }}
                          >
                            <div className="vp-cover relative aspect-square mb-2.5">
                              <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="lg" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (active) {
                                    void togglePlayPause();
                                  } else {
                                    void playTrack(track, shelfRecommendations, '每日推荐');
                                  }
                                }}
                                aria-label={active && isPlaying ? `暂停 ${track.title}` : `播放 ${track.title}`}
                                className={`absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg transition-all cursor-pointer hover:scale-105 ${
                                  active ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                                }`}
                                style={{background: 'var(--vp-btn-grad)'}}
                              >
                                {active && isPlaying ? (
                                  <Pause className="w-4 h-4 fill-current" />
                                ) : (
                                  <Play className="w-4 h-4 fill-current ml-0.5" />
                                )}
                              </button>
                            </div>
                            <p className={`text-sm font-medium truncate ${active ? 'vp-pt' : 'vp-t1'}`}>
                              {track.title}
                            </p>
                            <p className="mt-0.5 text-[11px] vp-t2 line-clamp-2 leading-relaxed">
                              {track.artist} · {track.matchReason || track.genre || '精选推荐'}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* 个人专辑（选择「个人专辑」时显示） */}
                {selectedGenre === '个人专辑' && albumCollections.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <h2 className="vp-section-title vp-section-bar shrink-0">个人专辑</h2>
                        <span className="text-[11px] vp-t3 truncate">共 {albumCollections.length} 张</span>
                      </div>
                      {selectedAlbum && (
                        <button
                          type="button"
                          onClick={() => setSelectedAlbum(null)}
                          className="text-xs font-semibold vp-pt whitespace-nowrap cursor-pointer"
                        >
                          查看全部专辑曲目
                        </button>
                      )}
                    </div>
                    <div className="vp-shelf">
                      {albumCollections.map((alb) => {
                        const active = selectedAlbum === alb.album;
                        return (
                          <div
                            key={alb.album}
                            onClick={() => setSelectedAlbum(active ? null : alb.album)}
                            className={`vp-media-card w-[142px] sm:w-[162px] shrink-0 group ${active ? 'ring-2 ring-[var(--vp-primary)]' : ''}`}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedAlbum(active ? null : alb.album);
                              }
                            }}
                          >
                            <div className="vp-cover relative aspect-square mb-2.5">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="lg" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAlbum(alb.album);
                                  if (alb.tracks[0]) void playTrack(alb.tracks[0], alb.tracks, alb.album);
                                }}
                                aria-label={`播放专辑 ${alb.album}`}
                                className="absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer hover:scale-105"
                                style={{background: 'var(--vp-btn-grad)'}}
                              >
                                <Play className="w-4 h-4 fill-current ml-0.5" />
                              </button>
                            </div>
                            <p className={`text-sm font-medium truncate ${active ? 'vp-pt' : 'vp-t1'}`}>{alb.album}</p>
                            <p className="mt-0.5 text-[11px] vp-t2 truncate">
                              {alb.artist} · {alb.tracks.length} 首
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* 云端曲库精选列表 */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <h2 className="vp-section-title vp-section-bar truncate">
                        {selectedGenre === '个人专辑' && selectedAlbum
                          ? `专辑 · ${selectedAlbum}`
                          : selectedGenre === '全部'
                          ? '云端曲库精选'
                          : selectedGenre}
                      </h2>
                      <span className="text-[11px] vp-t3 shrink-0">
                        共 {discoverFilteredTracks.length} 首
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {selectedGenre === '推荐电台' && discoverFilteredTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRadioSeed((s) => s + 1);
                            if (discoverFilteredTracks[0]) {
                              void playTrack(discoverFilteredTracks[0], discoverFilteredTracks, '推荐电台');
                            }
                          }}
                          className="vp-chip"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span className="hidden sm:inline">换一批连播</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setWishlistModalOpen(true)}
                        className="vp-chip"
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        <span>心愿单添歌</span>
                      </button>
                    </div>
                  </div>

                  {discoverLoading && serverTracks.length === 0 ? (
                    <div className="vp-card p-10 flex items-center justify-center gap-2 text-sm vp-t2">
                      <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                      <span>正在加载曲库...</span>
                    </div>
                  ) : discoverError && serverTracks.length === 0 ? (
                    <div className="vp-card p-8 text-center space-y-3">
                      <p className="text-sm font-semibold vp-t1">曲库加载失败</p>
                      <p className="text-xs vp-t2">请检查网络连接或服务器状态后重试</p>
                      <button
                        type="button"
                        onClick={() => void loadDiscover(selectedGenre)}
                        className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        重新加载
                      </button>
                    </div>
                  ) : discoverFilteredTracks.length === 0 ? (
                    <div className="vp-card p-8 text-center space-y-3">
                      <p className="text-xs vp-t2 leading-relaxed">
                        当前「{selectedGenre}」分类暂无曲目，可以通过心愿单自动抓取或导入音频。
                      </p>
                      <button
                        type="button"
                        onClick={() => setWishlistModalOpen(true)}
                        className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                      >
                        去心愿单添歌
                      </button>
                    </div>
                  ) : (
                    <div className="vp-card p-1.5 sm:p-2">
                      {renderTrackList(discoverFilteredTracks, {
                        label: selectedGenre === '全部' ? '云端曲库精选' : selectedGenre,
                        list: discoverFilteredTracks,
                        withHeader: true,
                        withCategory: true,
                      })}
                    </div>
                  )}
                </section>

                {/* 歌手精选集 */}
                {shelfArtistCollections.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="vp-section-title vp-section-bar">歌手精选集 · 私人电台</h2>
                      <span className="hidden sm:inline text-[11px] vp-t3 shrink-0">
                        点击歌手卡片即可连播全部曲目
                      </span>
                    </div>
                    <div className="vp-shelf">
                      {shelfArtistCollections.map((col) => (
                        <button
                          key={col.artist}
                          type="button"
                          onClick={() => void playTrack(col.tracks[0], col.tracks, `${col.artist} 精选集`)}
                          className="w-[92px] shrink-0 flex flex-col items-center gap-1.5 cursor-pointer group"
                        >
                          <span className="block w-[84px] h-[84px] rounded-full overflow-hidden shadow-[var(--vp-shadow)] ring-2 ring-transparent group-hover:ring-[var(--vp-primary)] transition-all">
                            <CoverArt src={col.cover} alt={col.artist} className="w-full h-full" size="md" />
                          </span>
                          <span className="text-xs font-medium vp-t1 truncate max-w-full">{col.artist}</span>
                          <span className="text-[10px] vp-t3">精选 {col.tracks.length} 首</span>
                        </button>
                      ))}
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* ================= 搜索 ================= */}
            {activeTab === 'search' && (
              <section className="space-y-5">
                <div className="md:hidden">
                  <form onSubmit={handleSearchSubmit} className="vp-search w-full">
                    <Search className="w-[18px] h-[18px] vp-t3 shrink-0" />
                    <input
                      ref={mobileSearchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => handleQueryChange(e.target.value)}
                      placeholder="搜索歌曲、歌手、专辑..."
                      aria-label="搜索歌曲、歌手、专辑"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={clearSearch}
                        aria-label="清空搜索"
                        className="vp-icon-btn w-8 h-8 shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                    <button
                      type="submit"
                      className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                      style={{minHeight: '36px', borderRadius: '999px', padding: '0 14px'}}
                    >
                      搜索
                    </button>
                  </form>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="vp-page-title truncate">
                      {searchResults !== null ? `搜索「${searchQuery}」` : '发现好音乐'}
                    </h1>
                    <p className="mt-1 text-xs vp-t2">
                      {searchResults !== null
                        ? `共匹配 ${searchResults.length} 首曲目 · 按「${
                            searchMode === 'artist' ? '歌手' : searchMode === 'title' ? '歌名' : '综合'
                          }」排序`
                        : '搜索歌曲、歌手、专辑，或从下方分类开始浏览'}
                    </p>
                  </div>
                  {searchResults !== null && (
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                      {(
                        [
                          {id: 'all', label: '综合'},
                          {id: 'artist', label: '歌手'},
                          {id: 'title', label: '歌名'},
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSearchMode(m.id);
                            void runSearch(searchQuery, m.id);
                          }}
                          className={`vp-chip ${searchMode === m.id ? 'vp-chip-active' : ''}`}
                        >
                          {m.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          clearSearch();
                          setActiveTab('discover');
                        }}
                        className="vp-btn vp-btn-ghost vp-btn-sm"
                      >
                        返回首页
                      </button>
                    </div>
                  )}
                </div>

                {searching ? (
                  <div className="vp-card py-14 flex items-center justify-center gap-2 text-sm vp-t2">
                    <Loader2 className="w-5 h-5 animate-spin vp-pt" />
                    <span>正在搜索曲库...</span>
                  </div>
                ) : searchResults === null ? (
                  <div className="space-y-6">
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
                      {browseCards.map((cat) => (
                        <button
                          key={cat.title}
                          type="button"
                          onClick={cat.action}
                          className="relative overflow-hidden aspect-[16/10] rounded-[18px] p-3.5 sm:p-4 text-left hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer"
                          style={{background: cat.gradient, boxShadow: 'var(--vp-shadow)'}}
                        >
                          <span className="relative z-10 block max-w-[62%] text-[14px] sm:text-base font-semibold leading-snug text-white drop-shadow">
                            {cat.title}
                          </span>
                          <span
                            aria-hidden="true"
                            className="absolute -bottom-4 -right-3 w-[72px] h-[72px] sm:w-[92px] sm:h-[92px] rotate-[22deg] rounded-[16px] overflow-hidden shadow-2xl shadow-black/40 ring-1 ring-white/20"
                          >
                            <img src={cat.cover} alt="" className="w-full h-full object-cover" loading="lazy" />
                          </span>
                        </button>
                      ))}
                    </div>

                    {artistCollections.length > 0 && (
                      <div className="space-y-3">
                        <h2 className="vp-section-title vp-section-bar">热门歌手</h2>
                        <div className="vp-shelf">
                          {artistCollections.slice(0, 8).map((col) => (
                            <button
                              key={col.artist}
                              type="button"
                              onClick={() => {
                                setSearchQuery(col.artist);
                                void runSearch(col.artist, 'artist');
                              }}
                              className="w-[86px] shrink-0 flex flex-col items-center gap-1.5 cursor-pointer group"
                            >
                              <span className="block w-[80px] h-[80px] rounded-full overflow-hidden shadow-[var(--vp-shadow)] ring-2 ring-transparent group-hover:ring-[var(--vp-primary)] transition-all">
                                <CoverArt src={col.cover} alt={col.artist} className="w-full h-full" size="md" />
                              </span>
                              <span className="text-xs font-medium vp-t1 truncate max-w-full">{col.artist}</span>
                              <span className="text-[10px] vp-t3">{col.tracks.length} 首</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="vp-card p-8 text-center space-y-3">
                    <div
                      className="w-14 h-14 rounded-full flex items-center justify-center mx-auto vp-pt"
                      style={{background: 'var(--vp-soft)'}}
                    >
                      <Search className="w-6 h-6" />
                    </div>
                    <p className="text-base font-semibold vp-t1">未找到与「{searchQuery}」匹配的曲目</p>
                    <p className="text-xs vp-t2 max-w-lg mx-auto leading-relaxed">
                      开源免费接口（Audius / Internet Archive）不包含商业唱片公司版权曲库；若要听周杰伦、张宇等华语流行曲目，请将无损音频放入服务器目录{' '}
                      <span className="font-mono-num vp-pt">{musicDir || '/var/www/music'}</span>{' '}
                      或本地导入即可精准搜索播放。
                    </p>
                    <button
                      type="button"
                      onClick={() => setScanModalOpen(true)}
                      className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                    >
                      导入本地或云端音频
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                      <div className="lg:col-span-5 space-y-3">
                        <h2 className="vp-section-title vp-section-bar">最佳匹配</h2>
                        <div
                          onClick={() => void playTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`)}
                          role="button"
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              void playTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`);
                            }
                          }}
                          className="group relative vp-card p-4 sm:p-5 cursor-pointer space-y-4 hover:-translate-y-0.5 transition-transform"
                        >
                          <div className="flex items-start gap-4">
                            <div className="vp-cover w-20 h-20 sm:w-24 sm:h-24 shrink-0 shadow-md">
                              <CoverArt
                                src={searchResults[0].artwork}
                                alt={searchResults[0].title}
                                className="w-full h-full"
                                size="md"
                              />
                            </div>
                            <div className="min-w-0 flex-1 pr-8">
                              <span
                                className="inline-flex items-center h-5 px-2 rounded-full text-[10px] font-semibold"
                                style={{background: 'var(--vp-soft)', color: 'var(--vp-primary)'}}
                              >
                                {getTrackSourceLabel(searchResults[0])}
                              </span>
                              <p className="mt-1.5 text-lg sm:text-2xl font-semibold vp-t1 truncate">
                                {searchResults[0].title}
                              </p>
                              <p className="mt-1 text-xs sm:text-sm vp-t2 truncate">
                                {searchResults[0].artist} · {searchResults[0].format}
                              </p>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void playTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`);
                                }}
                                aria-label="播放最佳匹配"
                                className="mt-3 inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-xs font-bold text-white cursor-pointer hover:scale-[1.03] transition-transform"
                                style={{background: 'var(--vp-btn-grad)'}}
                              >
                                <Play className="w-3.5 h-3.5 fill-current" />
                                播放
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="lg:col-span-7 space-y-3">
                        <h2 className="vp-section-title vp-section-bar">歌曲</h2>
                        <div className="vp-card p-1.5 sm:p-2">
                          {renderTrackList(searchResults.slice(0, 4), {
                            label: `搜索「${searchQuery}」`,
                            list: searchResults,
                            compact: true,
                          })}
                        </div>
                      </div>
                    </div>

                    {searchResults.length > 4 && (
                      <div className="space-y-3">
                        <h2 className="vp-section-title vp-section-bar">
                          全部匹配结果
                          <span className="text-[11px] font-normal vp-t3">共 {searchResults.length} 首</span>
                        </h2>
                        <div className="vp-card p-1.5 sm:p-2">
                          {renderTrackTableHeader()}
                          {renderTrackList(searchResults.slice(4), {
                            label: `搜索「${searchQuery}」`,
                            list: searchResults,
                            offset: 4,
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* ================= 音乐库 ================= */}
            {activeTab === 'library' && (
              <section className="space-y-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h1 className="vp-page-title">音乐库</h1>
                    <p className="mt-1 text-xs vp-t2">
                      {serverTracks.length + localTracks.length} 首曲目 · {albumCollections.length} 张专辑 ·{' '}
                      {playlists.length} 个歌单 · {offlineTracks.length} 首已下载
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleRescanServer()}
                      disabled={scanning}
                      aria-label="刷新云服务器目录"
                      title="刷新云服务器目录"
                      className="vp-icon-btn vp-icon-btn-soft"
                    >
                      <RefreshCw className={`w-[18px] h-[18px] ${scanning ? 'animate-spin vp-pt' : ''}`} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setScanModalOpen(true)}
                      aria-label="导入音频"
                      title="导入音频"
                      className="vp-icon-btn vp-icon-btn-soft"
                    >
                      <FolderSearch className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatePlaylistOpen(true)}
                      className="vp-btn vp-btn-primary vp-btn-sm rounded-full"
                      aria-label="新建歌单"
                    >
                      <Plus className="w-4 h-4" />
                      <span className="hidden sm:inline">新建歌单</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <div className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                    {(
                      [
                        {id: 'all', label: '全部'},
                        {id: 'playlists', label: '歌单'},
                        {id: 'artists', label: '艺人'},
                        {id: 'albums', label: '专辑'},
                        {id: 'downloaded', label: '已下载'},
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setMobileLibFilter(chip.id)}
                        className={`vp-chip ${mobileLibFilter === chip.id ? 'vp-chip-active' : ''}`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>
                  <div
                    className="flex items-center gap-0.5 p-1 rounded-full shrink-0"
                    style={{background: 'var(--vp-surface)', border: '1px solid var(--vp-border)'}}
                  >
                    <button
                      type="button"
                      onClick={() => setLibraryView('grid')}
                      aria-label="网格视图"
                      className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                        libraryView === 'grid' ? 'vp-bg-soft vp-pt' : 'vp-t3 hover:vp-pt'
                      }`}
                    >
                      <LayoutGrid className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLibraryView('list')}
                      aria-label="列表视图"
                      className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                        libraryView === 'list' ? 'vp-bg-soft vp-pt' : 'vp-t3 hover:vp-pt'
                      }`}
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* 歌单 / 置顶红心 */}
                {(mobileLibFilter === 'all' || mobileLibFilter === 'playlists') && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="vp-section-title vp-section-bar">
                        {mobileLibFilter === 'playlists' ? '我的歌单' : '我喜欢的音乐与歌单'}
                      </h2>
                      <span className="text-[11px] vp-t3">共 {playlists.length} 个</span>
                    </div>

                    {mobileLibraryItems.length === 0 || playlists.length === 0 ? (
                      <div className="vp-card p-8 text-center space-y-3">
                        <ListMusic className="w-9 h-9 vp-t3 mx-auto" />
                        <p className="text-sm font-semibold vp-t1">还没有歌单</p>
                        <p className="text-xs vp-t2">创建一个歌单，把喜欢的歌曲整理到一起。</p>
                        <button
                          type="button"
                          onClick={() => setCreatePlaylistOpen(true)}
                          className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                        >
                          <Plus className="w-4 h-4" />
                          新建歌单
                        </button>
                      </div>
                    ) : libraryView === 'grid' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {mobileLibraryItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openPlaylist(item.id)}
                            className="vp-media-card"
                          >
                            <div
                              className={`aspect-square mb-2.5 overflow-hidden ${
                                item.isFav ? 'rounded-[16px]' : 'vp-cover'
                              }`}
                            >
                              {item.isFav ? (
                                <div
                                  className="w-full h-full flex items-center justify-center text-white"
                                  style={{background: 'var(--vp-btn-grad)'}}
                                >
                                  <Heart className="w-10 h-10 fill-current" />
                                </div>
                              ) : (
                                <div className="w-full h-full">
                                  <CoverArt
                                    src={item.cover}
                                    alt={item.name}
                                    className="w-full h-full"
                                    size="lg"
                                  />
                                </div>
                              )}
                            </div>
                            <p className="text-sm font-medium vp-t1 truncate">{item.name}</p>
                            <p className="mt-0.5 text-[11px] vp-t2 truncate">{item.meta}</p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="vp-card p-1.5">
                        {mobileLibraryItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => openPlaylist(item.id)}
                            className="w-full flex items-center gap-3 p-2 rounded-[16px] text-left hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
                          >
                            <div
                              className={`w-12 h-12 overflow-hidden shrink-0 ${
                                item.isFav ? 'rounded-[13px]' : 'vp-cover'
                              }`}
                              style={item.isFav ? {background: 'var(--vp-btn-grad)'} : undefined}
                            >
                              {item.isFav ? (
                                <div className="w-full h-full flex items-center justify-center text-white">
                                  <Heart className="w-5 h-5 fill-current" />
                                </div>
                              ) : (
                                <CoverArt src={item.cover} alt={item.name} className="w-full h-full" size="sm" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium vp-t1 truncate">{item.name}</p>
                              <p className="mt-0.5 text-[11px] vp-t2 truncate">{item.meta}</p>
                            </div>
                            <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 艺人 */}
                {mobileLibFilter === 'artists' && (
                  <div className="space-y-3">
                    <h2 className="vp-section-title vp-section-bar">
                      艺人
                      <span className="text-[11px] font-normal vp-t3">共 {artistCollections.length} 位</span>
                    </h2>
                    {artistCollections.length === 0 ? (
                      <div className="vp-card p-8 text-center text-xs vp-t2">曲库中暂无艺人信息</div>
                    ) : libraryView === 'grid' ? (
                      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-4">
                        {artistCollections.map((a) => (
                          <button
                            key={a.artist}
                            type="button"
                            onClick={() => {
                              setSearchQuery(a.artist);
                              void runSearch(a.artist, 'artist');
                            }}
                            className="flex flex-col items-center text-center cursor-pointer group"
                          >
                            <span className="block w-full aspect-square max-w-[132px] rounded-full overflow-hidden mb-2 shadow-[var(--vp-shadow)] ring-2 ring-transparent group-hover:ring-[var(--vp-primary)] transition-all">
                              <CoverArt src={a.cover} alt={a.artist} className="w-full h-full" size="lg" />
                            </span>
                            <span className="text-xs sm:text-sm font-medium vp-t1 truncate max-w-full">{a.artist}</span>
                            <span className="mt-0.5 text-[11px] vp-t2">艺人 · {a.tracks.length} 首</span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="vp-card p-1.5">
                        {artistCollections.map((a) => (
                          <button
                            key={a.artist}
                            type="button"
                            onClick={() => {
                              setSearchQuery(a.artist);
                              void runSearch(a.artist, 'artist');
                            }}
                            className="w-full flex items-center gap-3 p-2 rounded-[16px] text-left hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-full overflow-hidden shrink-0">
                              <CoverArt src={a.cover} alt={a.artist} className="w-full h-full" size="sm" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium vp-t1 truncate">{a.artist}</p>
                              <p className="mt-0.5 text-[11px] vp-t2">艺人 · {a.tracks.length} 首</p>
                            </div>
                            <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 专辑 */}
                {mobileLibFilter === 'albums' && (
                  <div className="space-y-3">
                    <h2 className="vp-section-title vp-section-bar">
                      专辑
                      <span className="text-[11px] font-normal vp-t3">共 {albumCollections.length} 张</span>
                    </h2>
                    {albumCollections.length === 0 ? (
                      <div className="vp-card p-8 text-center text-xs vp-t2">曲库中暂无专辑信息</div>
                    ) : libraryView === 'grid' ? (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                        {albumCollections.map((alb) => (
                          <button
                            key={alb.album}
                            type="button"
                            onClick={() => {
                              setSelectedGenre('个人专辑');
                              setSelectedAlbum(alb.album);
                              setActiveTab('discover');
                              window.scrollTo({top: 0, behavior: 'auto'});
                            }}
                            className="vp-media-card"
                          >
                            <div className="vp-cover aspect-square mb-2.5">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="lg" />
                            </div>
                            <p className="text-sm font-medium vp-t1 truncate">{alb.album}</p>
                            <p className="mt-0.5 text-[11px] vp-t2 truncate">
                              {alb.artist} · {alb.tracks.length} 首
                            </p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="vp-card p-1.5">
                        {albumCollections.map((alb) => (
                          <button
                            key={alb.album}
                            type="button"
                            onClick={() => {
                              setSelectedGenre('个人专辑');
                              setSelectedAlbum(alb.album);
                              setActiveTab('discover');
                              window.scrollTo({top: 0, behavior: 'auto'});
                            }}
                            className="w-full flex items-center gap-3 p-2 rounded-[16px] text-left hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
                          >
                            <div className="vp-cover w-12 h-12 shrink-0">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="sm" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-medium vp-t1 truncate">{alb.album}</p>
                              <p className="mt-0.5 text-[11px] vp-t2 truncate">
                                {alb.artist} · {alb.tracks.length} 首
                              </p>
                            </div>
                            <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 全部曲目（全部筛选下展示） */}
                {mobileLibFilter === 'all' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="vp-section-title vp-section-bar">
                        {libraryFilter === 'server'
                          ? '云服务器曲库'
                          : libraryFilter === 'local'
                          ? '本机扫描曲目'
                          : '全部曲目'}
                      </h2>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(
                          [
                            {id: 'all', label: `全部 (${localTracks.length + serverTracks.length})`},
                            {id: 'server', label: `云服务器 (${serverTracks.length})`},
                            {id: 'local', label: `本机 (${localTracks.length})`},
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setLibraryFilter(tab.id)}
                            className={`vp-chip ${libraryFilter === tab.id ? 'vp-chip-active' : ''}`}
                          >
                            {tab.label}
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setWishlistModalOpen(true)}
                          className="vp-chip"
                        >
                          <ListMusic className="w-3.5 h-3.5" />
                          心愿单抓歌
                        </button>
                      </div>
                    </div>

                    {displayedLibraryTracks.length === 0 ? (
                      <div className="vp-card p-8 text-center space-y-3">
                        <Server className="w-9 h-9 vp-t3 mx-auto" />
                        <p className="text-sm font-semibold vp-t1">当前目录暂无无损曲目</p>
                        <p className="text-xs vp-t2 max-w-md mx-auto leading-relaxed">
                          将 FLAC / MP3 放入服务器{' '}
                          <span className="font-mono-num vp-pt">{musicDir || '/var/www/music'}</span>{' '}
                          后点击刷新目录，或直接导入手机本地音频。
                        </p>
                        <button
                          type="button"
                          onClick={() => setScanModalOpen(true)}
                          className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                        >
                          立即扫描或上传音频
                        </button>
                      </div>
                    ) : (
                      <div className="vp-card p-1.5 sm:p-2">
                        {renderTrackTableHeader()}
                        {renderTrackList(displayedLibraryTracks, {
                          label:
                            libraryFilter === 'server'
                              ? '个人云服务器曲库'
                              : libraryFilter === 'local'
                              ? '本机无损音乐'
                              : '全部本地与云端音乐',
                          list: displayedLibraryTracks,
                          canRemove: (t) => t.source === 'local',
                          onRemove: async (t) => {
                            await removeLocalScannedRecord(t.id);
                            await refreshLocalAndOffline();
                            showToast('已移除本地扫描记录');
                          },
                          removeLabel: '移除本地记录',
                        })}
                      </div>
                    )}
                  </div>
                )}

                {/* 已下载 */}
                {mobileLibFilter === 'downloaded' && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <h2 className="vp-section-title vp-section-bar">
                        已下载
                        <span className="text-[11px] font-normal vp-t3">共 {offlineTracks.length} 首</span>
                      </h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('offline')}
                        className="inline-flex items-center gap-0.5 text-xs font-semibold vp-pt cursor-pointer"
                      >
                        管理离线
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {offlineTracks.length === 0 ? (
                      <div className="vp-card p-8 text-center space-y-2">
                        <HardDriveDownload className="w-9 h-9 vp-t3 mx-auto" />
                        <p className="text-sm font-semibold vp-t1">还没有离线缓存</p>
                        <p className="text-xs vp-t2">点击曲目右侧的下载按钮即可缓存到本地，无网也能播放。</p>
                      </div>
                    ) : (
                      <div className="vp-card p-1.5 sm:p-2">
                        {renderTrackList(offlineTracks, {
                          label: '离线已下载',
                          list: offlineTracks,
                          onRemove: async (t) => {
                            await removeOfflineTrack(t.id);
                            await refreshLocalAndOffline();
                            showToast(`已清理「${t.title}」的离线缓存`);
                          },
                          removeLabel: '清理离线缓存',
                        })}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* ================= 歌单详情 ================= */}
            {activeTab === 'playlists' && (
              <section className="space-y-5">
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => setSelectedPlaylistId(pl.id)}
                      className={`vp-chip ${activePlaylist?.id === pl.id ? 'vp-chip-active' : ''}`}
                    >
                      {pl.name} ({pl.trackIds.length})
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => setCreatePlaylistOpen(true)}
                    className="vp-chip"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    新建歌单
                  </button>
                </div>

                {activePlaylist ? (
                  <>
                    <div
                      className="relative overflow-hidden rounded-[24px] p-5 sm:p-6"
                      style={{
                        background:
                          'linear-gradient(135deg, color-mix(in srgb, var(--vp-primary) 20%, var(--vp-surface)) 0%, color-mix(in srgb, var(--vp-accent) 14%, var(--vp-surface)) 100%)',
                        border: '1px solid var(--vp-border)',
                        boxShadow: 'var(--vp-shadow)',
                      }}
                    >
                      <div className="flex flex-col sm:flex-row sm:items-end gap-5">
                        {activePlaylist.id === 'favorites' ? (
                          <div
                            className="w-28 h-28 sm:w-40 sm:h-40 rounded-[20px] flex items-center justify-center shrink-0 text-white shadow-lg"
                            style={{background: 'var(--vp-btn-grad)'}}
                          >
                            <Heart className="w-12 h-12 sm:w-16 sm:h-16 fill-current" />
                          </div>
                        ) : (
                          <div className="vp-cover w-28 h-28 sm:w-40 sm:h-40 shrink-0 shadow-lg" style={{borderRadius: '20px'}}>
                            <CoverArt
                              src={activePlaylistTracks[0]?.artwork}
                              alt={activePlaylist.name}
                              className="w-full h-full"
                              size="xl"
                            />
                          </div>
                        )}

                        <div className="min-w-0 flex-1">
                          <span
                            className="inline-flex items-center h-6 px-2.5 rounded-full text-[11px] font-semibold vp-bg-surface vp-pt"
                          >
                            歌单
                          </span>
                          <h1 className="mt-2 text-2xl sm:text-3xl font-semibold vp-t1 break-words">
                            {activePlaylist.name}
                          </h1>
                          <p className="mt-1.5 text-xs sm:text-sm vp-t2 leading-relaxed">
                            {activePlaylist.description || '私人收藏歌单'} · 共 {activePlaylist.trackIds.length} 首歌曲
                          </p>
                        </div>
                      </div>

                      <div className="mt-4 flex flex-wrap items-center gap-2.5">
                        <button
                          type="button"
                          disabled={activePlaylistTracks.length === 0}
                          onClick={() => {
                            if (activePlaylistTracks[0]) {
                              void playTrack(activePlaylistTracks[0], activePlaylistTracks, activePlaylist.name);
                            }
                          }}
                          className="vp-btn vp-btn-primary"
                        >
                          <Play className="w-4 h-4 fill-current" />
                          播放全部
                        </button>
                        {!activePlaylist.isSystem && (
                          <button
                            type="button"
                            onClick={() => void handleDeletePlaylist(activePlaylist.id)}
                            className="vp-btn vp-btn-outline vp-btn-sm"
                            style={{
                              color: 'var(--vp-danger)',
                              borderColor: 'color-mix(in srgb, var(--vp-danger) 40%, var(--vp-border))',
                            }}
                          >
                            <Trash2 className="w-4 h-4" />
                            删除歌单
                          </button>
                        )}
                      </div>
                    </div>

                    {activePlaylistTracks.length === 0 ? (
                      <div className="vp-card p-10 text-center space-y-2">
                        <ListMusic className="w-9 h-9 vp-t3 mx-auto" />
                        <p className="text-sm font-semibold vp-t1">歌单内暂无歌曲</p>
                        <p className="text-xs vp-t2">在任意曲目右侧点击「+」即可加入此歌单。</p>
                      </div>
                    ) : (
                      <div className="vp-card p-1.5 sm:p-2">
                        {renderTrackTableHeader()}
                        {renderTrackList(activePlaylistTracks, {
                          label: activePlaylist.name,
                          list: activePlaylistTracks,
                          onRemove: (t) => handleRemoveTrackFromPlaylist(activePlaylist.id, t.id),
                          removeLabel: '从歌单移除',
                        })}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="vp-card p-10 text-center space-y-3">
                    <ListMusic className="w-9 h-9 vp-t3 mx-auto" />
                    <p className="text-sm font-semibold vp-t1">还没有歌单</p>
                    <button
                      type="button"
                      onClick={() => setCreatePlaylistOpen(true)}
                      className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
                    >
                      新建歌单
                    </button>
                  </div>
                )}
              </section>
            )}

            {/* ================= 下载与离线 ================= */}
            {activeTab === 'offline' && (
              <section className="space-y-5">
                <div>
                  <h1 className="vp-page-title">下载与离线</h1>
                  <p className="mt-1 text-xs vp-t2">缓存到本机的歌曲与歌词，无网络也能畅听</p>
                </div>

                <div
                  className="relative overflow-hidden rounded-[24px] p-5"
                  style={{
                    background:
                      'linear-gradient(135deg, color-mix(in srgb, var(--vp-primary) 18%, var(--vp-surface)) 0%, color-mix(in srgb, var(--vp-accent) 14%, var(--vp-surface)) 100%)',
                    border: '1px solid var(--vp-border)',
                    boxShadow: 'var(--vp-shadow)',
                  }}
                >
                  <div className="flex items-center gap-4">
                    <div
                      className="w-14 h-14 rounded-[18px] flex items-center justify-center shrink-0 text-white"
                      style={{background: 'var(--vp-btn-grad)'}}
                    >
                      <HardDriveDownload className="w-7 h-7" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] font-semibold vp-t2">PWA 离线缓存</p>
                      <p className="text-lg font-semibold vp-t1">已缓存 {offlineRecords.length} 首歌曲</p>
                      <p className="mt-0.5 text-[11px] vp-t2 font-mono-num">
                        占用本地空间 {formatBytes(totalOfflineBytes)} · {isOnline ? '当前在线' : '当前离线'}
                      </p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      disabled={offlineTracks.length === 0}
                      onClick={() => {
                        if (offlineTracks[0]) {
                          void playTrack(offlineTracks[0], offlineTracks, '已下载的音乐');
                        }
                      }}
                      className="vp-btn vp-btn-primary"
                    >
                      <Play className="w-4 h-4 fill-current" />
                      播放全部
                    </button>
                    <PWAInstallButton />
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="vp-section-title vp-section-bar">离线曲目</h2>
                    <span className="text-[11px] vp-t3">共 {offlineTracks.length} 首</span>
                  </div>
                  {offlineTracks.length === 0 ? (
                    <div className="vp-card p-10 text-center space-y-2">
                      <HardDriveDownload className="w-9 h-9 vp-t3 mx-auto" />
                      <p className="text-sm font-semibold vp-t1">暂无离线缓存歌曲</p>
                      <p className="text-xs vp-t2 leading-relaxed">
                        点击任意歌曲的下载按钮，即可把完整音频与时间轴歌词缓存至本地，无网也能播放。
                      </p>
                    </div>
                  ) : (
                    <div className="vp-card p-1.5 sm:p-2">
                      {renderTrackTableHeader()}
                      {renderTrackList(offlineTracks, {
                        label: '已下载的音乐',
                        list: offlineTracks,
                        onRemove: async (t) => {
                          await removeOfflineTrack(t.id);
                          await refreshLocalAndOffline();
                          showToast(`已清理「${t.title}」的离线缓存`);
                        },
                        removeLabel: '清理离线缓存',
                      })}
                    </div>
                  )}
                </div>

                <EqualizerPanel
                  gains={eqGains}
                  activePresetId={eqPresetId}
                  onSelectPreset={handleSelectEqPreset}
                  onChangeBand={handleChangeEqBand}
                />
              </section>
            )}

            {/* ================= 我的 ================= */}
            {activeTab === 'mine' && (
              <section className="space-y-5">
                <h1 className="vp-page-title">我的</h1>

                {/* 用户卡片 */}
                <div
                  className="relative overflow-hidden rounded-[24px] p-5 text-white"
                  style={{background: 'var(--vp-btn-grad)', boxShadow: 'var(--vp-shadow-lg)'}}
                >
                  <div
                    aria-hidden="true"
                    className="absolute -right-10 -top-12 w-40 h-40 rounded-full"
                    style={{background: 'rgba(255,255,255,0.14)'}}
                  />
                  <div
                    aria-hidden="true"
                    className="absolute -right-2 -bottom-16 w-32 h-32 rounded-full"
                    style={{background: 'rgba(255,255,255,0.1)'}}
                  />
                  <div className="relative z-10 flex items-center gap-4">
                    <div
                      className="w-16 h-16 rounded-full flex items-center justify-center shrink-0"
                      style={{background: 'rgba(255,255,255,0.22)', border: '1px solid rgba(255,255,255,0.4)'}}
                    >
                      <User className="w-8 h-8 text-white" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-lg font-semibold truncate">本地听众</p>
                      <p className="mt-0.5 text-xs text-white/85 truncate">VinyPulse Hi-Fi</p>
                      <p className="mt-1 text-[10px] text-white/70 truncate">资料仅保存在本机 · 未启用真实账号</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setAuthMode('login');
                        setAuthModalOpen(true);
                      }}
                      className="shrink-0 h-9 px-4 rounded-full bg-white text-xs font-bold active:scale-95 transition-transform cursor-pointer"
                      style={{color: 'var(--vp-primary-deep)'}}
                    >
                      登录 / 注册
                    </button>
                  </div>
                </div>

                {/* 统计 */}
                <div className="grid grid-cols-3 gap-2.5">
                  {[
                    {label: '累计聆听', value: profile.totalPlays},
                    {label: '我喜欢的', value: likedCount},
                    {label: '离线缓存', value: offlineRecords.length},
                  ].map((s) => (
                    <div key={s.label} className="vp-card px-2 py-3.5 text-center">
                      <p className="text-xl font-semibold vp-t1 font-mono-num">
                        {s.value}
                        <span className="ml-0.5 text-[10px] font-normal vp-t3">首</span>
                      </p>
                      <p className="mt-0.5 text-[11px] vp-t2">{s.label}</p>
                    </div>
                  ))}
                </div>

                {/* 快捷卡片 */}
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => openPlaylist('favorites')}
                    className="vp-card p-3.5 flex items-center gap-3 text-left cursor-pointer hover:-translate-y-0.5 transition-transform"
                  >
                    <span
                      className="w-11 h-11 rounded-[15px] flex items-center justify-center shrink-0 text-white"
                      style={{background: 'var(--vp-btn-grad)'}}
                    >
                      <Heart className="w-5 h-5 fill-current" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium vp-t1 truncate">我喜欢的音乐</span>
                      <span className="block mt-0.5 text-[11px] vp-t2 truncate">{likedCount} 首收藏</span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTab('offline')}
                    className="vp-card p-3.5 flex items-center gap-3 text-left cursor-pointer hover:-translate-y-0.5 transition-transform"
                  >
                    <span
                      className="w-11 h-11 rounded-[15px] flex items-center justify-center shrink-0 vp-pt"
                      style={{background: 'var(--vp-soft)'}}
                    >
                      <HardDriveDownload className="w-5 h-5" />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-medium vp-t1 truncate">下载与离线</span>
                      <span className="block mt-0.5 text-[11px] vp-t2 truncate">
                        {offlineRecords.length} 首 · {formatBytes(totalOfflineBytes)}
                      </span>
                    </span>
                  </button>
                </div>

                {/* 外观与播放 */}
                <div className="space-y-2">
                  <p className="px-1 text-[11px] font-semibold vp-t3 tracking-wide">外观与播放</p>
                  <div className="vp-card overflow-hidden">
                    <SettingRow
                      Icon={Palette}
                      label="主题选择"
                      value={currentThemeMeta.name}
                      onClick={() => setThemePickerOpen(true)}
                    />
                    <SettingRow
                      Icon={Sliders}
                      label="音效均衡器"
                      value="10 段 EQ"
                      onClick={() => setEqModalOpen(true)}
                    />
                    <SettingRow
                      Icon={Moon}
                      label="睡眠定时"
                      value={sleepTimerValue}
                      onClick={() => setSleepTimerModalOpen(true)}
                    />
                    <SettingRow
                      Icon={Repeat}
                      label="播放模式"
                      value={PLAY_MODE_LABELS[playMode]}
                      onClick={cyclePlayMode}
                    />
                  </div>
                </div>

                {/* 曲库与内容 */}
                <div className="space-y-2">
                  <p className="px-1 text-[11px] font-semibold vp-t3 tracking-wide">曲库与内容</p>
                  <div className="vp-card overflow-hidden">
                    <SettingRow
                      Icon={ListMusic}
                      label="心愿单抓歌"
                      value="搜索 · 抓取 · 增量同步"
                      onClick={() => setWishlistModalOpen(true)}
                    />
                    <SettingRow
                      Icon={FolderSearch}
                      label="导入 / 上传音频"
                      value="本地文件 · 云服务器"
                      onClick={() => setScanModalOpen(true)}
                    />
                    <SettingRow
                      Icon={Heart}
                      label="我的播放列表"
                      value={`${playlists.length} 个`}
                      onClick={() => setActiveTab('playlists')}
                    />
                    <SettingRow
                      Icon={Server}
                      label="个人云服务器曲库"
                      value={`${serverTracks.length} 首`}
                      onClick={() => {
                        setLibraryFilter('server');
                        setActiveTab('library');
                      }}
                    />
                    <SettingRow
                      Icon={HardDriveDownload}
                      label="离线已下载"
                      value={`${offlineRecords.length} 首 · ${formatBytes(totalOfflineBytes)}`}
                      onClick={() => setActiveTab('offline')}
                    />
                  </div>
                </div>

                {/* 应用与账号 */}
                <div className="space-y-2">
                  <p className="px-1 text-[11px] font-semibold vp-t3 tracking-wide">应用与账号</p>
                  <div className="vp-card overflow-hidden">
                    <div
                      className="w-full flex items-center gap-3 px-4 min-h-[54px] py-2.5 text-left border-b last:border-b-0"
                      style={{borderColor: 'var(--vp-border)'}}
                    >
                      <span
                        className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 vp-pt"
                        style={{background: 'var(--vp-soft)'}}
                      >
                        <Smartphone className="w-[18px] h-[18px]" />
                      </span>
                      <span className="flex-1 min-w-0 text-sm font-medium vp-t1 truncate">安装到桌面</span>
                      <PWAInstallButton compact />
                    </div>

                    {nativeBridge ? (
                      <SettingRow
                        Icon={RefreshCw}
                        label="检查应用更新"
                        value="安卓 WebView 壳"
                        onClick={() => nativeBridge.checkForUpdate?.()}
                      />
                    ) : (
                      <a
                        href="/downloads/vinypulse-latest.apk"
                        download="VinyPulse-v1.0.0.apk"
                        className="w-full flex items-center gap-3 px-4 min-h-[54px] py-2.5 text-left border-b last:border-b-0 transition-colors hover:bg-[var(--vp-surface-2)]"
                        style={{borderColor: 'var(--vp-border)'}}
                      >
                        <span
                          className="w-9 h-9 rounded-[12px] flex items-center justify-center shrink-0 vp-pt"
                          style={{background: 'var(--vp-soft)'}}
                        >
                          <Smartphone className="w-[18px] h-[18px]" />
                        </span>
                        <span className="flex-1 min-w-0 text-sm font-medium vp-t1 truncate">下载安卓 App</span>
                        <span className="text-xs vp-t2 shrink-0">APK v1.0.0</span>
                        <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                      </a>
                    )}

                    <SettingRow
                      Icon={User}
                      label="登录 / 注册"
                      value="UI Demo · 待接入"
                      onClick={() => {
                        setAuthMode('login');
                        setAuthModalOpen(true);
                      }}
                    />
                    <SettingRow Icon={Info} label="版本信息" value="VinyPulse v1.0.0" showChevron={false} />
                  </div>
                </div>

                <p className="text-center text-[11px] vp-t3 leading-relaxed pb-2">
                  VinyPulse · 律动黑胶 · 个人自托管音乐中心
                  <br />
                  主题与偏好仅保存在本机浏览器；登录 / 注册为 UI 演示，待接入后端鉴权。
                </p>
              </section>
            )}
          </div>
        </main>

        {/* 桌面右栏：正在播放 / 队列 */}
        <aside className="hidden xl:flex flex-col w-[304px] shrink-0 sticky top-[88px] h-[calc(100vh-180px)] vp-card overflow-hidden">
          <div
            className="px-3 py-3 flex items-center justify-between gap-2 shrink-0"
            style={{borderBottom: '1px solid var(--vp-border)'}}
          >
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setRightDockTab('now')}
                className={`vp-chip ${rightDockTab === 'now' ? 'vp-chip-active' : ''}`}
              >
                正在播放
              </button>
              <button
                type="button"
                onClick={() => setRightDockTab('queue')}
                className={`vp-chip ${rightDockTab === 'queue' ? 'vp-chip-active' : ''}`}
              >
                队列 ({totalUpcomingCount})
              </button>
            </div>
            {currentTrack && (
              <button
                type="button"
                onClick={() => openStage('cover')}
                aria-label="展开沉浸播放页"
                title="展开沉浸播放页"
                className="vp-icon-btn w-9 h-9"
              >
                <Maximize2 className="w-4 h-4" />
              </button>
            )}
          </div>

          {rightDockTab === 'now' ? (
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {currentTrack ? (
                <>
                  <button
                    type="button"
                    onClick={() => openStage('cover')}
                    className="vp-cover w-full aspect-square block shadow-lg cursor-pointer group"
                  >
                    <CoverArt
                      src={currentTrack.artwork}
                      alt={currentTrack.title}
                      className="w-full h-full group-hover:scale-[1.02] transition-transform duration-300"
                      size="xl"
                    />
                  </button>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openStage('cover')}
                        className="block w-full text-left text-base font-semibold vp-t1 truncate hover:underline cursor-pointer"
                      >
                        {currentTrack.title}
                      </button>
                      <p className="mt-0.5 text-xs vp-t2 truncate">{currentTrack.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(currentTrack)}
                      aria-label="喜欢"
                      className={`vp-icon-btn w-9 h-9 shrink-0 ${likedSet.has(currentTrack.id) ? 'vp-pt' : ''}`}
                    >
                      <Heart className={`w-[18px] h-[18px] ${likedSet.has(currentTrack.id) ? 'fill-current' : ''}`} />
                    </button>
                  </div>

                  <div className="vp-card-flat p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold vp-t1">同步歌词</span>
                      <button
                        type="button"
                        onClick={() => openStage('lyrics')}
                        className="text-[11px] font-medium vp-t2 hover:text-[var(--vp-primary)] cursor-pointer"
                      >
                        全屏显示
                      </button>
                    </div>
                    {lyricsLoading ? (
                      <p className="text-xs vp-t2">正在匹配歌词...</p>
                    ) : lyrics && lyrics.lines.length > 0 ? (
                      (() => {
                        const ms = currentTime * 1000;
                        let activeIdx = 0;
                        for (let i = 0; i < lyrics.lines.length; i++) {
                          if (lyrics.lines[i].timeMs <= ms) activeIdx = i;
                        }
                        const cur = lyrics.lines[activeIdx];
                        const nxt = lyrics.lines[activeIdx + 1];
                        return (
                          <button
                            type="button"
                            onClick={() => openStage('lyrics')}
                            className="w-full text-left space-y-1 cursor-pointer"
                          >
                            <p className="text-sm font-semibold vp-t1 leading-snug">{cur?.text}</p>
                            {nxt && <p className="text-xs vp-t2 truncate">{nxt.text}</p>}
                          </button>
                        );
                      })()
                    ) : (
                      <button
                        type="button"
                        onClick={() => openStage('lyrics')}
                        className="text-xs vp-t2 hover:text-[var(--vp-primary)] text-left cursor-pointer"
                      >
                        {lyrics?.instrumental ? '纯音乐曲目' : '点击进入全屏匹配或导入 .lrc 歌词'}
                      </button>
                    )}
                  </div>

                  {upNextTracks.length > 0 && (
                    <div className="vp-card-flat p-3.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold vp-t1">接下来播放</span>
                        <button
                          type="button"
                          onClick={() => setRightDockTab('queue')}
                          className="text-[11px] font-medium vp-t2 hover:text-[var(--vp-primary)] cursor-pointer"
                        >
                          查看全部 ({totalUpcomingCount})
                        </button>
                      </div>
                      <div className="space-y-1">
                        {upNextTracks.slice(0, 3).map((t, i) => (
                          <button
                            key={`upnext_${t.id}_${i}`}
                            type="button"
                            onClick={() => void playTrack(t)}
                            className="w-full flex items-center gap-2.5 p-1.5 rounded-[12px] hover:bg-[var(--vp-surface)] text-left transition-colors cursor-pointer"
                          >
                            <span className="block w-9 h-9 rounded-[10px] overflow-hidden shrink-0">
                              <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-medium vp-t1 truncate">{t.title}</span>
                              <span className="block text-[11px] vp-t2 truncate">{t.artist}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-16 text-center space-y-2">
                  <div
                    className="w-14 h-14 rounded-full flex items-center justify-center mx-auto vp-pt"
                    style={{background: 'var(--vp-soft)'}}
                  >
                    <Music2 className="w-6 h-6" />
                  </div>
                  <p className="text-sm font-semibold vp-t1">等待播放</p>
                  <p className="text-xs vp-t2">从左侧或首页点击任意曲目开始聆听</p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 min-h-0 flex flex-col p-3">
              <QueuePanel
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                playMode={playMode}
                manualQueue={manualQueue}
                upcomingContextTracks={upcomingContextTracks}
                contextLabel={contextLabel}
                onTogglePlay={() => void togglePlayPause()}
                onCyclePlayMode={cyclePlayMode}
                onPlayManual={(t, idx) => {
                  handleRemoveManual(idx);
                  void playTrack(t);
                }}
                onPlayContext={(t) => void playTrack(t)}
                onMoveManual={handleMoveManual}
                onRemoveManual={handleRemoveManual}
                onClearManual={() => {
                  setManualQueue([]);
                  showToast('已清空插队列表');
                }}
                onPromoteToNext={handlePromoteToNext}
                onRemoveContextTrack={handleRemoveContextTrack}
                onClearUpcoming={handleClearUpcoming}
              />
            </div>
          )}
        </aside>
      </div>

      {/* ============ 桌面底部播放条 ============ */}
      <footer className="hidden md:block vp-player-bar h-[88px] z-40">
        <div className="max-w-[1440px] mx-auto h-full px-5 flex items-center gap-4">
          {/* 左：封面 + 信息 */}
          <div className="flex items-center gap-3 w-[26%] min-w-[220px]">
            <button
              type="button"
              onClick={() => currentTrack && openStage('cover')}
              aria-label="展开播放页"
              className="vp-cover w-14 h-14 shrink-0 cursor-pointer"
            >
              <CoverArt
                src={currentTrack?.artwork}
                alt={currentTrack?.title || '等待播放'}
                className="w-full h-full"
                size="sm"
              />
            </button>
            <div className="min-w-0 flex-1">
              <button
                type="button"
                onClick={() => currentTrack && openStage('cover')}
                className="block max-w-full text-left text-sm font-medium vp-t1 truncate hover:underline cursor-pointer"
              >
                {currentTrack ? currentTrack.title : '点击任意歌曲开始播放'}
              </button>
              <p className="mt-0.5 text-xs vp-t2 truncate">
                {currentTrack
                  ? `${currentTrack.artist} · ${currentTrack.format}`
                  : '支持云曲库、本地无损与离线播放'}
              </p>
            </div>
            {currentTrack && (
              <button
                type="button"
                onClick={() => void handleToggleLike(currentTrack)}
                aria-label="喜欢"
                className={`vp-icon-btn w-9 h-9 shrink-0 ${likedSet.has(currentTrack.id) ? 'vp-pt' : ''}`}
              >
                <Heart className={`w-4 h-4 ${likedSet.has(currentTrack.id) ? 'fill-current' : ''}`} />
              </button>
            )}
          </div>

          {/* 中：控制 + 进度 */}
          <div className="flex-1 max-w-[640px] flex flex-col items-center gap-1.5 min-w-0">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={cyclePlayMode}
                aria-label="切换播放模式"
                title={`播放模式：${PLAY_MODE_LABELS[playMode]}`}
                className={`vp-icon-btn w-9 h-9 ${playMode !== 'sequence' ? 'vp-pt' : ''}`}
              >
                {playMode === 'repeat-one' ? (
                  <Repeat1 className="w-4 h-4" />
                ) : playMode === 'shuffle' ? (
                  <Shuffle className="w-4 h-4" />
                ) : (
                  <Repeat className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={handlePrev}
                aria-label="上一曲"
                className="vp-icon-btn w-9 h-9"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="vp-btn vp-btn-primary vp-btn-circle w-11 h-11"
                style={{minHeight: '44px', width: '44px', height: '44px'}}
              >
                {isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={() => handleNext(false)}
                aria-label="下一曲"
                className="vp-icon-btn w-9 h-9"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => currentTrack && openStage('lyrics')}
                aria-label="同步歌词"
                title="同步歌词"
                className={`vp-icon-btn w-9 h-9 ${
                  nowPlayingOpen && nowPlayingInitialTab === 'lyrics' ? 'vp-pt' : ''
                }`}
              >
                <Mic2 className="w-4 h-4" />
              </button>
            </div>

            <div className="w-full flex items-center gap-2">
              <span className="w-10 text-right text-[11px] font-mono-num vp-t2 shrink-0">
                {formatDuration(currentTime)}
              </span>
              <div className="relative flex-1 h-4 flex items-center group min-w-0">
                <div
                  className="w-full h-1.5 rounded-full overflow-hidden"
                  style={{background: 'var(--vp-surface-3)'}}
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-200"
                    style={{width: `${progressPct}%`, background: 'var(--vp-btn-grad)'}}
                  />
                </div>
                <input
                  type="range"
                  min={0}
                  max={duration > 0 ? duration : 100}
                  step={0.1}
                  value={Math.min(currentTime, duration > 0 ? duration : 100)}
                  onChange={(e) => audioEngine.seek(parseFloat(e.target.value))}
                  aria-label="进度条"
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </div>
              <span className="w-10 text-[11px] font-mono-num vp-t2 shrink-0">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* 右：功能按钮 */}
          <div className="flex items-center justify-end gap-0.5 w-[27%] min-w-[250px]">
            <button
              type="button"
              onClick={() => setSleepTimerModalOpen(true)}
              title="定时关闭"
              aria-label="定时关闭"
              className={`vp-icon-btn w-auto px-2.5 gap-1 ${
                sleepTimerMode !== 'off' ? 'vp-pt' : ''
              }`}
              style={sleepTimerMode !== 'off' ? {background: 'var(--vp-soft)', width: 'auto'} : {width: 'auto'}}
            >
              <Moon className="w-4 h-4 shrink-0" />
              {sleepTimerMode !== 'off' && (
                <span className="text-[11px] font-mono-num font-semibold whitespace-nowrap">
                  {sleepTimerMode === 'end-of-track' ? '本首' : formatSleepCountdown(sleepTimerRemainingSec)}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen((v) => !v)}
              title="播放队列"
              aria-label="播放队列"
              className={`vp-icon-btn w-9 h-9 ${queueOpen ? 'vp-pt' : ''}`}
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setEqModalOpen(true)}
              title="均衡器"
              aria-label="均衡器"
              className={`vp-icon-btn w-9 h-9 ${
                (nowPlayingOpen && nowPlayingInitialTab === 'eq') || eqModalOpen ? 'vp-pt' : ''
              }`}
            >
              <Sliders className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-1.5 pl-1.5">
              <Volume2 className="w-4 h-4 vp-t2 shrink-0" />
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(e) => {
                  const v = parseFloat(e.target.value);
                  setVolume(v);
                  audioEngine.setVolume(v);
                }}
                aria-label="音量调节"
                className="vp-range w-20 lg:w-24 h-1 cursor-pointer"
              />
            </div>
            <button
              type="button"
              onClick={() => currentTrack && openStage('cover')}
              title="展开沉浸播放页"
              aria-label="展开沉浸播放页"
              className="vp-icon-btn w-9 h-9"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
          </div>
        </div>
      </footer>

      {/* ============ 移动端：迷你播放器 + 底部导航 ============ */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
        {currentTrack && (
          <div
            role="button"
            tabIndex={0}
            onClick={() => openStage('cover')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openStage('cover');
              }
            }}
            aria-label={`正在播放 ${currentTrack.title}，点击展开全屏播放页`}
            className="pointer-events-auto mx-3 mb-2 vp-mini-player overflow-hidden cursor-pointer active:scale-[0.99] transition-transform"
            style={{
              backgroundImage:
                'linear-gradient(100deg, color-mix(in srgb, var(--accent-dynamic, var(--vp-primary)) 26%, var(--vp-surface)) 0%, var(--vp-surface) 68%)',
            }}
          >
            <div className="h-[62px] px-3 flex items-center gap-2">
              <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 shadow-md">
                <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full" size="sm" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold vp-t1 truncate">{currentTrack.title}</p>
                <p className="text-[11px] vp-t2 truncate">
                  {isPlaying ? currentTrack.artist : `已暂停 · ${currentTrack.artist}`}
                </p>
              </div>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handlePrev();
                }}
                aria-label="上一曲"
                className="vp-icon-btn w-10 h-10 shrink-0"
              >
                <SkipBack className="w-[18px] h-[18px] fill-current" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void togglePlayPause();
                }}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="vp-btn vp-btn-primary vp-btn-circle shrink-0"
                style={{width: '42px', height: '42px', minHeight: '42px'}}
              >
                {isPlaying ? (
                  <Pause className="w-[18px] h-[18px] fill-current" />
                ) : (
                  <Play className="w-[18px] h-[18px] fill-current ml-0.5" />
                )}
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  handleNext(false);
                }}
                aria-label="下一曲"
                className="vp-icon-btn w-10 h-10 shrink-0"
              >
                <SkipForward className="w-[18px] h-[18px] fill-current" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setQueueOpen(true);
                }}
                aria-label="播放队列"
                className="vp-icon-btn w-10 h-10 shrink-0"
              >
                <ListMusic className="w-[18px] h-[18px]" />
              </button>
            </div>
            <div className="h-[3px] w-full" style={{background: 'var(--vp-surface-3)'}}>
              <div
                className="h-full transition-[width] duration-200"
                style={{width: `${progressPct}%`, background: 'var(--vp-btn-grad)'}}
              />
            </div>
          </div>
        )}

        <nav className="pointer-events-auto vp-bottom-nav">
          {(
            [
              {id: 'discover', label: '发现', Icon: Home},
              {id: 'search', label: '搜索', Icon: Search},
              {id: 'library', label: '音乐库', Icon: Library},
              {id: 'mine', label: '我的', Icon: User},
            ] as const
          ).map(({id, label, Icon}) => {
            const active = isNavActive(id);
            return (
              <button
                key={id}
                type="button"
                onClick={() => goToTab(id)}
                className={`vp-nav-item ${active ? 'vp-nav-item-active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                <Icon className="w-[21px] h-[21px]" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* ============ 队列抽屉 ============ */}
      {queueOpen && (
        <div
          className="fixed inset-0 z-[55] flex justify-end drawer-scrim"
          style={{background: 'var(--vp-scrim)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)'}}
          onClick={() => setQueueOpen(false)}
        >
          <aside
            className="w-full max-w-[400px] h-full p-4 flex flex-col vp-sheet-enter"
            style={{
              background: 'var(--vp-bg)',
              color: 'var(--vp-text)',
              borderLeft: '1px solid var(--vp-border)',
              paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
              boxShadow: 'var(--vp-shadow-lg)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className="flex items-center justify-between pb-3 mb-3"
              style={{borderBottom: '1px solid var(--vp-border)'}}
            >
              <h3 className="text-base font-semibold vp-t1">播放队列</h3>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="关闭播放队列"
                className="vp-icon-btn w-9 h-9 -mr-1"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <QueuePanel
              currentTrack={currentTrack}
              isPlaying={isPlaying}
              playMode={playMode}
              manualQueue={manualQueue}
              upcomingContextTracks={upcomingContextTracks}
              contextLabel={contextLabel}
              onTogglePlay={() => void togglePlayPause()}
              onCyclePlayMode={cyclePlayMode}
              onPlayManual={(t, idx) => {
                handleRemoveManual(idx);
                void playTrack(t);
              }}
              onPlayContext={(t) => void playTrack(t)}
              onMoveManual={handleMoveManual}
              onRemoveManual={handleRemoveManual}
              onClearManual={() => {
                setManualQueue([]);
                showToast('已清空插队列表');
              }}
              onPromoteToNext={handlePromoteToNext}
              onRemoveContextTrack={handleRemoveContextTrack}
              onClearUpcoming={handleClearUpcoming}
            />
          </aside>
        </div>
      )}

      {/* ============ 独立均衡器弹窗 ============ */}
      {eqModalOpen && (
        <div
          className="vp-modal-backdrop"
          style={{
            paddingTop: 'max(12px, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(12px, env(safe-area-inset-bottom, 0px))',
          }}
          onClick={() => setEqModalOpen(false)}
        >
          <div
            className="w-full max-w-xl max-h-[88vh] overflow-y-auto vp-sheet-enter"
            onClick={(e) => e.stopPropagation()}
          >
            <EqualizerPanel
              gains={eqGains}
              activePresetId={eqPresetId}
              onSelectPreset={handleSelectEqPreset}
              onChangeBand={handleChangeEqBand}
              onClose={() => setEqModalOpen(false)}
              closeLabel="关闭均衡器"
            />
          </div>
        </div>
      )}

      {/* ============ 移动端抽屉：账号 / 最近动态 / 工具 ============ */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-[55] md:hidden flex drawer-scrim"
          style={{background: 'var(--vp-scrim)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)'}}
          onClick={() => setMobileDrawerOpen(false)}
        >
          <aside
            className="w-[84vw] max-w-[332px] h-full flex flex-col drawer-panel"
            style={{
              background: 'var(--vp-surface)',
              color: 'var(--vp-text)',
              borderRight: '1px solid var(--vp-border)',
              boxShadow: 'var(--vp-shadow-lg)',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* 账号头部 */}
            <div
              className="px-4 pb-4"
              style={{paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))'}}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                    style={{background: 'var(--vp-btn-grad)'}}
                  >
                    <User className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold vp-t1 truncate">本地听众</p>
                    <p className="mt-0.5 text-[11px] vp-t2 truncate">律动黑胶 · VinyPulse Hi-Fi</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="关闭菜单"
                  className="vp-icon-btn w-9 h-9 -mr-1"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-4">
              {/* 最近动态 */}
              <div className="px-1.5 pt-1">
                <div className="flex items-center gap-1.5 vp-t3">
                  <History className="w-3.5 h-3.5" />
                  <p className="text-[11px] font-semibold tracking-wide">最近动态</p>
                </div>
                <div className="mt-1.5 space-y-0.5">
                  {recentTracks.length === 0 ? (
                    <p className="py-2 text-xs vp-t3">还没有收听记录</p>
                  ) : (
                    recentTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setMobileDrawerOpen(false);
                          void playTrack(t, recentTracks, '最近播放');
                        }}
                        className="w-full flex items-center gap-2.5 py-1.5 px-1 rounded-[14px] text-left hover:bg-[var(--vp-surface-2)] active:bg-[var(--vp-surface-2)] cursor-pointer"
                      >
                        <span className="block w-9 h-9 rounded-[10px] overflow-hidden shrink-0">
                          <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium vp-t1 truncate">{t.title}</span>
                          <span className="block text-[10px] vp-t2 truncate">{t.artist}</span>
                        </span>
                        <Play className="w-3.5 h-3.5 vp-pt shrink-0 fill-current" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="my-3 h-px" style={{background: 'var(--vp-border)'}} />

              {/* 工具列表 */}
              <div className="space-y-0.5">
                {[
                  {
                    id: 'wishlist',
                    label: '心愿单抓歌',
                    Icon: ListMusic,
                    run: () => setWishlistModalOpen(true),
                  },
                  {
                    id: 'import',
                    label: '导入 / 上传音频',
                    Icon: FolderSearch,
                    run: () => setScanModalOpen(true),
                  },
                  {
                    id: 'playlists',
                    label: '我的播放列表',
                    Icon: Heart,
                    run: () => setActiveTab('playlists'),
                  },
                  {
                    id: 'library',
                    label: '个人云服务器曲库',
                    Icon: Server,
                    run: () => {
                      setLibraryFilter('server');
                      setActiveTab('library');
                    },
                  },
                  {
                    id: 'offline',
                    label: '离线下载与缓存',
                    Icon: HardDriveDownload,
                    run: () => setActiveTab('offline'),
                  },
                  {
                    id: 'eq',
                    label: '音效与均衡器',
                    Icon: Sliders,
                    run: () => setEqModalOpen(true),
                  },
                  {
                    id: 'sleep',
                    label: '睡眠定时',
                    value: sleepTimerMode === 'off' ? undefined : sleepTimerValue,
                    Icon: Moon,
                    run: () => setSleepTimerModalOpen(true),
                  },
                  {
                    id: 'theme',
                    label: '主题选择',
                    value: currentThemeMeta.name,
                    Icon: Palette,
                    run: () => setThemePickerOpen(true),
                  },
                  {
                    id: 'mine',
                    label: '我的与设置',
                    Icon: Settings,
                    run: () => setActiveTab('mine'),
                  },
                ].map(({id, label, value, Icon, run}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      run();
                    }}
                    className="w-full min-h-[46px] flex items-center gap-3 rounded-[14px] px-2.5 py-2 text-sm font-medium vp-t1 hover:bg-[var(--vp-surface-2)] active:bg-[var(--vp-surface-2)] text-left cursor-pointer"
                  >
                    <Icon className="w-[18px] h-[18px] vp-pt shrink-0" />
                    <span className="flex-1 min-w-0 truncate">{label}</span>
                    {value && <span className="text-[11px] vp-t3 shrink-0 max-w-[92px] truncate">{value}</span>}
                    <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            {/* 底部应用入口 */}
            <div
              className="px-4 pt-3 space-y-2"
              style={{
                borderTop: '1px solid var(--vp-border)',
                paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
              }}
            >
              {nativeBridge ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    nativeBridge.checkForUpdate?.();
                  }}
                  className="vp-btn vp-btn-primary w-full"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>检查应用更新</span>
                </button>
              ) : (
                <a
                  href="/downloads/vinypulse-latest.apk"
                  download="VinyPulse-v1.0.0.apk"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="vp-btn vp-btn-primary w-full"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>下载安卓 App</span>
                </a>
              )}
              <p className="text-center text-[10px] vp-t3 pb-1">VinyPulse · 律动黑胶 v1.0.0</p>
            </div>
          </aside>
        </div>
      )}

      {/* ============ 播放页 / 歌词 / EQ 沉浸舞台 ============ */}
      <NowPlayingModal
        open={nowPlayingOpen}
        initialTab={nowPlayingInitialTab}
        track={currentTrack}
        isPlaying={isPlaying}
        currentTime={currentTime}
        duration={duration}
        volume={volume}
        playMode={playMode}
        isLiked={currentTrack ? likedSet.has(currentTrack.id) : false}
        isOfflineCached={currentTrack ? offlineIdsSet.has(currentTrack.id) : false}
        downloadProgress={currentTrack ? downloadProgressMap[currentTrack.id] : undefined}
        lyrics={lyrics}
        lyricsLoading={lyricsLoading}
        eqGains={eqGains}
        eqPresetId={eqPresetId}
        sleepTimerMode={sleepTimerMode}
        sleepTimerRemainingSec={sleepTimerRemainingSec}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={() => void togglePlayPause()}
        onPrev={handlePrev}
        onNext={() => handleNext(false)}
        onSeek={(time) => audioEngine.seek(time)}
        onVolumeChange={(vol) => {
          setVolume(vol);
          audioEngine.setVolume(vol);
        }}
        onCyclePlayMode={cyclePlayMode}
        onToggleLike={(t) => void handleToggleLike(t)}
        onDownloadOffline={(t) => void handleDownloadOffline(t)}
        onSelectEqPreset={handleSelectEqPreset}
        onChangeEqBand={handleChangeEqBand}
        onOpenQueue={() => setQueueOpen(true)}
        onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
        onBindCustomLyrics={handleBindCustomLyrics}
      />

      <SleepTimerModal
        open={sleepTimerModalOpen}
        mode={sleepTimerMode}
        remainingSec={sleepTimerRemainingSec}
        currentTrackTitle={currentTrack?.title}
        onClose={() => setSleepTimerModalOpen(false)}
        onSelectMinutes={handleSelectSleepMinutes}
        onSelectEndOfTrack={handleSelectSleepEndOfTrack}
        onCancelTimer={handleCancelSleepTimer}
      />

      <CreatePlaylistModal
        open={createPlaylistOpen}
        onClose={() => setCreatePlaylistOpen(false)}
        onCreate={handleCreatePlaylist}
      />

      <AddToPlaylistModal
        track={playlistTargetTrack}
        playlists={playlists}
        onClose={() => setPlaylistTargetTrack(null)}
        onSelectPlaylist={handleAddTrackToPlaylist}
        onOpenCreate={() => setCreatePlaylistOpen(true)}
      />

      <LocalScanModal
        open={scanModalOpen}
        scanning={scanning}
        scanStatus={scanStatus}
        musicDir={musicDir}
        onClose={() => setScanModalOpen(false)}
        onScanDeviceFiles={(files) => void handleScanDeviceFiles(files)}
        onUploadToServer={(files) => void handleUploadToServer(files)}
        onRescanServer={() => void handleRescanServer()}
      />

      <WishlistModal
        open={wishlistModalOpen}
        onClose={() => setWishlistModalOpen(false)}
        onSyncComplete={handleRescanServer}
        onToast={showToast}
      />

      <ThemePicker
        open={themePickerOpen}
        current={theme}
        onApply={(next) => {
          setTheme(next);
          setThemePickerOpen(false);
          showToast(`已切换主题：${THEMES.find((t) => t.id === next)?.name ?? ''}`);
        }}
        onClose={() => setThemePickerOpen(false)}
      />

      <AuthDemoModal
        open={authModalOpen}
        mode={authMode}
        onSwitchMode={setAuthMode}
        onClose={() => setAuthModalOpen(false)}
      />

      {/* Toast */}
      {(toastMsg || playbackError) && (
        <div className="vp-toast" role="status">
          <span className="flex-1 leading-snug">{playbackError || toastMsg}</span>
          <button
            type="button"
            onClick={() => {
              setToastMsg(null);
              setPlaybackError(null);
            }}
            aria-label="关闭提示"
            className="vp-icon-btn w-8 h-8 shrink-0 -mr-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

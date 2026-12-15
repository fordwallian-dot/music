import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronRight,
  Clock3,
  FolderSearch,
  HardDriveDownload,
  Heart,
  History,
  Home,
  LayoutGrid,
  Library,
  List,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Moon,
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
import {CoverArt} from './components/CoverArt';
import {EqualizerPanel} from './components/EqualizerPanel';
import {NowPlayingModal} from './components/NowPlayingModal';
import {
  AddToPlaylistModal,
  CreatePlaylistModal,
  LocalScanModal,
} from './components/PlaylistModals';
import {QueuePanel} from './components/QueuePanel';
import {
  formatSleepCountdown,
  type SleepTimerMode,
  SleepTimerModal,
} from './components/SleepTimerModal';
import {WishlistModal} from './components/WishlistModal';
import {PWAInstallButton} from './components/PWAInstallButton';
import {formatDuration, TrackRow} from './components/TrackRow';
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
import type {
  ListeningProfile,
  OfflineTrackRecord,
  Playlist,
  PlayMode,
  SyncedLyricsResult,
  Track,
} from './types/music';

type NavTab = 'discover' | 'search' | 'library' | 'playlists' | 'offline';

const TRACK_CATEGORIES = ['8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲', '流行榜单'] as const;
const GENRE_FILTERS = ['全部', '个人专辑', '8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲', '流行榜单', '推荐电台', '红心收藏', '无损 FLAC'];

const ROCK_RE = /rock|punk|metal|beyond|许巍|汪峰|朴树|痛仰|黑豹|唐朝|窦唯|伍佰|谢天笑|新裤子|逃跑计划|草东|万能青年旅店|摇滚/i;
const WEB_POP_RE = /许嵩|汪苏泷|徐良|本兮|单色凌|阿悄|庄心妍|陈雪凝|海来阿木|大欢|小阿枫|任然|王贰浪|网络|抖音|热歌/i;
const CLASSIC_8090_RE = /周杰伦|林俊杰|陈奕迅|王菲|张学友|刘德华|五月天|孙燕姿|蔡依林|梁静茹|陶喆|王力宏|张韶涵|莫文蔚|张宇|任贤齐|刀郎|李宗盛|罗大佑|谭咏麟|张国荣|梅艳芳|齐秦|经典|怀旧/i;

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
    cover: '/src/assets/images/cover_midnight_vinyl_1797132168604.jpg',
  },
  {
    id: 'mix_pop',
    title: '热歌榜单',
    subtitle: '曲库热播 · 精选排行',
    genre: '流行榜单',
    cover: '/src/assets/images/cover_analog_drift_1797132166952.jpg',
  },
  {
    id: 'mix_radio',
    title: '推荐电台',
    subtitle: '私人 FM · 随机漫游',
    genre: '推荐电台',
    cover: '/src/assets/images/cover_acoustic_dawn_1797132167716.jpg',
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

export default function App() {
  const isOnline = useOnlineStatus();

  // Navigation & UI state
  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [selectedGenre, setSelectedGenre] = useState('全部');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'all' | 'artist' | 'title'>('all');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'local' | 'server'>('all');
  const [sidebarFilter, setSidebarFilter] = useState<'all' | 'playlists' | 'sources'>('all');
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

  // Playback & redesigned two-tier queue state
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
  const [libraryView, setLibraryView] = useState<'list' | 'grid'>('list');
  const [mobileLibFilter, setMobileLibFilter] = useState<
    'all' | 'playlists' | 'artists' | 'albums' | 'downloaded'
  >('all');
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const trackStartTimeRef = useRef<number>(0);
  const playHistoryRef = useRef<Track[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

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

  // 移动端音乐库：置顶红心 + 全部歌单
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
      }
    } catch {
      // Offline mode gracefully uses IndexedDB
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

  // 顶部胶囊：选中项自动滚入可视区（手机窄屏分类较多时）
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
    const labels: Record<PlayMode, string> = {
      'repeat-all': '列表循环',
      'repeat-one': '单曲循环',
      shuffle: '随机播放',
      sequence: '顺序播放',
    };
    showToast(`播放模式：${labels[next]}`);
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

  // Compute next tracks preview for Spotify Right Dock (combines priority manual queue + context)
  const upNextTracks = useMemo(() => {
    const combined = [...manualQueue, ...upcomingContextTracks];
    return combined.slice(0, 4);
  }, [manualQueue, upcomingContextTracks]);
  const totalUpcomingCount = manualQueue.length + upcomingContextTracks.length;

  const renderTrackTableHeader = () => (
    <div className="hidden sm:flex items-center gap-3 px-4 py-2 mb-1 border-b border-white/[0.08] text-xs font-medium text-[#B3B3B3] select-none">
      <span className="w-8 text-center">#</span>
      <span className="flex-1 min-w-0">标题</span>
      <span className="hidden md:block w-48 lg:w-64 pr-2">专辑 / 音质规格</span>
      <div className="flex items-center justify-end w-[180px] pr-2">
        <Clock3 className="w-4 h-4" />
      </div>
    </div>
  );

  return (
    <div className="h-screen bg-black text-white flex flex-col overflow-hidden">
      {/* Offline Banner */}
      {!isOnline && (
        <div className="bg-amber-500/15 border-b border-amber-500/30 px-4 py-1.5 flex items-center justify-center gap-2 text-xs text-amber-200 shrink-0">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>离线模式 · 可随时畅听已缓存至本地的音乐与歌词</span>
        </div>
      )}

      {/* SPOTIFY GLOBAL TOP BAR */}
      <header className="h-14 md:h-16 px-3 sm:px-5 flex items-center gap-2 sm:gap-4 bg-black shrink-0">
        {/* Left: Brand Mark (desktop) / Avatar trigger (mobile) */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1 md:flex-none">
          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchResults(null);
            }}
            aria-label="律动黑胶首页"
            className="hidden md:flex items-center gap-2.5 cursor-pointer group shrink-0"
          >
            <div className="w-9 h-9 rounded-full bg-[#1ED760] flex items-center justify-center text-black shadow-md group-hover:scale-105 transition-transform">
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.58 14.42c-.18.3-.56.4-.86.21-2.36-1.44-5.32-1.77-8.82-.97-.34.08-.68-.13-.76-.47-.08-.34.13-.68.47-.76 3.83-.88 7.11-.5 9.76 1.12.3.18.4.57.21.87zm1.22-2.72c-.23.37-.71.49-1.08.26-2.7-1.66-6.82-2.14-10.01-1.17-.42.13-.86-.11-.99-.52-.13-.42.11-.86.52-.99 3.65-1.11 8.19-.57 11.3 1.34.37.23.49.71.26 1.08zm.11-2.83c-3.24-1.92-8.58-2.1-11.67-1.16-.5.15-1.02-.13-1.17-.62-.15-.5.13-1.02.62-1.17 3.55-1.08 9.45-.87 13.18 1.35.45.27.6.85.33 1.3-.27.44-.85.59-1.29.3z" />
              </svg>
            </div>
            <span className="text-base font-extrabold tracking-tight text-white whitespace-nowrap">
              律动黑胶
            </span>
          </button>

          {/* Mobile avatar -> slide-out drawer (Spotify native pattern) */}
          <button
            type="button"
            onClick={() => setMobileDrawerOpen(true)}
            aria-label="打开账号与工具抽屉"
            className="md:hidden w-9 h-9 rounded-full shrink-0 bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#1ED760] ring-1 ring-white/15 flex items-center justify-center active:scale-95 transition-transform cursor-pointer shadow-md"
          >
            <User className="w-4 h-4 text-white" />
          </button>

          {/* Mobile: horizontal category pills right next to the avatar */}
          <div className="md:hidden flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {activeTab === 'discover' ? (
              GENRE_FILTERS.map((genre) => {
                const active = selectedGenre === genre;
                return (
                  <button
                    key={genre}
                    type="button"
                    onClick={() => {
                      setSelectedGenre(genre);
                      setSelectedAlbum(null);
                      if (genre === '推荐电台') setRadioSeed((s) => s + 1);
                    }}
                    data-pill-active={active ? 'true' : undefined}
                    className={`h-8 px-3 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-white text-black'
                        : 'bg-white/[0.09] text-white active:bg-white/[0.18]'
                    }`}
                  >
                    {genre}
                  </button>
                );
              })
            ) : (
              <span className="text-base font-extrabold text-white truncate">
                {activeTab === 'search'
                  ? '搜索'
                  : activeTab === 'library'
                  ? '你的音乐库'
                  : activeTab === 'playlists'
                  ? '我的歌单'
                  : '离线音乐'}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchResults(null);
            }}
            aria-label="首页"
            title="首页"
            className={`hidden md:flex w-11 h-11 rounded-full items-center justify-center transition-colors cursor-pointer shrink-0 ${
              activeTab === 'discover' && searchResults === null
                ? 'bg-[#282828] text-white'
                : 'bg-[#1F1F1F] text-[#B3B3B3] hover:text-white hover:bg-[#2A2A2A]'
            }`}
          >
            <Home className="w-5 h-5" />
          </button>
        </div>

        {/* Center: Iconic Spotify Pill Search Input (Desktop & Tablet) */}
        <form
          onSubmit={handleSearchSubmit}
          className="hidden md:flex flex-1 max-w-[480px] h-11 rounded-full bg-[#1F1F1F] hover:bg-[#2A2A2A] focus-within:bg-[#2A2A2A] focus-within:ring-2 focus-within:ring-white/80 items-center px-3.5 gap-2.5 transition-colors"
        >
          <Search className="w-5 h-5 text-[#B3B3B3] shrink-0" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              if (!e.target.value.trim()) {
                setSearchResults(null);
              }
            }}
            placeholder="想听什么？搜索歌曲、艺人或本地无损..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-[#B3B3B3] focus:outline-none min-w-0"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchResults(null);
              }}
              aria-label="清空搜索"
              className="w-7 h-7 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          <div className="w-[1px] h-5 bg-white/15 shrink-0" />
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            title="浏览本地与云服务器曲库"
            aria-label="浏览音乐库"
            className={`w-8 h-8 flex items-center justify-center rounded-full transition-colors cursor-pointer ${
              activeTab === 'library' ? 'text-[#1ED760]' : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Library className="w-4 h-4" />
          </button>
        </form>

        {/* Desktop Right: App Download / Check Update + Wishlist + Import */}
        <div className="hidden md:flex items-center gap-2.5 shrink-0 ml-auto">
          <div className="hidden lg:block">
            <PWAInstallButton compact />
          </div>
          {typeof window !== 'undefined' && (window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}).VinyPulseNative ? (
            <button
              type="button"
              onClick={() =>
                (window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}).VinyPulseNative?.checkForUpdate?.()
              }
              className="min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-[#1ED760]/60 hover:border-[#1ED760] text-[#1ED760] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>检查更新</span>
            </button>
          ) : (
            <a
              href="/downloads/vinypulse-latest.apk"
              download="VinyPulse-v1.0.0.apk"
              className="min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-[#1ED760]/60 hover:border-[#1ED760] text-[#1ED760] px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0"
            >
              <Smartphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span className="hidden sm:inline">下载安卓 App</span>
              <span className="sm:hidden">App</span>
            </a>
          )}
          <button
            type="button"
            onClick={() => setWishlistModalOpen(true)}
            className="min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-full border border-white/25 hover:border-white text-white px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ListMusic className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 text-[#1ED760]" />
            <span>心愿单</span>
          </button>
          <button
            type="button"
            onClick={() => setScanModalOpen(true)}
            className="min-h-[36px] sm:min-h-[40px] inline-flex items-center gap-1.5 rounded-full bg-white text-black px-3 sm:px-4 py-1.5 text-xs sm:text-sm font-bold hover:scale-[1.03] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderSearch className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
            <span className="hidden sm:inline">导入音频</span>
            <span className="sm:hidden">导入</span>
          </button>
        </div>
      </header>

      {/* SPOTIFY 3-PANEL BODY */}
      <div className="flex-1 min-h-0 flex gap-2 px-2 pb-2">
        {/* LEFT SIDEBAR: Your Library (Desktop) */}
        <aside className="hidden md:flex flex-col w-[260px] lg:w-[290px] bg-[#121212] rounded-lg overflow-hidden shrink-0">
          <div className="p-4 pb-3 space-y-3">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setActiveTab('library')}
                className="flex items-center gap-2.5 text-[#B3B3B3] hover:text-white transition-colors font-bold text-sm cursor-pointer"
              >
                <Library className="w-5 h-5" />
                <span>你的音乐库</span>
              </button>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => void handleRescanServer()}
                  disabled={scanning}
                  title="刷新云服务器目录"
                  aria-label="刷新云服务器目录"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#B3B3B3] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                >
                  <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin text-[#1ED760]' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => setCreatePlaylistOpen(true)}
                  title="新建歌单"
                  aria-label="新建歌单"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-[#B3B3B3] hover:text-white hover:bg-white/[0.08] cursor-pointer"
                >
                  <Plus className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Sidebar Filter Chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto">
              {(
                [
                  {id: 'all', label: '全部'},
                  {id: 'playlists', label: '歌单'},
                  {id: 'sources', label: '本地/云库'},
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSidebarFilter(tab.id)}
                  className={`px-3 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    sidebarFilter === tab.id
                      ? 'bg-white text-black'
                      : 'bg-[#232323] text-white hover:bg-[#2E2E2E]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
            {/* Cloud Server Library Shortcut */}
            {sidebarFilter !== 'playlists' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('library');
                    setLibraryFilter('server');
                  }}
                  className={`w-full flex items-center gap-3 p-2 rounded-md text-left transition-colors cursor-pointer ${
                    activeTab === 'library' && libraryFilter === 'server'
                      ? 'bg-white/[0.12]'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="w-12 h-12 rounded bg-gradient-to-br from-[#0E7490] to-[#1ED760]/70 flex items-center justify-center shrink-0">
                    <Server className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        activeTab === 'library' && libraryFilter === 'server' ? 'text-[#1ED760]' : 'text-white'
                      }`}
                    >
                      个人云服务器曲库
                    </p>
                    <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                      目录 · {serverTracks.length} 首曲目
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('library');
                    setLibraryFilter('local');
                  }}
                  className={`w-full flex items-center gap-3 p-2 rounded-md text-left transition-colors cursor-pointer ${
                    activeTab === 'library' && libraryFilter === 'local'
                      ? 'bg-white/[0.12]'
                      : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="w-12 h-12 rounded bg-[#282828] flex items-center justify-center shrink-0">
                    <FolderSearch className="w-5 h-5 text-[#1ED760]" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        activeTab === 'library' && libraryFilter === 'local' ? 'text-[#1ED760]' : 'text-white'
                      }`}
                    >
                      本机无损扫描
                    </p>
                    <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                      设备本地 · {localTracks.length} 首曲目
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('offline')}
                  className={`w-full flex items-center gap-3 p-2 rounded-md text-left transition-colors cursor-pointer ${
                    activeTab === 'offline' ? 'bg-white/[0.12]' : 'hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="w-12 h-12 rounded bg-gradient-to-br from-[#064e3b] to-[#10b981] flex items-center justify-center shrink-0">
                    <HardDriveDownload className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-semibold truncate ${
                        activeTab === 'offline' ? 'text-[#1ED760]' : 'text-white'
                      }`}
                    >
                      离线已下载与音效
                    </p>
                    <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                      {offlineRecords.length} 首 · {formatBytes(totalOfflineBytes)}
                    </p>
                  </div>
                </button>
              </>
            )}

            {/* Playlists (including Spotify iconic Liked Songs card) */}
            {sidebarFilter !== 'sources' &&
              playlists.map((pl) => {
                const isSelected = activeTab === 'playlists' && activePlaylist?.id === pl.id;
                const isFav = pl.id === 'favorites';
                const coverSrc = pl.tracksSnapshot?.[0]?.artwork;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      setSelectedPlaylistId(pl.id);
                      setActiveTab('playlists');
                    }}
                    className={`w-full flex items-center gap-3 p-2 rounded-md text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-white/[0.12]' : 'hover:bg-white/[0.06]'
                    }`}
                  >
                    {isFav ? (
                      <div className="w-12 h-12 rounded bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center shrink-0">
                        <Heart className="w-5 h-5 text-white fill-white" />
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded overflow-hidden shrink-0">
                        <CoverArt src={coverSrc} alt={pl.name} className="w-full h-full" size="sm" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p
                        className={`text-sm font-semibold truncate ${
                          isSelected ? 'text-[#1ED760]' : 'text-white'
                        }`}
                      >
                        {pl.name}
                      </p>
                      <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
                        歌单 · {pl.trackIds.length} 首歌曲
                      </p>
                    </div>
                  </button>
                );
              })}
          </div>
        </aside>

        {/* CENTER MAIN SCROLLABLE STAGE */}
        <main className="flex-1 min-w-0 bg-[#121212] rounded-lg overflow-y-auto relative">
          {/* Dynamic Spotify Top Color Gradient Wash */}
          <div
            className="pointer-events-none absolute top-0 left-0 right-0 h-80 transition-colors duration-700"
            style={{
              background:
                'linear-gradient(180deg, rgba(var(--accent-rgb), 0.32) 0%, rgba(18, 18, 18, 0.45) 60%, #121212 100%)',
            }}
          />

          <div className="relative z-10 px-4 sm:px-6 pt-5 pb-32 md:pb-8 space-y-8">
            {/* Mobile Big Search Box (搜索页顶部) */}
            {activeTab === 'search' && (
              <form
                onSubmit={handleSearchSubmit}
                className="flex md:hidden items-center gap-2.5 h-12 rounded-full bg-white text-black px-4 shadow-lg shadow-black/40"
              >
                <Search className="w-5 h-5 text-black/70 shrink-0" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    if (!e.target.value.trim()) setSearchResults(null);
                  }}
                  placeholder="想听什么？搜索歌曲、艺人或本地无损..."
                  className="flex-1 bg-transparent text-[15px] font-semibold text-black placeholder:text-black/50 placeholder:font-normal focus:outline-none min-w-0"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    aria-label="清空"
                    className="w-8 h-8 flex items-center justify-center text-black/70 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </form>
            )}

            {/* VIEW 1: SPOTIFY HOME (DISCOVER) */}
            {activeTab === 'discover' && (
              <>
                {/* Sticky-feel Category Filter Pills (desktop only — mobile 已移到顶部栏) */}
                <div className="hidden md:flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
                  {GENRE_FILTERS.map((genre) => {
                    const active = selectedGenre === genre;
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => {
                          setSelectedGenre(genre);
                          setSelectedAlbum(null);
                          if (genre === '推荐电台') setRadioSeed((s) => s + 1);
                        }}
                        className={`min-h-[34px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          active
                            ? 'bg-white text-black'
                            : 'bg-white/[0.09] text-white hover:bg-white/[0.16]'
                        }`}
                      >
                        {genre}
                      </button>
                    );
                  })}
                </div>

                {/* Spotify Greeting + 6-Card Quick-Pick Grid */}
                <section className="space-y-4">
                  <div className="flex items-center justify-between gap-4">
                    <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white">
                      {getTimeGreeting()}
                    </h1>
                    <button
                      type="button"
                      onClick={() => {
                        const pool = recommendations.length > 0 ? recommendations : serverTracks;
                        if (pool[0]) void playTrack(pool[0], pool);
                      }}
                      className="min-h-[38px] inline-flex items-center gap-2 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black px-4 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 hover:scale-[1.03] transition-transform cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>立即播放推荐</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-2.5">
                    {/* Quick Pick 1: Liked Songs */}
                    <div className="group flex items-center gap-3 rounded-md bg-white/[0.08] hover:bg-white/[0.16] transition-colors overflow-hidden pr-3">
                      <button
                        type="button"
                        onClick={() => {
                          if (favoritesPlaylist) setSelectedPlaylistId(favoritesPlaylist.id);
                          setActiveTab('playlists');
                        }}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center shrink-0">
                          <Heart className="w-6 h-6 text-white fill-white" />
                        </div>
                        <span className="text-sm font-bold text-white truncate">我喜欢的音乐</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const list = favoritesPlaylist?.tracksSnapshot || [];
                          if (list[0]) {
                            void playTrack(list[0], list);
                          } else {
                            setActiveTab('playlists');
                          }
                        }}
                        aria-label="播放我喜欢的音乐"
                        className="hidden sm:flex w-10 h-10 rounded-full bg-[#1ED760] text-black items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    </div>

                    {/* Quick Pick 2: Cloud Server Library */}
                    <div className="group flex items-center gap-3 rounded-md bg-white/[0.08] hover:bg-white/[0.16] transition-colors overflow-hidden pr-3">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('library');
                          setLibraryFilter('server');
                        }}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gradient-to-br from-[#0E7490] to-[#1ED760]/70 flex items-center justify-center shrink-0">
                          <Server className="w-6 h-6 text-white" />
                        </div>
                        <span className="text-sm font-bold text-white truncate">云端曲库</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (serverTracks[0]) {
                            void playTrack(serverTracks[0], serverTracks);
                          } else {
                            setActiveTab('library');
                          }
                        }}
                        aria-label="播放个人云服务器曲库"
                        className="hidden sm:flex w-10 h-10 rounded-full bg-[#1ED760] text-black items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    </div>

                    {/* Quick Picks 3-5: Curated Mixes */}
                    {CURATED_MIXES.map((mix) => (
                      <div
                        key={mix.id}
                        className="group flex items-center gap-3 rounded-md bg-white/[0.08] hover:bg-white/[0.16] transition-colors overflow-hidden pr-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGenre(mix.genre);
                            if (mix.genre === '推荐电台') setRadioSeed((s) => s + 1);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                        >
                          <img
                            src={mix.cover}
                            alt={mix.title}
                            className="w-12 h-12 sm:w-16 sm:h-16 object-cover shrink-0"
                          />
                          <span className="text-sm font-bold text-white truncate">{mix.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGenre(mix.genre);
                            if (mix.genre === '推荐电台') setRadioSeed((s) => s + 1);
                          }}
                          aria-label={`播放 ${mix.title}`}
                          className="hidden sm:flex w-10 h-10 rounded-full bg-[#1ED760] text-black items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
                        >
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </button>
                      </div>
                    ))}

                    {/* Quick Pick 6: Offline Cached */}
                    <div className="group flex items-center gap-3 rounded-md bg-white/[0.08] hover:bg-white/[0.16] transition-colors overflow-hidden pr-3">
                      <button
                        type="button"
                        onClick={() => setActiveTab('offline')}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-12 h-12 sm:w-16 sm:h-16 bg-gradient-to-br from-[#064e3b] to-[#10b981] flex items-center justify-center shrink-0">
                          <HardDriveDownload className="w-6 h-6 text-white" />
                        </div>
                        <span className="text-sm font-bold text-white truncate">离线缓存 ({offlineTracks.length})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (offlineTracks[0]) {
                            void playTrack(offlineTracks[0], offlineTracks);
                          } else {
                            setActiveTab('offline');
                          }
                        }}
                        aria-label="播放离线曲库"
                        className="hidden sm:flex w-10 h-10 rounded-full bg-[#1ED760] text-black items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    </div>
                  </div>
                </section>

                {/* Spotify Square Card Shelf: Made For You */}
                {shelfRecommendations.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <h2 className="text-xl font-bold text-white">为你打造 · 每日推荐</h2>
                      <span className="text-xs font-mono-num text-[#B3B3B3]">
                        已聆听 {profile.totalPlays} 首
                      </span>
                    </div>

                    <div className="shelf flex md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 overflow-x-auto md:overflow-visible no-scrollbar -mx-3 px-3 md:mx-0 md:px-0 pb-1">
                      {shelfRecommendations.slice(0, 5).map((track) => {
                        const active = currentTrack?.id === track.id;
                        return (
                          <div
                            key={track.id}
                            onClick={() => void playTrack(track, shelfRecommendations)}
                            className="w-[38vw] sm:w-[29vw] md:w-auto shrink-0 snap-start group bg-[#181818] hover:bg-[#282828] p-3 sm:p-3.5 rounded-lg transition-colors cursor-pointer"
                          >
                            <div className="relative aspect-square rounded-md overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.5)] mb-3">
                              <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="lg" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (active) {
                                    void togglePlayPause();
                                  } else {
                                    void playTrack(track, shelfRecommendations);
                                  }
                                }}
                                aria-label={`播放 ${track.title}`}
                                className={`absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black flex items-center justify-center shadow-xl transition-all hover:scale-105 cursor-pointer ${
                                  active
                                    ? 'opacity-100 translate-y-0'
                                    : 'opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0'
                                }`}
                              >
                                {active && isPlaying ? (
                                  <Pause className="w-5 h-5 fill-current" />
                                ) : (
                                  <Play className="w-5 h-5 fill-current ml-0.5" />
                                )}
                              </button>
                            </div>
                            <p
                              className={`text-sm font-bold truncate ${
                                active ? 'text-[#1ED760]' : 'text-white'
                              }`}
                            >
                              {track.title}
                            </p>
                            <p className="mt-1 text-xs text-[#B3B3B3] line-clamp-2 leading-relaxed">
                              {track.artist} · {track.matchReason || track.genre}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Personal Albums Grid (when 个人专辑 selected) */}
                {selectedGenre === '个人专辑' && albumCollections.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-center justify-between gap-4">
                      <div className="flex items-baseline gap-3">
                        <h2 className="text-xl font-bold text-white">个人专辑</h2>
                        <span className="text-xs text-[#B3B3B3]">共 {albumCollections.length} 张专辑</span>
                      </div>
                      {selectedAlbum && (
                        <button
                          type="button"
                          onClick={() => setSelectedAlbum(null)}
                          className="text-xs font-bold text-[#1ED760] hover:underline cursor-pointer"
                        >
                          查看全部专辑曲目
                        </button>
                      )}
                    </div>
                    <div className="shelf flex md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 overflow-x-auto md:overflow-visible no-scrollbar -mx-3 px-3 md:mx-0 md:px-0 pb-1">
                      {albumCollections.map((alb) => {
                        const active = selectedAlbum === alb.album;
                        return (
                          <div
                            key={alb.album}
                            onClick={() => setSelectedAlbum(active ? null : alb.album)}
                            className={`group p-3.5 rounded-lg transition-colors cursor-pointer ${
                              active ? 'bg-[#282828] ring-1 ring-[#1ED760]' : 'bg-[#181818] hover:bg-[#282828]'
                            } w-[38vw] sm:w-[29vw] md:w-auto shrink-0 snap-start`}
                          >
                            <div className="relative aspect-square rounded-md overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.5)] mb-3">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="lg" />
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelectedAlbum(alb.album);
                                  if (alb.tracks[0]) void playTrack(alb.tracks[0], alb.tracks);
                                }}
                                aria-label={`播放专辑 ${alb.album}`}
                                className="absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black flex items-center justify-center shadow-xl transition-all hover:scale-105 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 cursor-pointer"
                              >
                                <Play className="w-5 h-5 fill-current ml-0.5" />
                              </button>
                            </div>
                            <p className={`text-sm font-bold truncate ${active ? 'text-[#1ED760]' : 'text-white'}`}>
                              {alb.album}
                            </p>
                            <p className="mt-1 text-xs text-[#B3B3B3] truncate">
                              {alb.artist} · {alb.tracks.length} 首
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

                {/* Cloud Library Curated / Filtered Tracks */}
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex items-baseline gap-3">
                      <h2 className="text-xl font-bold text-white">
                        {selectedGenre === '个人专辑' && selectedAlbum ? `专辑 · ${selectedAlbum}` : selectedGenre === '全部' ? '云端曲库精选' : selectedGenre}
                      </h2>
                      <span className="text-xs text-[#B3B3B3]">
                        共 {discoverFilteredTracks.length} 首
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {selectedGenre === '推荐电台' && discoverFilteredTracks.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setRadioSeed((s) => s + 1);
                            if (discoverFilteredTracks[0]) {
                              void playTrack(discoverFilteredTracks[0], discoverFilteredTracks);
                            }
                          }}
                          className="min-h-[32px] inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1 text-xs font-bold text-white cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>换一批连播</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setWishlistModalOpen(true)}
                        className="min-h-[32px] inline-flex items-center gap-1.5 rounded-full border border-white/20 hover:border-[#1ED760] px-3 py-1 text-xs font-bold text-[#1ED760] cursor-pointer"
                      >
                        <ListMusic className="w-3.5 h-3.5" />
                        <span>心愿单添歌</span>
                      </button>
                    </div>
                  </div>

                  {discoverLoading && serverTracks.length === 0 ? (
                    <div className="rounded-lg bg-[#181818] p-12 flex items-center justify-center gap-2 text-sm text-[#B3B3B3]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1ED760]" />
                      <span>正在加载曲库...</span>
                    </div>
                  ) : discoverFilteredTracks.length === 0 ? (
                    <div className="rounded-lg bg-[#181818] p-8 text-center space-y-3">
                      <p className="text-sm text-[#B3B3B3]">
                        当前「{selectedGenre}」分类暂无曲目，可以通过心愿单自动抓取或上传音频。
                      </p>
                      <button
                        type="button"
                        onClick={() => setWishlistModalOpen(true)}
                        className="min-h-[36px] px-4 rounded-full bg-[#1ED760] text-black text-xs font-bold cursor-pointer"
                      >
                        去心愿单添歌
                      </button>
                    </div>
                  ) : (
                    <div>
                      {renderTrackTableHeader()}
                      <div className="space-y-0.5">
                        {discoverFilteredTracks.map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx}
                            isCurrent={currentTrack?.id === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedSet.has(track.id)}
                            isOfflineCached={offlineIdsSet.has(track.id)}
                            downloadProgress={downloadProgressMap[track.id]}
                            onPlay={(t) =>
                              void playTrack(
                                t,
                                discoverFilteredTracks,
                                selectedGenre === '全部' ? '云端曲库精选' : selectedGenre
                              )
                            }
                            onToggleLike={(t) => void handleToggleLike(t)}
                            onDownloadOffline={(t) => void handleDownloadOffline(t)}
                            onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                            onPlayNext={handlePlayNext}
                            onAddToQueue={handleAddToQueue}
                            resolvedCategory={classifyTrack(track)}
                            categoryOptions={TRACK_CATEGORIES}
                            onChangeCategory={(t, cat) => void handleChangeTrackCategory(t, cat)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* Artist Collections / Personal Radio */}
                {shelfArtistCollections.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <h2 className="text-lg sm:text-xl font-bold text-white whitespace-nowrap">
                        歌手精选集 · 私人电台
                      </h2>
                      <span className="hidden sm:inline text-xs text-[#B3B3B3] shrink-0">
                        点击歌手卡片即可连播该歌手全部曲目
                      </span>
                    </div>
                    <div className="shelf flex md:grid md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4 overflow-x-auto md:overflow-visible no-scrollbar -mx-3 px-3 md:mx-0 md:px-0 pb-1">
                      {shelfArtistCollections.map((col) => (
                        <div
                          key={col.artist}
                          onClick={() => void playTrack(col.tracks[0], col.tracks)}
                          className="w-[38vw] sm:w-[29vw] md:w-auto shrink-0 snap-start group bg-[#181818] hover:bg-[#282828] p-3 sm:p-3.5 rounded-lg transition-colors cursor-pointer"
                        >
                          <div className="relative aspect-square rounded-md overflow-hidden shadow-[0_8px_24px_rgba(0,0,0,0.5)] mb-3">
                            <CoverArt src={col.cover} alt={col.artist} className="w-full h-full" size="lg" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void playTrack(col.tracks[0], col.tracks);
                              }}
                              aria-label={`播放 ${col.artist}`}
                              className="absolute bottom-2 right-2 w-11 h-11 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black flex items-center justify-center shadow-xl transition-all hover:scale-105 opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 cursor-pointer"
                            >
                              <Play className="w-5 h-5 fill-current ml-0.5" />
                            </button>
                          </div>
                          <p className="text-sm font-bold text-white truncate">{col.artist}</p>
                          <p className="mt-1 text-xs text-[#B3B3B3]">精选 {col.tracks.length} 首曲目</p>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}

            {/* VIEW 2: SPOTIFY SEARCH RESULTS / BROWSE */}
            {activeTab === 'search' && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <h1 className="text-2xl font-extrabold text-white">
                      {searchResults !== null ? `搜索「${searchQuery}」` : '浏览全部音乐'}
                    </h1>
                    {searchResults !== null && (
                      <p className="text-xs text-[#B3B3B3] mt-1">
                        共匹配 {searchResults.length} 首曲目 · 按「{searchMode === 'artist' ? '歌手' : searchMode === 'title' ? '歌名' : '综合'}」排序
                      </p>
                    )}
                  </div>

                  {searchResults !== null && (
                    <div className="flex items-center gap-2 shrink-0">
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
                          className={`min-h-[34px] px-3.5 rounded-full text-xs font-semibold whitespace-nowrap cursor-pointer ${
                            searchMode === m.id
                              ? 'bg-white text-black'
                              : 'bg-[#232323] text-white hover:bg-[#2E2E2E]'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchResults(null);
                          setActiveTab('discover');
                        }}
                        className="min-h-[34px] px-3 text-xs font-semibold text-[#B3B3B3] hover:text-white whitespace-nowrap cursor-pointer"
                      >
                        返回首页
                      </button>
                    </div>
                  )}
                </div>

                {searching ? (
                  <div className="py-16 flex items-center justify-center gap-2 text-sm text-[#B3B3B3]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#1ED760]" />
                    <span>正在搜索曲库...</span>
                  </div>
                ) : searchResults === null ? (
                  /* Spotify Browse All Cards when no search entered yet */
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-4">
                    {[
                      {title: '个人云服务器曲库', color: 'from-[#0E7490] to-[#164E63]', cover: '/src/assets/images/cover_analog_drift_1797132166952.jpg', action: () => setActiveTab('library')},
                      {title: '我的播放列表', color: 'from-[#450AF5] to-[#2E1065]', cover: '/src/assets/images/cover_midnight_vinyl_1797132168604.jpg', action: () => setActiveTab('playlists')},
                      {title: '离线无损中心', color: 'from-[#059669] to-[#064E3B]', cover: '/src/assets/images/cover_acoustic_dawn_1797132167716.jpg', action: () => setActiveTab('offline')},
                      {title: '个人专辑', color: 'from-[#0F766E] to-[#134E4A]', cover: '/src/assets/images/hero_vinyl_studio_1797132168313.jpg', action: () => { setSelectedGenre('个人专辑'); setSelectedAlbum(null); setActiveTab('discover'); }},
                      {title: '8090经典歌曲', color: 'from-[#E13300] to-[#7C2D12]', cover: '/src/assets/images/cover_midnight_vinyl_1797132168604.jpg', action: () => { setSelectedGenre('8090经典歌曲'); setActiveTab('discover'); }},
                      {title: '网络流行', color: 'from-[#8D67AB] to-[#3B0764]', cover: '/src/assets/images/cover_analog_drift_1797132166952.jpg', action: () => { setSelectedGenre('网络流行'); setActiveTab('discover'); }},
                      {title: '摇滚', color: 'from-[#991B1B] to-[#450A0A]', cover: '/src/assets/images/hero_vinyl_studio_1797132168313.jpg', action: () => { setSelectedGenre('摇滚'); setActiveTab('discover'); }},
                      {title: '经典英文歌曲', color: 'from-[#1E3264] to-[#0F172A]', cover: '/src/assets/images/cover_acoustic_dawn_1797132167716.jpg', action: () => { setSelectedGenre('经典英文歌曲'); setActiveTab('discover'); }},
                      {title: '推荐电台 FM', color: 'from-[#BA5D07] to-[#451A03]', cover: '/src/assets/images/cover_analog_drift_1797132166952.jpg', action: () => { setSelectedGenre('推荐电台'); setRadioSeed((s) => s + 1); setActiveTab('discover'); }},
                      {title: '心愿单抓歌', color: 'from-[#15803D] to-[#14532D]', cover: '/src/assets/images/cover_midnight_vinyl_1797132168604.jpg', action: () => setWishlistModalOpen(true)},
                    ].map((cat) => (
                      <button
                        key={cat.title}
                        type="button"
                        onClick={cat.action}
                        className={`relative overflow-hidden aspect-[16/10] sm:aspect-auto sm:h-32 rounded-xl bg-gradient-to-br ${cat.color} p-3.5 sm:p-4 text-left hover:brightness-110 active:scale-[0.98] transition-all cursor-pointer`}
                      >
                        <span className="relative z-10 block max-w-[64%] font-extrabold text-[13px] sm:text-lg leading-snug text-white drop-shadow">
                          {cat.title}
                        </span>
                        <span
                          aria-hidden="true"
                          className="absolute -bottom-3 -right-2 w-16 h-16 sm:w-[84px] sm:h-[84px] rotate-[25deg] rounded-md overflow-hidden shadow-2xl shadow-black/60 ring-1 ring-white/10"
                        >
                          <img src={cat.cover} alt="" className="w-full h-full object-cover" loading="lazy" />
                        </span>
                      </button>
                    ))}
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="rounded-lg bg-[#181818] p-10 text-center space-y-3">
                    <p className="text-base font-bold text-white">未找到与「{searchQuery}」匹配的曲目</p>
                    <p className="text-xs text-[#B3B3B3] max-w-lg mx-auto leading-relaxed">
                      开源免费接口（Audius / Internet Archive）不包含商业唱片公司版权曲库；若要听周杰伦、张宇等华语流行曲目，请将无损音频放入服务器目录 <span className="font-mono-num text-white">{musicDir || '/var/www/music'}</span> 或本地导入即可精准搜索播放。
                    </p>
                    <button
                      type="button"
                      onClick={() => setScanModalOpen(true)}
                      className="min-h-[40px] px-5 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                    >
                      导入本地或云端音频
                    </button>
                  </div>
                ) : (
                  <div className="space-y-6">
                    {/* Spotify Top Result + Songs Split */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                      <div className="lg:col-span-5 space-y-3">
                        <h2 className="text-lg font-bold text-white">最佳匹配</h2>
                        <div
                          onClick={() => void playTrack(searchResults[0], searchResults)}
                          className="group relative rounded-lg bg-[#181818] hover:bg-[#282828] p-5 transition-colors cursor-pointer space-y-4"
                        >
                          <div className="w-24 h-24 rounded-md overflow-hidden shadow-xl">
                            <CoverArt src={searchResults[0].artwork} alt={searchResults[0].title} className="w-full h-full" size="md" />
                          </div>
                          <div className="min-w-0 pr-12">
                            <p className="text-2xl font-extrabold text-white truncate">{searchResults[0].title}</p>
                            <p className="mt-1 text-sm text-[#B3B3B3] truncate">
                              {searchResults[0].artist} · {searchResults[0].format}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void playTrack(searchResults[0], searchResults);
                            }}
                            aria-label="播放最佳匹配"
                            className="absolute bottom-5 right-5 w-12 h-12 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black flex items-center justify-center shadow-xl opacity-0 group-hover:opacity-100 translate-y-2 group-hover:translate-y-0 transition-all cursor-pointer"
                          >
                            <Play className="w-5 h-5 fill-current ml-0.5" />
                          </button>
                        </div>
                      </div>

                      <div className="lg:col-span-7 space-y-3">
                        <h2 className="text-lg font-bold text-white">歌曲</h2>
                        <div>
                          {searchResults.slice(0, 4).map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              isCurrent={currentTrack?.id === track.id}
                              isPlaying={isPlaying}
                              isLiked={likedSet.has(track.id)}
                              isOfflineCached={offlineIdsSet.has(track.id)}
                              downloadProgress={downloadProgressMap[track.id]}
                              onPlay={(t) => void playTrack(t, searchResults, `搜索「${searchQuery}」`)}
                              onToggleLike={(t) => void handleToggleLike(t)}
                              onDownloadOffline={(t) => void handleDownloadOffline(t)}
                              onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                              onPlayNext={handlePlayNext}
                              onAddToQueue={handleAddToQueue}
                            />
                          ))}
                        </div>
                      </div>
                    </div>

                    {searchResults.length > 4 && (
                      <div className="space-y-2">
                        <h2 className="text-lg font-bold text-white">全部匹配结果</h2>
                        {renderTrackTableHeader()}
                        {searchResults.slice(4).map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx + 4}
                            isCurrent={currentTrack?.id === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedSet.has(track.id)}
                            isOfflineCached={offlineIdsSet.has(track.id)}
                            downloadProgress={downloadProgressMap[track.id]}
                            onPlay={(t) => void playTrack(t, searchResults, `搜索「${searchQuery}」`)}
                            onToggleLike={(t) => void handleToggleLike(t)}
                            onDownloadOffline={(t) => void handleDownloadOffline(t)}
                            onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                            onPlayNext={handlePlayNext}
                            onAddToQueue={handleAddToQueue}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* VIEW 3-MOBILE: 紧凑音乐库（筛选胶囊 + 列表/网格切换 + 置顶红心/歌单） */}
            {activeTab === 'library' && (
              <section className="md:hidden space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 text-[11px] text-[#B3B3B3]">
                    {serverTracks.length + localTracks.length} 首曲目 · {playlists.length} 个歌单 ·{' '}
                    {offlineTracks.length} 首已下载
                  </p>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setLibraryView('grid')}
                      aria-label="网格视图"
                      className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                        libraryView === 'grid' ? 'bg-white/[0.14] text-white' : 'text-[#B3B3B3]'
                      }`}
                    >
                      <LayoutGrid className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLibraryView('list')}
                      aria-label="列表视图"
                      className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer ${
                        libraryView === 'list' ? 'bg-white/[0.14] text-white' : 'text-[#B3B3B3]'
                      }`}
                    >
                      <List className="w-[18px] h-[18px]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCreatePlaylistOpen(true)}
                      aria-label="新建歌单"
                      className="w-9 h-9 rounded-full flex items-center justify-center text-white cursor-pointer"
                    >
                      <Plus className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* 筛选胶囊 */}
                <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar -mx-4 px-4">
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
                      className={`h-8 px-3.5 rounded-full text-[11px] font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        mobileLibFilter === chip.id
                          ? 'bg-white text-black'
                          : 'bg-white/[0.09] text-white active:bg-white/[0.18]'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* 歌单 / 置顶红心 */}
                {(mobileLibFilter === 'all' || mobileLibFilter === 'playlists') && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-white">
                        {mobileLibFilter === 'playlists' ? '歌单' : '置顶与歌单'}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileLibFilter('playlists');
                        }}
                        className="text-[11px] font-bold text-[#B3B3B3] cursor-pointer"
                      >
                        共 {playlists.length} 个
                      </button>
                    </div>

                    {libraryView === 'grid' ? (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                        {mobileLibraryItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setSelectedPlaylistId(item.id);
                              setActiveTab('playlists');
                            }}
                            className="text-left cursor-pointer active:opacity-80"
                          >
                            <div className="relative aspect-square rounded-md overflow-hidden mb-2 shadow-lg shadow-black/40">
                              {item.isFav ? (
                                <div className="w-full h-full bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center">
                                  <Heart className="w-8 h-8 text-white fill-white" />
                                </div>
                              ) : (
                                <CoverArt
                                  src={item.cover}
                                  alt={item.name}
                                  className="w-full h-full"
                                  size="lg"
                                />
                              )}
                            </div>
                            <p className="text-xs font-bold text-white truncate">{item.name}</p>
                            <p className="mt-0.5 text-[11px] text-[#B3B3B3] truncate">{item.meta}</p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {mobileLibraryItems.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setSelectedPlaylistId(item.id);
                              setActiveTab('playlists');
                            }}
                            className="w-full flex items-center gap-3 py-1.5 text-left rounded-md active:bg-white/[0.08] cursor-pointer"
                          >
                            <div className="w-14 h-14 rounded-md overflow-hidden shrink-0">
                              {item.isFav ? (
                                <div className="w-full h-full bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center">
                                  <Heart className="w-5 h-5 text-white fill-white" />
                                </div>
                              ) : (
                                <CoverArt src={item.cover} alt={item.name} className="w-full h-full" size="md" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-white truncate">{item.name}</p>
                              <p className="mt-0.5 text-[11px] text-[#B3B3B3] truncate">{item.meta}</p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#7C7C7C] shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 艺人 */}
                {mobileLibFilter === 'artists' && (
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white">艺人 · {artistCollections.length}</h2>
                    {artistCollections.length === 0 ? (
                      <p className="text-xs text-[#B3B3B3] py-8 text-center">曲库中暂无艺人信息</p>
                    ) : libraryView === 'grid' ? (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
                        {artistCollections.map((a) => (
                          <button
                            key={a.artist}
                            type="button"
                            onClick={() => {
                              setSearchQuery(a.artist);
                              void runSearch(a.artist, 'artist');
                              setActiveTab('search');
                            }}
                            className="text-left cursor-pointer active:opacity-80"
                          >
                            <div className="aspect-square rounded-full overflow-hidden mb-2 shadow-lg shadow-black/40">
                              <CoverArt src={a.cover} alt={a.artist} className="w-full h-full" size="lg" />
                            </div>
                            <p className="text-xs font-bold text-white truncate">{a.artist}</p>
                            <p className="mt-0.5 text-[11px] text-[#B3B3B3]">艺人 · {a.tracks.length} 首</p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {artistCollections.map((a) => (
                          <button
                            key={a.artist}
                            type="button"
                            onClick={() => {
                              setSearchQuery(a.artist);
                              void runSearch(a.artist, 'artist');
                              setActiveTab('search');
                            }}
                            className="w-full flex items-center gap-3 py-1.5 text-left rounded-md active:bg-white/[0.08] cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded-full overflow-hidden shrink-0">
                              <CoverArt src={a.cover} alt={a.artist} className="w-full h-full" size="sm" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-white truncate">{a.artist}</p>
                              <p className="mt-0.5 text-[11px] text-[#B3B3B3]">艺人 · {a.tracks.length} 首</p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#7C7C7C] shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 专辑 */}
                {mobileLibFilter === 'albums' && (
                  <div className="space-y-3">
                    <h2 className="text-sm font-bold text-white">专辑 · {albumCollections.length}</h2>
                    {albumCollections.length === 0 ? (
                      <p className="text-xs text-[#B3B3B3] py-8 text-center">曲库中暂无专辑信息</p>
                    ) : libraryView === 'grid' ? (
                      <div className="grid grid-cols-2 gap-x-3 gap-y-5">
                        {albumCollections.map((alb) => (
                          <button
                            key={alb.album}
                            type="button"
                            onClick={() => {
                              setSelectedGenre('个人专辑');
                              setSelectedAlbum(alb.album);
                              setActiveTab('discover');
                            }}
                            className="text-left cursor-pointer active:opacity-80"
                          >
                            <div className="aspect-square rounded-md overflow-hidden mb-2 shadow-lg shadow-black/40">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="lg" />
                            </div>
                            <p className="text-xs font-bold text-white truncate">{alb.album}</p>
                            <p className="mt-0.5 text-[11px] text-[#B3B3B3] truncate">
                              {alb.artist} · {alb.tracks.length} 首
                            </p>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        {albumCollections.map((alb) => (
                          <button
                            key={alb.album}
                            type="button"
                            onClick={() => {
                              setSelectedGenre('个人专辑');
                              setSelectedAlbum(alb.album);
                              setActiveTab('discover');
                            }}
                            className="w-full flex items-center gap-3 py-1.5 text-left rounded-md active:bg-white/[0.08] cursor-pointer"
                          >
                            <div className="w-12 h-12 rounded overflow-hidden shrink-0">
                              <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="sm" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-sm font-bold text-white truncate">{alb.album}</p>
                              <p className="mt-0.5 text-[11px] text-[#B3B3B3] truncate">
                                {alb.artist} · {alb.tracks.length} 首
                              </p>
                            </div>
                            <ChevronRight className="w-4 h-4 text-[#7C7C7C] shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* 已下载 */}
                {mobileLibFilter === 'downloaded' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold text-white">已下载 · {offlineTracks.length}</h2>
                      <button
                        type="button"
                        onClick={() => setActiveTab('offline')}
                        className="text-[11px] font-bold text-[#1ED760] cursor-pointer"
                      >
                        管理离线
                      </button>
                    </div>
                    {offlineTracks.length === 0 ? (
                      <p className="text-xs text-[#B3B3B3] py-8 text-center">
                        还没有离线缓存，长按曲目右侧下载按钮即可缓存到本地
                      </p>
                    ) : (
                      offlineTracks.map((track, idx) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          index={idx}
                          isCurrent={currentTrack?.id === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedSet.has(track.id)}
                          isOfflineCached={offlineIdsSet.has(track.id)}
                          downloadProgress={downloadProgressMap[track.id]}
                          onPlay={(t) => void playTrack(t, offlineTracks, '离线已下载')}
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={(t) => void handleDownloadOffline(t)}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                          onPlayNext={handlePlayNext}
                          onAddToQueue={handleAddToQueue}
                        />
                      ))
                    )}
                  </div>
                )}
              </section>
            )}

            {/* VIEW 3: SPOTIFY COLLECTION HERO — LOCAL & CLOUD SERVER LIBRARY (desktop) */}
            {activeTab === 'library' && (
              <section className="hidden md:block space-y-6">
                {/* Spotify Hero Header */}
                <div className="flex flex-col sm:flex-row sm:items-end gap-6 pb-2">
                  <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-md bg-gradient-to-br from-[#0E7490] via-[#155E75] to-[#1ED760]/70 shadow-[0_12px_48px_rgba(0,0,0,0.65)] flex items-center justify-center shrink-0">
                    <Server className="w-16 h-16 text-white" />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <p className="text-xs font-bold text-white/90">个人音乐库 · 无损直连</p>
                    <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                      {libraryFilter === 'server'
                        ? '个人云服务器曲库'
                        : libraryFilter === 'local'
                        ? '本机扫描无损音乐'
                        : '全部本地与云端音乐'}
                    </h1>
                    <p className="text-xs sm:text-sm text-[#B3B3B3]">
                      {displayedLibraryTracks.length} 首歌曲 · 目录: <span className="font-mono-num text-white">{musicDir || 'media_library'}</span>
                    </p>
                  </div>
                </div>

                {/* Spotify Play Bar + Filter Tabs */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={displayedLibraryTracks.length === 0}
                      onClick={() => {
                        if (displayedLibraryTracks[0]) {
                          void playTrack(displayedLibraryTracks[0], displayedLibraryTracks);
                        }
                      }}
                      aria-label="播放全部"
                      className="w-14 h-14 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] hover:scale-105 transition-transform text-black flex items-center justify-center shadow-xl disabled:opacity-40 cursor-pointer"
                    >
                      <Play className="w-6 h-6 fill-current ml-0.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => void handleRescanServer()}
                      disabled={scanning}
                      className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-white/25 hover:border-white px-4 py-2 text-xs font-bold text-white whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin text-[#1ED760]' : ''}`} />
                      <span>刷新云端目录</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setScanModalOpen(true)}
                      className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-white/25 hover:border-white px-4 py-2 text-xs font-bold text-white whitespace-nowrap cursor-pointer"
                    >
                      <FolderSearch className="w-4 h-4" />
                      <span>扫描 / 上传音频</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setWishlistModalOpen(true)}
                      className="min-h-[40px] inline-flex items-center gap-2 rounded-full border border-[#1ED760]/50 hover:border-[#1ED760] px-4 py-2 text-xs font-bold text-[#1ED760] whitespace-nowrap cursor-pointer"
                    >
                      <ListMusic className="w-4 h-4" />
                      <span>心愿单抓歌</span>
                    </button>
                  </div>

                  {/* Source Filter Chips */}
                  <div className="flex items-center gap-1.5 overflow-x-auto">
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
                        className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                          libraryFilter === tab.id
                            ? 'bg-white text-black'
                            : 'bg-[#232323] text-white hover:bg-[#2E2E2E]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                    <button
                      type="button"
                      onClick={() => setActiveTab('playlists')}
                      className="md:hidden min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold bg-[#232323] text-white whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      我的歌单 ({playlists.length})
                    </button>
                  </div>
                </div>

                {displayedLibraryTracks.length === 0 ? (
                  <div className="rounded-lg bg-[#181818] p-10 text-center space-y-4">
                    <Server className="w-10 h-10 text-[#B3B3B3] mx-auto" />
                    <div>
                      <p className="text-base font-bold text-white">当前目录暂无无损曲目</p>
                      <p className="mt-1 text-xs text-[#B3B3B3]">
                        将 FLAC / MP3 放入服务器 <span className="font-mono-num text-white">{musicDir || '/var/www/music'}</span> 后点击「刷新云端目录」，或直接选择手机本地音频文件。
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setScanModalOpen(true)}
                      className="min-h-[42px] px-6 rounded-full bg-white text-black text-xs font-bold cursor-pointer"
                    >
                      立即扫描或上传音频
                    </button>
                  </div>
                ) : (
                  <div>
                    {renderTrackTableHeader()}
                    <div className="space-y-0.5">
                      {displayedLibraryTracks.map((track, idx) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          index={idx}
                          isCurrent={currentTrack?.id === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedSet.has(track.id)}
                          isOfflineCached={offlineIdsSet.has(track.id)}
                          downloadProgress={downloadProgressMap[track.id]}
                          onPlay={(t) =>
                            void playTrack(
                              t,
                              displayedLibraryTracks,
                              libraryFilter === 'server'
                                ? '个人云服务器曲库'
                                : libraryFilter === 'local'
                                ? '本机无损音乐'
                                : '全部本地与云端音乐'
                            )
                          }
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={(t) => void handleDownloadOffline(t)}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                          onPlayNext={handlePlayNext}
                          onAddToQueue={handleAddToQueue}
                          onRemoveFromView={
                            track.source === 'local'
                              ? async (t) => {
                                  await removeLocalScannedRecord(t.id);
                                  await refreshLocalAndOffline();
                                  showToast('已移除本地扫描记录');
                                }
                              : undefined
                          }
                          removeLabel="移除本地记录"
                        />
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* VIEW 4: SPOTIFY PLAYLIST DETAIL VIEW */}
            {activeTab === 'playlists' && (
              <section className="space-y-6">
                {/* Mobile / Quick Playlist Switcher */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 overflow-x-auto pb-1">
                    {playlists.map((pl) => (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className={`min-h-[34px] px-3.5 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
                          activePlaylist?.id === pl.id
                            ? 'bg-white text-black'
                            : 'bg-[#232323] text-white hover:bg-[#2E2E2E]'
                        }`}
                      >
                        {pl.name} ({pl.trackIds.length})
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => setCreatePlaylistOpen(true)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-white text-black px-3.5 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>新建歌单</span>
                  </button>
                </div>

                {activePlaylist && (
                  <>
                    {/* Spotify Playlist Hero */}
                    <div className="flex flex-col sm:flex-row sm:items-end gap-6 pb-2">
                      {activePlaylist.id === 'favorites' ? (
                        <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-md bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] shadow-[0_12px_48px_rgba(0,0,0,0.65)] flex items-center justify-center shrink-0">
                          <Heart className="w-16 h-16 text-white fill-white" />
                        </div>
                      ) : (
                        <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-md overflow-hidden shadow-[0_12px_48px_rgba(0,0,0,0.65)] shrink-0">
                          <CoverArt
                            src={activePlaylist.tracksSnapshot?.[0]?.artwork}
                            alt={activePlaylist.name}
                            className="w-full h-full"
                            size="xl"
                          />
                        </div>
                      )}

                      <div className="min-w-0 space-y-2">
                        <p className="text-xs font-bold text-white/90">歌单</p>
                        <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                          {activePlaylist.name}
                        </h1>
                        <p className="text-xs sm:text-sm text-[#B3B3B3]">
                          {activePlaylist.description} · 共 {activePlaylist.trackIds.length} 首歌曲
                        </p>
                      </div>
                    </div>

                    {/* Action Bar */}
                    <div className="flex items-center gap-4">
                      <button
                        type="button"
                        disabled={(activePlaylist.tracksSnapshot || []).length === 0}
                        onClick={() => {
                          const list = activePlaylist.tracksSnapshot || [];
                          if (list[0]) void playTrack(list[0], list);
                        }}
                        aria-label="播放全部"
                        className="w-14 h-14 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] hover:scale-105 transition-transform text-black flex items-center justify-center shadow-xl disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="w-6 h-6 fill-current ml-0.5" />
                      </button>

                      {!activePlaylist.isSystem && (
                        <button
                          type="button"
                          onClick={() => void handleDeletePlaylist(activePlaylist.id)}
                          aria-label="删除歌单"
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 rounded-full border border-white/25 hover:border-rose-400 text-xs font-semibold text-[#B3B3B3] hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                          <span>删除歌单</span>
                        </button>
                      )}
                    </div>

                    {(activePlaylist.tracksSnapshot || []).length === 0 ? (
                      <div className="rounded-lg bg-[#181818] p-12 text-center text-sm text-[#B3B3B3]">
                        歌单内暂无歌曲，在任意曲目右侧点击「+」即可加入此歌单。
                      </div>
                    ) : (
                      <div>
                        {renderTrackTableHeader()}
                        <div className="space-y-0.5">
                          {(activePlaylist.tracksSnapshot || []).map((track, idx) => (
                            <TrackRow
                              key={track.id}
                              track={track}
                              index={idx}
                              isCurrent={currentTrack?.id === track.id}
                              isPlaying={isPlaying}
                              isLiked={likedSet.has(track.id)}
                              isOfflineCached={offlineIdsSet.has(track.id)}
                              downloadProgress={downloadProgressMap[track.id]}
                              onPlay={(t) =>
                                void playTrack(
                                  t,
                                  activePlaylist.tracksSnapshot,
                                  activePlaylist.name
                                )
                              }
                              onToggleLike={(t) => void handleToggleLike(t)}
                              onDownloadOffline={(t) => void handleDownloadOffline(t)}
                              onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                              onPlayNext={handlePlayNext}
                              onAddToQueue={handleAddToQueue}
                              onRemoveFromView={(t) =>
                                void handleRemoveTrackFromPlaylist(activePlaylist.id, t.id)
                              }
                              removeLabel="从歌单移除"
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </section>
            )}

            {/* VIEW 5: OFFLINE DOWNLOADS & EQUALIZER */}
            {activeTab === 'offline' && (
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end gap-6 pb-2">
                  <div className="w-36 h-36 sm:w-48 sm:h-48 rounded-md bg-gradient-to-br from-[#064e3b] to-[#10b981] shadow-[0_12px_48px_rgba(0,0,0,0.65)] flex items-center justify-center shrink-0">
                    <HardDriveDownload className="w-16 h-16 text-white" />
                  </div>
                  <div className="min-w-0 space-y-2">
                    <p className="text-xs font-bold text-white/90">PWA 离线缓存</p>
                    <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white">
                      已下载的音乐
                    </h1>
                    <p className="text-xs sm:text-sm font-mono-num text-[#B3B3B3]">
                      已缓存 {offlineRecords.length} 首歌曲 · 占用本地空间 {formatBytes(totalOfflineBytes)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={offlineTracks.length === 0}
                    onClick={() => {
                      if (offlineTracks[0]) void playTrack(offlineTracks[0], offlineTracks);
                    }}
                    aria-label="播放离线音乐"
                    className="w-14 h-14 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] hover:scale-105 transition-transform text-black flex items-center justify-center shadow-xl disabled:opacity-40 cursor-pointer"
                  >
                    <Play className="w-6 h-6 fill-current ml-0.5" />
                  </button>
                  <PWAInstallButton />
                </div>

                {offlineTracks.length === 0 ? (
                  <div className="rounded-lg bg-[#181818] p-10 text-center space-y-2">
                    <HardDriveDownload className="w-9 h-9 text-[#B3B3B3] mx-auto" />
                    <p className="text-sm font-bold text-white">暂无离线缓存歌曲</p>
                    <p className="text-xs text-[#B3B3B3]">
                      点击任意歌曲的下载按钮，即可把完整音频与时间轴歌词缓存至手机，无网也能播放。
                    </p>
                  </div>
                ) : (
                  <div>
                    {renderTrackTableHeader()}
                    <div className="space-y-0.5">
                      {offlineTracks.map((track, idx) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          index={idx}
                          isCurrent={currentTrack?.id === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedSet.has(track.id)}
                          isOfflineCached={true}
                          onPlay={(t) => void playTrack(t, offlineTracks, '已下载的音乐')}
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={() => {}}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                          onPlayNext={handlePlayNext}
                          onAddToQueue={handleAddToQueue}
                          onRemoveFromView={async (t) => {
                            await removeOfflineTrack(t.id);
                            await refreshLocalAndOffline();
                            showToast(`已清理「${t.title}」的离线缓存`);
                          }}
                          removeLabel="清理离线缓存"
                        />
                      ))}
                    </div>
                  </div>
                )}

                <EqualizerPanel
                  gains={eqGains}
                  activePresetId={eqPresetId}
                  onSelectPreset={(id, g) => {
                    setEqPresetId(id);
                    setEqGains(g);
                    audioEngine.setEQGains(g);
                  }}
                  onChangeBand={(idx, val) => {
                    const next = [...eqGains];
                    next[idx] = val;
                    setEqGains(next);
                    setEqPresetId('custom');
                    audioEngine.setEQGains(next);
                  }}
                />
              </section>
            )}
          </div>
        </main>

        {/* RIGHT PANEL: Spotify Now Playing View & Queue (Desktop xl+) */}
        <aside className="hidden xl:flex flex-col w-[300px] 2xl:w-[330px] bg-[#121212] rounded-lg overflow-hidden shrink-0">
          <div className="px-4 py-3 flex items-center justify-between border-b border-white/[0.06]">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setRightDockTab('now')}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  rightDockTab === 'now' ? 'bg-white text-black' : 'text-[#B3B3B3] hover:text-white'
                }`}
              >
                正在播放
              </button>
              <button
                type="button"
                onClick={() => setRightDockTab('queue')}
                className={`px-3 py-1 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                  rightDockTab === 'queue' ? 'bg-white text-black' : 'text-[#B3B3B3] hover:text-white'
                }`}
              >
                队列 ({totalUpcomingCount})
              </button>
            </div>
            {currentTrack && (
              <button
                type="button"
                onClick={() => openStage('lyrics')}
                aria-label="展开全屏歌词"
                title="展开全屏歌词"
                className="w-8 h-8 rounded-full flex items-center justify-center text-[#B3B3B3] hover:text-white hover:bg-white/[0.08] cursor-pointer"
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
                    className="w-full aspect-square rounded-lg overflow-hidden shadow-lg block group cursor-pointer"
                  >
                    <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full group-hover:scale-[1.02] transition-transform duration-300" size="xl" />
                  </button>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => openStage('cover')}
                        className="text-lg font-extrabold text-white truncate block hover:underline text-left w-full cursor-pointer"
                      >
                        {currentTrack.title}
                      </button>
                      <p className="text-sm text-[#B3B3B3] truncate mt-0.5">{currentTrack.artist}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(currentTrack)}
                      aria-label="喜欢"
                      className="w-9 h-9 flex items-center justify-center text-[#B3B3B3] hover:text-white shrink-0 cursor-pointer"
                    >
                      <Heart
                        className={`w-5 h-5 ${
                          likedSet.has(currentTrack.id) ? 'text-[#1ED760] fill-[#1ED760]' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {/* Spotify Live Lyrics Card */}
                  <div className="rounded-lg bg-[#181818] p-3.5 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-white">同步歌词</span>
                      <button
                        type="button"
                        onClick={() => openStage('lyrics')}
                        className="text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
                      >
                        全屏显示
                      </button>
                    </div>
                    {lyricsLoading ? (
                      <p className="text-xs text-[#B3B3B3]">正在匹配歌词...</p>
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
                            <p className="text-sm font-bold text-white leading-snug">{cur?.text}</p>
                            {nxt && <p className="text-xs text-[#B3B3B3] truncate">{nxt.text}</p>}
                          </button>
                        );
                      })()
                    ) : (
                      <button
                        type="button"
                        onClick={() => openStage('lyrics')}
                        className="text-xs text-[#B3B3B3] hover:text-white text-left cursor-pointer"
                      >
                        {lyrics?.instrumental ? '纯音乐曲目' : '点击进入全屏匹配或导入 .lrc 歌词'}
                      </button>
                    )}
                  </div>

                  {/* Next in Queue Card */}
                  {upNextTracks.length > 0 && (
                    <div className="rounded-lg bg-[#181818] p-3.5 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-white">接下来播放</span>
                        <button
                          type="button"
                          onClick={() => setRightDockTab('queue')}
                          className="text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
                        >
                          查看全部 ({totalUpcomingCount})
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {upNextTracks.slice(0, 3).map((t, i) => (
                          <button
                            key={`upnext_${t.id}_${i}`}
                            type="button"
                            onClick={() => void playTrack(t)}
                            className="w-full flex items-center gap-2.5 p-1.5 rounded hover:bg-white/[0.08] text-left cursor-pointer"
                          >
                            <div className="w-9 h-9 rounded overflow-hidden shrink-0">
                              <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                              <p className="text-[11px] text-[#B3B3B3] truncate">{t.artist}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              ) : (
                <div className="py-16 text-center space-y-2 text-xs text-[#B3B3B3]">
                  <p className="font-semibold text-white">等待播放</p>
                  <p>从左侧或首页点击任意曲目开始聆听</p>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex flex-col min-h-0 p-3">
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

      {/* SPOTIFY DESKTOP BOTTOM PLAYER BAR (84px) */}
      <footer className="hidden md:flex h-[84px] px-4 bg-black items-center justify-between gap-4 shrink-0">
        {/* Left: Artwork + Track Info + Like */}
        <div className="flex items-center gap-3 w-[30%] min-w-[200px]">
          <button
            type="button"
            onClick={() => currentTrack && openStage('cover')}
            className="w-14 h-14 rounded overflow-hidden shrink-0 cursor-pointer group relative"
          >
            <CoverArt
              src={currentTrack?.artwork}
              alt={currentTrack?.title || '等待播放'}
              className="w-full h-full"
              size="sm"
            />
          </button>
          <div className="min-w-0">
            <button
              type="button"
              onClick={() => currentTrack && openStage('cover')}
              className="text-sm font-semibold text-white truncate block hover:underline text-left max-w-full cursor-pointer"
            >
              {currentTrack ? currentTrack.title : '点击任意歌曲开始播放'}
            </button>
            <p className="text-xs text-[#B3B3B3] truncate mt-0.5">
              {currentTrack ? `${currentTrack.artist} · ${currentTrack.format}` : '支持开源曲库与无损本地播放'}
            </p>
          </div>
          {currentTrack && (
            <button
              type="button"
              onClick={() => void handleToggleLike(currentTrack)}
              aria-label="喜欢"
              className="min-w-[36px] min-h-[36px] flex items-center justify-center text-[#B3B3B3] hover:text-white shrink-0 cursor-pointer"
            >
              <Heart
                className={`w-4 h-4 ${
                  likedSet.has(currentTrack.id) ? 'text-[#1ED760] fill-[#1ED760]' : ''
                }`}
              />
            </button>
          )}
        </div>

        {/* Center: Spotify Transport + Progress Bar */}
        <div className="flex flex-col items-center flex-1 max-w-[620px] gap-1.5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={cyclePlayMode}
              aria-label="切换播放模式"
              title="切换播放模式"
              className="w-8 h-8 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              {playMode === 'repeat-one' ? (
                <Repeat1 className="w-4 h-4 text-[#1ED760]" />
              ) : playMode === 'shuffle' ? (
                <Shuffle className="w-4 h-4 text-[#1ED760]" />
              ) : (
                <Repeat className={`w-4 h-4 ${playMode === 'repeat-all' ? 'text-[#1ED760]' : ''}`} />
              )}
            </button>

            <button
              type="button"
              onClick={handlePrev}
              aria-label="上一曲"
              className="w-8 h-8 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="w-9 h-9 rounded-full bg-white text-black flex items-center justify-center hover:scale-105 transition-transform cursor-pointer"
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
              className="w-8 h-8 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={() => currentTrack && openStage('lyrics')}
              aria-label="同步歌词"
              title="同步歌词"
              className={`w-8 h-8 flex items-center justify-center cursor-pointer ${
                nowPlayingOpen && nowPlayingInitialTab === 'lyrics'
                  ? 'text-[#1ED760]'
                  : 'text-[#B3B3B3] hover:text-white'
              }`}
            >
              <Mic2 className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full flex items-center gap-2">
            <span className="text-[11px] font-mono-num text-[#B3B3B3] w-10 text-right">
              {formatDuration(currentTime)}
            </span>
            <div className="relative flex-1 h-3 flex items-center group">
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
                onChange={(e) => audioEngine.seek(parseFloat(e.target.value))}
                aria-label="进度条"
                className="absolute inset-0 w-full opacity-0 cursor-pointer"
              />
            </div>
            <span className="text-[11px] font-mono-num text-[#B3B3B3] w-10">
              {formatDuration(duration)}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, Sleep Timer, Queue, EQ, Volume, Fullscreen */}
        <div className="flex items-center justify-end gap-1 w-[30%] min-w-[230px]">
          <button
            type="button"
            onClick={() => currentTrack && openStage('lyrics')}
            title="全屏歌词"
            aria-label="全屏歌词"
            className={`w-9 h-9 flex items-center justify-center cursor-pointer ${
              nowPlayingOpen && nowPlayingInitialTab === 'lyrics'
                ? 'text-[#1ED760]'
                : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSleepTimerModalOpen(true)}
            title="定时关闭"
            aria-label="定时关闭"
            className={`h-9 px-2 rounded-full inline-flex items-center justify-center gap-1 cursor-pointer ${
              sleepTimerMode !== 'off'
                ? 'text-[#1ED760] bg-[#1ED760]/10'
                : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Moon className="w-4 h-4 shrink-0" />
            {sleepTimerMode !== 'off' && (
              <span className="text-[11px] font-mono-num font-bold whitespace-nowrap">
                {sleepTimerMode === 'end-of-track'
                  ? '本首'
                  : formatSleepCountdown(sleepTimerRemainingSec)}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setQueueOpen((v) => !v)}
            title="播放队列"
            aria-label="播放队列"
            className={`w-9 h-9 flex items-center justify-center cursor-pointer ${
              queueOpen ? 'text-[#1ED760]' : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => openStage('eq')}
            title="均衡器"
            aria-label="均衡器"
            className={`w-9 h-9 flex items-center justify-center cursor-pointer ${
              (nowPlayingOpen && nowPlayingInitialTab === 'eq') || eqModalOpen
                ? 'text-[#1ED760]'
                : 'text-[#B3B3B3] hover:text-white'
            }`}
          >
            <Sliders className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-1.5 pl-1">
            <Volume2 className="w-4 h-4 text-[#B3B3B3] shrink-0" />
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
              className="w-20 lg:w-24 h-1 accent-[#1ED760] cursor-pointer"
            />
          </div>
          <button
            type="button"
            onClick={() => currentTrack && openStage('cover')}
            title="展开沉浸舞台"
            aria-label="展开沉浸舞台"
            className="w-9 h-9 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>

      {/* SPOTIFY MOBILE FLOATING MINI-PLAYER + BOTTOM TAB BAR (Aggregate <= 112px) */}
      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 pointer-events-none">
        {/* Floating Tinted Mini Player Pill — 整条点击上滑展开全屏播放页 */}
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
            className="pointer-events-auto mx-2 mb-1.5 rounded-xl overflow-hidden shadow-2xl cursor-pointer active:scale-[0.99] transition-transform"
            style={{
              backgroundColor: '#1B1B1B',
              backgroundImage:
                'linear-gradient(90deg, rgba(var(--accent-rgb), 0.42) 0%, #232323 62%, #1B1B1B 100%)',
            }}
          >
            <div className="h-[54px] px-2.5 flex items-center gap-2.5">
              <div className="flex-1 min-w-0 flex items-center gap-2.5">
                <div className="w-10 h-10 rounded overflow-hidden shrink-0 shadow-md">
                  <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full" size="sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">{currentTrack.title}</p>
                  <p className="text-[11px] text-white/75 truncate">
                    {isPlaying ? currentTrack.artist : `已暂停 · ${currentTrack.artist}`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void handleToggleLike(currentTrack);
                }}
                aria-label="喜欢"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
              >
                <Heart
                  className={`w-[18px] h-[18px] ${
                    likedSet.has(currentTrack.id) ? 'text-[#1ED760] fill-[#1ED760]' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void togglePlayPause();
                }}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
              </button>
            </div>
            <div className="h-[3px] w-full bg-white/20">
              <div className="h-full bg-white/90 transition-[width] duration-200" style={{width: `${progressPct}%`}} />
            </div>
          </div>
        )}

        {/* Spotify 4-Tab Mobile Bottom Bar */}
        <nav className="pointer-events-auto grid grid-cols-4 min-h-[54px] pb-safe bg-gradient-to-t from-black via-black/95 to-black/85 backdrop-blur-md border-t border-white/[0.08]">
          {(
            [
              {id: 'discover', label: '首页', Icon: Home},
              {id: 'search', label: '搜索', Icon: Search},
              {id: 'library', label: '音乐库', Icon: Library},
              {id: 'offline', label: '离线', Icon: HardDriveDownload},
            ] as const
          ).map(({id, label, Icon}) => {
            const active = activeTab === id || (id === 'library' && activeTab === 'playlists');
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className={`flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer ${
                  active ? 'text-white' : 'text-[#B3B3B3]'
                }`}
              >
                <Icon className="w-[20px] h-[20px]" />
                <span className="text-[10px] font-semibold">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Queue Slide-over Drawer (Mobile & Desktop Quick View) */}
      {queueOpen && (
        <div
          className="fixed inset-0 z-[55] flex justify-end bg-black/75 backdrop-blur-sm"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#121212] border-l border-white/10 h-full p-5 flex flex-col"
            style={{
              paddingTop: 'max(1.25rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(1.25rem, env(safe-area-inset-bottom, 0px))',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-3 border-b border-white/[0.08]">
              <h3 className="text-base font-bold text-white">播放队列</h3>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                aria-label="关闭播放队列"
                className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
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
          </div>
        </div>
      )}

      {/* Standalone Quick Equalizer Modal (when opened without active fullscreen stage) */}
      {eqModalOpen && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          style={{
            paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
            paddingBottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
          }}
          onClick={() => setEqModalOpen(false)}
        >
          <div className="w-full max-w-xl" onClick={(e) => e.stopPropagation()}>
            <EqualizerPanel
              gains={eqGains}
              activePresetId={eqPresetId}
              onSelectPreset={(id, gains) => {
                setEqPresetId(id);
                setEqGains(gains);
                audioEngine.setEQGains(gains);
              }}
              onChangeBand={(idx, val) => {
                const next = [...eqGains];
                next[idx] = val;
                setEqGains(next);
                setEqPresetId('custom');
                audioEngine.setEQGains(next);
              }}
              onClose={() => setEqModalOpen(false)}
              closeLabel="关闭均衡器"
            />
          </div>
        </div>
      )}

      {/* Fullscreen Spotify Now Playing & Synced Lyrics Stage */}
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
        onSelectEqPreset={(id, gains) => {
          setEqPresetId(id);
          setEqGains(gains);
          audioEngine.setEQGains(gains);
        }}
        onChangeEqBand={(idx, val) => {
          const next = [...eqGains];
          next[idx] = val;
          setEqGains(next);
          setEqPresetId('custom');
          audioEngine.setEQGains(next);
        }}
        onOpenQueue={() => setQueueOpen(true)}
        onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
        onBindCustomLyrics={async (trackId, syncedLyrics, plainLyrics) => {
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
        }}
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

      {/* Modals */}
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

      {/* Spotify Mobile Slide-Out Drawer: 账号 / 最近动态 / 低频工具 */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-black/70 backdrop-blur-sm flex drawer-scrim"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <div
            className="w-[82vw] max-w-[330px] h-full bg-[#121212] border-r border-white/10 flex flex-col shadow-2xl drawer-panel"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Account head */}
            <div className="px-4 pt-5 pb-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#1ED760] flex items-center justify-center ring-1 ring-white/20 shrink-0">
                    <User className="w-5 h-5 text-white" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-white truncate">本地听众</p>
                    <p className="text-[11px] text-[#B3B3B3] truncate">律动黑胶 · VinyPulse Hi-Fi</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="关闭菜单"
                  className="w-9 h-9 -mr-1 rounded-full flex items-center justify-center text-[#B3B3B3] active:bg-white/10 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-4">
              {/* 最近动态 */}
              <div className="px-1.5 pt-1">
                <div className="flex items-center gap-1.5 text-[#B3B3B3]">
                  <History className="w-3.5 h-3.5" />
                  <p className="text-[11px] font-bold tracking-wide">最近动态</p>
                </div>
                <div className="mt-1.5 space-y-0.5">
                  {recentTracks.length === 0 ? (
                    <p className="text-xs text-[#7C7C7C] py-2">还没有收听记录</p>
                  ) : (
                    recentTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setMobileDrawerOpen(false);
                          void playTrack(t, recentTracks);
                        }}
                        className="w-full flex items-center gap-2.5 py-1.5 text-left rounded-md active:bg-white/[0.08] cursor-pointer"
                      >
                        <div className="w-9 h-9 rounded overflow-hidden shrink-0">
                          <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold text-white truncate">{t.title}</p>
                          <p className="text-[10px] text-[#B3B3B3] truncate">{t.artist}</p>
                        </div>
                        <Play className="w-3.5 h-3.5 text-[#1ED760] shrink-0" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="my-3 h-px bg-white/10" />

              {/* 低频工具 */}
              <div className="space-y-0.5">
                {[
                  {
                    id: 'wishlist',
                    label: '心愿单抓歌',
                    Icon: ListMusic,
                    tone: 'text-[#1ED760]',
                    run: () => setWishlistModalOpen(true),
                  },
                  {
                    id: 'import',
                    label: '导入 / 上传音频',
                    Icon: FolderSearch,
                    tone: 'text-white/85',
                    run: () => setScanModalOpen(true),
                  },
                  {
                    id: 'playlists',
                    label: '我的播放列表',
                    Icon: Heart,
                    tone: 'text-white/85',
                    run: () => setActiveTab('playlists'),
                  },
                  {
                    id: 'library',
                    label: '个人云服务器曲库',
                    Icon: Server,
                    tone: 'text-white/85',
                    run: () => {
                      setLibraryFilter('server');
                      setActiveTab('library');
                    },
                  },
                  {
                    id: 'offline',
                    label: '离线下载与缓存',
                    Icon: HardDriveDownload,
                    tone: 'text-white/85',
                    run: () => setActiveTab('offline'),
                  },
                  {
                    id: 'eq',
                    label: '音效与均衡器',
                    Icon: Settings,
                    tone: 'text-white/85',
                    run: () => openStage('eq'),
                  },
                  {
                    id: 'sleep',
                    label:
                      sleepTimerMode === 'end-of-track'
                        ? '定时关闭（播完本首）'
                        : sleepTimerMode === 'countdown'
                        ? `定时关闭（剩余 ${formatSleepCountdown(sleepTimerRemainingSec)}）`
                        : '定时关闭',
                    Icon: Moon,
                    tone: sleepTimerMode !== 'off' ? 'text-[#1ED760]' : 'text-white/85',
                    run: () => setSleepTimerModalOpen(true),
                  },
                ].map(({id, label, Icon, tone, run}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setMobileDrawerOpen(false);
                      run();
                    }}
                    className="w-full min-h-[46px] flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-semibold text-white active:bg-white/10 text-left cursor-pointer"
                  >
                    <Icon className={`w-[18px] h-[18px] ${tone}`} />
                    <span className="flex-1 min-w-0 truncate">{label}</span>
                    <ChevronRight className="w-4 h-4 text-[#6A6A6A] shrink-0" />
                  </button>
                ))}
              </div>
            </div>

            {/* Footer: App 更新 / 下载 */}
            <div
              className="px-4 pt-3 border-t border-white/10 space-y-2"
              style={{paddingBottom: 'calc(1rem + env(safe-area-inset-bottom, 0px))'}}
            >
              {typeof window !== 'undefined' &&
              (window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}).VinyPulseNative ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    (
                      window as unknown as {VinyPulseNative?: {checkForUpdate?: () => void}}
                    ).VinyPulseNative?.checkForUpdate?.();
                  }}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#1ED760] text-black text-sm font-bold active:scale-[0.99] cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4" />
                  <span>检查应用更新</span>
                </button>
              ) : (
                <a
                  href="/downloads/vinypulse-latest.apk"
                  download="VinyPulse-v1.0.0.apk"
                  onClick={() => setMobileDrawerOpen(false)}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-full bg-[#1ED760] text-black text-sm font-bold active:scale-[0.99]"
                >
                  <Smartphone className="w-4 h-4" />
                  <span>下载安卓 App</span>
                </a>
              )}
              <p className="text-center text-[10px] text-[#6A6A6A]">VinyPulse · 律动黑胶</p>
            </div>
          </div>
        </div>
      )}

      <WishlistModal
        open={wishlistModalOpen}
        onClose={() => setWishlistModalOpen(false)}
        onSyncComplete={handleRescanServer}
        onToast={showToast}
      />

      {/* Spotify Toast Notification */}
      {(toastMsg || playbackError) && (
        <div className="fixed top-20 right-4 z-50 max-w-xs rounded-lg bg-[#2E77D0] px-4 py-3 text-xs font-semibold text-white shadow-2xl flex items-center justify-between gap-3">
          <span>{playbackError || toastMsg}</span>
          <button
            type="button"
            onClick={() => {
              setToastMsg(null);
              setPlaybackError(null);
            }}
            aria-label="关闭提示"
            className="text-white/80 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

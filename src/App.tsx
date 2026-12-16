import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock3,
  FolderSearch,
  Globe,
  HardDriveDownload,
  Heart,
  History,
  Home,
  KeyRound,
  Library,
  ListMusic,
  Maximize2,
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
  Timer,
  User,
  Volume2,
  WifiOff,
  X,
} from 'lucide-react';
import coverAcoustic from './assets/images/cover_acoustic_dawn_1797132167716.jpg';
import coverAnalog from './assets/images/cover_analog_drift_1797132166952.jpg';
import coverMidnight from './assets/images/cover_midnight_vinyl_1797132168604.jpg';
import heroVinyl from './assets/images/hero_vinyl_studio_1797132168313.jpg';
import {AuthDemoModal, type AuthDemoMode} from './components/AuthDemoModal';
import {CoverArt} from './components/CoverArt';
import {type BannerSlide, DiscoverView} from './components/DiscoverView';
import {EqualizerPanel} from './components/EqualizerPanel';
import {ExternalPlaylistImportModal} from './components/ExternalPlaylistImportModal';
import {LyricsIcon} from './components/LyricsIcon';
import {NowPlayingModal} from './components/NowPlayingModal';
import {
  AddToPlaylistModal,
  CreatePlaylistModal,
  LocalScanModal,
} from './components/PlaylistModals';
import {
  MineView,
  OfflineView,
  PlaylistsView,
} from './components/PlaylistsAndProfileViews';
import {QueuePanel} from './components/QueuePanel';
import {
  type BrowseCardItem,
  LibraryView,
  type MobileLibFilter,
  SearchView,
} from './components/SearchAndLibraryViews';
import {
  formatSleepCountdown,
  type SleepTimerMode,
  SleepTimerModal,
} from './components/SleepTimerModal';
import {ThemePicker} from './components/ThemePicker';
import {formatDuration, TrackRow} from './components/TrackRow';
import {WishlistModal} from './components/WishlistModal';
import {PlatformAccountsModal} from './components/PlatformAccountsModal';
import {ConfirmDialogModal} from './components/ConfirmDialogModal';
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
import {
  getCachedYouTubeAccessToken,
  signInWithGoogleForYouTube,
  signOutGoogleYouTube,
  subscribeGoogleYouTubeAuth,
} from './services/youtubeAuth';
import {applyTheme, getInitialTheme, THEMES, type ThemeId} from './theme';
import type {
  ExternalPlatformTag,
  ExternalPlaylistDetail,
  ExternalPlaylistSearchItem,
  ExternalPlaylistSearchPlatform,
  ListeningProfile,
  OfflineTrackRecord,
  PlatformAccountPublic,
  PlatformAccountType,
  Playlist,
  PlaylistFetchStatus,
  PlayMode,
  SyncedLyricsResult,
  Track,
  WishlistCandidate,
} from './types/music';
import {
  classifyTrack,
  DEFAULT_TRACK_CATEGORIES,
  getNativeBridge,
  normMatchText,
  PLAY_MODE_LABELS,
  SPECIAL_DISCOVER_FILTERS,
} from './utils/musicHelpers';

type NavTab = 'discover' | 'search' | 'library' | 'playlists' | 'offline' | 'mine';

export default function App() {
  const isOnline = useOnlineStatus();
  const nativeBridge = getNativeBridge();

  // Theme & Navigation
  const [theme, setTheme] = useState<ThemeId>(() => getInitialTheme());
  const [themePickerOpen, setThemePickerOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<AuthDemoMode>('login');
  const [activeTab, setActiveTab] = useState<NavTab>('discover');
  const [selectedGenre, setSelectedGenre] = useState('全部');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchMode, setSearchMode] = useState<'all' | 'artist' | 'title'>('all');
  const [searching, setSearching] = useState(false);
  const [searchResults, setSearchResults] = useState<Track[] | null>(null);
  const [libraryFilter, setLibraryFilter] = useState<'all' | 'local' | 'server'>('all');
  const [rightDockTab, setRightDockTab] = useState<'now' | 'queue'>('now');

  // Catalog & Data
  const [serverTracks, setServerTracks] = useState<Track[]>([]);
  const [localRecords, setLocalRecords] = useState<OfflineTrackRecord[]>([]);
  const [offlineRecords, setOfflineRecords] = useState<OfflineTrackRecord[]>([]);
  const [recommendations, setRecommendations] = useState<Track[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [playlistCategories, setPlaylistCategories] = useState<string[]>(DEFAULT_TRACK_CATEGORIES);
  const [selectedPlaylistCategory, setSelectedPlaylistCategory] = useState<string>('全部');
  const [playlistViewMode, setPlaylistViewMode] = useState<'categories' | 'detail'>('categories');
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

  // Platform-driven Discover
  const [discoverPlatform, setDiscoverPlatform] = useState<ExternalPlaylistSearchPlatform>('all');
  const [discoverTags, setDiscoverTags] = useState<ExternalPlatformTag[]>([
    {id: '__hot__', name: '热门榜单'},
  ]);
  const [discoverTag, setDiscoverTag] = useState<ExternalPlatformTag>({
    id: '__hot__',
    name: '热门榜单',
  });
  const [loadingDiscoverTags, setLoadingDiscoverTags] = useState(false);
  const [discoverPlaylists, setDiscoverPlaylists] = useState<ExternalPlaylistSearchItem[]>([]);
  const [loadingDiscoverPlaylists, setLoadingDiscoverPlaylists] = useState(false);
  const [expandedDiscoverItem, setExpandedDiscoverItem] =
    useState<ExternalPlaylistSearchItem | null>(null);
  const [expandedDiscoverDetail, setExpandedDiscoverDetail] =
    useState<ExternalPlaylistDetail | null>(null);
  const [loadingDiscoverDetail, setLoadingDiscoverDetail] = useState(false);
  const [importingDiscoverPlaylist, setImportingDiscoverPlaylist] = useState(false);

  // Inline Cloud Library Search & Net Fetch-to-Play
  const [librarySearchQuery, setLibrarySearchQuery] = useState('');
  const [netSearching, setNetSearching] = useState(false);
  const [netSearchedQuery, setNetSearchedQuery] = useState('');
  const [netCandidates, setNetCandidates] = useState<WishlistCandidate[]>([]);
  const [netSearchMessage, setNetSearchMessage] = useState<string | null>(null);
  const [netSearchError, setNetSearchError] = useState<string | null>(null);
  const [fetchingPlayKeyword, setFetchingPlayKeyword] = useState<string | null>(null);

  // Playback & Two-tier Queue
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

  // Lyrics & EQ & Sleep Timer
  const [lyrics, setLyrics] = useState<SyncedLyricsResult | null>(null);
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const [eqGains, setEqGains] = useState<number[]>(EQ_PRESETS[0].gains);
  const [eqPresetId, setEqPresetId] = useState<string>('flat');
  const [sleepTimerModalOpen, setSleepTimerModalOpen] = useState(false);
  const [sleepTimerMode, setSleepTimerMode] = useState<SleepTimerMode>('off');
  const [sleepTimerEndAt, setSleepTimerEndAt] = useState<number | null>(null);
  const [sleepTimerRemainingSec, setSleepTimerRemainingSec] = useState(0);

  // Modals & Drawers
  const [downloadProgressMap, setDownloadProgressMap] = useState<Record<string, number>>({});
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingInitialTab, setNowPlayingInitialTab] = useState<'cover' | 'lyrics' | 'eq'>(
    'cover'
  );
  const [eqModalOpen, setEqModalOpen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [externalImportOpen, setExternalImportOpen] = useState(false);
  const [externalImportInitialMode, setExternalImportInitialMode] = useState<
    'search' | 'link' | 'youtube'
  >('search');
  const [playlistFetchStatus, setPlaylistFetchStatus] = useState<PlaylistFetchStatus>({
    running: false,
    stopRequested: false,
    scope: null,
    targetPlaylistId: null,
    targetPlaylistName: null,
    targetCategory: null,
    currentTrackKeyword: null,
    completedCount: 0,
    totalCount: 0,
    successCount: 0,
    skippedCount: 0,
    failedCount: 0,
    startedAt: null,
    finishedAt: null,
    logs: [],
  });
  const [fetchingEntryId, setFetchingEntryId] = useState<string | null>(null);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false);
  const [platformAccountsModalOpen, setPlatformAccountsModalOpen] = useState(false);
  const [platformAccountsInitial, setPlatformAccountsInitial] =
    useState<PlatformAccountType>('bilibili');
  const [platformAccounts, setPlatformAccounts] = useState<PlatformAccountPublic[]>([]);
  const [googleUser, setGoogleUser] = useState<{
    displayName: string | null;
    email: string | null;
    photoURL: string | null;
  } | null>(null);
  const [googleYouTubeToken, setGoogleYouTubeToken] = useState<string | null>(() =>
    getCachedYouTubeAccessToken()
  );
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    tracks: Track[];
    title: string;
    description: string;
  } | null>(null);
  const [deletingTracks, setDeletingTracks] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [libraryView, setLibraryView] = useState<'list' | 'grid'>('grid');
  const [mobileLibFilter, setMobileLibFilter] = useState<MobileLibFilter>('all');
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [bannerIdx, setBannerIdx] = useState(0);
  const [radioSeed, setRadioSeed] = useState(0);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);

  const trackStartTimeRef = useRef<number>(0);
  const playHistoryRef = useRef<Track[]>([]);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement | null>(null);
  const wasPlaylistFetchRunningRef = useRef(false);

  const currentThemeMeta = useMemo(
    () => THEMES.find((t) => t.id === theme) ?? THEMES[0],
    [theme]
  );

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

  const albumCollections = useMemo(() => {
    const map = new Map<
      string,
      {album: string; artist: string; tracks: Track[]; cover?: string}
    >();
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

  const dynamicTrackCategories = useMemo(() => {
    const set = new Set<string>([...DEFAULT_TRACK_CATEGORIES, ...playlistCategories]);
    for (const pl of playlists) {
      if (pl.category && pl.category !== '未分类') set.add(pl.category);
    }
    return Array.from(set);
  }, [playlistCategories, playlists]);


  const discoverFilteredTracks = useMemo(() => {
    const q = librarySearchQuery.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      const pool = [...serverTracks, ...localTracks];
      return pool.filter((t) => {
        const hay = `${t.title || ''} ${t.artist || ''} ${t.album || ''} ${t.genre || ''}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    }
    const base = serverTracks;
    if (selectedGenre === '个人专辑') {
      if (selectedAlbum) {
        const found = albumCollections.find((a) => a.album === selectedAlbum);
        return found ? found.tracks : base;
      }
      return base;
    }
    if (selectedGenre === '流行榜单') {
      const explicit = base.filter((t) => t.category === '流行榜单');
      return explicit.length > 0 ? explicit : [...base].reverse();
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
    if (selectedGenre !== '全部') {
      return base.filter((t) => classifyTrack(t) === selectedGenre);
    }
    return base;
  }, [
    librarySearchQuery,
    serverTracks,
    localTracks,
    selectedGenre,
    selectedAlbum,
    albumCollections,
    likedSet,
    radioSeed,
  ]);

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

  const isGenreSpecific = useMemo(
    () =>
      selectedGenre !== '全部' &&
      selectedGenre !== '个人专辑' &&
      !SPECIAL_DISCOVER_FILTERS.includes(selectedGenre),
    [selectedGenre]
  );

  const shelfRecommendations = useMemo(
    () =>
      isGenreSpecific
        ? recommendations.filter((t) => classifyTrack(t) === selectedGenre)
        : recommendations,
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

  const groupedPlaylists = useMemo(() => {
    const order = [...dynamicTrackCategories, '系统与收藏', '未分类'];
    const map = new Map<string, Playlist[]>();
    for (const pl of playlists) {
      const cat = pl.category?.trim() || (pl.isSystem ? '系统与收藏' : '未分类');
      const list = map.get(cat) || [];
      list.push(pl);
      map.set(cat, list);
    }
    const entries = Array.from(map.entries());
    entries.sort((a, b) => {
      const ia = order.indexOf(a[0]);
      const ib = order.indexOf(b[0]);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a[0].localeCompare(b[0], 'zh-CN');
    });
    return entries;
  }, [playlists, dynamicTrackCategories]);

  const discoverCategoryPlaylists = useMemo(() => {
    if (
      selectedGenre === '全部' ||
      selectedGenre === '个人专辑' ||
      selectedGenre === '推荐电台' ||
      selectedGenre === '无损 FLAC'
    ) {
      return [];
    }
    if (selectedGenre === '红心收藏') {
      return playlists.filter((p) => p.id === 'favorites');
    }
    return playlists.filter((p) => (p.category || '').trim() === selectedGenre);
  }, [playlists, selectedGenre]);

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
          server: Track[];
        };
        setServerTracks(data.server || []);
      } else {
        setDiscoverError(true);
      }
    } catch {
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
        const data = (await plRes.json()) as {
          playlists: Playlist[];
          profile: ListeningProfile;
          categories?: string[];
        };
        setPlaylists(data.playlists || []);
        if (data.profile) setProfile(data.profile);
        if (Array.isArray(data.categories) && data.categories.length > 0) {
          setPlaylistCategories(data.categories);
        }
      }
      if (recRes.ok) {
        const recData = (await recRes.json()) as {
          recommendations: Track[];
          profile: ListeningProfile;
        };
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

  const pollPlaylistFetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/external-playlists/fetch/status');
      if (!res.ok) return;
      const data = (await res.json()) as PlaylistFetchStatus;
      setPlaylistFetchStatus(data);
      if (data.running) {
        wasPlaylistFetchRunningRef.current = true;
        void loadPlaylistsAndRecommendations();
      } else if (wasPlaylistFetchRunningRef.current) {
        wasPlaylistFetchRunningRef.current = false;
        await loadPlaylistsAndRecommendations();
        showToast(
          `歌单抓歌完成：新增 ${data.successCount} 首，已有跳过 ${data.skippedCount} 首${
            data.failedCount > 0 ? `，失败 ${data.failedCount} 首` : ''
          }`
        );
      }
    } catch {
      // ignore poll failure
    }
  }, [loadPlaylistsAndRecommendations, showToast]);

  const loadPlatformAccounts = useCallback(async () => {
    try {
      const res = await fetch('/api/platform-accounts');
      if (!res.ok) return;
      const data = (await res.json()) as {accounts?: PlatformAccountPublic[]};
      if (Array.isArray(data.accounts)) {
        setPlatformAccounts(data.accounts);
      }
    } catch {
      // ignore offline
    }
  }, []);

  const platformAccountsSummary = useMemo(() => {
    const bili = platformAccounts.find((a) => a.platform === 'bilibili' && a.isActive);
    const yt = platformAccounts.find((a) => a.platform === 'youtube' && a.isActive);
    const parts: string[] = [];
    if (bili) parts.push(`B站:${bili.label}`);
    if (yt) parts.push(`YT:${yt.label}`);
    if (googleUser) parts.push(`Google:${googleUser.displayName || googleUser.email || '已连'}`);
    return parts.join(' · ');
  }, [platformAccounts, googleUser]);

  const openPlatformAccounts = useCallback((initial: PlatformAccountType = 'bilibili') => {
    setPlatformAccountsInitial(initial);
    setPlatformAccountsModalOpen(true);
  }, []);

  const openExternalImportModal = useCallback((mode: 'search' | 'link' | 'youtube' = 'search') => {
    setExternalImportInitialMode(mode);
    setExternalImportOpen(true);
  }, []);

  useEffect(() => {
    return subscribeGoogleYouTubeAuth(({user, accessToken}) => {
      setGoogleUser(
        user
          ? {
              displayName: user.displayName,
              email: user.email,
              photoURL: user.photoURL,
            }
          : null
      );
      setGoogleYouTubeToken(accessToken);
    });
  }, []);

  const handleGoogleYouTubeSignIn = useCallback(
    async (
      forceSelectAccount = true
    ): Promise<{accessToken: string | null; cancelled?: boolean; error?: string}> => {
      const result = await signInWithGoogleForYouTube(forceSelectAccount);
      if (result.status === 'success') {
        setGoogleUser({
          displayName: result.user.displayName,
          email: result.user.email,
          photoURL: result.user.photoURL,
        });
        setGoogleYouTubeToken(result.accessToken);
        showToast(`已登录 Google 账号：${result.user.displayName || result.user.email || 'YouTube 已授权'}`);
        return {accessToken: result.accessToken};
      }
      if (result.status === 'cancelled') {
        showToast('已取消 Google 登录；若未主动关闭，请确认浏览器允许弹出登录窗口');
        return {accessToken: null, cancelled: true};
      }
      showToast(result.message);
      return {accessToken: null, error: result.message};
    },
    [showToast]
  );

  const handleGoogleYouTubeSignOut = useCallback(async () => {
    await signOutGoogleYouTube();
    setGoogleUser(null);
    setGoogleYouTubeToken(null);
    showToast('已退出 Google 账号授权');
  }, [showToast]);

  useEffect(() => {
    void refreshLocalAndOffline();
    void loadDiscover('全部');
    void loadPlaylistsAndRecommendations();
    void pollPlaylistFetchStatus();
    void loadPlatformAccounts();
  }, [
    refreshLocalAndOffline,
    loadDiscover,
    loadPlaylistsAndRecommendations,
    pollPlaylistFetchStatus,
    loadPlatformAccounts,
  ]);

  useEffect(() => {
    if (!playlistFetchStatus.running) return;
    const timer = window.setInterval(() => {
      void pollPlaylistFetchStatus();
    }, 1800);
    return () => window.clearInterval(timer);
  }, [playlistFetchStatus.running, pollPlaylistFetchStatus]);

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

  // Dynamic platform tags
  useEffect(() => {
    let cancelled = false;
    setLoadingDiscoverTags(true);
    fetch(`/api/external-playlists/tags?platform=${encodeURIComponent(discoverPlatform)}`)
      .then((res) => (res.ok ? res.json() : {tags: []}))
      .then((data) => {
        if (cancelled) return;
        const nextTags =
          Array.isArray(data?.tags) && data.tags.length > 0
            ? (data.tags as ExternalPlatformTag[])
            : [{id: '__hot__', name: '热门榜单'}];
        setDiscoverTags(nextTags);
      })
      .catch(() => {
        if (!cancelled) setDiscoverTags([{id: '__hot__', name: '热门榜单'}]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDiscoverTags(false);
      });
    return () => {
      cancelled = true;
    };
  }, [discoverPlatform]);

  // Dynamic platform playlists
  useEffect(() => {
    let cancelled = false;
    setLoadingDiscoverPlaylists(true);
    const params = new URLSearchParams({
      platform: discoverPlatform,
      tagId: discoverTag.id,
      tag: discoverTag.name,
    });
    fetch(`/api/external-playlists/toplists?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : {items: []}))
      .then((data) => {
        if (cancelled) return;
        setDiscoverPlaylists(
          Array.isArray(data?.items) ? (data.items as ExternalPlaylistSearchItem[]) : []
        );
      })
      .catch(() => {
        if (!cancelled) setDiscoverPlaylists([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingDiscoverPlaylists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [discoverPlatform, discoverTag.id, discoverTag.name]);

  useEffect(() => {
    const el = document.querySelector<HTMLElement>('[data-pill-active="true"]');
    if (!el) return;
    el.scrollIntoView({block: 'nearest', inline: 'center', behavior: 'smooth'});
  }, [discoverPlatform, discoverTag.id, selectedGenre, activeTab]);

  const fetchLyricsForTrack = useCallback(async (track: Track): Promise<SyncedLyricsResult | null> => {
    const customSaved = await getCustomLyricsOffline(track.id);
    if (customSaved) return customSaved;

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
    if (cached?.lyrics) return cached.lyrics;

    try {
      const params = new URLSearchParams({
        trackId: track.id,
        title: track.title,
        artist: track.artist,
        album: track.album || '',
        duration: String(track.duration || 0),
      });
      const res = await fetch(`/api/lyrics?${params.toString()}`);
      if (res.ok) return (await res.json()) as SyncedLyricsResult;
    } catch {
      // Offline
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
        // Ignore offline failure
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
            return filtered.length > 0
              ? filtered
              : buildShuffledTracks(contextQueue, track.id);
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

  // Sleep Timer countdown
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
      if (currentTrack) void reportListenEvent(currentTrack, true, false);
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

  const getDefaultPlaybackSource = useCallback(() => {
    if (serverTracks.length > 0) {
      return {pool: serverTracks, label: '云服务器曲库'};
    }
    if (localTracks.length > 0) {
      return {pool: localTracks, label: '本机曲库'};
    }
    if (offlineTracks.length > 0) {
      return {pool: offlineTracks, label: '离线缓存'};
    }
    const playlistTracks = playlists.flatMap((p) => p.tracksSnapshot || []);
    if (playlistTracks.length > 0) {
      return {pool: playlistTracks, label: '我的歌单'};
    }
    if (recommendations.length > 0) {
      return {pool: recommendations, label: '每日推荐'};
    }
    return null;
  }, [localTracks, offlineTracks, playlists, recommendations, serverTracks]);

  const handleQuickPlayDefault = useCallback(async () => {
    const target = getDefaultPlaybackSource();
    if (!target || !target.pool[0]) {
      showToast('当前曲库暂无可播放歌曲，请先导入歌单或通过心愿单抓歌');
      return;
    }
    await playTrack(target.pool[0], target.pool, target.label);
  }, [getDefaultPlaybackSource, playTrack, showToast]);

  const togglePlayPause = useCallback(async () => {
    if (!currentTrack) {
      await handleQuickPlayDefault();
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
  }, [currentTrack, handleQuickPlayDefault, isPlaying]);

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
        if (Array.isArray(data.tracks)) setServerTracks(data.tracks);
        showToast(category ? `已归类到「${category}」` : '已恢复自动分类');
      } catch {
        showToast('修改分类失败');
      }
    },
    [showToast]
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

  const handleSelectDiscoverPlatform = useCallback(
    (nextPlatform: ExternalPlaylistSearchPlatform) => {
      setDiscoverPlatform(nextPlatform);
      const hotLabel =
        nextPlatform === 'netease'
          ? '官方榜单'
          : nextPlatform === 'kugou'
            ? '猜你喜欢'
            : nextPlatform === 'all'
              ? '热门榜单'
              : '热门推荐';
      setDiscoverTag({id: '__hot__', name: hotLabel});
      setExpandedDiscoverItem(null);
      setExpandedDiscoverDetail(null);
    },
    []
  );

  const findMatchedLibraryTrack = useCallback(
    (title: string, artist: string): Track | undefined => {
      const nt = normMatchText(title);
      const na = normMatchText(artist);
      if (!nt) return undefined;
      const pool = [...serverTracks, ...localTracks];
      return pool.find((t) => {
        const tt = normMatchText(t.title);
        const ta = normMatchText(t.artist);
        if (!tt) return false;
        const titleOk = tt === nt || (nt.length >= 2 && (tt.includes(nt) || nt.includes(tt)));
        if (!titleOk) return false;
        if (!na || !ta) return true;
        return ta.includes(na) || na.includes(ta) || tt.includes(na);
      });
    },
    [localTracks, serverTracks]
  );

  const handleOpenDiscoverPlaylist = useCallback(
    async (item: ExternalPlaylistSearchItem) => {
      if (
        expandedDiscoverItem?.id === item.id &&
        expandedDiscoverItem?.platform === item.platform
      ) {
        setExpandedDiscoverItem(null);
        setExpandedDiscoverDetail(null);
        return;
      }
      setExpandedDiscoverItem(item);
      setExpandedDiscoverDetail(null);
      setLoadingDiscoverDetail(true);
      try {
        const res = await fetch('/api/external-playlists/parse', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({input: item.url, platform: item.platform}),
        });
        const data = await res.json();
        if (!res.ok || !data.detail) {
          showToast(data.error || '读取歌单详情失败');
          setExpandedDiscoverItem(null);
          return;
        }
        setExpandedDiscoverDetail(data.detail as ExternalPlaylistDetail);
      } catch {
        showToast('读取歌单详情失败，请稍后重试');
        setExpandedDiscoverItem(null);
      } finally {
        setLoadingDiscoverDetail(false);
      }
    },
    [expandedDiscoverItem?.id, expandedDiscoverItem?.platform, showToast]
  );

  const handleSearchNetCandidates = useCallback(
    async (rawQ: string) => {
      const q = rawQ.trim();
      if (!q || netSearching) return;
      setNetSearching(true);
      setNetSearchedQuery(q);
      setNetSearchError(null);
      setNetSearchMessage(null);
      setNetCandidates([]);
      try {
        const res = await fetch(`/api/wishlist/search?q=${encodeURIComponent(q)}`);
        const data = await res.json();
        if (!res.ok) {
          setNetSearchError(data.error || '联网搜源失败');
          return;
        }
        setNetCandidates(
          Array.isArray(data.candidates) ? (data.candidates as WishlistCandidate[]) : []
        );
        if (typeof data.message === 'string' && data.message) {
          setNetSearchMessage(data.message);
        }
      } catch (err) {
        setNetSearchError(err instanceof Error ? err.message : '联网搜源请求失败');
      } finally {
        setNetSearching(false);
      }
    },
    [netSearching]
  );

  const handleFetchAndPlayKeyword = useCallback(
    async (rawKeyword: string, candidate?: WishlistCandidate) => {
      const kw = rawKeyword.trim();
      if (!kw || fetchingPlayKeyword) return;
      setFetchingPlayKeyword(kw);
      showToast(`正在从网络高速抓取「${kw}」并准备播放...`);
      try {
        const res = await fetch('/api/wishlist/fetch-one', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            keyword: kw,
            candidate: candidate
              ? {
                  source: candidate.source,
                  url: candidate.url,
                  title: candidate.title,
                  artist: candidate.artist,
                }
              : undefined,
          }),
        });
        const data = (await res.json()) as {
          ok?: boolean;
          message?: string;
          error?: string;
          tracks?: Track[];
          matchedTrack?: Track;
        };
        if (!res.ok || !data.ok) {
          showToast(data.message || data.error || '抓取失败，可尝试补充歌手名');
          return;
        }
        const nextTracks = Array.isArray(data.tracks) ? data.tracks : serverTracks;
        if (Array.isArray(data.tracks)) setServerTracks(data.tracks);
        void loadPlaylistsAndRecommendations();

        let target = data.matchedTrack;
        if (!target && nextTracks.length > 0) {
          const tokens = kw.toLowerCase().split(/\s+/).filter(Boolean);
          target = nextTracks.find((t) => {
            const hay = `${t.title || ''} ${t.artist || ''}`.toLowerCase();
            return tokens.every((tok) => hay.includes(tok));
          });
        }
        if (target) {
          showToast(`已入库并开始播放「${target.title}」`);
          await playTrack(target, nextTracks, '云端抓取播放');
        } else {
          showToast(data.message || '抓取完成，已存入云端曲库');
        }
      } catch {
        showToast('抓取请求失败，请检查网络连接');
      } finally {
        setFetchingPlayKeyword(null);
      }
    },
    [
      fetchingPlayKeyword,
      loadPlaylistsAndRecommendations,
      playTrack,
      serverTracks,
      showToast,
    ]
  );

  const handleAddKeywordToWishlist = useCallback(
    async (rawKeyword: string) => {
      const kw = rawKeyword.trim();
      if (!kw) return;
      try {
        const res = await fetch('/api/wishlist', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({keyword: kw}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '加入心愿单失败');
          return;
        }
        showToast(data.added ? `已加入心愿单：${kw}` : `已在心愿单中：${kw}`);
      } catch {
        showToast('加入心愿单失败');
      }
    },
    [showToast]
  );

  const handleStartPlaylistFetch = useCallback(
    async (playlistId: string, includeFailed = false) => {
      try {
        const res = await fetch(`/api/playlists/${playlistId}/fetch-missing`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({includeFailed}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '启动歌单抓歌失败');
          return;
        }
        if (data.status) {
          setPlaylistFetchStatus(data.status);
          if (data.status.running) wasPlaylistFetchRunningRef.current = true;
        }
        showToast(
          data.started ? '已启动后台抓歌，将自动入库并分类' : data.status?.logs?.[0] || '暂无待抓曲目'
        );
      } catch {
        showToast('启动歌单抓歌失败');
      }
    },
    [showToast]
  );

  const handleQuickImportDiscoverPlaylist = useCallback(
    async (detail: ExternalPlaylistDetail, startFetch: boolean) => {
      if (importingDiscoverPlaylist) return;
      setImportingDiscoverPlaylist(true);
      try {
        const res = await fetch('/api/external-playlists/import', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({
            name: detail.name,
            description: detail.description,
            category: detail.suggestedCategory || discoverTag.name || '流行榜单',
            coverUrl: detail.coverUrl,
            sourcePlatform: detail.platform,
            sourcePlaylistId: detail.sourcePlaylistId,
            sourceUrl: detail.sourceUrl,
            tracks: detail.tracks,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '导入歌单失败');
          return;
        }
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
        if (Array.isArray(data.categories)) setPlaylistCategories(data.categories);
        showToast(
          `已导入「${detail.name}」（归类：${detail.suggestedCategory || '默认'}，已匹配云端 ${
            data.matchedCount || 0
          } 首）`
        );
        if (startFetch && data.playlist?.id) {
          await handleStartPlaylistFetch(data.playlist.id, false);
        }
      } catch {
        showToast('导入歌单失败');
      } finally {
        setImportingDiscoverPlaylist(false);
      }
    },
    [discoverTag.name, handleStartPlaylistFetch, importingDiscoverPlaylist, showToast]
  );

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

  const handleRescanServer = useCallback(async () => {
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
  }, [showToast]);

  const handleCreatePlaylist = async (name: string, description: string, category?: string) => {
    const res = await fetch('/api/playlists', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name, description, category}),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        playlist: Playlist;
        playlists: Playlist[];
        categories?: string[];
      };
      setPlaylists(data.playlists);
      if (Array.isArray(data.categories)) setPlaylistCategories(data.categories);
      setSelectedPlaylistId(data.playlist.id);
      setPlaylistViewMode('detail');
      setActiveTab('playlists');
      showToast(`歌单「${name}」已创建`);
    }
  };

  const handleAddCategory = useCallback(async (name: string): Promise<string[]> => {
    const res = await fetch('/api/playlist-categories', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({name}),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || '添加分类失败');
    const next = Array.isArray(data.categories) ? (data.categories as string[]) : [];
    setPlaylistCategories(next);
    return next;
  }, []);

  const handleUpdatePlaylistCategory = useCallback(
    async (playlistId: string, category: string) => {
      try {
        const res = await fetch(`/api/playlists/${playlistId}`, {
          method: 'PATCH',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({category, applyToTracks: true}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '更新歌单分类失败');
          return;
        }
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
        if (Array.isArray(data.categories)) setPlaylistCategories(data.categories);
        if (Array.isArray(data.tracks)) setServerTracks(data.tracks);
        showToast(category ? `已归类到「${category}」` : '已清除歌单分类');
      } catch {
        showToast('更新歌单分类失败');
      }
    },
    [showToast]
  );

  const handleStartCategoryFetch = useCallback(
    async (category: string, includeFailed = false) => {
      try {
        const res = await fetch('/api/external-playlists/fetch-category', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({category, includeFailed}),
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '启动分类抓歌失败');
          return;
        }
        if (data.status) {
          setPlaylistFetchStatus(data.status);
          if (data.status.running) wasPlaylistFetchRunningRef.current = true;
        }
        showToast(
          data.started
            ? `已开始抓取「${category}」分类下全部缺失歌曲`
            : data.status?.logs?.[0] || '该分类暂无待抓曲目'
        );
      } catch {
        showToast('启动分类抓歌失败');
      }
    },
    [showToast]
  );

  const handleStopPlaylistFetch = useCallback(async () => {
    try {
      const res = await fetch('/api/external-playlists/fetch/stop', {method: 'POST'});
      if (res.ok) {
        const data = (await res.json()) as PlaylistFetchStatus;
        setPlaylistFetchStatus(data);
        showToast('正在停止抓歌任务...');
      }
    } catch {
      showToast('停止任务失败');
    }
  }, [showToast]);

  const handleFetchSingleEntry = useCallback(
    async (playlistId: string, entryId: string) => {
      if (fetchingEntryId || playlistFetchStatus.running) return;
      setFetchingEntryId(entryId);
      try {
        const res = await fetch(`/api/playlists/${playlistId}/fetch-entry`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({entryId}),
        });
        const data = await res.json();
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
        if (Array.isArray(data.tracks)) setServerTracks(data.tracks);
        if (!res.ok || !data.ok) {
          showToast(data.message || data.error || '单曲抓取失败');
          return;
        }
        showToast(data.message || '单曲抓取完成并已入库');
      } catch {
        showToast('单曲抓取请求失败');
      } finally {
        setFetchingEntryId(null);
      }
    },
    [fetchingEntryId, playlistFetchStatus.running, showToast]
  );

  const handleSyncPlaylistToWishlist = useCallback(
    async (playlistId: string) => {
      try {
        const res = await fetch(`/api/playlists/${playlistId}/sync-wishlist`, {method: 'POST'});
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || '写入心愿单失败');
          return;
        }
        showToast(`已将 ${data.addedCount} 首缺失曲目写入心愿单（共 ${data.totalMissing} 首待抓）`);
      } catch {
        showToast('写入心愿单失败');
      }
    },
    [showToast]
  );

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

  const handleAddEntryToPlaylist = useCallback(
    async (playlistId: string, keyword: string) => {
      const res = await fetch(`/api/playlists/${playlistId}/entries`, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({keyword}),
      });
      const data = (await res.json()) as {
        playlists?: Playlist[];
        matchedTrack?: Track;
        alreadyInPlaylist?: boolean;
        error?: string;
      };
      if (!res.ok) {
        showToast(data.error || '添加歌曲失败');
        return;
      }
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      if (data.alreadyInPlaylist) {
        showToast('该歌曲已在歌单中');
      } else if (data.matchedTrack) {
        showToast(`曲库已命中「${data.matchedTrack.title}」，已直接加入歌单`);
      } else {
        showToast(`已将「${keyword}」加入歌单待抓队列`);
      }
    },
    [showToast]
  );

  const handleDeletePlaylistEntry = useCallback(
    async (playlistId: string, entryId: string) => {
      const res = await fetch(
        `/api/playlists/${playlistId}/entries/${encodeURIComponent(entryId)}`,
        {method: 'DELETE'}
      );
      const data = (await res.json()) as {playlists?: Playlist[]; error?: string};
      if (!res.ok) {
        showToast(data.error || '移除待抓条目失败');
        return;
      }
      if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
      showToast('已移除待抓曲目');
    },
    [showToast]
  );

  const handleRequestDeleteLibraryTrack = useCallback((track: Track) => {
    const isServer = track.source === 'server';
    setDeleteConfirmTarget({
      tracks: [track],
      title: isServer ? `永久删除服务器曲目「${track.title}」？` : `移除本机曲目「${track.title}」？`,
      description: isServer
        ? '此操作将永久删除云服务器磁盘上的该音频文件及配套歌词/封面，并同步从各歌单与喜欢列表中移除。'
        : '此操作将从本机浏览器已扫描曲目记录中移除该歌曲。',
    });
  }, []);

  const handleRequestBatchDeleteLibraryTracks = useCallback((tracks: Track[]) => {
    if (tracks.length === 0) return;
    const serverCount = tracks.filter((t) => t.source === 'server').length;
    setDeleteConfirmTarget({
      tracks,
      title: `确认删除所选 ${tracks.length} 首曲目？`,
      description:
        serverCount > 0
          ? `其中包含 ${serverCount} 首服务器曲库音频文件，删除后将从服务器磁盘永久移除并清理相关歌单引用，无法恢复。`
          : `将从本机扫描记录中移除所选 ${tracks.length} 首曲目。`,
    });
  }, []);

  const handleConfirmDeleteLibraryTracks = useCallback(async () => {
    if (!deleteConfirmTarget || deletingTracks) return;
    setDeletingTracks(true);
    try {
      const targetTracks = deleteConfirmTarget.tracks;
      const localItems = targetTracks.filter((t) => t.source === 'local');
      const serverItems = targetTracks.filter((t) => t.source === 'server');

      if (localItems.length > 0) {
        await Promise.all(localItems.map((t) => removeLocalScannedRecord(t.id)));
        await refreshLocalAndOffline();
      }

      if (serverItems.length > 0) {
        const res =
          serverItems.length === 1
            ? await fetch(`/api/server-library/${encodeURIComponent(serverItems[0].id)}`, {
                method: 'DELETE',
              })
            : await fetch('/api/server-library/delete-batch', {
                method: 'POST',
                headers: {'Content-Type': 'application/json'},
                body: JSON.stringify({ids: serverItems.map((t) => t.id)}),
              });
        const data = (await res.json()) as {
          tracks?: Track[];
          playlists?: Playlist[];
          profile?: ListeningProfile;
          deletedCount?: number;
          error?: string;
        };
        if (!res.ok) {
          showToast(data.error || '删除服务器曲目失败');
          return;
        }
        if (Array.isArray(data.tracks)) setServerTracks(data.tracks);
        if (Array.isArray(data.playlists)) setPlaylists(data.playlists);
        if (data.profile) setProfile(data.profile);
      }

      const deletedIdSet = new Set(targetTracks.map((t) => t.id));
      if (currentTrack && deletedIdSet.has(currentTrack.id)) {
        audioEngine.pause();
        setCurrentTrack(null);
        setIsPlaying(false);
      }

      showToast(
        targetTracks.length === 1
          ? `已删除「${targetTracks[0].title}」`
          : `已删除 ${targetTracks.length} 首曲目`
      );
      setDeleteConfirmTarget(null);
    } catch {
      showToast('删除曲目时发生网络错误');
    } finally {
      setDeletingTracks(false);
    }
  }, [currentTrack, deleteConfirmTarget, deletingTracks, refreshLocalAndOffline, showToast]);

  const handleDeletePlaylist = async (playlistId: string) => {
    const res = await fetch(`/api/playlists/${playlistId}`, {method: 'DELETE'});
    if (res.ok) {
      const data = (await res.json()) as {playlists: Playlist[]; categories?: string[]};
      setPlaylists(data.playlists);
      if (Array.isArray(data.categories)) setPlaylistCategories(data.categories);
      setSelectedPlaylistId('favorites');
      setPlaylistViewMode('categories');
      showToast('歌单已删除');
    }
  };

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

  const sleepTimerValue =
    sleepTimerMode === 'off'
      ? '关闭'
      : sleepTimerMode === 'end-of-track'
        ? '本首播完'
        : formatSleepCountdown(sleepTimerRemainingSec);

  const likedCount = favoritesPlaylist?.trackIds.length ?? profile.likedTrackIds.length;
  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const upNextTracks = useMemo(
    () => [...manualQueue, ...upcomingContextTracks].slice(0, 4),
    [manualQueue, upcomingContextTracks]
  );
  const totalUpcomingCount = manualQueue.length + upcomingContextTracks.length;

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
    setPlaylistViewMode('detail');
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
      // Saved locally
    }
    showToast('已更新并保存该曲目的歌词匹配');
  };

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

  const bannerSlides = useMemo<BannerSlide[]>(() => {
    const slides: BannerSlide[] = [];
    const defaultSource = getDefaultPlaybackSource();

    slides.push({
      id: 'welcome',
      kind: 'photo',
      eyebrow: 'VINYPULSE · 律动黑胶',
      title: '音乐，让生活更美好',
      subtitle: '发现好歌 · 跨平台导入歌单 · 随时离线畅听',
      cover: heroVinyl,
      cta: '立即播放',
      onPlay: () => {
        if (defaultSource?.pool[0]) {
          void playTrack(defaultSource.pool[0], defaultSource.pool, defaultSource.label);
        } else {
          showToast('当前曲库暂无可播放歌曲，请先导入歌单或通过心愿单抓歌');
        }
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
        cover: topRec.artwork || coverMidnight,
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
        eyebrow: featuredPlaylist.category || '精选歌单',
        title: featuredPlaylist.name,
        subtitle: `${list.length} 首曲目 · ${featuredPlaylist.description || '点击即刻播放'}`,
        cover: featuredPlaylist.coverUrl || list[0]?.artwork || coverAnalog,
        cta: '播放歌单',
        onPlay: () => {
          if (list[0]) void playTrack(list[0], list, featuredPlaylist.name);
        },
      });
    }

    return slides;
  }, [
    getDefaultPlaybackSource,
    playlists,
    playTrack,
    recommendations,
    shelfRecommendations,
    showToast,
  ]);

  const activeBannerIdx = bannerSlides.length > 0 ? bannerIdx % bannerSlides.length : 0;

  useEffect(() => {
    if (bannerSlides.length <= 1) return;
    const timer = window.setInterval(() => {
      setBannerIdx((i) => (i + 1) % bannerSlides.length);
    }, 6500);
    return () => window.clearInterval(timer);
  }, [bannerSlides.length]);

  const browseCards: BrowseCardItem[] = [
    {
      title: '8090经典歌曲',
      gradient: 'linear-gradient(135deg,#8B5CF6,#312E81)',
      cover: coverMidnight,
      action: () => {
        setSelectedGenre('8090经典歌曲');
        setSelectedAlbum(null);
        setActiveTab('discover');
      },
    },
    {
      title: '网络流行',
      gradient: 'linear-gradient(135deg,#EC4899,#831843)',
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
      title: '导入他站歌单',
      gradient: 'linear-gradient(135deg,#06B6D4,#164E63)',
      cover: coverMidnight,
      action: () => setExternalImportOpen(true),
    },
    {
      title: '心愿单抓歌',
      gradient: 'linear-gradient(135deg,#22C55E,#14532D)',
      cover: heroVinyl,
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
    selectable?: boolean;
    selectedIds?: Set<string>;
    onToggleSelect?: (track: Track) => void;
    compact?: boolean;
  }

  const renderTrackList = (tracks: Track[], opts: TrackListOpts) => (
    <>
      {opts.withHeader && renderTrackTableHeader()}
      <div className="space-y-0.5">
        {tracks.map((track, idx) => {
          const allowRemove =
            Boolean(opts.onRemove) && (!opts.canRemove || opts.canRemove(track));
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
              selectable={opts.selectable}
              selected={opts.selectedIds ? opts.selectedIds.has(track.id) : false}
              onToggleSelect={opts.onToggleSelect}
              compact={opts.compact}
              resolvedCategory={opts.withCategory ? classifyTrack(track) : undefined}
              categoryOptions={opts.withCategory ? dynamicTrackCategories : undefined}
              onChangeCategory={
                opts.withCategory
                  ? (t, cat) => void handleChangeTrackCategory(t, cat)
                  : undefined
              }
            />
          );
        })}
      </div>
    </>
  );

  const navItems: Array<{
    id: NavTab;
    label: string;
    Icon: React.ComponentType<{className?: string}>;
  }> = [
    {id: 'discover', label: '发现', Icon: Home},
    {id: 'search', label: '搜索', Icon: Search},
    {id: 'library', label: '音乐库', Icon: Library},
    {id: 'playlists', label: '分类歌单', Icon: ListMusic},
    {id: 'offline', label: '下载与离线', Icon: HardDriveDownload},
    {id: 'mine', label: '我的', Icon: User},
  ];

  const isNavActive = (id: NavTab) => activeTab === id;

  const goToTab = (id: NavTab) => {
    setActiveTab(id);
    if (id === 'playlists') {
      setPlaylistViewMode('categories');
    }
    window.scrollTo({top: 0, behavior: id === 'discover' ? 'smooth' : 'auto'});
  };

  return (
    <div className="vp-app min-h-[100dvh]">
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
              <span className="block text-[10px] vp-t2 leading-tight mt-0.5">
                律动黑胶 · 让音乐更自由
              </span>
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
              onClick={() => setExternalImportOpen(true)}
              className="vp-btn vp-btn-soft vp-btn-sm"
            >
              <Globe className="w-4 h-4 vp-pt" />
              <span className="hidden lg:inline">导入歌单</span>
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
                {activeTab === 'playlists' ? '分类歌单' : '下载与离线'}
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
                <span className="block text-[17px] font-bold leading-tight vp-t1 truncate">
                  VinyPulse
                </span>
                <span className="block text-[10px] vp-t2 truncate mt-0.5">
                  律动黑胶 · 让音乐更自由
                </span>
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
        <aside className="hidden md:flex md:flex-col w-[228px] shrink-0 sticky top-[72px] h-[calc(100vh-180px)] pt-5 gap-3 overflow-y-auto no-scrollbar">
          <nav className="vp-card p-2 space-y-0.5 shrink-0">
            {navItems.map(({id, label, Icon}) => {
              const active = isNavActive(id);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => goToTab(id)}
                  className={`w-full flex items-center gap-3 px-3 min-h-[42px] rounded-[14px] text-sm transition-colors cursor-pointer ${
                    active
                      ? 'vp-bg-soft vp-pt font-semibold'
                      : 'vp-t2 font-medium hover:bg-[var(--vp-surface-2)]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </nav>

          <div className="vp-card p-2 space-y-0.5 shrink-0">
            <p className="px-3 pt-2 pb-1.5 text-[11px] font-semibold vp-t3 tracking-wide">
              快捷工具
            </p>
            <button
              type="button"
              onClick={() => openPlaylist('favorites')}
              className="w-full flex items-center gap-3 px-3 min-h-[40px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <Heart className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">我喜欢的音乐</span>
              <span className="text-[11px] vp-t3 font-mono-num">{likedCount}</span>
            </button>
            <button
              type="button"
              onClick={() => setExternalImportOpen(true)}
              className="w-full flex items-center gap-3 px-3 min-h-[40px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <Globe className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">导入他站歌单</span>
            </button>
            <button
              type="button"
              onClick={() => setWishlistModalOpen(true)}
              className="w-full flex items-center gap-3 px-3 min-h-[40px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <ListMusic className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">心愿单抓歌</span>
            </button>
            <button
              type="button"
              onClick={() => openPlatformAccounts('bilibili')}
              className="w-full flex items-center gap-3 px-3 min-h-[40px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <KeyRound className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">YouTube / B站账号</span>
            </button>
            <button
              type="button"
              onClick={() => setThemePickerOpen(true)}
              className="w-full flex items-center gap-3 px-3 min-h-[40px] rounded-[14px] text-sm font-medium vp-t2 hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
            >
              <Palette className="w-[18px] h-[18px] vp-pt shrink-0" />
              <span className="flex-1 text-left truncate">主题选择</span>
              <span className="text-[11px] vp-t3 truncate max-w-[62px]">
                {currentThemeMeta.name}
              </span>
            </button>
          </div>

          <div className="vp-card p-2 flex-1 min-h-[140px] flex flex-col">
            <div className="flex items-center justify-between px-2 pt-1.5 pb-1">
              <p className="text-[11px] font-semibold vp-t3 tracking-wide">分类歌单</p>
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
            <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pr-0.5">
              {groupedPlaylists.map(([cat, list]) => (
                <div key={cat} className="space-y-0.5">
                  <p className="px-2 pt-1 text-[10px] font-semibold vp-t3 truncate">{cat}</p>
                  {list.map((pl) => {
                    const selected =
                      activeTab === 'playlists' &&
                      playlistViewMode === 'detail' &&
                      activePlaylist?.id === pl.id;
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
                        <span className="w-9 h-9 rounded-[11px] overflow-hidden shrink-0 block">
                          {isFav ? (
                            <span
                              className="w-full h-full flex items-center justify-center text-white"
                              style={{background: 'var(--vp-btn-grad)'}}
                            >
                              <Heart className="w-4 h-4 fill-current" />
                            </span>
                          ) : (
                            <CoverArt
                              src={pl.coverUrl || pl.tracksSnapshot?.[0]?.artwork}
                              alt={pl.name}
                              className="w-full h-full"
                              size="sm"
                            />
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span
                            className={`block text-xs font-medium truncate ${
                              selected ? 'vp-pt' : 'vp-t1'
                            }`}
                          >
                            {pl.name}
                          </span>
                          <span className="block text-[10px] vp-t2 truncate mt-0.5">
                            {pl.trackIds.length} 首歌曲
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </aside>

        {/* 主内容区 */}
        <main className="flex-1 min-w-0">
          <div className="px-4 md:px-0 pt-1 md:pt-5 pb-[220px] md:pb-[132px]">
            {activeTab === 'discover' && (
              <DiscoverView
                bannerSlides={bannerSlides}
                activeBannerIdx={activeBannerIdx}
                onSelectBanner={setBannerIdx}
                selectedGenre={selectedGenre}
                onClearGenre={() => {
                  setSelectedGenre('全部');
                  setSelectedAlbum(null);
                }}
                discoverPlatform={discoverPlatform}
                onSelectDiscoverPlatform={handleSelectDiscoverPlatform}
                discoverTags={discoverTags}
                discoverTag={discoverTag}
                onSelectDiscoverTag={setDiscoverTag}
                loadingDiscoverTags={loadingDiscoverTags}
                discoverPlaylists={discoverPlaylists}
                loadingDiscoverPlaylists={loadingDiscoverPlaylists}
                expandedDiscoverItem={expandedDiscoverItem}
                expandedDiscoverDetail={expandedDiscoverDetail}
                loadingDiscoverDetail={loadingDiscoverDetail}
                importingDiscoverPlaylist={importingDiscoverPlaylist}
                onOpenDiscoverPlaylist={(item) => void handleOpenDiscoverPlaylist(item)}
                onCloseExpandedDiscover={() => {
                  setExpandedDiscoverItem(null);
                  setExpandedDiscoverDetail(null);
                }}
                onQuickImportDiscoverPlaylist={(detail, startFetch) =>
                  void handleQuickImportDiscoverPlaylist(detail, startFetch)
                }
                findMatchedLibraryTrack={findMatchedLibraryTrack}
                discoverCategoryPlaylists={discoverCategoryPlaylists}
                onOpenPlaylist={openPlaylist}
                recommendations={recommendations}
                albumCollections={albumCollections}
                selectedAlbum={selectedAlbum}
                onSelectAlbum={setSelectedAlbum}
                shelfArtistCollections={shelfArtistCollections}
                serverTracks={serverTracks}
                discoverFilteredTracks={discoverFilteredTracks}
                discoverLoading={discoverLoading}
                discoverError={discoverError}
                onReloadDiscover={() => void loadDiscover(selectedGenre)}
                librarySearchQuery={librarySearchQuery}
                onLibrarySearchChange={setLibrarySearchQuery}
                netSearching={netSearching}
                netSearchedQuery={netSearchedQuery}
                netCandidates={netCandidates}
                netSearchMessage={netSearchMessage}
                netSearchError={netSearchError}
                fetchingPlayKeyword={fetchingPlayKeyword}
                onSearchNetCandidates={(q) => void handleSearchNetCandidates(q)}
                onFetchAndPlayKeyword={(kw, cand) => void handleFetchAndPlayKeyword(kw, cand)}
                onAddKeywordToWishlist={(kw) => void handleAddKeywordToWishlist(kw)}
                onClearNetSearch={() => {
                  setNetSearchedQuery('');
                  setNetCandidates([]);
                  setNetSearchMessage(null);
                  setNetSearchError(null);
                }}
                onOpenMobileSearch={() => {
                  setActiveTab('search');
                  window.setTimeout(() => mobileSearchInputRef.current?.focus(), 120);
                }}
                onOpenWishlist={() => setWishlistModalOpen(true)}
                onOpenExternalImport={() => setExternalImportOpen(true)}
                onGoToRecent={goToRecent}
                onOpenOffline={() => setActiveTab('offline')}
                onOpenEq={() => openStage('eq')}
                onReshuffleRadio={() => {
                  setRadioSeed((s) => s + 1);
                  if (discoverFilteredTracks[0]) {
                    void playTrack(discoverFilteredTracks[0], discoverFilteredTracks, '推荐电台');
                  }
                }}
                onArtistSearch={(artist) => {
                  setSearchQuery(artist);
                  void runSearch(artist, 'artist');
                }}
                currentTrack={currentTrack}
                isPlaying={isPlaying}
                onPlayTrack={(t, list, label) => void playTrack(t, list, label)}
                onQuickPlay={() => void handleQuickPlayDefault()}
                onRemoveServerTrack={handleRequestDeleteLibraryTrack}
                onBatchRemoveServerTracks={handleRequestBatchDeleteLibraryTracks}
                renderTrackTableHeader={renderTrackTableHeader}
                renderTrackList={renderTrackList}
              />
            )}

            {activeTab === 'search' && (
              <SearchView
                searchQuery={searchQuery}
                searchMode={searchMode}
                searching={searching}
                searchResults={searchResults}
                musicDir={musicDir}
                mobileSearchInputRef={mobileSearchInputRef}
                browseCards={browseCards}
                onQueryChange={handleQueryChange}
                onClearSearch={clearSearch}
                onSearchModeChange={setSearchMode}
                onSearchSubmit={handleSearchSubmit}
                onRunSearch={(q, m) => void runSearch(q, m)}
                onPlayTrack={(t, list, label) => void playTrack(t, list, label)}
                onOpenScanModal={() => setScanModalOpen(true)}
                netSearching={netSearching}
                netSearchedQuery={netSearchedQuery}
                netCandidates={netCandidates}
                netSearchMessage={netSearchMessage}
                netSearchError={netSearchError}
                fetchingPlayKeyword={fetchingPlayKeyword}
                onSearchNetCandidates={(q) => void handleSearchNetCandidates(q)}
                onFetchAndPlayKeyword={(kw, cand) => void handleFetchAndPlayKeyword(kw, cand)}
                onAddKeywordToWishlist={(kw) => void handleAddKeywordToWishlist(kw)}
                onClearNetSearch={() => {
                  setNetSearchedQuery('');
                  setNetCandidates([]);
                  setNetSearchMessage(null);
                  setNetSearchError(null);
                }}
                onRemoveTrack={handleRequestDeleteLibraryTrack}
                renderTrackTableHeader={renderTrackTableHeader}
                renderTrackList={renderTrackList}
              />
            )}

            {activeTab === 'library' && (
              <LibraryView
                serverTracks={serverTracks}
                localTracks={localTracks}
                offlineTracks={offlineTracks}
                offlineRecords={offlineRecords}
                playlists={playlists}
                groupedPlaylists={groupedPlaylists}
                albumCollections={albumCollections}
                artistCollections={artistCollections}
                displayedLibraryTracks={displayedLibraryTracks}
                mobileLibFilter={mobileLibFilter}
                libraryFilter={libraryFilter}
                libraryView={libraryView}
                scanning={scanning}
                musicDir={musicDir}
                onChangeMobileLibFilter={setMobileLibFilter}
                onChangeLibraryFilter={setLibraryFilter}
                onChangeLibraryView={setLibraryView}
                onRescanServer={() => void handleRescanServer()}
                onOpenScanModal={() => setScanModalOpen(true)}
                onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
                onOpenExternalImport={() => openExternalImportModal('search')}
                onOpenWishlist={() => setWishlistModalOpen(true)}
                onOpenPlaylist={openPlaylist}
                onOpenAlbum={(albumName) => {
                  setSelectedGenre('个人专辑');
                  setSelectedAlbum(albumName);
                  setActiveTab('discover');
                  window.scrollTo({top: 0, behavior: 'auto'});
                }}
                onSearchArtist={(artist) => {
                  setSearchQuery(artist);
                  void runSearch(artist, 'artist');
                }}
                onOpenOfflineTab={() => setActiveTab('offline')}
                onRemoveLibraryTrack={handleRequestDeleteLibraryTrack}
                onBatchRemoveLibraryTracks={handleRequestBatchDeleteLibraryTracks}
                renderTrackTableHeader={renderTrackTableHeader}
                renderTrackList={renderTrackList}
              />
            )}

            {activeTab === 'playlists' && (
              <PlaylistsView
                playlists={playlists}
                groupedPlaylists={groupedPlaylists}
                dynamicTrackCategories={dynamicTrackCategories}
                selectedPlaylistCategory={selectedPlaylistCategory}
                playlistViewMode={playlistViewMode}
                activePlaylist={activePlaylist}
                serverTracks={serverTracks}
                playlistFetchStatus={playlistFetchStatus}
                fetchingEntryId={fetchingEntryId}
                onSelectCategory={setSelectedPlaylistCategory}
                onSetViewMode={setPlaylistViewMode}
                onOpenPlaylist={openPlaylist}
                onOpenCreatePlaylist={() => setCreatePlaylistOpen(true)}
                onOpenExternalImport={() => openExternalImportModal('search')}
                onOpenYouTubePrivateSync={() => openExternalImportModal('youtube')}
                onUpdatePlaylistCategory={(id, cat) => void handleUpdatePlaylistCategory(id, cat)}
                onStartPlaylistFetch={(id, inc) => void handleStartPlaylistFetch(id, inc)}
                onStartCategoryFetch={(cat, inc) => void handleStartCategoryFetch(cat, inc)}
                onStopPlaylistFetch={() => void handleStopPlaylistFetch()}
                onFetchSingleEntry={(plId, entryId) => void handleFetchSingleEntry(plId, entryId)}
                onAddEntryToPlaylist={handleAddEntryToPlaylist}
                onAddTrackToPlaylist={handleAddTrackToPlaylist}
                onDeletePlaylistEntry={handleDeletePlaylistEntry}
                onSyncPlaylistToWishlist={(id) => void handleSyncPlaylistToWishlist(id)}
                onDeletePlaylist={(id) => void handleDeletePlaylist(id)}
                onRemoveTrackFromPlaylist={handleRemoveTrackFromPlaylist}
                onPlayTrack={(t, list, label) => void playTrack(t, list, label)}
                renderTrackTableHeader={renderTrackTableHeader}
                renderTrackList={renderTrackList}
              />
            )}

            {activeTab === 'offline' && (
              <OfflineView
                offlineRecords={offlineRecords}
                offlineTracks={offlineTracks}
                totalOfflineBytes={totalOfflineBytes}
                onRemoveOfflineTrack={async (t) => {
                  await removeOfflineTrack(t.id);
                  await refreshLocalAndOffline();
                  showToast('已删除离线缓存');
                }}
                onClearAllOffline={async () => {
                  await Promise.all(offlineRecords.map((r) => removeOfflineTrack(r.id)));
                  await refreshLocalAndOffline();
                  showToast('已清空全部离线缓存');
                }}
                renderTrackTableHeader={renderTrackTableHeader}
                renderTrackList={renderTrackList}
              />
            )}

            {activeTab === 'mine' && (
              <MineView
                likedCount={likedCount}
                playlistsCount={playlists.length}
                offlineCount={offlineRecords.length}
                serverCount={serverTracks.length}
                totalOfflineBytes={totalOfflineBytes}
                currentThemeMeta={currentThemeMeta}
                sleepTimerValue={sleepTimerValue}
                playMode={playMode}
                onOpenAuth={() => {
                  setAuthMode('login');
                  setAuthModalOpen(true);
                }}
                onOpenThemePicker={() => setThemePickerOpen(true)}
                onOpenEq={() => setEqModalOpen(true)}
                onOpenSleepTimer={() => setSleepTimerModalOpen(true)}
                onCyclePlayMode={cyclePlayMode}
                onOpenWishlist={() => setWishlistModalOpen(true)}
                onOpenPlatformAccounts={() => openPlatformAccounts('bilibili')}
                platformAccountsSummary={platformAccountsSummary}
                onOpenExternalImport={() => setExternalImportOpen(true)}
                onOpenScanModal={() => setScanModalOpen(true)}
                onOpenPlaylists={() => {
                  setPlaylistViewMode('categories');
                  setActiveTab('playlists');
                }}
                onOpenServerLibrary={() => {
                  setLibraryFilter('server');
                  setMobileLibFilter('all');
                  setActiveTab('library');
                }}
                onOpenOffline={() => setActiveTab('offline')}
              />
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
                      className={`vp-icon-btn w-9 h-9 shrink-0 ${
                        likedSet.has(currentTrack.id) ? 'vp-pt' : ''
                      }`}
                    >
                      <Heart
                        className={`w-[18px] h-[18px] ${
                          likedSet.has(currentTrack.id) ? 'fill-current' : ''
                        }`}
                      />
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
                        {lyrics?.instrumental
                          ? '纯音乐曲目'
                          : '点击进入全屏匹配或导入 .lrc 歌词'}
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
                              <CoverArt
                                src={t.artwork}
                                alt={t.title}
                                className="w-full h-full"
                                size="sm"
                              />
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block text-xs font-medium vp-t1 truncate">
                                {t.title}
                              </span>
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
                className={`vp-icon-btn w-9 h-9 shrink-0 ${
                  likedSet.has(currentTrack.id) ? 'vp-pt' : ''
                }`}
              >
                <Heart
                  className={`w-4 h-4 ${likedSet.has(currentTrack.id) ? 'fill-current' : ''}`}
                />
              </button>
            )}
          </div>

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
                <LyricsIcon className="w-4 h-4" />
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

          <div className="flex items-center justify-end gap-0.5 w-[27%] min-w-[250px]">
            <button
              type="button"
              onClick={() => setSleepTimerModalOpen(true)}
              title="定时关闭"
              aria-label="定时关闭"
              className={`vp-icon-btn w-auto px-2.5 gap-1 ${sleepTimerMode !== 'off' ? 'vp-pt' : ''}`}
              style={
                sleepTimerMode !== 'off'
                  ? {background: 'var(--vp-soft)', width: 'auto'}
                  : {width: 'auto'}
              }
            >
              <Timer className="w-4 h-4 shrink-0" />
              {sleepTimerMode !== 'off' && (
                <span className="text-[11px] font-mono-num font-semibold whitespace-nowrap">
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
                <CoverArt
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  className="w-full h-full"
                  size="sm"
                />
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
            const active =
              id === 'library'
                ? activeTab === 'library' || activeTab === 'playlists'
                : activeTab === id;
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
          style={{
            background: 'var(--vp-scrim)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}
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

      {/* ============ 移动端抽屉 ============ */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 z-[55] md:hidden flex drawer-scrim"
          style={{
            background: 'var(--vp-scrim)',
            backdropFilter: 'blur(8px)',
            WebkitBackdropFilter: 'blur(8px)',
          }}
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
                          <CoverArt
                            src={t.artwork}
                            alt={t.title}
                            className="w-full h-full"
                            size="sm"
                          />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-medium vp-t1 truncate">
                            {t.title}
                          </span>
                          <span className="block text-[10px] vp-t2 truncate">{t.artist}</span>
                        </span>
                        <Play className="w-3.5 h-3.5 vp-pt shrink-0 fill-current" />
                      </button>
                    ))
                  )}
                </div>
              </div>

              <div className="my-3 h-px" style={{background: 'var(--vp-border)'}} />

              <div className="space-y-0.5">
                {[
                  {
                    id: 'wishlist',
                    label: '心愿单抓歌',
                    Icon: ListMusic,
                    run: () => setWishlistModalOpen(true),
                  },
                  {
                    id: 'platform-accounts',
                    label: 'YouTube / B站账号',
                    value: platformAccountsSummary || undefined,
                    Icon: KeyRound,
                    run: () => openPlatformAccounts('bilibili'),
                  },
                  {
                    id: 'external',
                    label: '导入他站歌单',
                    Icon: Globe,
                    run: () => setExternalImportOpen(true),
                  },
                  {
                    id: 'import',
                    label: '导入 / 上传音频',
                    Icon: FolderSearch,
                    run: () => setScanModalOpen(true),
                  },
                  {
                    id: 'playlists',
                    label: '分类歌单库',
                    Icon: Heart,
                    run: () => {
                      setPlaylistViewMode('categories');
                      setActiveTab('playlists');
                    },
                  },
                  {
                    id: 'library',
                    label: '个人云服务器曲库',
                    Icon: Server,
                    run: () => {
                      setLibraryFilter('server');
                      setMobileLibFilter('all');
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
                    Icon: Timer,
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
                    {value && (
                      <span className="text-[11px] vp-t3 shrink-0 max-w-[92px] truncate">
                        {value}
                      </span>
                    )}
                    <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                  </button>
                ))}
              </div>
            </div>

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

      {/* ============ 弹窗组 ============ */}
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
        categories={dynamicTrackCategories}
        onClose={() => setCreatePlaylistOpen(false)}
        onCreate={handleCreatePlaylist}
      />

      <ExternalPlaylistImportModal
        open={externalImportOpen}
        initialMode={externalImportInitialMode}
        categories={dynamicTrackCategories}
        serverTracks={serverTracks}
        googleUser={googleUser}
        googleAccessToken={googleYouTubeToken}
        onGoogleSignIn={handleGoogleYouTubeSignIn}
        onGoogleSignOut={handleGoogleYouTubeSignOut}
        onClose={() => setExternalImportOpen(false)}
        onAddCategory={handleAddCategory}
        onOpenPlatformAccounts={(p) => openPlatformAccounts(p || 'bilibili')}
        onToast={showToast}
        onImported={async ({playlist, playlists: nextLists, categories: nextCats, matchedCount, startFetch}) => {
          setPlaylists(nextLists);
          if (Array.isArray(nextCats) && nextCats.length > 0) {
            setPlaylistCategories(nextCats);
          }
          setSelectedPlaylistId(playlist.id);
          setPlaylistViewMode('detail');
          setActiveTab('playlists');
          showToast(`已导入「${playlist.name}」，已匹配云端 ${matchedCount} 首`);
          if (startFetch) {
            await handleStartPlaylistFetch(playlist.id, false);
          }
        }}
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
        serverTracks={serverTracks}
        onClose={() => setWishlistModalOpen(false)}
        onSyncComplete={handleRescanServer}
        onPlayTrack={(t) => void playTrack(t, serverTracks, '云服务器曲库')}
        onRequestDeleteServerTrack={handleRequestDeleteLibraryTrack}
        onOpenPlatformAccounts={() => openPlatformAccounts('bilibili')}
        platformAccountsSummary={platformAccountsSummary}
        onToast={showToast}
      />

      <PlatformAccountsModal
        open={platformAccountsModalOpen}
        initialPlatform={platformAccountsInitial}
        onClose={() => setPlatformAccountsModalOpen(false)}
        onAccountsChanged={setPlatformAccounts}
        onToast={showToast}
      />

      <ConfirmDialogModal
        open={Boolean(deleteConfirmTarget)}
        title={deleteConfirmTarget?.title || '确认删除'}
        description={deleteConfirmTarget?.description || ''}
        confirmLabel="确认删除"
        danger
        busy={deletingTracks}
        onConfirm={handleConfirmDeleteLibraryTracks}
        onCancel={() => {
          if (!deletingTracks) setDeleteConfirmTarget(null);
        }}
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

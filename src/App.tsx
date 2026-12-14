import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Clock3,
  FolderSearch,
  HardDriveDownload,
  Heart,
  Home,
  Library,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Repeat1,
  Search,
  Server,
  Shuffle,
  SkipBack,
  SkipForward,
  Sliders,
  Trash2,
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
import {PWAInstallButton} from './components/PWAInstallButton';
import {formatAudioSpec, formatDuration, TrackRow} from './components/TrackRow';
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

const GENRE_FILTERS = ['全部', 'Electronic', 'Lo-Fi', 'Ambient', 'Jazz', 'Classical', 'Acoustic', 'Rock'];

const CURATED_MIXES = [
  {
    id: 'mix_midnight',
    title: '深夜黑胶电台',
    subtitle: 'Lo-Fi · 爵士律动',
    genre: 'Lo-Fi',
    cover: '/src/assets/images/cover_midnight_vinyl_1797132168604.jpg',
  },
  {
    id: 'mix_analog',
    title: '模拟合成漫游',
    subtitle: 'Ambient · 电子器乐',
    genre: 'Electronic',
    cover: '/src/assets/images/cover_analog_drift_1797132166952.jpg',
  },
  {
    id: 'mix_acoustic',
    title: '原声晨曦现场',
    subtitle: 'Acoustic · 吉他民谣',
    genre: 'Acoustic',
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

  // Playback state
  const [queue, setQueue] = useState<Track[]>([]);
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

  // Downloads & Modals
  const [downloadProgressMap, setDownloadProgressMap] = useState<Record<string, number>>({});
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [nowPlayingInitialTab, setNowPlayingInitialTab] = useState<'cover' | 'lyrics' | 'eq'>('cover');
  const [queueOpen, setQueueOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const trackStartTimeRef = useRef<number>(0);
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

  const playTrack = useCallback(
    async (track: Track, sourceList?: Track[]) => {
      setPlaybackError(null);

      if (currentTrack && currentTrack.id !== track.id) {
        const elapsed = (Date.now() - trackStartTimeRef.current) / 1000;
        if (elapsed > 2 && elapsed < 20) {
          void reportListenEvent(currentTrack, false, true);
        }
      }

      if (sourceList && sourceList.length > 0) {
        setQueue(sourceList);
      } else if (!queue.some((t) => t.id === track.id)) {
        setQueue((prev) => [track, ...prev]);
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
    [currentTrack, fetchLyricsForTrack, queue, reportListenEvent]
  );

  const handleNext = useCallback(() => {
    if (queue.length === 0) return;
    if (playMode === 'repeat-one' && currentTrack) {
      audioEngine.seek(0);
      void audioEngine.play();
      return;
    }
    if (playMode === 'shuffle' && queue.length > 1) {
      const others = queue.filter((t) => t.id !== currentTrack?.id);
      const rand = others[Math.floor(Math.random() * others.length)];
      if (rand) void playTrack(rand);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    const nextIdx = idx + 1;
    if (nextIdx < queue.length) {
      void playTrack(queue[nextIdx]);
    } else if (playMode === 'repeat-all') {
      void playTrack(queue[0]);
    } else {
      setIsPlaying(false);
    }
  }, [currentTrack, playMode, playTrack, queue]);

  const handlePrev = useCallback(() => {
    if (queue.length === 0) return;
    if (currentTime > 4) {
      audioEngine.seek(0);
      return;
    }
    const idx = queue.findIndex((t) => t.id === currentTrack?.id);
    const prevIdx = idx > 0 ? idx - 1 : queue.length - 1;
    void playTrack(queue[prevIdx]);
  }, [currentTime, currentTrack, playTrack, queue]);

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
      handleNext();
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
        onNext: handleNext,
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
  }, [currentTrack, handleNext, handlePrev, reportListenEvent]);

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
    const labels: Record<PlayMode, string> = {
      'repeat-all': '列表循环',
      'repeat-one': '单曲循环',
      shuffle: '随机播放',
      sequence: '顺序播放',
    };
    showToast(`播放模式：${labels[next]}`);
  };

  const openStage = (tab: 'cover' | 'lyrics' | 'eq' = 'cover') => {
    setNowPlayingInitialTab(tab);
    setNowPlayingOpen(true);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  // Compute next tracks in queue for Spotify Right Panel
  const upNextTracks = useMemo(() => {
    if (queue.length === 0) return [];
    const idx = currentTrack ? queue.findIndex((t) => t.id === currentTrack.id) : -1;
    if (idx === -1) return queue.slice(0, 4);
    return queue.slice(idx + 1, idx + 5);
  }, [currentTrack, queue]);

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
      <header className="h-16 px-3 sm:px-5 flex items-center justify-between gap-4 bg-black shrink-0">
        {/* Left: Brand Mark + Spotify Home Pill Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchResults(null);
            }}
            className="flex items-center gap-2.5 cursor-pointer group"
          >
            <div className="w-9 h-9 rounded-full bg-[#1ED760] flex items-center justify-center text-black shadow-md group-hover:scale-105 transition-transform">
              <svg viewBox="0 0 24 24" className="w-5 h-5 fill-current" aria-hidden="true">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm4.58 14.42c-.18.3-.56.4-.86.21-2.36-1.44-5.32-1.77-8.82-.97-.34.08-.68-.13-.76-.47-.08-.34.13-.68.47-.76 3.83-.88 7.11-.5 9.76 1.12.3.18.4.57.21.87zm1.22-2.72c-.23.37-.71.49-1.08.26-2.7-1.66-6.82-2.14-10.01-1.17-.42.13-.86-.11-.99-.52-.13-.42.11-.86.52-.99 3.65-1.11 8.19-.57 11.3 1.34.37.23.49.71.26 1.08zm.11-2.83c-3.24-1.92-8.58-2.1-11.67-1.16-.5.15-1.02-.13-1.17-.62-.15-.5.13-1.02.62-1.17 3.55-1.08 9.45-.87 13.18 1.35.45.27.6.85.33 1.3-.27.44-.85.59-1.29.3z" />
              </svg>
            </div>
            <span className="hidden sm:inline text-base font-extrabold tracking-tight text-white whitespace-nowrap">
              律动黑胶
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchResults(null);
            }}
            aria-label="首页"
            title="首页"
            className={`hidden md:flex w-11 h-11 rounded-full items-center justify-center transition-colors cursor-pointer ${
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

        {/* Right: Single Primary Action + PWA Install */}
        <div className="flex items-center gap-2.5 shrink-0">
          <div className="hidden sm:block">
            <PWAInstallButton compact />
          </div>
          <button
            type="button"
            onClick={() => setScanModalOpen(true)}
            className="min-h-[40px] inline-flex items-center gap-2 rounded-full bg-white text-black px-4 py-2 text-xs sm:text-sm font-bold hover:scale-[1.03] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderSearch className="w-4 h-4 shrink-0" />
            <span>导入音频</span>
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
            {/* Mobile Inline Search Box when on Discover or Search */}
            {(activeTab === 'search' || activeTab === 'discover') && (
              <form
                onSubmit={handleSearchSubmit}
                className="flex md:hidden items-center gap-2 h-11 rounded-md bg-white text-black px-3"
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
                  className="flex-1 bg-transparent text-sm font-medium text-black placeholder:text-black/60 focus:outline-none min-w-0"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setSearchResults(null);
                    }}
                    aria-label="清空"
                    className="w-8 h-8 flex items-center justify-center text-black/70"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </form>
            )}

            {/* VIEW 1: SPOTIFY HOME (DISCOVER) */}
            {activeTab === 'discover' && (
              <>
                {/* Sticky-feel Category Filter Pills */}
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {GENRE_FILTERS.map((genre) => {
                    const active = selectedGenre === genre;
                    return (
                      <button
                        key={genre}
                        type="button"
                        onClick={() => {
                          setSelectedGenre(genre);
                          void loadDiscover(genre);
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
                        const pool = recommendations.length > 0 ? recommendations : audiusTracks;
                        if (pool[0]) void playTrack(pool[0], pool);
                      }}
                      className="min-h-[38px] inline-flex items-center gap-2 rounded-full bg-[#1ED760] hover:bg-[#1FDF64] text-black px-4 py-1.5 text-xs font-bold whitespace-nowrap shrink-0 hover:scale-[1.03] transition-transform cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>立即播放推荐</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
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
                        <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-[#450af5] via-[#7c3aed] to-[#c4efd9] flex items-center justify-center shrink-0">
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
                        className="w-10 h-10 rounded-full bg-[#1ED760] text-black flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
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
                        <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-[#0E7490] to-[#1ED760]/70 flex items-center justify-center shrink-0">
                          <Server className="w-6 h-6 text-white" />
                        </div>
                        <span className="text-sm font-bold text-white truncate">个人云服务器曲库</span>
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
                        className="w-10 h-10 rounded-full bg-[#1ED760] text-black flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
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
                            void loadDiscover(mix.genre);
                          }}
                          className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                        >
                          <img
                            src={mix.cover}
                            alt={mix.title}
                            className="w-14 h-14 sm:w-16 sm:h-16 object-cover shrink-0"
                          />
                          <span className="text-sm font-bold text-white truncate">{mix.title}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedGenre(mix.genre);
                            void loadDiscover(mix.genre);
                          }}
                          aria-label={`播放 ${mix.title}`}
                          className="w-10 h-10 rounded-full bg-[#1ED760] text-black flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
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
                        <div className="w-14 h-14 sm:w-16 sm:h-16 bg-gradient-to-br from-[#064e3b] to-[#10b981] flex items-center justify-center shrink-0">
                          <HardDriveDownload className="w-6 h-6 text-white" />
                        </div>
                        <span className="text-sm font-bold text-white truncate">离线已下载 ({offlineTracks.length})</span>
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
                        className="w-10 h-10 rounded-full bg-[#1ED760] text-black flex items-center justify-center shadow-lg opacity-0 group-hover:opacity-100 transition-all hover:scale-105 shrink-0 cursor-pointer"
                      >
                        <Play className="w-4 h-4 fill-current ml-0.5" />
                      </button>
                    </div>
                  </div>
                </section>

                {/* Spotify Square Card Shelf: Made For You */}
                {recommendations.length > 0 && (
                  <section className="space-y-4">
                    <div className="flex items-baseline justify-between gap-4">
                      <h2 className="text-xl font-bold text-white">为你打造 · 每日推荐</h2>
                      <span className="text-xs font-mono-num text-[#B3B3B3]">
                        已聆听 {profile.totalPlays} 首
                      </span>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                      {recommendations.slice(0, 5).map((track) => {
                        const active = currentTrack?.id === track.id;
                        return (
                          <div
                            key={track.id}
                            onClick={() => void playTrack(track, recommendations)}
                            className="group bg-[#181818] hover:bg-[#282828] p-3.5 rounded-lg transition-colors cursor-pointer"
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
                                    void playTrack(track, recommendations);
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

                {/* Open-Source Trending Tracks Table */}
                <section className="space-y-3">
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 className="text-xl font-bold text-white">
                      开源热门单曲 {selectedGenre !== '全部' ? `· ${selectedGenre}` : ''}
                    </h2>
                    <span className="text-xs text-[#B3B3B3]">Audius 免版权实时热榜</span>
                  </div>

                  {discoverLoading ? (
                    <div className="rounded-lg bg-[#181818] p-12 flex items-center justify-center gap-2 text-sm text-[#B3B3B3]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1ED760]" />
                      <span>正在加载曲库...</span>
                    </div>
                  ) : audiusTracks.length === 0 ? (
                    <div className="rounded-lg bg-[#181818] p-8 text-center text-sm text-[#B3B3B3]">
                      在线曲库暂不可达，请前往「音乐库」或「离线」播放本地与云服务器歌曲。
                    </div>
                  ) : (
                    <div>
                      {renderTrackTableHeader()}
                      <div className="space-y-0.5">
                        {audiusTracks.map((track, idx) => (
                          <TrackRow
                            key={track.id}
                            track={track}
                            index={idx}
                            isCurrent={currentTrack?.id === track.id}
                            isPlaying={isPlaying}
                            isLiked={likedSet.has(track.id)}
                            isOfflineCached={offlineIdsSet.has(track.id)}
                            downloadProgress={downloadProgressMap[track.id]}
                            onPlay={(t) => void playTrack(t, audiusTracks)}
                            onToggleLike={(t) => void handleToggleLike(t)}
                            onDownloadOffline={(t) => void handleDownloadOffline(t)}
                            onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                          />
                        ))}
                      </div>
                    </div>
                  )}
                </section>

                {/* Internet Archive Public Domain Lossless FLAC */}
                {archiveTracks.length > 0 && (
                  <section className="space-y-3">
                    <div className="flex items-baseline justify-between gap-4">
                      <h2 className="text-xl font-bold text-white">公共领域无损典藏</h2>
                      <span className="text-xs text-[#B3B3B3]">Internet Archive · FLAC / MP3</span>
                    </div>
                    {renderTrackTableHeader()}
                    <div className="space-y-0.5">
                      {archiveTracks.map((track, idx) => (
                        <TrackRow
                          key={track.id}
                          track={track}
                          index={idx}
                          isCurrent={currentTrack?.id === track.id}
                          isPlaying={isPlaying}
                          isLiked={likedSet.has(track.id)}
                          isOfflineCached={offlineIdsSet.has(track.id)}
                          downloadProgress={downloadProgressMap[track.id]}
                          onPlay={(t) => void playTrack(t, archiveTracks)}
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={(t) => void handleDownloadOffline(t)}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                        />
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
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
                    {[
                      {title: '个人云服务器曲库', color: 'from-[#0E7490] to-[#164E63]', action: () => setActiveTab('library')},
                      {title: '我的播放列表', color: 'from-[#450AF5] to-[#2E1065]', action: () => setActiveTab('playlists')},
                      {title: '离线无损中心', color: 'from-[#059669] to-[#064E3B]', action: () => setActiveTab('offline')},
                      {title: 'Electronic 电子', color: 'from-[#E13300] to-[#7C2D12]', action: () => { setSelectedGenre('Electronic'); setActiveTab('discover'); void loadDiscover('Electronic'); }},
                      {title: 'Lo-Fi 节奏', color: 'from-[#8D67AB] to-[#3B0764]', action: () => { setSelectedGenre('Lo-Fi'); setActiveTab('discover'); void loadDiscover('Lo-Fi'); }},
                      {title: 'Jazz 爵士', color: 'from-[#1E3264] to-[#0F172A]', action: () => { setSelectedGenre('Jazz'); setActiveTab('discover'); void loadDiscover('Jazz'); }},
                      {title: 'Acoustic 原声', color: 'from-[#BA5D07] to-[#451A03]', action: () => { setSelectedGenre('Acoustic'); setActiveTab('discover'); void loadDiscover('Acoustic'); }},
                      {title: 'Classical 古典', color: 'from-[#477D95] to-[#1E293B]', action: () => { setSelectedGenre('Classical'); setActiveTab('discover'); void loadDiscover('Classical'); }},
                    ].map((cat) => (
                      <button
                        key={cat.title}
                        type="button"
                        onClick={cat.action}
                        className={`h-28 sm:h-32 rounded-lg bg-gradient-to-br ${cat.color} p-4 text-left font-extrabold text-base sm:text-lg text-white hover:brightness-110 transition-all cursor-pointer`}
                      >
                        {cat.title}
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
                              onPlay={(t) => void playTrack(t, searchResults)}
                              onToggleLike={(t) => void handleToggleLike(t)}
                              onDownloadOffline={(t) => void handleDownloadOffline(t)}
                              onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
                            onPlay={(t) => void playTrack(t, searchResults)}
                            onToggleLike={(t) => void handleToggleLike(t)}
                            onDownloadOffline={(t) => void handleDownloadOffline(t)}
                            onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* VIEW 3: SPOTIFY COLLECTION HERO — LOCAL & CLOUD SERVER LIBRARY */}
            {activeTab === 'library' && (
              <section className="space-y-6">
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
                          onPlay={(t) => void playTrack(t, displayedLibraryTracks)}
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={(t) => void handleDownloadOffline(t)}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
                              onPlay={(t) => void playTrack(t, activePlaylist.tracksSnapshot)}
                              onToggleLike={(t) => void handleToggleLike(t)}
                              onDownloadOffline={(t) => void handleDownloadOffline(t)}
                              onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
                          onPlay={(t) => void playTrack(t, offlineTracks)}
                          onToggleLike={(t) => void handleToggleLike(t)}
                          onDownloadOffline={() => {}}
                          onAddToPlaylist={(t) => setPlaylistTargetTrack(t)}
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
                队列 ({queue.length})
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
                          查看全部
                        </button>
                      </div>
                      <div className="space-y-1.5">
                        {upNextTracks.slice(0, 3).map((t) => (
                          <button
                            key={t.id}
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
              <div className="flex items-center justify-between mb-2 px-1">
                <span className="text-xs font-bold text-[#B3B3B3]">播放队列</span>
                {queue.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setQueue([])}
                    className="text-xs font-semibold text-[#B3B3B3] hover:text-white cursor-pointer"
                  >
                    清空队列
                  </button>
                )}
              </div>
              <div className="flex-1 overflow-y-auto space-y-1">
                {queue.length === 0 ? (
                  <p className="text-xs text-[#B3B3B3] text-center py-10">当前队列为空</p>
                ) : (
                  queue.map((t) => {
                    const active = currentTrack?.id === t.id;
                    return (
                      <div
                        key={t.id}
                        className={`flex items-center gap-2.5 px-2 py-1.5 rounded-md ${
                          active ? 'bg-white/[0.1]' : 'hover:bg-white/[0.06]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => void playTrack(t)}
                          className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <div className="w-9 h-9 rounded overflow-hidden shrink-0">
                            <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                          </div>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                active ? 'text-[#1ED760]' : 'text-white'
                              }`}
                            >
                              {t.title}
                            </p>
                            <p className="text-[11px] text-[#B3B3B3] truncate">{t.artist}</p>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => setQueue((prev) => prev.filter((item) => item.id !== t.id))}
                          aria-label="移出队列"
                          className="w-7 h-7 flex items-center justify-center text-[#7C7C7C] hover:text-white cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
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
              onClick={handleNext}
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
              className="w-8 h-8 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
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

        {/* Right: Lyrics, Queue, EQ, Volume, Fullscreen */}
        <div className="flex items-center justify-end gap-1 w-[30%] min-w-[200px]">
          <button
            type="button"
            onClick={() => currentTrack && openStage('lyrics')}
            title="全屏歌词"
            aria-label="全屏歌词"
            className="w-9 h-9 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
          >
            <Mic2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setQueueOpen(true)}
            title="播放队列"
            aria-label="播放队列"
            className="w-9 h-9 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
          >
            <ListMusic className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => currentTrack && openStage('eq')}
            title="均衡器"
            aria-label="均衡器"
            className="w-9 h-9 flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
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
        {/* Floating Tinted Mini Player Pill */}
        {currentTrack && (
          <div
            className="pointer-events-auto mx-2 mb-1.5 rounded-lg overflow-hidden shadow-2xl bg-[#1F1F1F]"
            style={{
              background:
                'linear-gradient(90deg, rgba(var(--accent-rgb), 0.32) 0%, #242424 100%)',
            }}
          >
            <div className="h-[52px] px-2.5 flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => openStage('cover')}
                className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
              >
                <div className="w-9 h-9 rounded overflow-hidden shrink-0">
                  <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full" size="sm" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-white truncate">{currentTrack.title}</p>
                  <p className="text-[11px] text-white/75 truncate">{currentTrack.artist}</p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleToggleLike(currentTrack)}
                aria-label="喜欢"
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
              >
                <Heart
                  className={`w-4 h-4 ${
                    likedSet.has(currentTrack.id) ? 'text-[#1ED760] fill-[#1ED760]' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
              >
                {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
              </button>
            </div>
            <div className="h-[2px] w-full bg-white/15">
              <div className="h-full bg-white" style={{width: `${progressPct}%`}} />
            </div>
          </div>
        )}

        {/* Spotify 4-Tab Mobile Bottom Bar */}
        <nav className="pointer-events-auto grid grid-cols-4 h-[54px] bg-gradient-to-t from-black via-black/95 to-black/85 backdrop-blur-md border-t border-white/[0.08]">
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
          className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-sm"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#121212] border-l border-white/10 h-full p-5 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.08]">
              <h3 className="text-base font-bold text-white">播放队列 ({queue.length})</h3>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-1">
              {queue.length === 0 ? (
                <p className="text-sm text-[#B3B3B3] text-center py-10">队列暂无曲目</p>
              ) : (
                queue.map((t) => {
                  const active = currentTrack?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center gap-3 px-2.5 py-2 rounded-md ${
                        active ? 'bg-white/[0.1]' : 'hover:bg-white/[0.06]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void playTrack(t)}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded overflow-hidden shrink-0">
                          <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                        </div>
                        <div className="min-w-0">
                          <p
                            className={`text-sm font-semibold truncate ${
                              active ? 'text-[#1ED760]' : 'text-white'
                            }`}
                          >
                            {t.title}
                          </p>
                          <p className="text-xs text-[#B3B3B3] truncate">{t.artist}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((item) => item.id !== t.id))}
                        aria-label="移出队列"
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#7C7C7C] hover:text-rose-400 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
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
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={() => void togglePlayPause()}
        onPrev={handlePrev}
        onNext={handleNext}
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

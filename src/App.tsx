import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Disc3,
  Download,
  FolderSearch,
  HardDriveDownload,
  Heart,
  Library,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Trash2,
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

type NavTab = 'discover' | 'library' | 'playlists' | 'offline';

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
  const [queueOpen, setQueueOpen] = useState(false);
  const [createPlaylistOpen, setCreatePlaylistOpen] = useState(false);
  const [playlistTargetTrack, setPlaylistTargetTrack] = useState<Track | null>(null);
  const [scanModalOpen, setScanModalOpen] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [scanStatus, setScanStatus] = useState('');
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const trackStartTimeRef = useRef<number>(0);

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

  // Fetch synced lyrics whenever currentTrack changes
  const fetchLyricsForTrack = useCallback(async (track: Track): Promise<SyncedLyricsResult | null> => {
    // 1. Check custom bound lyrics in IndexedDB first
    const customSaved = await getCustomLyricsOffline(track.id);
    if (customSaved) {
      return customSaved;
    }

    // 2. Check embedded / companion lyrics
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

    // 3. Check IndexedDB offline record
    const cached = await getOfflineTrack(track.id);
    if (cached?.lyrics) {
      return cached.lyrics;
    }

    // 3. Query LRCLIB via backend proxy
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

      // Report skip if previous track was played < 20s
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

      // Load lyrics asynchronously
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

  // Bind HTML5 Audio events & MediaSession handlers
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
      const first = recommendations[0] || audiusTracks[0] || localTracks[0] || offlineTracks[0];
      if (first) await playTrack(first, recommendations.length > 0 ? recommendations : audiusTracks);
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
  }, [audiusTracks, currentTrack, isPlaying, localTracks, offlineTracks, playTrack, recommendations]);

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
          showToast(data.liked ? `已添加到「我喜欢的音乐」` : `已取消喜欢`);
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
      setActiveTab('discover');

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

  const displayedLibraryTracks = useMemo(() => {
    if (libraryFilter === 'local') return localTracks;
    if (libraryFilter === 'server') return serverTracks;
    return [...localTracks, ...serverTracks];
  }, [libraryFilter, localTracks, serverTracks]);

  const totalOfflineBytes = useMemo(
    () => offlineRecords.reduce((sum, r) => sum + (r.sizeBytes || 0), 0),
    [offlineRecords]
  );

  return (
    <div className="min-h-screen bg-[#0A0A0E] text-[#F4F4F6] flex flex-col">
      {/* Subtle Ambient Background Aura */}
      <div
        className="pointer-events-none fixed inset-0 z-0 transition-opacity duration-700"
        style={{
          background:
            'radial-gradient(ellipse 70% 45% at 20% 0%, rgba(var(--accent-rgb), 0.11), transparent 70%)',
        }}
      />

      {/* Offline Status Banner */}
      {!isOnline && (
        <div className="relative z-40 bg-amber-500/15 border-b border-amber-500/30 px-4 py-2 flex items-center justify-center gap-2 text-xs text-amber-200">
          <WifiOff className="w-3.5 h-3.5 shrink-0" />
          <span>当前处于离线模式 · 仅播放已缓存至手机本地的离线曲目与本地扫描音频</span>
        </div>
      )}

      {/* Top Bar Contract: 3 Zones (Brand Wordmark — 4 Single-line Nav Links — 1 Primary Action) */}
      <header className="relative z-30 border-b border-white/[0.06] bg-[#0A0A0E]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-14 sm:h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand Wordmark */}
          <button
            type="button"
            onClick={() => {
              setActiveTab('discover');
              setSearchResults(null);
            }}
            className="text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            律动黑胶
          </button>

          {/* Zone 2: 4 Clean Single-Line Nav Links (Desktop) */}
          <nav className="hidden md:flex items-center gap-7 text-sm font-medium">
            {(
              [
                {id: 'discover', label: '发现推荐'},
                {id: 'library', label: '本地与云库'},
                {id: 'playlists', label: '我的歌单'},
                {id: 'offline', label: '离线中心'},
              ] as const
            ).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'text-white border-[#E5A93C]'
                      : 'text-[#8E8E9E] border-transparent hover:text-white'
                  }`}
                  style={active ? {borderColor: 'var(--accent-dynamic)'} : undefined}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary Action */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => setScanModalOpen(true)}
              className="min-h-[40px] inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs sm:text-sm font-semibold text-[#0A0A0E] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
              style={{backgroundColor: 'var(--accent-dynamic)'}}
            >
              <FolderSearch className="w-4 h-4 shrink-0" />
              <span>扫描无损音频</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-32 md:pb-24 flex gap-8">
        {/* Primary Content Column */}
        <main className="flex-1 min-w-0 space-y-8">
          {/* DISCOVER & RECOMMENDATIONS VIEW */}
          {activeTab === 'discover' && (
            <>
              {/* Hero Showcase Banner */}
              <section className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#14141A] min-h-[220px] sm:min-h-[260px] flex items-end">
                <img
                  src="/src/assets/images/hero_vinyl_studio_1797132168313.jpg"
                  alt="黑胶监听室"
                  className="absolute inset-0 w-full h-full object-cover object-center opacity-70"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0E] via-[#0A0A0E]/70 to-black/30" />

                <div className="relative z-10 w-full p-5 sm:p-8 flex flex-col lg:flex-row lg:items-end justify-between gap-6">
                  <div className="max-w-xl">
                    <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
                      零成本开源云音乐中心，安卓离线随身畅听
                    </h1>
                    <p className="mt-2 text-sm text-[#B4B4C2] leading-relaxed">
                      聚合 Audius 开源曲库、Internet Archive 公共领域 FLAC 无损音频与 LRCLIB 逐行同步歌词，支持手机本地无损扫描与 IndexedDB 离线缓存。
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        const pool = recommendations.length > 0 ? recommendations : audiusTracks;
                        if (pool[0]) void playTrack(pool[0], pool);
                      }}
                      className="min-h-[44px] inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-[#0A0A0E] transition-transform active:scale-[0.98] whitespace-nowrap shrink-0 cursor-pointer"
                      style={{backgroundColor: 'var(--accent-dynamic)'}}
                    >
                      <Play className="w-4 h-4 fill-current" />
                      <span>播放每日推荐</span>
                    </button>
                    <PWAInstallButton />
                  </div>
                </div>
              </section>

              {/* Search & Genre Filter Toolbar */}
              <section className="space-y-4">
                <form onSubmit={handleSearchSubmit} className="flex items-center gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-[#7C7C8C] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        setSearchQuery(e.target.value);
                        if (!e.target.value.trim()) setSearchResults(null);
                      }}
                      placeholder="搜索免费开源曲库、Archive 无损音频、本地歌曲或艺人..."
                      className="w-full h-11 rounded-xl bg-[#14141A] border border-white/[0.08] pl-10 pr-10 text-sm text-white placeholder:text-[#686878] focus:outline-none focus:border-[#E5A93C]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery('');
                          setSearchResults(null);
                        }}
                        aria-label="清空搜索"
                        className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <button
                    type="submit"
                    disabled={searching}
                    className="min-h-[44px] px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {searching ? '搜索中...' : '搜索'}
                  </button>
                </form>

                {/* Interactive Genre Filter Tabs */}
                {!searchResults && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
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
                          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-white text-[#0A0A0E]'
                              : 'bg-[#14141A] text-[#A2A2B2] hover:text-white border border-white/[0.06]'
                          }`}
                        >
                          {genre}
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Search Results View */}
              {searchResults !== null ? (
                <section className="space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-semibold text-white">
                        搜索结果 · {searchResults.length} 首曲目
                      </h2>
                      <p className="text-xs text-[#7C7C8C] mt-0.5">
                        已按「{searchMode === 'artist' ? '歌手名' : searchMode === 'title' ? '歌曲名' : '综合匹配'}」过滤无关杂曲 · 商业版权歌手正版专辑建议上传至个人云曲库
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {(
                        [
                          {id: 'all', label: '综合匹配'},
                          {id: 'artist', label: '按歌手'},
                          {id: 'title', label: '按歌名'},
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => {
                            setSearchMode(m.id);
                            void runSearch(searchQuery, m.id);
                          }}
                          className={`min-h-[34px] px-3 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                            searchMode === m.id
                              ? 'bg-white text-[#0A0A0E]'
                              : 'bg-[#14141A] text-[#A2A2B2] hover:text-white border border-white/[0.06]'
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
                        }}
                        className="min-h-[34px] px-2 text-xs text-[#A2A2B2] hover:text-white whitespace-nowrap cursor-pointer"
                      >
                        返回发现页
                      </button>
                    </div>
                  </div>
                  {searchResults.length === 0 ? (
                    <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-8 text-center space-y-3 text-sm text-[#8E8E9E]">
                      <p>当前开源免费曲库中未找到严格匹配的曲目</p>
                      <p className="text-xs text-[#686878]">
                        免费开放接口（Audius / Archive）不含周杰伦、张宇等商业唱片公司版权曲库；您可将个人下载的无损音频导入「本地与云库」，即可精准搜索并收听全部歌曲。
                      </p>
                      <button
                        type="button"
                        onClick={() => setScanModalOpen(true)}
                        className="min-h-[40px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white cursor-pointer"
                      >
                        导入本地或云端无损歌曲
                      </button>
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-2">
                      {searchResults.map((track, idx) => (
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
                  )}
                </section>
              ) : (
                <>
                  {/* Curated Mood Vinyl Sleeves */}
                  <section className="space-y-4">
                    <h2 className="text-lg font-semibold text-white">场景黑胶精选</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      {CURATED_MIXES.map((mix) => (
                        <button
                          key={mix.id}
                          type="button"
                          onClick={() => {
                            setSelectedGenre(mix.genre);
                            void loadDiscover(mix.genre);
                          }}
                          className="group flex items-center gap-4 p-3 rounded-2xl border border-white/[0.06] bg-[#14141A] hover:bg-[#1A1A22] transition-colors text-left cursor-pointer"
                        >
                          <div className="w-16 h-16 rounded-xl overflow-hidden shrink-0">
                            <img
                              src={mix.cover}
                              alt={mix.title}
                              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                            />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{mix.title}</p>
                            <p className="mt-1 text-xs text-[#8E8E9E] truncate">{mix.subtitle}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  </section>

                  {/* Personalized Recommendations */}
                  {recommendations.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between gap-4">
                        <div className="flex items-center gap-2">
                          <Sparkles className="w-4 h-4 text-[#E5A93C]" />
                          <h2 className="text-lg font-semibold text-white">个性化推荐 · 为你定制</h2>
                        </div>
                        <span className="text-xs font-mono-num text-[#7C7C8C]">
                          已累计聆听 {profile.totalPlays} 次
                        </span>
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {recommendations.slice(0, 6).map((track) => {
                          const active = currentTrack?.id === track.id;
                          return (
                            <div
                              key={track.id}
                              className={`flex items-center gap-3 p-2.5 rounded-xl border transition-colors ${
                                active
                                  ? 'border-[#E5A93C]/40 bg-white/[0.06]'
                                  : 'border-white/[0.05] bg-[#14141A] hover:bg-white/[0.04]'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => void playTrack(track, recommendations)}
                                className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                              >
                                <div className="w-12 h-12 rounded-lg overflow-hidden shrink-0">
                                  <CoverArt src={track.artwork} alt={track.title} className="w-full h-full" size="sm" />
                                </div>
                                <div className="min-w-0">
                                  <p className="text-sm font-medium text-white truncate">{track.title}</p>
                                  <p className="text-xs text-[#8E8E9E] truncate mt-0.5">
                                    {track.artist} · {track.matchReason || track.genre}
                                  </p>
                                </div>
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDownloadOffline(track)}
                                disabled={offlineIdsSet.has(track.id)}
                                aria-label="离线下载"
                                className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-white shrink-0 cursor-pointer"
                              >
                                {offlineIdsSet.has(track.id) ? (
                                  <HardDriveDownload className="w-4 h-4 text-emerald-400" />
                                ) : (
                                  <Download className="w-4 h-4" />
                                )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}

                  {/* Free Open Catalog (Audius) */}
                  <section className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h2 className="text-lg font-semibold text-white">
                        开源免费在线曲库 {selectedGenre !== '全部' ? `· ${selectedGenre}` : ''}
                      </h2>
                      <span className="text-xs text-[#7C7C8C]">Audius Open API · 免版权直连</span>
                    </div>

                    {discoverLoading ? (
                      <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-10 flex items-center justify-center gap-2 text-sm text-[#8E8E9E]">
                        <Loader2 className="w-4 h-4 animate-spin text-[#E5A93C]" />
                        <span>正在加载免费开源曲库...</span>
                      </div>
                    ) : audiusTracks.length === 0 ? (
                      <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-8 text-center text-sm text-[#8E8E9E]">
                        在线曲库暂不可达，您可以切换至「离线中心」或「本地与云库」畅听本地无损音乐。
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-2">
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
                    )}
                  </section>

                  {/* Internet Archive Public Domain Lossless FLAC */}
                  {archiveTracks.length > 0 && (
                    <section className="space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold text-white">公共领域无损典藏</h2>
                        <span className="text-xs text-[#7C7C8C]">Internet Archive · 免费 FLAC / MP3</span>
                      </div>
                      <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-2">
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
            </>
          )}

          {/* LOCAL & CLOUD SERVER LIBRARY VIEW */}
          {activeTab === 'library' && (
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <h1 className="text-2xl font-bold text-white">本地无损与云端曲库</h1>
                  <p className="mt-1 text-sm text-[#8E8E9E]">
                    自动解析 FLAC · WAV · ALAC · MP3 · OGG 元数据、采样率与内嵌歌词
                    {musicDir ? ` · 服务器目录: ${musicDir}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleRescanServer()}
                    disabled={scanning}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl px-3.5 py-2 text-sm font-medium text-white bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.08] whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-4 h-4 ${scanning ? 'animate-spin' : ''}`} />
                    <span>刷新云端目录</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanModalOpen(true)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-[#0A0A0E] whitespace-nowrap shrink-0 cursor-pointer"
                    style={{backgroundColor: 'var(--accent-dynamic)'}}
                  >
                    <FolderSearch className="w-4 h-4" />
                    <span>导入 / 扫描音频</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {(
                  [
                    {id: 'all', label: `全部曲目 (${localTracks.length + serverTracks.length})`},
                    {id: 'local', label: `手机/本机扫描 (${localTracks.length})`},
                    {id: 'server', label: `个人云服务器 (${serverTracks.length})`},
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setLibraryFilter(tab.id)}
                    className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      libraryFilter === tab.id
                        ? 'bg-white text-[#0A0A0E]'
                        : 'bg-[#14141A] text-[#A2A2B2] hover:text-white border border-white/[0.06]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {displayedLibraryTracks.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.08] bg-[#14141A] p-10 text-center space-y-4">
                  <Disc3 className="w-10 h-10 text-[#686878] mx-auto" />
                  <div>
                    <p className="text-base font-medium text-white">暂无本地或云端无损曲目</p>
                    <p className="mt-1 text-sm text-[#8E8E9E]">
                      点击上方「导入 / 扫描音频」，可直接读取手机或电脑中的 FLAC / WAV / MP3 文件，或上传至个人云服务器。
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScanModalOpen(true)}
                    className="min-h-[44px] px-5 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-sm font-medium text-white cursor-pointer"
                  >
                    立即扫描本地音乐
                  </button>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-2">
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
              )}
            </section>
          )}

          {/* PLAYLISTS MANAGEMENT VIEW */}
          {activeTab === 'playlists' && (
            <section className="space-y-6">
              <div className="flex items-center justify-between gap-4">
                <h1 className="text-2xl font-bold text-white">我的播放列表</h1>
                <button
                  type="button"
                  onClick={() => setCreatePlaylistOpen(true)}
                  className="min-h-[44px] inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold text-[#0A0A0E] whitespace-nowrap shrink-0 cursor-pointer"
                  style={{backgroundColor: 'var(--accent-dynamic)'}}
                >
                  <Plus className="w-4 h-4" />
                  <span>新建歌单</span>
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                {/* Playlist Selector List */}
                <div className="lg:col-span-4 space-y-2">
                  {playlists.map((pl) => {
                    const active = activePlaylist?.id === pl.id;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => setSelectedPlaylistId(pl.id)}
                        className={`w-full min-h-[60px] flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'border-[#E5A93C]/50 bg-white/[0.08]'
                            : 'border-white/[0.06] bg-[#14141A] hover:bg-white/[0.04]'
                        }`}
                      >
                        <div className="min-w-0 pr-3">
                          <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                          <p className="text-xs text-[#8E8E9E] truncate mt-0.5">{pl.description}</p>
                        </div>
                        <span className="text-xs font-mono-num text-[#7C7C8C] shrink-0">
                          {pl.trackIds.length} 首
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Active Playlist Detail */}
                <div className="lg:col-span-8 rounded-2xl border border-white/[0.06] bg-[#14141A] p-4 sm:p-6 space-y-5">
                  {activePlaylist ? (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-white/[0.06]">
                        <div>
                          <h2 className="text-xl font-bold text-white">{activePlaylist.name}</h2>
                          <p className="text-xs text-[#8E8E9E] mt-1">
                            {activePlaylist.description} · 共 {activePlaylist.trackIds.length} 首曲目
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={(activePlaylist.tracksSnapshot || []).length === 0}
                            onClick={() => {
                              const list = activePlaylist.tracksSnapshot || [];
                              if (list[0]) void playTrack(list[0], list);
                            }}
                            className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-xl text-xs font-semibold text-[#0A0A0E] disabled:opacity-40 cursor-pointer"
                            style={{backgroundColor: 'var(--accent-dynamic)'}}
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>播放全部</span>
                          </button>

                          {!activePlaylist.isSystem && (
                            <button
                              type="button"
                              onClick={() => void handleDeletePlaylist(activePlaylist.id)}
                              aria-label="删除歌单"
                              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl border border-white/10 text-[#8E8E9E] hover:text-rose-400 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>

                      {(activePlaylist.tracksSnapshot || []).length === 0 ? (
                        <div className="py-12 text-center text-sm text-[#7C7C8C]">
                          歌单内暂无曲目，可在任意歌曲右侧点击「+」添加歌曲至此歌单。
                        </div>
                      ) : (
                        <div>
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
                      )}
                    </>
                  ) : null}
                </div>
              </div>
            </section>
          )}

          {/* OFFLINE CACHE & ANDROID DEPLOYMENT CENTER */}
          {activeTab === 'offline' && (
            <section className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <h1 className="text-2xl font-bold text-white">离线下载与安卓 PWA 中心</h1>
                  <p className="mt-1 text-sm text-[#8E8E9E] font-mono-num">
                    已缓存 {offlineRecords.length} 首在线歌曲 · 占用手机 IndexedDB {formatBytes(totalOfflineBytes)}
                  </p>
                </div>
                <PWAInstallButton />
              </div>

              {offlineTracks.length === 0 ? (
                <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-10 text-center space-y-2">
                  <HardDriveDownload className="w-9 h-9 text-[#686878] mx-auto" />
                  <p className="text-sm font-medium text-white">暂无离线缓存曲目</p>
                  <p className="text-xs text-[#8E8E9E]">
                    在发现页或云端曲库点击任意歌曲的下载图标，即可把完整无损音频与同步歌词保存至手机本地。
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-2">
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
              )}

              {/* Equalizer Studio Section */}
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

              {/* Self-hosted Cloud Deployment Reference */}
              <div className="rounded-2xl border border-white/[0.06] bg-[#14141A] p-5 space-y-2.5">
                <h3 className="text-sm font-semibold text-white">个人云服务器部署与安卓使用说明</h3>
                <p className="text-xs text-[#A2A2B2] leading-relaxed">
                  1. 在您的 Linux 云服务器设置环境变量 <code className="font-mono-num text-[#E5A93C]">MUSIC_DIR=/您的音乐文件夹</code> 并执行 <code className="font-mono-num text-[#E5A93C]">npm run build &amp;&amp; npm start</code>（建议配合 Nginx + HTTPS 反向代理）。
                </p>
                <p className="text-xs text-[#A2A2B2] leading-relaxed">
                  2. 在安卓手机 Chrome 中访问您的服务器域名，点击页面上的「安装应用」或浏览器菜单「添加到主屏幕」，即可作为全屏独立 App 在锁屏与后台流畅听歌。
                </p>
              </div>
            </section>
          )}
        </main>

        {/* Desktop Right Hi-Fi Studio Dock (1280px+) */}
        <aside className="hidden xl:flex flex-col w-[340px] shrink-0 gap-5 sticky top-6 self-start">
          {/* Mini Turntable Preview */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#14141A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#8E8E9E]">正在播放控制台</span>
              {currentTrack && (
                <button
                  type="button"
                  onClick={() => setNowPlayingOpen(true)}
                  className="inline-flex items-center gap-1 text-xs text-[#E5A93C] hover:underline cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>沉浸歌词舞台</span>
                </button>
              )}
            </div>

            {currentTrack ? (
              <div className="space-y-4">
                <button
                  type="button"
                  onClick={() => setNowPlayingOpen(true)}
                  className="relative w-full aspect-square rounded-2xl overflow-hidden block group cursor-pointer"
                >
                  <CoverArt src={currentTrack.artwork} alt={currentTrack.title} className="w-full h-full" size="xl" />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-transparent flex flex-col justify-end p-4 text-left">
                    <p className="text-base font-semibold text-white truncate">{currentTrack.title}</p>
                    <p className="text-xs text-[#D4D4DC] truncate mt-0.5">{currentTrack.artist}</p>
                    <p className="text-[11px] font-mono-num text-[#A2A2B2] mt-1">
                      {formatAudioSpec(currentTrack)}
                    </p>
                  </div>
                </button>

                {/* Live Mini Lyrics Preview */}
                <div className="rounded-xl bg-[#0A0A0E] border border-white/[0.06] p-3.5 min-h-[76px] flex flex-col justify-center">
                  {lyricsLoading ? (
                    <p className="text-xs text-[#686878]">正在匹配同步歌词...</p>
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
                        <div className="space-y-1">
                          <p className="text-xs font-medium truncate" style={{color: 'var(--accent-dynamic)'}}>
                            {cur?.text}
                          </p>
                          {nxt && <p className="text-xs text-[#686878] truncate">{nxt.text}</p>}
                        </div>
                      );
                    })()
                  ) : (
                    <p className="text-xs text-[#686878]">
                      {lyrics?.instrumental ? '纯音乐演奏曲目' : '暂无同步歌词，点击舞台可查看更多'}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div className="py-10 text-center space-y-2">
                <Disc3 className="w-10 h-10 text-[#585866] mx-auto" />
                <p className="text-xs text-[#8E8E9E]">选择任意曲目开启无损聆听</p>
              </div>
            )}
          </div>

          {/* Active Play Queue */}
          <div className="rounded-2xl border border-white/[0.08] bg-[#14141A] p-4 flex flex-col max-h-[340px]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-white">播放队列 ({queue.length})</span>
              {queue.length > 0 && (
                <button
                  type="button"
                  onClick={() => setQueue([])}
                  className="text-xs text-[#7C7C8C] hover:text-white cursor-pointer"
                >
                  清空
                </button>
              )}
            </div>
            <div className="flex-1 overflow-y-auto space-y-1">
              {queue.length === 0 ? (
                <p className="text-xs text-[#686878] py-4 text-center">播放队列为空</p>
              ) : (
                queue.map((t) => {
                  const active = currentTrack?.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => void playTrack(t)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors cursor-pointer ${
                        active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <div className="w-8 h-8 rounded overflow-hidden shrink-0">
                        <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p
                          className="text-xs font-medium truncate"
                          style={{color: active ? 'var(--accent-dynamic)' : '#F4F4F6'}}
                        >
                          {t.title}
                        </p>
                        <p className="text-[11px] text-[#7C7C8C] truncate">{t.artist}</p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </div>

      {/* Unified Fixed Bottom Dock (Keeps Mobile Fixed Sticky Height <= 108px, under 15% cap!) */}
      <div className="fixed bottom-0 left-0 right-0 z-40 border-t border-white/[0.08] bg-[#111116]/95 backdrop-blur-lg">
        {/* Mini Player Bar */}
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 lg:px-8 h-14 md:h-[72px] flex items-center justify-between gap-3">
          {/* Left: Track Artwork & Title (Click opens full vinyl & lyrics modal) */}
          <button
            type="button"
            onClick={() => currentTrack && setNowPlayingOpen(true)}
            className="flex items-center gap-3 min-w-0 flex-1 md:flex-initial md:w-72 text-left cursor-pointer"
          >
            <div
              className={`w-10 h-10 md:w-12 md:h-12 rounded-full overflow-hidden border border-white/15 shrink-0 ${
                currentTrack && isPlaying ? 'animate-vinyl-spin' : ''
              }`}
            >
              <CoverArt
                src={currentTrack?.artwork}
                alt={currentTrack?.title || '等待播放'}
                className="w-full h-full"
                size="sm"
              />
            </div>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-medium text-white truncate">
                {currentTrack ? currentTrack.title : '点击任意歌曲开始聆听'}
              </p>
              <p className="text-[11px] text-[#8E8E9E] truncate">
                {currentTrack ? `${currentTrack.artist} · ${currentTrack.format}` : '支持在线开源曲库与本地无损'}
              </p>
            </div>
          </button>

          {/* Center: Desktop Progress & Transport */}
          <div className="hidden md:flex flex-col items-center flex-1 max-w-xl gap-1">
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={handlePrev}
                aria-label="上一曲"
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#B4B4C2] hover:text-white cursor-pointer"
              >
                <SkipBack className="w-4 h-4 fill-current" />
              </button>
              <button
                type="button"
                onClick={() => void togglePlayPause()}
                aria-label={isPlaying ? '暂停' : '播放'}
                className="w-10 h-10 rounded-full flex items-center justify-center text-[#0A0A0E] cursor-pointer"
                style={{backgroundColor: 'var(--accent-dynamic)'}}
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
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#B4B4C2] hover:text-white cursor-pointer"
              >
                <SkipForward className="w-4 h-4 fill-current" />
              </button>
            </div>
            <div className="w-full flex items-center gap-2.5">
              <span className="text-[11px] font-mono-num text-[#7C7C8C] w-10 text-right">
                {formatDuration(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={duration > 0 ? duration : 100}
                step={0.1}
                value={Math.min(currentTime, duration > 0 ? duration : 100)}
                onChange={(e) => audioEngine.seek(parseFloat(e.target.value))}
                aria-label="进度条"
                className="flex-1 h-1 accent-[#E5A93C] cursor-pointer"
              />
              <span className="text-[11px] font-mono-num text-[#7C7C8C] w-10">
                {formatDuration(duration)}
              </span>
            </div>
          </div>

          {/* Right: Mobile Quick Controls / Desktop Actions */}
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void togglePlayPause()}
              aria-label={isPlaying ? '暂停' : '播放'}
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-white cursor-pointer"
            >
              {isPlaying ? <Pause className="w-5 h-5 fill-current" /> : <Play className="w-5 h-5 fill-current" />}
            </button>
            <button
              type="button"
              onClick={handleNext}
              aria-label="下一曲"
              className="md:hidden min-w-[44px] min-h-[44px] flex items-center justify-center text-[#B4B4C2] cursor-pointer"
            >
              <SkipForward className="w-5 h-5 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => currentTrack && void handleToggleLike(currentTrack)}
              aria-label="喜欢"
              className="hidden md:flex min-w-[44px] min-h-[44px] items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
            >
              <Heart
                className="w-4 h-4"
                style={
                  currentTrack && likedSet.has(currentTrack.id)
                    ? {color: 'var(--accent-dynamic)', fill: 'var(--accent-dynamic)'}
                    : undefined
                }
              />
            </button>
            <button
              type="button"
              onClick={() => setQueueOpen(true)}
              aria-label="播放队列"
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
            >
              <ListMusic className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => currentTrack && setNowPlayingOpen(true)}
              aria-label="展开歌词与黑胶舞台"
              className="hidden md:flex min-w-[44px] min-h-[44px] items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
            >
              <Sliders className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Bottom Thumb-Zone 4-Tab Bar (52px) */}
        <nav className="grid grid-cols-4 md:hidden border-t border-white/[0.06] h-[52px]">
          {(
            [
              {id: 'discover', label: '发现', Icon: Radio},
              {id: 'library', label: '曲库', Icon: Library},
              {id: 'playlists', label: '歌单', Icon: ListMusic},
              {id: 'offline', label: '离线', Icon: HardDriveDownload},
            ] as const
          ).map(({id, label, Icon}) => {
            const active = activeTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveTab(id)}
                className="flex flex-col items-center justify-center gap-0.5 min-h-[44px] cursor-pointer"
                style={{color: active ? 'var(--accent-dynamic)' : '#8E8E9E'}}
              >
                <Icon className="w-[18px] h-[18px]" />
                <span className="text-[10px] font-medium">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Queue Slide-over Drawer */}
      {queueOpen && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm"
          onClick={() => setQueueOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-[#14141A] border-l border-white/10 h-full p-5 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.06]">
              <h3 className="text-base font-semibold text-white">当前播放队列 ({queue.length})</h3>
              <button
                type="button"
                onClick={() => setQueueOpen(false)}
                className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto py-3 space-y-1">
              {queue.length === 0 ? (
                <p className="text-sm text-[#7C7C8C] text-center py-10">队列暂无曲目</p>
              ) : (
                queue.map((t) => {
                  const active = currentTrack?.id === t.id;
                  return (
                    <div
                      key={t.id}
                      className={`flex items-center gap-3 px-2.5 py-2 rounded-xl ${
                        active ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => void playTrack(t)}
                        className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                      >
                        <div className="w-10 h-10 rounded-lg overflow-hidden shrink-0">
                          <CoverArt src={t.artwork} alt={t.title} className="w-full h-full" size="sm" />
                        </div>
                        <div className="min-w-0">
                          <p
                            className="text-sm font-medium truncate"
                            style={{color: active ? 'var(--accent-dynamic)' : '#F4F4F6'}}
                          >
                            {t.title}
                          </p>
                          <p className="text-xs text-[#8E8E9E] truncate">{t.artist}</p>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => setQueue((prev) => prev.filter((item) => item.id !== t.id))}
                        aria-label="移出队列"
                        className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#686878] hover:text-rose-400 cursor-pointer"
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

      {/* Fullscreen Vinyl & Synced Lyrics Stage */}
      <NowPlayingModal
        open={nowPlayingOpen}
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
        onCyclePlayMode={() => {
          const order: PlayMode[] = ['repeat-all', 'repeat-one', 'shuffle', 'sequence'];
          const next = order[(order.indexOf(playMode) + 1) % order.length];
          setPlayMode(next);
          const labels: Record<PlayMode, string> = {
            'repeat-all': '列表循环',
            'repeat-one': '单曲循环',
            shuffle: '随机播放',
            sequence: '顺序播放',
          };
          showToast(`已切换为：${labels[next]}`);
        }}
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

      {/* Playback Error or Action Toast */}
      {(toastMsg || playbackError) && (
        <div className="fixed top-20 right-4 z-50 max-w-xs rounded-xl border border-white/12 bg-[#1A1A22] px-4 py-3 text-xs text-white shadow-2xl flex items-center justify-between gap-3">
          <span>{playbackError || toastMsg}</span>
          <button
            type="button"
            onClick={() => {
              setPlaybackError(null);
              setToastMsg(null);
            }}
            className="text-[#8E8E9E] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

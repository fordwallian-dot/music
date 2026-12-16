import React, {useMemo, useState} from 'react';
import {
  CheckSquare,
  ChevronRight,
  Download,
  FolderSearch,
  Globe,
  Heart,
  LayoutGrid,
  List,
  ListMusic,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import type {
  OfflineTrackRecord,
  Playlist,
  Track,
  WishlistCandidate,
} from '../types/music';
import {getTrackSourceLabel, PLATFORM_LABELS} from '../utils/musicHelpers';
import {CoverArt} from './CoverArt';

export type MobileLibFilter = 'all' | 'playlists' | 'artists' | 'albums' | 'downloaded';

export interface BrowseCardItem {
  title: string;
  gradient: string;
  cover: string;
  action: () => void;
}

export interface SearchViewProps {
  searchQuery: string;
  searchMode: 'all' | 'artist' | 'title';
  searching: boolean;
  searchResults: Track[] | null;
  musicDir: string;
  mobileSearchInputRef: React.RefObject<HTMLInputElement | null>;
  browseCards: BrowseCardItem[];
  onQueryChange: (val: string) => void;
  onClearSearch: () => void;
  onSearchModeChange: (mode: 'all' | 'artist' | 'title') => void;
  onSearchSubmit: (e: React.FormEvent) => void;
  onRunSearch: (q: string, mode: 'all' | 'artist' | 'title') => void;
  onPlayTrack: (track: Track, list?: Track[], label?: string) => void;
  onOpenScanModal: () => void;
  netSearching: boolean;
  netSearchedQuery: string;
  netCandidates: WishlistCandidate[];
  netSearchMessage: string | null;
  netSearchError: string | null;
  fetchingPlayKeyword: string | null;
  onSearchNetCandidates: (q: string) => void;
  onFetchAndPlayKeyword: (kw: string, candidate?: WishlistCandidate) => void;
  onAddKeywordToWishlist: (kw: string) => void;
  onClearNetSearch: () => void;
  onRemoveTrack?: (track: Track) => void | Promise<void>;
  renderTrackTableHeader: () => React.ReactNode;
  renderTrackList: (
    tracks: Track[],
    opts: {
      label: string;
      list?: Track[];
      withHeader?: boolean;
      withCategory?: boolean;
      offset?: number;
      compact?: boolean;
      removeLabel?: string;
      canRemove?: (track: Track) => boolean;
      onRemove?: (track: Track) => void | Promise<void>;
    }
  ) => React.ReactNode;
}

export const SearchView: React.FC<SearchViewProps> = ({
  searchQuery,
  searchMode,
  searching,
  searchResults,
  musicDir,
  mobileSearchInputRef,
  browseCards,
  onQueryChange,
  onClearSearch,
  onSearchModeChange,
  onSearchSubmit,
  onRunSearch,
  onPlayTrack,
  onOpenScanModal,
  netSearching,
  netSearchedQuery,
  netCandidates,
  netSearchMessage,
  netSearchError,
  fetchingPlayKeyword,
  onSearchNetCandidates,
  onFetchAndPlayKeyword,
  onAddKeywordToWishlist,
  onClearNetSearch,
  onRemoveTrack,
  renderTrackTableHeader,
  renderTrackList,
}) => {
  return (
    <section className="space-y-5">
      <div className="space-y-3">
        <h1 className="vp-page-title">搜索</h1>

        <form onSubmit={onSearchSubmit} className="md:hidden vp-search w-full">
          <Search className="w-[18px] h-[18px] vp-t3 shrink-0" />
          <input
            ref={mobileSearchInputRef}
            type="text"
            value={searchQuery}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="搜索歌曲、歌手、专辑或全网抓取..."
            aria-label="搜索歌曲、歌手、专辑"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={onClearSearch}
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

        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {id: 'all', label: '全部'},
              {id: 'artist', label: '歌手'},
              {id: 'title', label: '歌名'},
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onSearchModeChange(m.id);
                if (searchQuery.trim()) onRunSearch(searchQuery, m.id);
              }}
              className={`vp-chip ${searchMode === m.id ? 'vp-chip-active' : ''}`}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>

      {searchResults === null ? (
        <div className="space-y-4">
          <h2 className="vp-section-title vp-section-bar">分类浏览</h2>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
            {browseCards.map((card) => (
              <button
                key={card.title}
                type="button"
                onClick={card.action}
                className="relative h-28 sm:h-32 rounded-[20px] p-4 text-left overflow-hidden cursor-pointer group hover:scale-[1.02] transition-transform"
                style={{background: card.gradient, boxShadow: 'var(--vp-shadow)'}}
              >
                <span className="relative z-10 text-base sm:text-lg font-bold text-white leading-snug block max-w-[70%]">
                  {card.title}
                </span>
                <img
                  src={card.cover}
                  alt=""
                  className="absolute -right-3 -bottom-3 w-20 h-20 rounded-xl object-cover shadow-xl rotate-[20deg] group-hover:rotate-[14deg] transition-transform"
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        </div>
      ) : searching ? (
        <div className="vp-card p-10 flex items-center justify-center gap-2 text-sm vp-t2">
          <Loader2 className="w-4 h-4 animate-spin vp-pt" />
          <span>正在检索本地、云服务器与公开音乐源...</span>
        </div>
      ) : searchResults.length === 0 ? (
        <div className="space-y-4">
          <div className="vp-card p-8 sm:p-10 text-center space-y-3">
            <div
              className="w-14 h-14 rounded-full flex items-center justify-center mx-auto vp-pt"
              style={{background: 'var(--vp-soft)'}}
            >
              <Search className="w-6 h-6" />
            </div>
            <p className="text-base font-semibold vp-t1">
              本地与云端曲库暂未收录「{searchQuery}」
            </p>
            <p className="text-xs vp-t2 max-w-lg mx-auto leading-relaxed">
              可直接从全网无损音源一键抓取并播放，或将音频放入服务器目录{' '}
              <span className="font-mono-num vp-pt">{musicDir || '/var/www/music'}</span>{' '}
              后自动索引。
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {searchQuery.trim() && (
                <>
                  <button
                    type="button"
                    disabled={Boolean(fetchingPlayKeyword)}
                    onClick={() => onFetchAndPlayKeyword(searchQuery)}
                    className="vp-btn vp-btn-primary vp-btn-sm"
                  >
                    {fetchingPlayKeyword === searchQuery.trim() ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    一键抓取并播放
                  </button>
                  <button
                    type="button"
                    disabled={netSearching}
                    onClick={() => onSearchNetCandidates(searchQuery)}
                    className="vp-btn vp-btn-soft vp-btn-sm"
                  >
                    {netSearching ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 vp-pt" />
                    )}
                    搜索全网候选
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddKeywordToWishlist(searchQuery)}
                    className="vp-btn vp-btn-outline vp-btn-sm"
                  >
                    加入心愿单
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onOpenScanModal}
                className="vp-btn vp-btn-ghost vp-btn-sm"
              >
                导入本地音频
              </button>
            </div>
          </div>

          {(netSearching || netSearchError || netSearchMessage || netCandidates.length > 0) && (
            <div className="vp-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold vp-t1 truncate">
                    全网音源搜索结果 {netSearchedQuery ? `· 「${netSearchedQuery}」` : ''}
                  </p>
                  {netSearchMessage && <p className="text-xs vp-t2 mt-0.5">{netSearchMessage}</p>}
                  {netSearchError && (
                    <p className="text-xs mt-0.5" style={{color: 'var(--vp-danger)'}}>
                      {netSearchError}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={onClearNetSearch}
                  aria-label="关闭全网候选"
                  className="vp-icon-btn w-8 h-8"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {netSearching ? (
                <div className="py-5 flex items-center justify-center gap-2 text-xs vp-t2">
                  <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                  <span>正在检索全网无损音源...</span>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {netCandidates.slice(0, 8).map((cand, i) => {
                    const kw = cand.title || netSearchedQuery;
                    const busy = fetchingPlayKeyword === kw;
                    return (
                      <div
                        key={`${cand.source}_${cand.index}_${i}`}
                        className="vp-card-flat px-3 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs sm:text-sm font-medium vp-t1 truncate">{cand.title}</p>
                          <p className="text-[11px] vp-t2 truncate">
                            {cand.source} · {cand.format} · {cand.size} · {cand.duration}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(fetchingPlayKeyword)}
                          onClick={() => onFetchAndPlayKeyword(kw, cand)}
                          className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                          style={{minHeight: '32px'}}
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Play className="w-3.5 h-3.5 fill-current" />
                          )}
                          抓取并播放
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-5 space-y-3">
              <h2 className="vp-section-title vp-section-bar">最佳匹配</h2>
              <div
                onClick={() => onPlayTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPlayTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`);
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
                  <div className="min-w-0 flex-1 pr-4">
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
                        onPlayTrack(searchResults[0], searchResults, `搜索「${searchQuery}」`);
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
                  removeLabel: '删除歌曲',
                  canRemove: (t) => t.source === 'server' || t.source === 'local',
                  onRemove: onRemoveTrack,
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
                  removeLabel: '删除歌曲',
                  canRemove: (t) => t.source === 'server' || t.source === 'local',
                  onRemove: onRemoveTrack,
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};

export interface LibraryViewProps {
  serverTracks: Track[];
  localTracks: Track[];
  offlineTracks: Track[];
  offlineRecords: OfflineTrackRecord[];
  playlists: Playlist[];
  groupedPlaylists: Array<[string, Playlist[]]>;
  albumCollections: Array<{album: string; artist: string; tracks: Track[]; cover?: string}>;
  artistCollections: Array<{artist: string; tracks: Track[]; cover?: string}>;
  displayedLibraryTracks: Track[];
  mobileLibFilter: MobileLibFilter;
  libraryFilter: 'all' | 'local' | 'server';
  libraryView: 'list' | 'grid';
  scanning: boolean;
  musicDir: string;
  onChangeMobileLibFilter: (f: MobileLibFilter) => void;
  onChangeLibraryFilter: (f: 'all' | 'local' | 'server') => void;
  onChangeLibraryView: (v: 'list' | 'grid') => void;
  onRescanServer: () => void;
  onOpenScanModal: () => void;
  onOpenCreatePlaylist: () => void;
  onOpenExternalImport: () => void;
  onOpenWishlist: () => void;
  onOpenPlaylist: (id: string) => void;
  onOpenAlbum: (albumName: string) => void;
  onSearchArtist: (artist: string) => void;
  onOpenOfflineTab: () => void;
  onRemoveLibraryTrack: (track: Track) => void | Promise<void>;
  onBatchRemoveLibraryTracks: (tracks: Track[]) => void | Promise<void>;
  renderTrackTableHeader: () => React.ReactNode;
  renderTrackList: (
    tracks: Track[],
    opts: {
      label: string;
      list?: Track[];
      withHeader?: boolean;
      withCategory?: boolean;
      offset?: number;
      compact?: boolean;
      removeLabel?: string;
      canRemove?: (track: Track) => boolean;
      onRemove?: (track: Track) => void | Promise<void>;
      selectable?: boolean;
      selectedIds?: Set<string>;
      onToggleSelect?: (track: Track) => void;
    }
  ) => React.ReactNode;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  serverTracks,
  localTracks,
  offlineTracks,
  playlists,
  groupedPlaylists,
  albumCollections,
  artistCollections,
  displayedLibraryTracks,
  mobileLibFilter,
  libraryFilter,
  libraryView,
  scanning,
  musicDir,
  onChangeMobileLibFilter,
  onChangeLibraryFilter,
  onChangeLibraryView,
  onRescanServer,
  onOpenScanModal,
  onOpenCreatePlaylist,
  onOpenExternalImport,
  onOpenWishlist,
  onOpenPlaylist,
  onOpenAlbum,
  onSearchArtist,
  onOpenOfflineTab,
  onRemoveLibraryTrack,
  onBatchRemoveLibraryTracks,
  renderTrackTableHeader,
  renderTrackList,
}) => {
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const deletableTracks = useMemo(
    () => displayedLibraryTracks.filter((t) => t.source === 'server' || t.source === 'local'),
    [displayedLibraryTracks]
  );

  const selectedTracks = useMemo(
    () => deletableTracks.filter((t) => selectedIds.has(t.id)),
    [deletableTracks, selectedIds]
  );

  const toggleSelectTrack = (track: Track) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(track.id)) next.delete(track.id);
      else next.add(track.id);
      return next;
    });
  };
  return (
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
            onClick={onRescanServer}
            disabled={scanning}
            aria-label="刷新云服务器目录"
            title="刷新云服务器目录"
            className="vp-icon-btn vp-icon-btn-soft"
          >
            <RefreshCw className={`w-[18px] h-[18px] ${scanning ? 'animate-spin vp-pt' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onOpenExternalImport}
            aria-label="导入他站歌单"
            title="导入他站歌单"
            className="vp-icon-btn vp-icon-btn-soft"
          >
            <Globe className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={onOpenScanModal}
            aria-label="导入音频"
            title="导入音频"
            className="vp-icon-btn vp-icon-btn-soft"
          >
            <FolderSearch className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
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
              onClick={() => onChangeMobileLibFilter(chip.id)}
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
            onClick={() => onChangeLibraryView('grid')}
            aria-label="网格视图"
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              libraryView === 'grid' ? 'vp-bg-soft vp-pt' : 'vp-t3 hover:vp-pt'
            }`}
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onChangeLibraryView('list')}
            aria-label="列表视图"
            className={`w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
              libraryView === 'list' ? 'vp-bg-soft vp-pt' : 'vp-t3 hover:vp-pt'
            }`}
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 歌单分类分组 */}
      {(mobileLibFilter === 'all' || mobileLibFilter === 'playlists') && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="vp-section-title vp-section-bar">我的分类歌单</h2>
            <button
              type="button"
              onClick={onOpenExternalImport}
              className="text-xs font-semibold vp-pt inline-flex items-center gap-1 cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5" />
              导入他站歌单
            </button>
          </div>
          {groupedPlaylists.map(([cat, list]) => (
            <div key={cat} className="space-y-2">
              <p className="text-xs font-semibold vp-t2 px-1">
                {cat} · {list.length} 个歌单
              </p>
              {libraryView === 'grid' ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {list.map((pl) => {
                    const isFav = pl.id === 'favorites';
                    const pendingCnt = (pl.pendingEntries || []).filter((e) => e.status !== 'downloaded').length;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => onOpenPlaylist(pl.id)}
                        className="vp-media-card"
                      >
                        <div className="vp-cover aspect-square mb-2.5">
                          {isFav ? (
                            <span
                              className="w-full h-full flex items-center justify-center text-white"
                              style={{background: 'var(--vp-btn-grad)'}}
                            >
                              <Heart className="w-9 h-9 fill-current" />
                            </span>
                          ) : (
                            <CoverArt
                              src={pl.coverUrl || pl.tracksSnapshot?.[0]?.artwork}
                              alt={pl.name}
                              className="w-full h-full"
                              size="lg"
                            />
                          )}
                          {pl.sourcePlatform && pl.sourcePlatform !== 'manual' && (
                            <span
                              className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold text-white"
                              style={{background: 'rgba(15, 11, 24, 0.68)'}}
                            >
                              {PLATFORM_LABELS[pl.sourcePlatform] || pl.sourcePlatform}
                            </span>
                          )}
                        </div>
                        <p className="text-sm font-medium vp-t1 truncate">{pl.name}</p>
                        <p className="mt-0.5 text-[11px] vp-t2 truncate">
                          {pl.trackIds.length} 首已入库
                          {pendingCnt > 0 ? ` · ${pendingCnt} 首待抓` : ''}
                        </p>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="vp-card p-1.5">
                  {list.map((pl) => {
                    const isFav = pl.id === 'favorites';
                    const pendingCnt = (pl.pendingEntries || []).filter((e) => e.status !== 'downloaded').length;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => onOpenPlaylist(pl.id)}
                        className="w-full flex items-center gap-3 p-2 rounded-[16px] text-left hover:bg-[var(--vp-surface-2)] transition-colors cursor-pointer"
                      >
                        <div className="vp-cover w-12 h-12 shrink-0">
                          {isFav ? (
                            <span
                              className="w-full h-full flex items-center justify-center text-white"
                              style={{background: 'var(--vp-btn-grad)'}}
                            >
                              <Heart className="w-5 h-5 fill-current" />
                            </span>
                          ) : (
                            <CoverArt
                              src={pl.coverUrl || pl.tracksSnapshot?.[0]?.artwork}
                              alt={pl.name}
                              className="w-full h-full"
                              size="sm"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium vp-t1 truncate">{pl.name}</p>
                          <p className="mt-0.5 text-[11px] vp-t2 truncate">
                            {pl.trackIds.length} 首已入库
                            {pendingCnt > 0 ? ` · ${pendingCnt} 首待抓` : ''}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* 艺人 */}
      {mobileLibFilter === 'artists' && (
        <div className="space-y-3">
          <h2 className="vp-section-title vp-section-bar">
            艺人 <span className="text-[11px] font-normal vp-t3">共 {artistCollections.length} 位</span>
          </h2>
          {artistCollections.length === 0 ? (
            <div className="vp-card p-8 text-center text-xs vp-t2">曲库中暂无艺人信息</div>
          ) : libraryView === 'grid' ? (
            <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-4">
              {artistCollections.map((a) => (
                <button
                  key={a.artist}
                  type="button"
                  onClick={() => onSearchArtist(a.artist)}
                  className="flex flex-col items-center text-center cursor-pointer group"
                >
                  <span className="block w-full aspect-square max-w-[132px] rounded-full overflow-hidden mb-2 shadow-[var(--vp-shadow)] ring-2 ring-transparent group-hover:ring-[var(--vp-primary)] transition-all">
                    <CoverArt src={a.cover} alt={a.artist} className="w-full h-full" size="lg" />
                  </span>
                  <span className="text-xs sm:text-sm font-medium vp-t1 truncate max-w-full">
                    {a.artist}
                  </span>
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
                  onClick={() => onSearchArtist(a.artist)}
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
            专辑 <span className="text-[11px] font-normal vp-t3">共 {albumCollections.length} 张</span>
          </h2>
          {albumCollections.length === 0 ? (
            <div className="vp-card p-8 text-center text-xs vp-t2">曲库中暂无专辑信息</div>
          ) : libraryView === 'grid' ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {albumCollections.map((alb) => (
                <button
                  key={alb.album}
                  type="button"
                  onClick={() => onOpenAlbum(alb.album)}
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
                  onClick={() => onOpenAlbum(alb.album)}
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

      {/* 已下载 */}
      {mobileLibFilter === 'downloaded' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="vp-section-title vp-section-bar">
              已下载 <span className="text-[11px] font-normal vp-t3">共 {offlineTracks.length} 首</span>
            </h2>
            <button
              type="button"
              onClick={onOpenOfflineTab}
              className="text-xs font-semibold vp-pt inline-flex items-center gap-0.5 cursor-pointer"
            >
              管理离线缓存
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {offlineTracks.length === 0 ? (
            <div className="vp-card p-8 text-center text-xs vp-t2">
              还没有离线缓存，可在任意歌曲右侧点击下载图标保存到本机
            </div>
          ) : (
            <div className="vp-card p-1.5 sm:p-2">
              {renderTrackTableHeader()}
              {renderTrackList(offlineTracks, {label: '离线缓存曲库', list: offlineTracks})}
            </div>
          )}
        </div>
      )}

      {/* 全部曲目 */}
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
                  onClick={() => onChangeLibraryFilter(tab.id)}
                  className={`vp-chip ${libraryFilter === tab.id ? 'vp-chip-active' : ''}`}
                >
                  {tab.label}
                </button>
              ))}
              <button type="button" onClick={onOpenScanModal} className="vp-chip">
                <Plus className="w-3.5 h-3.5 vp-pt" />
                上传 / 添加歌曲
              </button>
              <button type="button" onClick={onOpenWishlist} className="vp-chip">
                <ListMusic className="w-3.5 h-3.5" />
                心愿单抓歌
              </button>
              {deletableTracks.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setBatchMode((v) => {
                      if (v) setSelectedIds(new Set());
                      return !v;
                    });
                  }}
                  className={`vp-chip ${batchMode ? 'vp-chip-active' : ''}`}
                >
                  <CheckSquare className="w-3.5 h-3.5" />
                  {batchMode ? '退出管理' : '批量删除'}
                </button>
              )}
            </div>
          </div>

          {batchMode && deletableTracks.length > 0 && (
            <div
              className="vp-card-flat px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2"
              style={{border: '1px solid color-mix(in srgb, var(--vp-primary) 30%, var(--vp-border))'}}
            >
              <div className="flex items-center gap-3 text-xs">
                <span className="font-semibold vp-t1">
                  已选 {selectedTracks.length} / {deletableTracks.length} 首
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set(deletableTracks.map((t) => t.id)))}
                  className="font-semibold vp-pt hover:underline cursor-pointer"
                >
                  全选
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds(new Set())}
                  className="vp-t2 hover:vp-t1 cursor-pointer"
                >
                  清空选择
                </button>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={selectedTracks.length === 0}
                  onClick={() => {
                    void Promise.resolve(onBatchRemoveLibraryTracks(selectedTracks)).then(() => {
                      setSelectedIds(new Set());
                      setBatchMode(false);
                    });
                  }}
                  className="vp-btn vp-btn-sm rounded-full disabled:opacity-45"
                  style={{background: 'var(--vp-danger)', color: '#fff'}}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>删除所选 ({selectedTracks.length})</span>
                </button>
              </div>
            </div>
          )}

          {displayedLibraryTracks.length === 0 ? (
            <div className="vp-card p-8 text-center space-y-3">
              <Server className="w-9 h-9 vp-t3 mx-auto" />
              <p className="text-sm font-semibold vp-t1">当前目录暂无无损曲目</p>
              <p className="text-xs vp-t2 max-w-md mx-auto leading-relaxed">
                将 FLAC / MP3 放入服务器{' '}
                <span className="font-mono-num vp-pt">{musicDir || '/var/www/music'}</span>{' '}
                后点击刷新目录，或直接导入本机音频。
              </p>
              <button
                type="button"
                onClick={onOpenScanModal}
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
                canRemove: (t) => t.source === 'server' || t.source === 'local',
                removeLabel: '删除曲目',
                onRemove: onRemoveLibraryTrack,
                selectable: batchMode,
                selectedIds,
                onToggleSelect: toggleSelectTrack,
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};

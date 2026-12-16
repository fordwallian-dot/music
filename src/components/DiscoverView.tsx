import React, {useMemo, useState} from 'react';
import {
  CheckSquare,
  Download,
  Globe,
  HardDriveDownload,
  History,
  ListMusic,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ExternalPlatformTag,
  ExternalPlaylistDetail,
  ExternalPlaylistSearchItem,
  ExternalPlaylistSearchPlatform,
  Playlist,
  Track,
  WishlistCandidate,
} from '../types/music';
import {
  DISCOVER_PLATFORMS,
  getTimeGreeting,
  PLATFORM_LABELS,
} from '../utils/musicHelpers';
import {CoverArt} from './CoverArt';
import {formatDuration} from './TrackRow';

export interface BannerSlide {
  id: string;
  kind: 'photo' | 'feature';
  eyebrow: string;
  title: string;
  subtitle: string;
  cover: string;
  cta: string;
  onPlay: () => void;
}

interface AlbumCollection {
  album: string;
  artist: string;
  tracks: Track[];
  cover?: string;
}

interface ArtistCollection {
  artist: string;
  tracks: Track[];
  cover?: string;
}

export interface DiscoverViewProps {
  bannerSlides: BannerSlide[];
  activeBannerIdx: number;
  onSelectBanner: (index: number) => void;
  selectedGenre: string;
  onClearGenre: () => void;
  discoverPlatform: ExternalPlaylistSearchPlatform;
  onSelectDiscoverPlatform: (platform: ExternalPlaylistSearchPlatform) => void;
  discoverTags: ExternalPlatformTag[];
  discoverTag: ExternalPlatformTag;
  onSelectDiscoverTag: (tag: ExternalPlatformTag) => void;
  loadingDiscoverTags: boolean;
  discoverPlaylists: ExternalPlaylistSearchItem[];
  loadingDiscoverPlaylists: boolean;
  expandedDiscoverItem: ExternalPlaylistSearchItem | null;
  expandedDiscoverDetail: ExternalPlaylistDetail | null;
  loadingDiscoverDetail: boolean;
  importingDiscoverPlaylist: boolean;
  onOpenDiscoverPlaylist: (item: ExternalPlaylistSearchItem) => void;
  onCloseExpandedDiscover: () => void;
  onQuickImportDiscoverPlaylist: (detail: ExternalPlaylistDetail, startFetch: boolean) => void;
  findMatchedLibraryTrack: (title: string, artist: string) => Track | undefined;
  discoverCategoryPlaylists: Playlist[];
  onOpenPlaylist: (playlistId: string) => void;
  recommendations: Track[];
  albumCollections: AlbumCollection[];
  selectedAlbum: string | null;
  onSelectAlbum: (album: string | null) => void;
  shelfArtistCollections: ArtistCollection[];
  serverTracks: Track[];
  discoverFilteredTracks: Track[];
  discoverLoading: boolean;
  discoverError: boolean;
  onReloadDiscover: () => void;
  librarySearchQuery: string;
  onLibrarySearchChange: (q: string) => void;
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
  onOpenMobileSearch: () => void;
  onOpenWishlist: () => void;
  onOpenExternalImport: () => void;
  onGoToRecent: () => void;
  onOpenOffline: () => void;
  onOpenEq: () => void;
  onReshuffleRadio: () => void;
  onArtistSearch: (artist: string) => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, list?: Track[], label?: string) => void;
  onQuickPlay?: () => void;
  onRemoveServerTrack?: (track: Track) => void | Promise<void>;
  onBatchRemoveServerTracks?: (tracks: Track[]) => void | Promise<void>;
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

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  bannerSlides,
  activeBannerIdx,
  onSelectBanner,
  selectedGenre,
  onClearGenre,
  discoverPlatform,
  onSelectDiscoverPlatform,
  discoverTags,
  discoverTag,
  onSelectDiscoverTag,
  loadingDiscoverTags,
  discoverPlaylists,
  loadingDiscoverPlaylists,
  expandedDiscoverItem,
  expandedDiscoverDetail,
  loadingDiscoverDetail,
  importingDiscoverPlaylist,
  onOpenDiscoverPlaylist,
  onCloseExpandedDiscover,
  onQuickImportDiscoverPlaylist,
  findMatchedLibraryTrack,
  discoverCategoryPlaylists,
  onOpenPlaylist,
  recommendations,
  albumCollections,
  selectedAlbum,
  onSelectAlbum,
  shelfArtistCollections,
  serverTracks,
  discoverFilteredTracks,
  discoverLoading,
  discoverError,
  onReloadDiscover,
  librarySearchQuery,
  onLibrarySearchChange,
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
  onOpenMobileSearch,
  onOpenWishlist,
  onOpenExternalImport,
  onGoToRecent,
  onOpenOffline,
  onOpenEq,
  onReshuffleRadio,
  onArtistSearch,
  currentTrack,
  isPlaying,
  onPlayTrack,
  onQuickPlay,
  onRemoveServerTrack,
  onBatchRemoveServerTracks,
  renderTrackTableHeader,
  renderTrackList,
}) => {
  const [batchMode, setBatchMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const deletableTracks = useMemo(
    () => discoverFilteredTracks.filter((t) => t.source === 'server' || t.source === 'local'),
    [discoverFilteredTracks]
  );

  const selectedTracks = useMemo(
    () => deletableTracks.filter((t) => selectedIds.has(t.id)),
    [deletableTracks, selectedIds]
  );

  const handleToggleSelect = (track: Track) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(track.id)) next.delete(track.id);
      else next.add(track.id);
      return next;
    });
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* 移动端搜索入口 */}
      <div className="md:hidden">
        <button
          type="button"
          onClick={onOpenMobileSearch}
          aria-label="搜索歌曲、歌手、专辑"
          className="vp-search w-full text-left cursor-pointer"
        >
          <Search className="w-[18px] h-[18px] vp-t3 shrink-0" />
          <span className="flex-1 text-sm vp-t3 truncate">搜索歌曲、歌手、专辑或全网抓歌...</span>
        </button>
      </div>

      {/* 问候 + 立即播放 */}
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="vp-page-title truncate">{getTimeGreeting()}，本地听众</h1>
          <p className="mt-0.5 text-xs vp-t2 truncate">
            在 VinyPulse 探索跨平台歌单与无损曲库
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            if (onQuickPlay) {
              onQuickPlay();
              return;
            }
            const pool = serverTracks.length > 0 ? serverTracks : recommendations;
            if (pool[0]) {
              onPlayTrack(pool[0], pool, serverTracks.length > 0 ? '云服务器曲库' : '每日推荐');
            }
          }}
          className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
        >
          <Play className="w-3.5 h-3.5 fill-current" />
          <span>立即播放</span>
        </button>
      </div>

      {/* 音乐平台动态歌单发现（置顶） */}
      <section className="vp-card p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="vp-section-title vp-section-bar">平台推荐歌单</h2>
            <span className="text-[11px] vp-t3 hidden sm:inline">
              随所选音乐平台实时拉取分类标签与榜单歌单
            </span>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onGoToRecent}
              className="vp-chip"
            >
              <History className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">曲库精选</span>
            </button>
            <button
              type="button"
              onClick={onOpenExternalImport}
              className="vp-chip"
            >
              <Globe className="w-3.5 h-3.5 vp-pt" />
              <span>链接/搜索导入</span>
            </button>
          </div>
        </div>

        {/* 平台切换条 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          {DISCOVER_PLATFORMS.map((pf) => {
            const active = discoverPlatform === pf.id;
            return (
              <button
                key={pf.id}
                type="button"
                data-pill-active={active ? 'true' : undefined}
                onClick={() => onSelectDiscoverPlatform(pf.id)}
                className={`vp-chip ${active ? 'vp-chip-active' : ''}`}
              >
                {pf.label}
              </button>
            );
          })}
        </div>

        {/* 动态平台分类标签条 */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          {loadingDiscoverTags ? (
            <span className="inline-flex items-center gap-1.5 text-xs vp-t2 py-1">
              <Loader2 className="w-3.5 h-3.5 animate-spin vp-pt" />
              正在拉取平台分类标签...
            </span>
          ) : (
            discoverTags.map((tag) => {
              const active = discoverTag.id === tag.id && discoverTag.name === tag.name;
              return (
                <button
                  key={`${tag.id}_${tag.name}`}
                  type="button"
                  onClick={() => onSelectDiscoverTag(tag)}
                  className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                    active ? 'vp-bg-soft vp-pt font-semibold' : 'vp-t2 hover:bg-[var(--vp-surface-2)]'
                  }`}
                  style={{
                    border: active
                      ? '1px solid color-mix(in srgb, var(--vp-primary) 40%, transparent)'
                      : '1px solid var(--vp-border)',
                  }}
                >
                  {tag.name}
                </button>
              );
            })
          )}
        </div>

        {/* 平台动态歌单横向书架 */}
        {loadingDiscoverPlaylists ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs vp-t2">
            <Loader2 className="w-4 h-4 animate-spin vp-pt" />
            <span>
              正在获取 {DISCOVER_PLATFORMS.find((p) => p.id === discoverPlatform)?.label || '平台'} ·{' '}
              {discoverTag.name} 歌单...
            </span>
          </div>
        ) : discoverPlaylists.length === 0 ? (
          <div className="vp-card-flat p-6 text-center text-xs vp-t2">
            当前平台标签暂无返回歌单，请切换其他标签或点击右上角「链接/搜索导入」。
          </div>
        ) : (
          <div className="vp-shelf">
            {discoverPlaylists.map((item) => {
              const isExpanded =
                expandedDiscoverItem?.id === item.id && expandedDiscoverItem?.platform === item.platform;
              return (
                <button
                  key={`${item.platform}_${item.id}`}
                  type="button"
                  onClick={() => onOpenDiscoverPlaylist(item)}
                  className={`vp-media-card w-[144px] sm:w-[164px] shrink-0 group ${
                    isExpanded ? 'ring-2 ring-[var(--vp-primary)]' : ''
                  }`}
                >
                  <div className="vp-cover aspect-square mb-2.5">
                    <CoverArt src={item.coverUrl} alt={item.name} className="w-full h-full" size="lg" />
                    <span
                      className="absolute top-2 left-2 px-2 py-0.5 rounded-full text-[10px] font-semibold text-white"
                      style={{background: 'rgba(15, 11, 24, 0.68)', backdropFilter: 'blur(6px)'}}
                    >
                      {PLATFORM_LABELS[item.platform] || item.platform}
                    </span>
                  </div>
                  <p className={`text-sm font-medium truncate ${isExpanded ? 'vp-pt' : 'vp-t1'}`}>
                    {item.name}
                  </p>
                  <p className="mt-0.5 text-[11px] vp-t2 truncate">
                    {item.creator || item.tag || '精选歌单'}
                    {item.trackCount > 0 ? ` · ${item.trackCount} 首` : ''}
                  </p>
                </button>
              );
            })}
          </div>
        )}

        {/* 展开平台歌单预览 & 导入 / 点播 */}
        {expandedDiscoverItem && (
          <div
            className="vp-card-flat p-4 space-y-3"
            style={{border: '1px solid var(--vp-border)'}}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="vp-cover w-12 h-12 shrink-0">
                  <CoverArt
                    src={expandedDiscoverDetail?.coverUrl || expandedDiscoverItem.coverUrl}
                    alt={expandedDiscoverItem.name}
                    className="w-full h-full"
                    size="sm"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold vp-t1 truncate">
                    {expandedDiscoverDetail?.name || expandedDiscoverItem.name}
                  </p>
                  <p className="text-[11px] vp-t2 truncate">
                    {PLATFORM_LABELS[expandedDiscoverItem.platform] || expandedDiscoverItem.platform}
                    {expandedDiscoverDetail
                      ? ` · ${expandedDiscoverDetail.tracks.length} 首曲目 · 建议分类「${expandedDiscoverDetail.suggestedCategory}」`
                      : ' · 正在读取歌单详情...'}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {expandedDiscoverDetail && (
                  <>
                    <button
                      type="button"
                      disabled={importingDiscoverPlaylist}
                      onClick={() => onQuickImportDiscoverPlaylist(expandedDiscoverDetail, false)}
                      className="vp-btn vp-btn-soft vp-btn-sm"
                    >
                      {importingDiscoverPlaylist ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ListMusic className="w-3.5 h-3.5 vp-pt" />
                      )}
                      仅导入歌单
                    </button>
                    <button
                      type="button"
                      disabled={importingDiscoverPlaylist}
                      onClick={() => onQuickImportDiscoverPlaylist(expandedDiscoverDetail, true)}
                      className="vp-btn vp-btn-primary vp-btn-sm"
                    >
                      <Download className="w-3.5 h-3.5" />
                      导入并全自动抓歌
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={onCloseExpandedDiscover}
                  aria-label="收起歌单详情"
                  className="vp-icon-btn w-8 h-8"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {loadingDiscoverDetail ? (
              <div className="py-5 flex items-center justify-center gap-2 text-xs vp-t2">
                <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                <span>正在解析歌单曲目列表...</span>
              </div>
            ) : expandedDiscoverDetail ? (
              <div className="max-h-[280px] overflow-y-auto space-y-1 pr-1">
                {expandedDiscoverDetail.tracks.map((tr, idx) => {
                  const matched = findMatchedLibraryTrack(tr.title, tr.artist);
                  const isFetching = fetchingPlayKeyword === tr.keyword;
                  const active = matched && currentTrack?.id === matched.id;
                  return (
                    <div
                      key={`${tr.keyword}_${idx}`}
                      className="flex items-center gap-2.5 px-2.5 py-2 rounded-[12px] hover:bg-[var(--vp-surface)] transition-colors"
                    >
                      <span className="w-6 text-center text-[11px] font-mono-num vp-t3 shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={`text-xs font-medium truncate ${active ? 'vp-pt' : 'vp-t1'}`}>
                          {tr.title}
                        </p>
                        <p className="text-[11px] vp-t2 truncate">
                          {tr.artist}
                          {tr.album ? ` · ${tr.album}` : ''}
                        </p>
                      </div>
                      {tr.duration ? (
                        <span className="hidden sm:inline text-[11px] font-mono-num vp-t3 shrink-0">
                          {formatDuration(tr.duration)}
                        </span>
                      ) : null}
                      {matched ? (
                        <button
                          type="button"
                          onClick={() => onPlayTrack(matched, serverTracks, expandedDiscoverDetail.name)}
                          className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                          style={{minHeight: '30px', padding: '0 10px'}}
                        >
                          {active && isPlaying ? (
                            <Pause className="w-3 h-3 fill-current vp-pt" />
                          ) : (
                            <Play className="w-3 h-3 fill-current vp-pt" />
                          )}
                          播放
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={Boolean(fetchingPlayKeyword)}
                          onClick={() => onFetchAndPlayKeyword(tr.keyword)}
                          className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                          style={{minHeight: '30px', padding: '0 10px'}}
                        >
                          {isFetching ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Download className="w-3 h-3" />
                          )}
                          抓取播放
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* 氛围 Banner 轮播 */}
      <div
        className="relative rounded-[24px] overflow-hidden"
        style={{
          aspectRatio: '2.3 / 1',
          boxShadow: 'var(--vp-shadow-lg)',
          background: 'var(--vp-surface-3)',
        }}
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
                    <CoverArt src={slide.cover} alt={slide.title} className="w-full h-full" size="lg" />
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
                onClick={() => onSelectBanner(index)}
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
              run: onOpenWishlist,
            },
            {
              id: 'import',
              label: '他站歌单',
              caption: '平台导入',
              Icon: Globe,
              tone: 'accent',
              run: onOpenExternalImport,
            },
            {
              id: 'downloads',
              label: '下载管理',
              caption: '离线畅听',
              Icon: HardDriveDownload,
              tone: 'primary',
              run: onOpenOffline,
            },
            {
              id: 'eq',
              label: '均衡器',
              caption: '专属音效',
              Icon: Sliders,
              tone: 'accent',
              run: onOpenEq,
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
              className="w-10 h-10 rounded-[14px] flex items-center justify-center shrink-0 mb-0.5"
              style={{
                background:
                  tone === 'primary'
                    ? 'var(--vp-soft)'
                    : 'color-mix(in srgb, var(--vp-accent) 16%, transparent)',
                color: tone === 'primary' ? 'var(--vp-primary)' : 'var(--vp-accent)',
              }}
            >
              <Icon className="w-[18px] h-[18px]" />
            </span>
            <span className="text-[11px] sm:text-xs font-semibold vp-t1 truncate max-w-full">
              {label}
            </span>
            <span className="hidden sm:block text-[10px] vp-t3 truncate max-w-full">
              {caption}
            </span>
          </button>
        ))}
      </div>


      {/* 已收藏的当前分类歌单 */}
      {discoverCategoryPlaylists.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="vp-section-title vp-section-bar">「{selectedGenre}」收藏歌单</h2>
            <span className="text-[11px] vp-t3">{discoverCategoryPlaylists.length} 个歌单</span>
          </div>
          <div className="vp-shelf">
            {discoverCategoryPlaylists.map((pl) => (
              <button
                key={pl.id}
                type="button"
                onClick={() => onOpenPlaylist(pl.id)}
                className="vp-media-card w-[142px] sm:w-[162px] shrink-0"
              >
                <div className="vp-cover aspect-square mb-2.5">
                  <CoverArt
                    src={pl.coverUrl || pl.tracksSnapshot?.[0]?.artwork}
                    alt={pl.name}
                    className="w-full h-full"
                    size="lg"
                  />
                </div>
                <p className="text-sm font-medium vp-t1 truncate">{pl.name}</p>
                <p className="mt-0.5 text-[11px] vp-t2 truncate">
                  {pl.trackIds.length} 首已入库
                </p>
              </button>
            ))}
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
                onClick={() => onSelectAlbum(null)}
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
                  onClick={() => onSelectAlbum(active ? null : alb.album)}
                  className={`vp-media-card w-[142px] sm:w-[162px] shrink-0 group ${
                    active ? 'ring-2 ring-[var(--vp-primary)]' : ''
                  }`}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onSelectAlbum(active ? null : alb.album);
                    }
                  }}
                >
                  <div className="vp-cover relative aspect-square mb-2.5">
                    <CoverArt src={alb.cover} alt={alb.album} className="w-full h-full" size="lg" />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectAlbum(alb.album);
                        if (alb.tracks[0]) onPlayTrack(alb.tracks[0], alb.tracks, alb.album);
                      }}
                      aria-label={`播放专辑 ${alb.album}`}
                      className="absolute bottom-2 right-2 w-10 h-10 rounded-full flex items-center justify-center text-white shadow-lg opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all cursor-pointer hover:scale-105"
                      style={{background: 'var(--vp-btn-grad)'}}
                    >
                      <Play className="w-4 h-4 fill-current ml-0.5" />
                    </button>
                  </div>
                  <p className={`text-sm font-medium truncate ${active ? 'vp-pt' : 'vp-t1'}`}>
                    {alb.album}
                  </p>
                  <p className="mt-0.5 text-[11px] vp-t2 truncate">
                    {alb.artist} · {alb.tracks.length} 首
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 云端曲库精选 + 内联搜索 & 全网抓取播放 */}
      <section id="discover-recent" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="vp-section-title vp-section-bar truncate">
              {librarySearchQuery.trim()
                ? `曲库搜索「${librarySearchQuery.trim()}」`
                : selectedGenre === '个人专辑' && selectedAlbum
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
            {selectedGenre !== '全部' && !librarySearchQuery.trim() && (
              <button type="button" onClick={onClearGenre} className="vp-chip vp-chip-active">
                <span>{selectedGenre}</span>
                <X className="w-3 h-3" />
              </button>
            )}
            {selectedGenre === '推荐电台' && discoverFilteredTracks.length > 0 && (
              <button type="button" onClick={onReshuffleRadio} className="vp-chip">
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">换一批连播</span>
              </button>
            )}
            <button type="button" onClick={onOpenWishlist} className="vp-chip">
              <ListMusic className="w-3.5 h-3.5" />
              <span>心愿单添歌</span>
            </button>
            {onBatchRemoveServerTracks && deletableTracks.length > 0 && (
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
                <span>{batchMode ? '退出管理' : '批量删除'}</span>
              </button>
            )}
          </div>
        </div>

        {/* 曲库内联搜索栏 */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (librarySearchQuery.trim() && discoverFilteredTracks.length === 0) {
              onSearchNetCandidates(librarySearchQuery);
            }
          }}
          className="vp-search h-11"
        >
          <Search className="w-4 h-4 vp-t3 shrink-0" />
          <input
            type="text"
            value={librarySearchQuery}
            onChange={(e) => onLibrarySearchChange(e.target.value)}
            placeholder="在曲库中搜索歌名、歌手或专辑（未找到可直接全网抓取播放）"
            aria-label="在曲库中搜索"
          />
          {librarySearchQuery && (
            <button
              type="button"
              onClick={() => {
                onLibrarySearchChange('');
                onClearNetSearch();
              }}
              aria-label="清空曲库搜索"
              className="vp-icon-btn w-8 h-8"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {librarySearchQuery.trim() && (
            <button
              type="button"
              disabled={netSearching}
              onClick={() => onSearchNetCandidates(librarySearchQuery)}
              className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
              style={{minHeight: '32px', borderRadius: '999px'}}
            >
              {netSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5 vp-pt" />}
              <span>搜全网音源</span>
            </button>
          )}
        </form>

        {/* 曲库命中 / 空状态全网抓取 */}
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
              onClick={onReloadDiscover}
              className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              重新加载
            </button>
          </div>
        ) : discoverFilteredTracks.length === 0 ? (
          <div className="vp-card p-6 sm:p-8 text-center space-y-3">
            <p className="text-sm font-semibold vp-t1">
              {librarySearchQuery.trim()
                ? `云端曲库中暂未收录「${librarySearchQuery.trim()}」`
                : '当前分类暂无已入库曲目'}
            </p>
            <p className="text-xs vp-t2">
              {librarySearchQuery.trim()
                ? '可直接从全网无损源抓取入库并立即播放，或先搜索候选音质列表'
                : '你可以切换到全部曲库，或使用心愿单 / 他站歌单抓歌自动入库'}
            </p>
            {librarySearchQuery.trim() ? (
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={Boolean(fetchingPlayKeyword)}
                  onClick={() => onFetchAndPlayKeyword(librarySearchQuery)}
                  className="vp-btn vp-btn-primary vp-btn-sm"
                >
                  {fetchingPlayKeyword === librarySearchQuery.trim() ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Download className="w-3.5 h-3.5" />
                  )}
                  一键抓取并播放
                </button>
                <button
                  type="button"
                  disabled={netSearching}
                  onClick={() => onSearchNetCandidates(librarySearchQuery)}
                  className="vp-btn vp-btn-soft vp-btn-sm"
                >
                  {netSearching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                  搜索全网候选
                </button>
                <button
                  type="button"
                  onClick={() => onAddKeywordToWishlist(librarySearchQuery)}
                  className="vp-btn vp-btn-outline vp-btn-sm"
                >
                  加入心愿单
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenWishlist}
                className="vp-btn vp-btn-primary vp-btn-sm mx-auto"
              >
                去心愿单添歌
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {batchMode && onBatchRemoveServerTracks && deletableTracks.length > 0 && (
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
                <button
                  type="button"
                  disabled={selectedTracks.length === 0}
                  onClick={() => {
                    void Promise.resolve(onBatchRemoveServerTracks(selectedTracks)).then(() => {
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
            )}
            <div className="vp-card p-1.5 sm:p-2">
              {renderTrackTableHeader()}
              {renderTrackList(discoverFilteredTracks, {
                label: librarySearchQuery.trim()
                  ? `曲库搜索「${librarySearchQuery.trim()}」`
                  : selectedGenre === '全部'
                    ? '云端曲库精选'
                    : selectedGenre,
                list: discoverFilteredTracks,
                withCategory: true,
                removeLabel: '删除歌曲',
                canRemove: (t) => t.source === 'server' || t.source === 'local',
                onRemove: onRemoveServerTrack,
                selectable: batchMode,
                selectedIds,
                onToggleSelect: handleToggleSelect,
              })}
            </div>
          </div>
        )}

        {/* 全网候选结果卡片 */}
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
                <span>正在检索无损音源候选...</span>
              </div>
            ) : netCandidates.length > 0 ? (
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
                        {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                        抓取并播放
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : null}
          </div>
        )}
      </section>

      {/* 歌手合集 */}
      {shelfArtistCollections.length > 0 && (
        <section className="space-y-3">
          <h2 className="vp-section-title vp-section-bar">歌手合集</h2>
          <div className="vp-shelf">
            {shelfArtistCollections.map((item) => (
              <button
                key={item.artist}
                type="button"
                onClick={() => onArtistSearch(item.artist)}
                className="flex flex-col items-center w-[98px] sm:w-[114px] shrink-0 text-center cursor-pointer group"
              >
                <span className="block w-[84px] h-[84px] sm:w-[98px] sm:h-[98px] rounded-full overflow-hidden mb-2 shadow-[var(--vp-shadow)] ring-2 ring-transparent group-hover:ring-[var(--vp-primary)] transition-all">
                  <CoverArt src={item.cover} alt={item.artist} className="w-full h-full" size="md" />
                </span>
                <span className="text-xs font-medium vp-t1 truncate max-w-full">{item.artist}</span>
                <span className="text-[10px] vp-t3">{item.tracks.length} 首</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

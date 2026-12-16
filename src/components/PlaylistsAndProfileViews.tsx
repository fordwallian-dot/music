import React, {useMemo, useState} from 'react';
import {
  ArrowLeft,
  ChevronRight,
  Download,
  FolderSearch,
  Globe,
  HardDriveDownload,
  Heart,
  Info,
  KeyRound,
  ListMusic,
  Loader2,
  Moon,
  Palette,
  Play,
  Plus,
  RefreshCw,
  Repeat,
  Server,
  Sliders,
  Smartphone,
  Square,
  Trash2,
  User,
  UserCheck,
} from 'lucide-react';
import type {
  OfflineTrackRecord,
  Playlist,
  PlaylistFetchStatus,
  PlayMode,
  Track,
} from '../types/music';
import {
  formatBytes,
  getNativeBridge,
  PLATFORM_LABELS,
  PLAY_MODE_LABELS,
} from '../utils/musicHelpers';
import type {ThemeMeta} from '../theme';
import {CoverArt} from './CoverArt';
import {PWAInstallButton} from './PWAInstallButton';

interface SettingRowProps {
  Icon: React.ComponentType<{className?: string}>;
  label: string;
  value?: string;
  onClick?: () => void;
  showChevron?: boolean;
}

const SettingRow: React.FC<SettingRowProps> = ({
  Icon,
  label,
  value,
  onClick,
  showChevron = true,
}) => {
  const rowClass =
    'w-full flex items-center gap-3 px-4 min-h-[54px] py-2.5 text-left border-b last:border-b-0';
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
      {value && (
        <span className="text-xs vp-t2 truncate max-w-[140px] shrink-0">{value}</span>
      )}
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
};

export interface PlaylistsViewProps {
  playlists: Playlist[];
  groupedPlaylists: Array<[string, Playlist[]]>;
  dynamicTrackCategories: string[];
  selectedPlaylistCategory: string;
  playlistViewMode: 'categories' | 'detail';
  activePlaylist: Playlist | null;
  serverTracks: Track[];
  playlistFetchStatus: PlaylistFetchStatus;
  fetchingEntryId: string | null;
  onSelectCategory: (cat: string) => void;
  onSetViewMode: (mode: 'categories' | 'detail') => void;
  onOpenPlaylist: (id: string) => void;
  onOpenCreatePlaylist: () => void;
  onOpenExternalImport: () => void;
  onOpenYouTubePrivateSync?: () => void;
  onUpdatePlaylistCategory: (playlistId: string, category: string) => void;
  onStartPlaylistFetch: (playlistId: string, includeFailed?: boolean) => void;
  onStartCategoryFetch: (category: string, includeFailed?: boolean) => void;
  onStopPlaylistFetch: () => void;
  onFetchSingleEntry: (playlistId: string, entryId: string) => void;
  onAddEntryToPlaylist: (playlistId: string, keyword: string) => Promise<void>;
  onAddTrackToPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onDeletePlaylistEntry: (playlistId: string, entryId: string) => Promise<void>;
  onSyncPlaylistToWishlist: (playlistId: string) => void;
  onDeletePlaylist: (playlistId: string) => void;
  onRemoveTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  onPlayTrack: (track: Track, list?: Track[], label?: string) => void;
  renderTrackTableHeader: () => React.ReactNode;
  renderTrackList: (
    tracks: Track[],
    opts: {
      label: string;
      list?: Track[];
      withHeader?: boolean;
      withCategory?: boolean;
      removeLabel?: string;
      onRemove?: (track: Track) => void | Promise<void>;
    }
  ) => React.ReactNode;
}

export const PlaylistsView: React.FC<PlaylistsViewProps> = ({
  playlists,
  groupedPlaylists,
  dynamicTrackCategories,
  selectedPlaylistCategory,
  playlistViewMode,
  activePlaylist,
  serverTracks,
  playlistFetchStatus,
  fetchingEntryId,
  onSelectCategory,
  onSetViewMode,
  onOpenPlaylist,
  onOpenCreatePlaylist,
  onOpenExternalImport,
  onOpenYouTubePrivateSync,
  onUpdatePlaylistCategory,
  onStartPlaylistFetch,
  onStartCategoryFetch,
  onStopPlaylistFetch,
  onFetchSingleEntry,
  onAddEntryToPlaylist,
  onAddTrackToPlaylist,
  onDeletePlaylistEntry,
  onSyncPlaylistToWishlist,
  onDeletePlaylist,
  onRemoveTrackFromPlaylist,
  onPlayTrack,
  renderTrackTableHeader,
  renderTrackList,
}) => {
  const [newEntryKeyword, setNewEntryKeyword] = useState('');
  const [addingEntry, setAddingEntry] = useState(false);
  const [selectedLibraryTrackId, setSelectedLibraryTrackId] = useState('');

  const addableLibraryTracks = useMemo(() => {
    if (!activePlaylist) return [];
    const existing = new Set(activePlaylist.trackIds);
    return serverTracks.filter((t) => !existing.has(t.id));
  }, [activePlaylist, serverTracks]);

  const handleSubmitEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !newEntryKeyword.trim() || addingEntry) return;
    setAddingEntry(true);
    try {
      await onAddEntryToPlaylist(activePlaylist.id, newEntryKeyword.trim());
      setNewEntryKeyword('');
    } finally {
      setAddingEntry(false);
    }
  };

  const handleAddExistingLibraryTrack = async () => {
    if (!activePlaylist || !selectedLibraryTrackId || addingEntry) return;
    const found = addableLibraryTracks.find((t) => t.id === selectedLibraryTrackId);
    if (!found) return;
    setAddingEntry(true);
    try {
      await onAddTrackToPlaylist(activePlaylist.id, found);
      setSelectedLibraryTrackId('');
    } finally {
      setAddingEntry(false);
    }
  };
  const categoryFilterOptions = ['全部', ...groupedPlaylists.map(([cat]) => cat)];
  const visibleGroups =
    selectedPlaylistCategory === '全部'
      ? groupedPlaylists
      : groupedPlaylists.filter(([cat]) => cat === selectedPlaylistCategory);

  const activePending = activePlaylist?.pendingEntries || [];
  const activeUnfinished = activePending.filter((e) => e.status !== 'downloaded');
  const activeFailed = activePending.filter((e) => e.status === 'failed');

  return (
    <section className="space-y-5">
      {/* 顶部标题与操作 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {playlistViewMode === 'detail' && (
            <button
              type="button"
              onClick={() => onSetViewMode('categories')}
              aria-label="返回分类歌单总览"
              className="vp-icon-btn vp-icon-btn-soft"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div className="min-w-0">
            <h1 className="vp-page-title truncate">
              {playlistViewMode === 'detail' && activePlaylist ? activePlaylist.name : '分类歌单库'}
            </h1>
            <p className="text-xs vp-t2 mt-0.5 truncate">
              共 {playlists.length} 个歌单 · 支持平台导入、自定义分类与后台批量补全曲库
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenYouTubePrivateSync && (
            <button
              type="button"
              onClick={onOpenYouTubePrivateSync}
              className="vp-btn vp-btn-outline vp-btn-sm"
            >
              <UserCheck className="w-4 h-4 vp-pt" />
              同步 YouTube 私人歌单
            </button>
          )}
          <button
            type="button"
            onClick={onOpenExternalImport}
            className="vp-btn vp-btn-soft vp-btn-sm"
          >
            <Globe className="w-4 h-4 vp-pt" />
            导入他站歌单
          </button>
          <button
            type="button"
            onClick={onOpenCreatePlaylist}
            className="vp-btn vp-btn-primary vp-btn-sm"
          >
            <Plus className="w-4 h-4" />
            新建歌单
          </button>
        </div>
      </div>

      {/* 后台批量抓歌实时状态卡片 */}
      {(playlistFetchStatus.running || playlistFetchStatus.totalCount > 0) && (
        <div
          className="vp-card p-4 space-y-2.5"
          style={{
            border: playlistFetchStatus.running
              ? '1px solid color-mix(in srgb, var(--vp-primary) 45%, var(--vp-border))'
              : '1px solid var(--vp-border)',
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {playlistFetchStatus.running && (
                <Loader2 className="w-4 h-4 animate-spin vp-pt shrink-0" />
              )}
              <p className="text-xs sm:text-sm font-semibold vp-t1 truncate">
                {playlistFetchStatus.running
                  ? `正在抓歌：${playlistFetchStatus.targetPlaylistName || playlistFetchStatus.targetCategory || '歌单任务'}`
                  : '最近歌单抓歌任务已完成'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-xs font-mono-num vp-t2">
                {playlistFetchStatus.completedCount} / {playlistFetchStatus.totalCount}
                （新增 {playlistFetchStatus.successCount} · 跳过 {playlistFetchStatus.skippedCount}
                {playlistFetchStatus.failedCount > 0
                  ? ` · 失败 ${playlistFetchStatus.failedCount}`
                  : ''}
                ）
              </span>
              {playlistFetchStatus.running && (
                <button
                  type="button"
                  onClick={onStopPlaylistFetch}
                  className="vp-btn vp-btn-outline vp-btn-sm"
                  style={{minHeight: '30px'}}
                >
                  <Square className="w-3 h-3 fill-current" />
                  停止
                </button>
              )}
            </div>
          </div>
          {playlistFetchStatus.totalCount > 0 && (
            <div
              className="h-2 rounded-full overflow-hidden"
              style={{background: 'var(--vp-surface-3)'}}
            >
              <div
                className="h-full rounded-full transition-[width] duration-300"
                style={{
                  width: `${Math.min(
                    100,
                    Math.round(
                      (playlistFetchStatus.completedCount / playlistFetchStatus.totalCount) * 100
                    )
                  )}%`,
                  background: 'var(--vp-btn-grad)',
                }}
              />
            </div>
          )}
          {playlistFetchStatus.currentTrackKeyword && playlistFetchStatus.running && (
            <p className="text-[11px] vp-t2 truncate">
              当前处理：{playlistFetchStatus.currentTrackKeyword}
            </p>
          )}
        </div>
      )}

      {/* 分类总览视图 */}
      {playlistViewMode === 'categories' ? (
        <div className="space-y-5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {categoryFilterOptions.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => onSelectCategory(cat)}
                className={`vp-chip ${selectedPlaylistCategory === cat ? 'vp-chip-active' : ''}`}
              >
                {cat}
              </button>
            ))}
          </div>

          {visibleGroups.map(([cat, list]) => {
            const categoryMissingCount = list.reduce(
              (acc, pl) =>
                acc + (pl.pendingEntries || []).filter((e) => e.status !== 'downloaded').length,
              0
            );
            return (
              <div key={cat} className="vp-card p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <h2 className="vp-section-title vp-section-bar">{cat}</h2>
                    <span className="text-xs vp-t3">{list.length} 个歌单</span>
                  </div>
                  {categoryMissingCount > 0 && (
                    <button
                      type="button"
                      disabled={playlistFetchStatus.running}
                      onClick={() => onStartCategoryFetch(cat, false)}
                      className="vp-btn vp-btn-soft vp-btn-sm"
                    >
                      <Download className="w-3.5 h-3.5 vp-pt" />
                      一键抓取本类缺失 ({categoryMissingCount} 首)
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {list.map((pl) => {
                    const isFav = pl.id === 'favorites';
                    const pendingCnt = (pl.pendingEntries || []).filter(
                      (e) => e.status !== 'downloaded'
                    ).length;
                    return (
                      <button
                        key={pl.id}
                        type="button"
                        onClick={() => onOpenPlaylist(pl.id)}
                        className="vp-card-flat p-3 flex items-center gap-3 text-left hover:bg-[var(--vp-surface-3)] transition-colors cursor-pointer"
                      >
                        <div className="vp-cover w-14 h-14 shrink-0">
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
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold vp-t1 truncate">{pl.name}</p>
                            {pl.sourcePlatform && pl.sourcePlatform !== 'manual' && (
                              <span className="vp-badge-sq">
                                {PLATFORM_LABELS[pl.sourcePlatform] || pl.sourcePlatform}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] vp-t2 truncate">
                            {pl.trackIds.length} 首已入库
                            {pendingCnt > 0 ? ` · ${pendingCnt} 首待补全` : ''}
                          </p>
                        </div>
                        <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      ) : activePlaylist ? (
        /* 歌单详情视图 */
        <div className="space-y-5">
          <div className="vp-card p-5 sm:p-6 flex flex-col sm:flex-row sm:items-end gap-5">
            <div className="vp-cover w-32 h-32 sm:w-40 sm:h-40 shrink-0 shadow-lg mx-auto sm:mx-0">
              {activePlaylist.id === 'favorites' ? (
                <div
                  className="w-full h-full flex items-center justify-center text-white"
                  style={{background: 'var(--vp-btn-grad)'}}
                >
                  <Heart className="w-12 h-12 fill-current" />
                </div>
              ) : (
                <CoverArt
                  src={activePlaylist.coverUrl || activePlaylist.tracksSnapshot?.[0]?.artwork}
                  alt={activePlaylist.name}
                  className="w-full h-full"
                  size="lg"
                />
              )}
            </div>

            <div className="flex-1 min-w-0 space-y-3 text-center sm:text-left">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider vp-pt">
                  {activePlaylist.isSystem ? '系统歌单' : '我的歌单'}
                </span>
                {activePlaylist.sourcePlatform && activePlaylist.sourcePlatform !== 'manual' && (
                  <span className="vp-badge-sq">
                    {PLATFORM_LABELS[activePlaylist.sourcePlatform] || activePlaylist.sourcePlatform}
                  </span>
                )}
              </div>
              <h2 className="text-xl sm:text-3xl font-bold vp-t1 truncate">
                {activePlaylist.name}
              </h2>
              <p className="text-xs vp-t2 line-clamp-2">
                {activePlaylist.description || '自托管个人歌单 · 支持同步至云端与离线缓存'}
              </p>

              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                <button
                  type="button"
                  disabled={!activePlaylist.tracksSnapshot?.length}
                  onClick={() => {
                    const list = activePlaylist.tracksSnapshot || [];
                    if (list[0]) onPlayTrack(list[0], list, activePlaylist.name);
                  }}
                  className="vp-btn vp-btn-primary vp-btn-sm"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  播放全部 ({activePlaylist.trackIds.length})
                </button>

                {!activePlaylist.isSystem && (
                  <select
                    aria-label="歌单分类"
                    value={activePlaylist.category || ''}
                    onChange={(e) => onUpdatePlaylistCategory(activePlaylist.id, e.target.value)}
                    className="vp-chip cursor-pointer"
                  >
                    <option value="">未分类</option>
                    {dynamicTrackCategories.map((c) => (
                      <option key={c} value={c}>
                        分类：{c}
                      </option>
                    ))}
                  </select>
                )}

                {activeUnfinished.length > 0 && (
                  <button
                    type="button"
                    disabled={playlistFetchStatus.running}
                    onClick={() => onStartPlaylistFetch(activePlaylist.id, false)}
                    className="vp-btn vp-btn-soft vp-btn-sm"
                  >
                    <Download className="w-3.5 h-3.5 vp-pt" />
                    补全缺失 ({activeUnfinished.length})
                  </button>
                )}

                {activeFailed.length > 0 && (
                  <button
                    type="button"
                    disabled={playlistFetchStatus.running}
                    onClick={() => onStartPlaylistFetch(activePlaylist.id, true)}
                    className="vp-btn vp-btn-outline vp-btn-sm"
                  >
                    重试失败 ({activeFailed.length})
                  </button>
                )}

                {activeUnfinished.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSyncPlaylistToWishlist(activePlaylist.id)}
                    className="vp-btn vp-btn-outline vp-btn-sm"
                  >
                    <ListMusic className="w-3.5 h-3.5" />
                    同步心愿单
                  </button>
                )}

                {!activePlaylist.isSystem && (
                  <button
                    type="button"
                    onClick={() => onDeletePlaylist(activePlaylist.id)}
                    className="vp-btn vp-btn-outline vp-btn-sm"
                    style={{color: 'var(--vp-danger)'}}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    删除
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* 添加歌曲到当前歌单 */}
          <div className="vp-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold vp-t1">添加歌曲到此歌单</span>
              <span className="text-[11px] vp-t2">
                输入「歌名 歌手」自动匹配曲库或加入待抓清单，也可直接从服务器曲库选取
              </span>
            </div>
            <div className="flex flex-col lg:flex-row gap-2.5">
              <form onSubmit={(e) => void handleSubmitEntry(e)} className="flex-1 flex gap-2">
                <input
                  type="text"
                  value={newEntryKeyword}
                  onChange={(e) => setNewEntryKeyword(e.target.value)}
                  placeholder="输入要添加的歌名 歌手，如：夜曲 周杰伦"
                  className="vp-input flex-1 text-xs"
                  style={{minHeight: '40px'}}
                />
                <button
                  type="submit"
                  disabled={!newEntryKeyword.trim() || addingEntry}
                  className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                >
                  {addingEntry ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>加入歌单</span>
                </button>
              </form>

              {addableLibraryTracks.length > 0 && (
                <div className="flex gap-2 shrink-0">
                  <select
                    aria-label="从服务器曲库选择歌曲"
                    value={selectedLibraryTrackId}
                    onChange={(e) => setSelectedLibraryTrackId(e.target.value)}
                    className="h-10 max-w-[220px] rounded-2xl px-3 text-xs font-medium focus:outline-none"
                    style={{
                      background: 'var(--vp-surface-2)',
                      border: '1px solid var(--vp-border)',
                      color: 'var(--vp-text)',
                    }}
                  >
                    <option value="">从服务器曲库快速选歌...</option>
                    {addableLibraryTracks.slice(0, 80).map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title} - {t.artist}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={!selectedLibraryTrackId || addingEntry}
                    onClick={() => void handleAddExistingLibraryTrack()}
                    className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                  >
                    添加所选
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* 已入库可播放曲目 */}
          <div className="space-y-2">
            <h3 className="vp-section-title vp-section-bar">
              已入库歌曲
              <span className="text-[11px] font-normal vp-t3">
                {activePlaylist.tracksSnapshot?.length || 0} 首
              </span>
            </h3>
            {!activePlaylist.tracksSnapshot?.length ? (
              <div className="vp-card p-8 text-center text-xs vp-t2">
                {activeUnfinished.length > 0
                  ? '暂无已匹配曲目，请点击上方「补全缺失」从无损源抓取入库'
                  : '当前歌单暂无曲目，可在任意歌曲菜单中添加进来'}
              </div>
            ) : (
              <div className="vp-card p-1.5 sm:p-2">
                {renderTrackTableHeader()}
                {renderTrackList(activePlaylist.tracksSnapshot, {
                  label: activePlaylist.name,
                  list: activePlaylist.tracksSnapshot,
                  withCategory: true,
                  removeLabel: '从歌单移除',
                  onRemove: (t) => onRemoveTrackFromPlaylist(activePlaylist.id, t.id),
                })}
              </div>
            )}
          </div>

          {/* 待抓取 / 抓取失败条目 */}
          {activeUnfinished.length > 0 && (
            <div className="vp-card p-4 sm:p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="vp-section-title vp-section-bar">
                  待抓取曲目
                  <span className="text-[11px] font-normal vp-t3">
                    {activeUnfinished.length} 首
                  </span>
                </h3>
              </div>
              <div className="space-y-1.5 max-h-[360px] overflow-y-auto pr-1">
                {activeUnfinished.map((entry, idx) => {
                  const busy = fetchingEntryId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      className="vp-card-flat px-3 py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-mono-num vp-t3 w-5 shrink-0">
                            {idx + 1}
                          </span>
                          <p className="text-xs sm:text-sm font-medium vp-t1 truncate">
                            {entry.title}
                          </p>
                          {entry.status === 'failed' && (
                            <span
                              className="text-[10px] px-1.5 py-0.5 rounded-full shrink-0"
                              style={{
                                background: 'color-mix(in srgb, var(--vp-danger) 12%, transparent)',
                                color: 'var(--vp-danger)',
                              }}
                            >
                              上次未匹配
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] vp-t2 truncate pl-7">
                          {entry.artist}
                          {entry.error ? ` · ${entry.error}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={Boolean(fetchingEntryId) || playlistFetchStatus.running}
                          onClick={() => onFetchSingleEntry(activePlaylist.id, entry.id)}
                          className="vp-btn vp-btn-soft vp-btn-sm"
                          style={{minHeight: '32px'}}
                        >
                          {busy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Download className="w-3.5 h-3.5 vp-pt" />
                          )}
                          单曲抓取
                        </button>
                        <button
                          type="button"
                          disabled={busy || playlistFetchStatus.running}
                          onClick={() => void onDeletePlaylistEntry(activePlaylist.id, entry.id)}
                          aria-label={`移除待抓取曲目 ${entry.title}`}
                          title="移除该条目"
                          className="vp-icon-btn w-8 h-8 hover:text-[var(--vp-danger)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
};

export interface OfflineViewProps {
  offlineRecords: OfflineTrackRecord[];
  offlineTracks: Track[];
  totalOfflineBytes: number;
  onRemoveOfflineTrack: (track: Track) => Promise<void>;
  onClearAllOffline: () => Promise<void>;
  renderTrackTableHeader: () => React.ReactNode;
  renderTrackList: (
    tracks: Track[],
    opts: {
      label: string;
      list?: Track[];
      removeLabel?: string;
      onRemove?: (track: Track) => void | Promise<void>;
    }
  ) => React.ReactNode;
}

export const OfflineView: React.FC<OfflineViewProps> = ({
  offlineRecords,
  offlineTracks,
  totalOfflineBytes,
  onRemoveOfflineTrack,
  onClearAllOffline,
  renderTrackTableHeader,
  renderTrackList,
}) => (
  <section className="space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h1 className="vp-page-title">下载与离线</h1>
        <p className="mt-1 text-xs vp-t2">
          {offlineRecords.length} 首已缓存至本机 IndexedDB · 占用 {formatBytes(totalOfflineBytes)}
        </p>
      </div>
      {offlineRecords.length > 0 && (
        <button
          type="button"
          onClick={() => void onClearAllOffline()}
          className="vp-btn vp-btn-outline vp-btn-sm"
          style={{color: 'var(--vp-danger)'}}
        >
          <Trash2 className="w-3.5 h-3.5" />
          清空全部缓存
        </button>
      )}
    </div>

    {offlineRecords.length === 0 ? (
      <div className="vp-card p-10 text-center space-y-2">
        <HardDriveDownload className="w-10 h-10 vp-t3 mx-auto" />
        <p className="text-sm font-semibold vp-t1">暂无离线缓存曲目</p>
        <p className="text-xs vp-t2">点击任意歌曲右侧的下载图标，即可保存到本机无网畅听</p>
      </div>
    ) : (
      <div className="vp-card p-1.5 sm:p-2">
        {renderTrackTableHeader()}
        {renderTrackList(offlineTracks, {
          label: '离线缓存曲库',
          list: offlineTracks,
          removeLabel: '删除离线缓存',
          onRemove: onRemoveOfflineTrack,
        })}
      </div>
    )}
  </section>
);

export interface MineViewProps {
  likedCount: number;
  playlistsCount: number;
  offlineCount: number;
  serverCount: number;
  totalOfflineBytes: number;
  currentThemeMeta: ThemeMeta;
  sleepTimerValue: string;
  playMode: PlayMode;
  onOpenAuth: () => void;
  onOpenThemePicker: () => void;
  onOpenEq: () => void;
  onOpenSleepTimer: () => void;
  onCyclePlayMode: () => void;
  onOpenWishlist: () => void;
  onOpenPlatformAccounts: () => void;
  platformAccountsSummary?: string;
  onOpenExternalImport: () => void;
  onOpenScanModal: () => void;
  onOpenPlaylists: () => void;
  onOpenServerLibrary: () => void;
  onOpenOffline: () => void;
}

export const MineView: React.FC<MineViewProps> = ({
  likedCount,
  playlistsCount,
  offlineCount,
  serverCount,
  totalOfflineBytes,
  currentThemeMeta,
  sleepTimerValue,
  playMode,
  onOpenAuth,
  onOpenThemePicker,
  onOpenEq,
  onOpenSleepTimer,
  onCyclePlayMode,
  onOpenWishlist,
  onOpenPlatformAccounts,
  platformAccountsSummary,
  onOpenExternalImport,
  onOpenScanModal,
  onOpenPlaylists,
  onOpenServerLibrary,
  onOpenOffline,
}) => {
  const nativeBridge = getNativeBridge();

  return (
    <section className="space-y-5 max-w-3xl">
      <div className="vp-card p-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-14 h-14 rounded-2xl flex items-center justify-center text-white shrink-0 shadow-md"
            style={{background: 'var(--vp-btn-grad)'}}
          >
            <User className="w-7 h-7" />
          </div>
          <div className="min-w-0">
            <h1 className="text-lg font-bold vp-t1 truncate">本地听众</h1>
            <p className="text-xs vp-t2 mt-0.5 truncate">VinyPulse · 律动黑胶个人音乐中心</p>
          </div>
        </div>
        <button type="button" onClick={onOpenAuth} className="vp-btn vp-btn-soft vp-btn-sm shrink-0">
          登录 / 注册
        </button>
      </div>

      <div className="grid grid-cols-4 gap-2 sm:gap-3">
        {[
          {label: '喜欢歌曲', value: likedCount},
          {label: '我的歌单', value: playlistsCount},
          {label: '云端曲库', value: serverCount},
          {label: '离线缓存', value: offlineCount},
        ].map((stat) => (
          <div key={stat.label} className="vp-card p-3 text-center">
            <p className="text-lg font-bold font-mono-num vp-pt">{stat.value}</p>
            <p className="text-[11px] vp-t2 mt-0.5">{stat.label}</p>
          </div>
        ))}
      </div>

      <div className="space-y-2">
        <p className="px-1 text-[11px] font-semibold vp-t3 tracking-wide">播放与外观</p>
        <div className="vp-card overflow-hidden">
          <SettingRow
            Icon={Palette}
            label="主题选择"
            value={currentThemeMeta.name}
            onClick={onOpenThemePicker}
          />
          <SettingRow Icon={Sliders} label="音效均衡器" value="10 段 EQ" onClick={onOpenEq} />
          <SettingRow
            Icon={Moon}
            label="睡眠定时"
            value={sleepTimerValue}
            onClick={onOpenSleepTimer}
          />
          <SettingRow
            Icon={Repeat}
            label="播放模式"
            value={PLAY_MODE_LABELS[playMode]}
            onClick={onCyclePlayMode}
          />
        </div>
      </div>

      <div className="space-y-2">
        <p className="px-1 text-[11px] font-semibold vp-t3 tracking-wide">曲库与内容</p>
        <div className="vp-card overflow-hidden">
          <SettingRow
            Icon={ListMusic}
            label="心愿单抓歌"
            value="搜索 · 抓取 · 增量同步"
            onClick={onOpenWishlist}
          />
          <SettingRow
            Icon={KeyRound}
            label="YouTube / B站账号"
            value={platformAccountsSummary || '扫码 / Cookie · 多账号切换'}
            onClick={onOpenPlatformAccounts}
          />
          <SettingRow
            Icon={Globe}
            label="导入他站歌单"
            value="网易云 · QQ · 酷狗 · 酷我"
            onClick={onOpenExternalImport}
          />
          <SettingRow
            Icon={FolderSearch}
            label="导入 / 上传音频"
            value="本地文件 · 云服务器"
            onClick={onOpenScanModal}
          />
          <SettingRow
            Icon={Heart}
            label="我的播放列表"
            value={`${playlistsCount} 个`}
            onClick={onOpenPlaylists}
          />
          <SettingRow
            Icon={Server}
            label="个人云服务器曲库"
            value={`${serverCount} 首`}
            onClick={onOpenServerLibrary}
          />
          <SettingRow
            Icon={HardDriveDownload}
            label="离线已下载"
            value={`${offlineCount} 首 · ${formatBytes(totalOfflineBytes)}`}
            onClick={onOpenOffline}
          />
        </div>
      </div>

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
              <span className="flex-1 min-w-0 text-sm font-medium vp-t1 truncate">
                下载安卓 App
              </span>
              <span className="text-xs vp-t2 shrink-0">APK v1.0.0</span>
              <ChevronRight className="w-4 h-4 vp-t3 shrink-0" />
            </a>
          )}
          <SettingRow
            Icon={User}
            label="登录 / 注册"
            value="UI Demo · 待接入"
            onClick={onOpenAuth}
          />
          <SettingRow
            Icon={Info}
            label="版本信息"
            value="VinyPulse v1.0.0"
            showChevron={false}
          />
        </div>
      </div>
    </section>
  );
};

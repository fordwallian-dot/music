import React, {useEffect, useMemo, useState} from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  FolderPlus,
  Globe,
  KeyRound,
  Link2,
  ListMusic,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ExternalPlatformTag,
  ExternalPlaylistDetail,
  ExternalPlaylistPlatform,
  ExternalPlaylistSearchItem,
  ExternalPlaylistSearchPlatform,
  Playlist,
  Track,
} from '../types/music';
import {CoverArt} from './CoverArt';
import {GoogleSignInButton} from './GoogleSignInButton';

interface YouTubePrivatePlaylistItem {
  id: string;
  title: string;
  description: string;
  itemCount: number;
  privacyStatus: 'private' | 'unlisted' | 'public';
  coverUrl?: string;
  isLikesPlaylist?: boolean;
}

interface GoogleUserLite {
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
}

interface ExternalPlaylistImportModalProps {
  open: boolean;
  initialMode?: 'search' | 'link' | 'youtube';
  categories: string[];
  serverTracks: Track[];
  googleUser?: GoogleUserLite | null;
  googleAccessToken?: string | null;
  onGoogleSignIn?: (
    forceSelectAccount?: boolean
  ) => Promise<{accessToken: string | null; cancelled?: boolean; error?: string}>;
  onGoogleSignOut?: () => Promise<void>;
  onClose: () => void;
  onImported: (result: {
    playlist: Playlist;
    playlists: Playlist[];
    categories: string[];
    matchedCount: number;
    startFetch: boolean;
  }) => Promise<void> | void;
  onAddCategory: (name: string) => Promise<string[]>;
  onOpenPlatformAccounts?: (platform?: 'bilibili' | 'youtube') => void;
  onToast?: (msg: string) => void;
}

const PLATFORM_LABELS: Record<string, string> = {
  netease: '网易云音乐',
  qq: 'QQ 音乐',
  kugou: '酷狗音乐',
  kuwo: '酷我音乐',
  spotify: 'Spotify',
  apple: 'Apple Music',
  deezer: 'Deezer',
  audius: 'Audius',
  youtube: 'YouTube',
  bilibili: '哔哩哔哩',
  text: '文本清单',
  manual: '自建歌单',
};

function normText(s: string): string {
  return (s || '').toLowerCase().replace(/[\s\-_·・,，.。()（）[\]【】'"!！?？&/+、]/g, '');
}

export const ExternalPlaylistImportModal: React.FC<ExternalPlaylistImportModalProps> = ({
  open,
  initialMode = 'search',
  categories,
  serverTracks,
  googleUser,
  googleAccessToken,
  onGoogleSignIn,
  onGoogleSignOut,
  onClose,
  onImported,
  onAddCategory,
  onOpenPlatformAccounts,
  onToast,
}) => {
  const [mode, setMode] = useState<'search' | 'link' | 'youtube'>(initialMode);

  // Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchPlatform, setSearchPlatform] = useState<ExternalPlaylistSearchPlatform>('all');
  const [platformTags, setPlatformTags] = useState<ExternalPlatformTag[]>([
    {id: '__hot__', name: '热门榜单'},
  ]);
  const [loadingTags, setLoadingTags] = useState(false);
  const [activeBrowseTag, setActiveBrowseTag] = useState<ExternalPlatformTag>({
    id: '__hot__',
    name: '热门榜单',
  });
  const [searching, setSearching] = useState(false);
  const [searchItems, setSearchItems] = useState<ExternalPlaylistSearchItem[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [toplists, setToplists] = useState<ExternalPlaylistSearchItem[]>([]);
  const [loadingToplists, setLoadingToplists] = useState(false);

  // Link / text parse state
  const [linkInput, setLinkInput] = useState('');
  const [linkPlatformHint, setLinkPlatformHint] = useState<ExternalPlaylistPlatform | ''>('');
  const [parsing, setParsing] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);

  // YouTube Private Playlists (Google OAuth) state
  const [ytAuthLoading, setYtAuthLoading] = useState(false);
  const [ytLoadingList, setYtLoadingList] = useState(false);
  const [ytChannelTitle, setYtChannelTitle] = useState('');
  const [ytPlaylists, setYtPlaylists] = useState<YouTubePrivatePlaylistItem[]>([]);
  const [ytError, setYtError] = useState<{message: string; code?: string} | null>(null);

  // Preview & categorize state
  const [detail, setDetail] = useState<ExternalPlaylistDetail | null>(null);
  const [editedName, setEditedName] = useState('');
  const [editedDesc, setEditedDesc] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [addingCategory, setAddingCategory] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set());
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (open) {
      setMode(initialMode);
    }
  }, [open, initialMode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoadingTags(true);
    fetch(`/api/external-playlists/tags?platform=${encodeURIComponent(searchPlatform)}`)
      .then((res) => (res.ok ? res.json() : {tags: []}))
      .then((data) => {
        if (cancelled) return;
        const nextTags =
          Array.isArray(data?.tags) && data.tags.length > 0
            ? (data.tags as ExternalPlatformTag[])
            : [{id: '__hot__', name: '热门榜单'}];
        setPlatformTags(nextTags);
      })
      .catch(() => {
        if (!cancelled) setPlatformTags([{id: '__hot__', name: '热门榜单'}]);
      })
      .finally(() => {
        if (!cancelled) setLoadingTags(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, searchPlatform]);

  useEffect(() => {
    if (!open || hasSearched) return;
    let cancelled = false;
    setLoadingToplists(true);
    const params = new URLSearchParams({
      platform: searchPlatform,
      tagId: activeBrowseTag.id,
      tag: activeBrowseTag.name,
    });
    fetch(`/api/external-playlists/toplists?${params.toString()}`)
      .then((res) => (res.ok ? res.json() : {items: []}))
      .then((data) => {
        if (!cancelled) {
          setToplists(Array.isArray(data?.items) ? data.items : []);
        }
      })
      .catch(() => {
        if (!cancelled) setToplists([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingToplists(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, hasSearched, searchPlatform, activeBrowseTag.id, activeBrowseTag.name]);

  const matchedTitleSet = useMemo(() => {
    const set = new Set<string>();
    for (const t of serverTracks) {
      set.add(normText(t.title));
    }
    return set;
  }, [serverTracks]);

  const availableCategories = useMemo(() => {
    const set = new Set(categories);
    if (selectedCategory) set.add(selectedCategory);
    return Array.from(set);
  }, [categories, selectedCategory]);

  const previewStats = useMemo(() => {
    if (!detail) return {selectedCount: 0, alreadyInLib: 0};
    let selectedCount = 0;
    let alreadyInLib = 0;
    detail.tracks.forEach((t, idx) => {
      if (selectedKeys.has(`${idx}:${t.keyword}`)) {
        selectedCount++;
      }
      if (matchedTitleSet.has(normText(t.title))) {
        alreadyInLib++;
      }
    });
    return {selectedCount, alreadyInLib};
  }, [detail, matchedTitleSet, selectedKeys]);

  const loadMyYouTubePlaylists = async (tokenOverride?: string) => {
    const token = tokenOverride || googleAccessToken;
    if (!token || ytLoadingList) return;
    setYtLoadingList(true);
    setYtError(null);
    try {
      const res = await fetch('/api/youtube/my-playlists', {
        headers: {Authorization: `Bearer ${token}`},
      });
      const data = (await res.json()) as {
        channelTitle?: string;
        playlists?: YouTubePrivatePlaylistItem[];
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        setYtError({
          message: data.error || '读取 YouTube 私人歌单失败',
          code: data.code || (res.status === 401 ? 'UNAUTHORIZED' : undefined),
        });
        return;
      }
      setYtChannelTitle(data.channelTitle || '');
      setYtPlaylists(Array.isArray(data.playlists) ? data.playlists : []);
    } catch (err) {
      setYtError({message: err instanceof Error ? err.message : '读取 YouTube 歌单请求失败'});
    } finally {
      setYtLoadingList(false);
    }
  };

  useEffect(() => {
    if (!open || mode !== 'youtube' || detail) return;
    if (googleUser && googleAccessToken) {
      void loadMyYouTubePlaylists(googleAccessToken);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, mode, googleAccessToken, Boolean(googleUser)]);

  if (!open) return null;

  const handleConnectGoogle = async (forceSelect = true) => {
    if (!onGoogleSignIn || ytAuthLoading) return;
    setYtAuthLoading(true);
    setYtError(null);
    try {
      const result = await onGoogleSignIn(forceSelect);
      if (result.accessToken) {
        await loadMyYouTubePlaylists(result.accessToken);
      } else if (result.cancelled) {
        setYtError({
          code: 'CANCELLED',
          message: '已取消 Google 登录；若未主动关闭窗口，请检查浏览器是否拦截弹窗后重试。',
        });
      } else if (result.error) {
        setYtError({
          message: result.error,
        });
      }
    } catch (err) {
      setYtError({
        message: err instanceof Error ? err.message : 'Google 账号登录未完成',
      });
    } finally {
      setYtAuthLoading(false);
    }
  };

  const handleSelectYouTubePlaylist = async (pl: YouTubePrivatePlaylistItem) => {
    if (!googleAccessToken || parsing) return;
    setParsing(true);
    setParseError(null);
    setYtError(null);
    try {
      const res = await fetch(
        `/api/youtube/playlist-items?playlistId=${encodeURIComponent(pl.id)}`,
        {
          headers: {Authorization: `Bearer ${googleAccessToken}`},
        }
      );
      const data = (await res.json()) as {
        detail?: ExternalPlaylistDetail;
        error?: string;
        code?: string;
      };
      if (!res.ok || !data.detail) {
        if (res.status === 401 || data.code === 'UNAUTHORIZED') {
          setYtError({
            message: data.error || 'Google 授权已过期，请点击重新登录',
            code: 'UNAUTHORIZED',
          });
        } else {
          setParseError(data.error || '读取该 YouTube 歌单曲目失败');
        }
        return;
      }
      loadDetailIntoPreview(data.detail);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '读取 YouTube 歌单曲目失败');
    } finally {
      setParsing(false);
    }
  };

  const loadDetailIntoPreview = (next: ExternalPlaylistDetail) => {
    setDetail(next);
    setEditedName(next.name);
    setEditedDesc(next.description);
    setSelectedCategory(next.suggestedCategory || categories[0] || '流行榜单');
    setSelectedKeys(new Set(next.tracks.map((t, idx) => `${idx}:${t.keyword}`)));
    setParseError(null);
  };

  const handleSearchPlaylists = async (
    overrideQuery?: string,
    overridePlatform?: ExternalPlaylistSearchPlatform
  ) => {
    const q = (overrideQuery ?? searchQuery).trim();
    const targetPlatform = overridePlatform ?? searchPlatform;
    if (!q) {
      setHasSearched(false);
      setSearchItems([]);
      return;
    }
    if (searching) return;
    if (overrideQuery !== undefined) {
      setSearchQuery(overrideQuery);
    }
    setSearching(true);
    setParseError(null);
    setHasSearched(true);
    try {
      const res = await fetch(
        `/api/external-playlists/search?q=${encodeURIComponent(q)}&platform=${encodeURIComponent(
          targetPlatform
        )}`
      );
      const data = await res.json();
      if (!res.ok) {
        setParseError(data.error || '搜索外部歌单失败');
        setSearchItems([]);
        return;
      }
      setSearchItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '搜索外部歌单失败');
    } finally {
      setSearching(false);
    }
  };

  const handlePlatformChange = (nextPlatform: ExternalPlaylistSearchPlatform) => {
    setSearchPlatform(nextPlatform);
    const hotLabel =
      nextPlatform === 'netease'
        ? '官方榜单'
        : nextPlatform === 'kugou'
          ? '猜你喜欢'
          : nextPlatform === 'all'
            ? '热门榜单'
            : '热门推荐';
    setActiveBrowseTag({id: '__hot__', name: hotLabel});
    if (hasSearched && searchQuery.trim()) {
      void handleSearchPlaylists(searchQuery, nextPlatform);
    }
  };

  const handleSelectSearchItem = async (item: ExternalPlaylistSearchItem) => {
    if (parsing) return;
    setParsing(true);
    setParseError(null);
    try {
      const res = await fetch('/api/external-playlists/parse', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({input: item.url, platform: item.platform}),
      });
      const data = await res.json();
      if (!res.ok || !data.detail) {
        setParseError(data.error || '读取歌单详情失败');
        return;
      }
      loadDetailIntoPreview(data.detail as ExternalPlaylistDetail);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '读取歌单详情失败');
    } finally {
      setParsing(false);
    }
  };

  const handleParseInput = async () => {
    const raw = linkInput.trim();
    if (!raw || parsing) return;
    setParsing(true);
    setParseError(null);
    try {
      const res = await fetch('/api/external-playlists/parse', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          input: raw,
          platform: linkPlatformHint || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.detail) {
        setParseError(data.error || '解析歌单失败');
        return;
      }
      loadDetailIntoPreview(data.detail as ExternalPlaylistDetail);
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '解析歌单失败');
    } finally {
      setParsing(false);
    }
  };

  const handleCreateCategory = async () => {
    const name = newCategoryInput.trim();
    if (!name || addingCategory) return;
    setAddingCategory(true);
    try {
      await onAddCategory(name);
      setSelectedCategory(name);
      setNewCategoryInput('');
      onToast?.(`已新增分类「${name}」`);
    } catch (err) {
      onToast?.(err instanceof Error ? err.message : '添加分类失败');
    } finally {
      setAddingCategory(false);
    }
  };

  const handleConfirmImport = async (startFetch: boolean) => {
    if (!detail || importing) return;
    const chosenTracks = detail.tracks.filter((t, idx) => selectedKeys.has(`${idx}:${t.keyword}`));
    if (chosenTracks.length === 0) {
      onToast?.('请至少保留一首曲目');
      return;
    }
    setImporting(true);
    try {
      const res = await fetch('/api/external-playlists/import', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: editedName.trim() || detail.name,
          description: editedDesc.trim() || detail.description,
          category: selectedCategory.trim() || '流行榜单',
          coverUrl: detail.coverUrl,
          sourcePlatform: detail.platform,
          sourcePlaylistId: detail.sourcePlaylistId,
          sourceUrl: detail.sourceUrl,
          tracks: chosenTracks,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setParseError(data.error || '导入歌单失败');
        return;
      }
      await onImported({
        playlist: data.playlist,
        playlists: data.playlists,
        categories: data.categories,
        matchedCount: data.matchedCount || 0,
        startFetch,
      });
      setDetail(null);
      setLinkInput('');
      onClose();
    } catch (err) {
      setParseError(err instanceof Error ? err.message : '导入歌单失败');
    } finally {
      setImporting(false);
    }
  };

  return (
    <div
      className="vp-modal-backdrop"
      style={{
        paddingTop: 'max(0.75rem, env(safe-area-inset-top, 0px))',
        paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
      }}
      onClick={onClose}
    >
      <div
        className="vp-modal-panel max-w-3xl max-h-[90vh] flex flex-col vp-sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 sm:px-6 py-4"
          style={{borderBottom: '1px solid var(--vp-border)'}}
        >
          <div className="flex items-center gap-3 min-w-0">
            {detail ? (
              <button
                type="button"
                onClick={() => setDetail(null)}
                aria-label="返回上一步"
                className="vp-icon-btn w-10 h-10 -ml-1 shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
            ) : (
              <div
                className="w-10 h-10 rounded-2xl flex items-center justify-center vp-pt shrink-0"
                style={{background: 'var(--vp-soft)'}}
              >
                <Globe className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h3 className="text-base sm:text-lg font-semibold vp-t1 truncate">
                {detail ? '设置歌单分类并确认导入' : '导入其他平台歌单'}
              </h3>
              <p className="text-xs vp-t2 truncate mt-0.5">
                {detail
                  ? `${PLATFORM_LABELS[detail.platform] || detail.platform} · 共 ${detail.tracks.length} 首曲目`
                  : '支持搜索网易云 / QQ / 酷狗 / 酷我歌单，或粘贴各平台分享链接与清单文本'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭导入歌单"
            className="vp-icon-btn -mr-1 shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {parseError && (
            <div
              className="rounded-2xl px-3.5 py-2.5 text-xs"
              style={{
                background: 'color-mix(in srgb, var(--vp-danger) 12%, var(--vp-surface))',
                border: '1px solid color-mix(in srgb, var(--vp-danger) 30%, transparent)',
                color: 'var(--vp-danger)',
              }}
            >
              {parseError}
            </div>
          )}

          {!detail ? (
            <>
              {/* Mode Switcher */}
              <div
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl"
                style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
              >
                <button
                  type="button"
                  onClick={() => setMode('search')}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'search' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
                  }`}
                  style={mode === 'search' ? {background: 'var(--vp-btn-grad)'} : undefined}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>搜索平台歌单</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('youtube')}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'youtube' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
                  }`}
                  style={mode === 'youtube' ? {background: 'var(--vp-btn-grad)'} : undefined}
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>YouTube 私人歌单</span>
                  {googleUser && googleAccessToken && (
                    <span className="w-2 h-2 rounded-full bg-emerald-400" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setMode('link')}
                  className={`min-h-[36px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                    mode === 'link' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
                  }`}
                  style={mode === 'link' ? {background: 'var(--vp-btn-grad)'} : undefined}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>链接 / 文本导入</span>
                </button>
              </div>

              {mode === 'youtube' ? (
                <div className="space-y-4">
                  {!googleUser || !googleAccessToken ? (
                    <div
                      className="rounded-2xl p-6 text-center space-y-4"
                      style={{
                        background: 'var(--vp-surface-2)',
                        border: '1px solid var(--vp-border)',
                      }}
                    >
                      <div className="space-y-1.5">
                        <p className="text-base font-semibold vp-t1">
                          使用 Google 账号同步私人 YouTube 歌单
                        </p>
                        <p className="text-xs vp-t2 max-w-md mx-auto leading-relaxed">
                          点击下方登录将弹出标准 Google 授权窗口，仅申请 YouTube 歌单只读权限，不会保存您的访问令牌到本地，也不影响原有本地/B站离线播放功能。
                        </p>
                      </div>

                      {ytError && (
                        <div
                          className="rounded-xl px-3.5 py-2.5 text-xs text-left max-w-md mx-auto"
                          style={{
                            background:
                              ytError.code === 'CANCELLED'
                                ? 'color-mix(in srgb, var(--vp-primary) 10%, var(--vp-surface))'
                                : 'color-mix(in srgb, var(--vp-danger) 12%, var(--vp-surface))',
                            color: ytError.code === 'CANCELLED' ? 'var(--vp-t2)' : 'var(--vp-danger)',
                          }}
                        >
                          {ytError.message}
                        </div>
                      )}

                      <div className="flex flex-col items-center gap-3">
                        <GoogleSignInButton
                          loading={ytAuthLoading}
                          onClick={() => void handleConnectGoogle(true)}
                          label={
                            googleUser && !googleAccessToken
                              ? '重新使用 Google 账号授权'
                              : '使用 Google 账号登录并同步'
                          }
                        />
                        {onOpenPlatformAccounts && (
                          <button
                            type="button"
                            onClick={() => onOpenPlatformAccounts('youtube')}
                            className="text-[11px] vp-t2 hover:vp-pt inline-flex items-center gap-1 cursor-pointer"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>管理 YouTube 下载 Cookie（用于抓歌下载音频）</span>
                          </button>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      {/* Connected Google Account Banner */}
                      <div
                        className="rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3"
                        style={{
                          background: 'color-mix(in srgb, var(--vp-primary) 8%, var(--vp-surface-2))',
                          border: '1px solid color-mix(in srgb, var(--vp-primary) 30%, var(--vp-border))',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {googleUser.photoURL ? (
                            <img
                              src={googleUser.photoURL}
                              alt={googleUser.displayName || 'Google'}
                              className="w-10 h-10 rounded-full object-cover shrink-0"
                            />
                          ) : (
                            <div
                              className="w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold shrink-0"
                              style={{background: 'var(--vp-btn-grad)'}}
                            >
                              {(googleUser.displayName || googleUser.email || 'G').slice(0, 1).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <p className="text-sm font-semibold vp-t1 truncate">
                              {googleUser.displayName || ytChannelTitle || 'Google 用户'}
                            </p>
                            <p className="text-[11px] vp-t2 truncate">
                              {googleUser.email || ytChannelTitle || '已连接 YouTube 只读授权'}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void loadMyYouTubePlaylists()}
                            disabled={ytLoadingList}
                            className="vp-btn vp-btn-soft vp-btn-sm"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${ytLoadingList ? 'animate-spin' : ''}`} />
                            <span>刷新歌单</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleConnectGoogle(true)}
                            disabled={ytAuthLoading}
                            className="vp-btn vp-btn-outline vp-btn-sm"
                          >
                            切换 Google 账号
                          </button>
                          {onGoogleSignOut && (
                            <button
                              type="button"
                              onClick={() => {
                                setYtPlaylists([]);
                                setYtError(null);
                                void onGoogleSignOut();
                              }}
                              className="vp-btn vp-btn-ghost vp-btn-sm"
                              style={{color: 'var(--vp-danger)'}}
                            >
                              <LogOut className="w-3.5 h-3.5" />
                              <span>退出</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {ytError && (
                        <div
                          className="rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                          style={{
                            background: 'color-mix(in srgb, var(--vp-danger) 10%, var(--vp-surface))',
                            border: '1px solid color-mix(in srgb, var(--vp-danger) 28%, transparent)',
                            color: 'var(--vp-danger)',
                          }}
                        >
                          <span className="flex-1 min-w-[200px]">{ytError.message}</span>
                          {ytError.code === 'UNAUTHORIZED' ? (
                            <GoogleSignInButton
                              loading={ytAuthLoading}
                              onClick={() => void handleConnectGoogle(true)}
                              label="重新授权"
                              className="!h-9 !px-3 !text-xs"
                            />
                          ) : (
                            <button
                              type="button"
                              onClick={() => void loadMyYouTubePlaylists()}
                              className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                            >
                              重试
                            </button>
                          )}
                        </div>
                      )}

                      {parsing && (
                        <div className="vp-card-flat p-5 flex items-center justify-center gap-2 text-xs vp-t2">
                          <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                          <span>正在拉取 YouTube 歌单全部曲目...</span>
                        </div>
                      )}

                      {ytLoadingList ? (
                        <div className="vp-card-flat p-6 flex items-center justify-center gap-2 text-xs vp-t2">
                          <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                          <span>正在加载您的 YouTube 私人与收藏歌单...</span>
                        </div>
                      ) : ytPlaylists.length > 0 ? (
                        <div className="space-y-2">
                          <div className="flex items-center justify-between text-xs vp-t2">
                            <span className="font-semibold vp-t1">
                              我的 YouTube 歌单（{ytPlaylists.length} 个）
                            </span>
                            <span>点击任意歌单导入曲目并自动分类抓歌</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[38vh] overflow-y-auto pr-1">
                            {ytPlaylists.map((pl) => (
                              <button
                                key={pl.id}
                                type="button"
                                disabled={parsing}
                                onClick={() => void handleSelectYouTubePlaylist(pl)}
                                className="flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors cursor-pointer disabled:opacity-50 hover:border-[var(--vp-primary)]"
                                style={{
                                  background: 'var(--vp-surface-2)',
                                  border: '1px solid var(--vp-border)',
                                }}
                              >
                                <div className="vp-cover w-14 h-14 shrink-0">
                                  <CoverArt
                                    src={pl.coverUrl}
                                    alt={pl.title}
                                    className="w-full h-full"
                                    size="sm"
                                  />
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <div className="flex items-center gap-1.5">
                                    <p className="text-xs sm:text-sm font-semibold vp-t1 truncate">
                                      {pl.title}
                                    </p>
                                    <span className="vp-badge-sq shrink-0">
                                      {pl.privacyStatus === 'private'
                                        ? '私人'
                                        : pl.privacyStatus === 'unlisted'
                                          ? '不公开'
                                          : '公开'}
                                    </span>
                                  </div>
                                  <p className="text-[11px] vp-t2 truncate">
                                    {pl.isLikesPlaylist
                                      ? 'YouTube 赞过的音乐列表'
                                      : `${pl.itemCount} 个视频/曲目`}
                                  </p>
                                </div>
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : !ytError ? (
                        <div className="vp-card-flat p-6 text-center text-xs vp-t2">
                          当前 Google 账号下暂无 YouTube 歌单，可先在 YouTube 创建或收藏歌单后点击刷新。
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              ) : mode === 'search' ? (
                <div className="space-y-4">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSearchQuery(val);
                        if (!val.trim() && hasSearched) {
                          setHasSearched(false);
                          setSearchItems([]);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleSearchPlaylists();
                        }
                      }}
                      placeholder="输入歌单关键词，如：8090经典、车载DJ、摇滚现场、周杰伦"
                      className="vp-input flex-1"
                      style={{minHeight: '44px'}}
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        value={searchPlatform}
                        onChange={(e) =>
                          handlePlatformChange(e.target.value as ExternalPlaylistSearchPlatform)
                        }
                        aria-label="歌单搜索平台"
                        className="min-h-[44px] rounded-2xl px-3 text-xs font-semibold focus:outline-none"
                        style={{
                          background: 'var(--vp-surface-2)',
                          border: '1px solid var(--vp-border)',
                          color: 'var(--vp-text)',
                        }}
                      >
                        <option value="all">全部国内平台（4大曲库）</option>
                        <option value="netease">网易云音乐</option>
                        <option value="qq">QQ 音乐</option>
                        <option value="kugou">酷狗音乐</option>
                        <option value="kuwo">酷我音乐</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => void handleSearchPlaylists()}
                        disabled={!searchQuery.trim() || searching}
                        className="vp-btn vp-btn-primary vp-btn-sm shrink-0"
                        style={{minHeight: '44px'}}
                      >
                        {searching ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Search className="w-4 h-4" />
                        )}
                        <span>{searching ? '搜索中...' : '搜歌单'}</span>
                      </button>
                    </div>
                  </div>

                  {/* Dynamic Platform Topic Chips */}
                  <div className="flex flex-wrap items-center gap-1.5 min-h-[34px]">
                    {loadingTags && platformTags.length <= 1 ? (
                      <span className="inline-flex items-center gap-1.5 text-xs vp-t2">
                        <Loader2 className="w-3.5 h-3.5 animate-spin vp-pt" />
                        <span>正在加载平台分类标签...</span>
                      </span>
                    ) : (
                      platformTags.map((tag) => {
                        const isActive = !hasSearched && activeBrowseTag.id === tag.id;
                        return (
                          <button
                            key={`${searchPlatform}-${tag.id}-${tag.name}`}
                            type="button"
                            onClick={() => {
                              setHasSearched(false);
                              setSearchQuery('');
                              setSearchItems([]);
                              setActiveBrowseTag(tag);
                            }}
                            className={`vp-chip ${isActive ? 'vp-chip-active' : ''}`}
                          >
                            {tag.name}
                          </button>
                        );
                      })
                    )}
                  </div>

                  {parsing && (
                    <div className="vp-card-flat p-6 flex items-center justify-center gap-2 text-xs vp-t2">
                      <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                      <span>正在读取歌单全部曲目...</span>
                    </div>
                  )}

                  {hasSearched ? (
                    searching ? (
                      <div className="vp-card-flat p-6 flex items-center justify-center gap-2 text-xs vp-t2">
                        <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                        <span>
                          正在从{' '}
                          {searchPlatform === 'all'
                            ? '网易云 / QQ / 酷狗 / 酷我'
                            : PLATFORM_LABELS[searchPlatform]}{' '}
                          搜索「{searchQuery}」...
                        </span>
                      </div>
                    ) : searchItems.length === 0 && !parseError ? (
                      <div className="vp-card-flat p-8 text-center text-xs vp-t2 space-y-2">
                        <p>当前平台暂未搜到匹配歌单，可切换上方平台或更换关键词重试。</p>
                        <button
                          type="button"
                          onClick={() => {
                            setHasSearched(false);
                            setSearchQuery('');
                            setSearchItems([]);
                          }}
                          className="text-xs font-semibold vp-pt hover:underline cursor-pointer"
                        >
                          返回平台热门歌单
                        </button>
                      </div>
                    ) : searchItems.length > 0 ? (
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between text-xs vp-t2">
                          <span className="font-semibold vp-t1">
                            {searchPlatform === 'all' ? '全部国内平台' : PLATFORM_LABELS[searchPlatform]} · 搜索「
                            {searchQuery}」（{searchItems.length}）
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              setHasSearched(false);
                              setSearchQuery('');
                              setSearchItems([]);
                            }}
                            className="text-xs vp-t2 hover:vp-pt cursor-pointer"
                          >
                            清空搜索
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[44vh] overflow-y-auto pr-1">
                          {searchItems.map((item) => (
                            <button
                              key={`${item.platform}-${item.id}`}
                              type="button"
                              disabled={parsing}
                              onClick={() => void handleSelectSearchItem(item)}
                              className="flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors cursor-pointer disabled:opacity-50 hover:border-[var(--vp-primary)]"
                              style={{
                                background: 'var(--vp-surface-2)',
                                border: '1px solid var(--vp-border)',
                              }}
                            >
                              <div className="vp-cover w-14 h-14 shrink-0">
                                <CoverArt
                                  src={item.coverUrl}
                                  alt={item.name}
                                  className="w-full h-full"
                                  size="sm"
                                />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="text-xs sm:text-sm font-semibold vp-t1 truncate">{item.name}</p>
                                <p className="text-[11px] vp-t2 truncate">
                                  {PLATFORM_LABELS[item.platform]}
                                  {item.trackCount > 0 ? ` · ${item.trackCount} 首` : ''} · {item.creator}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      </div>
                    ) : null
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between text-xs vp-t2">
                        <span className="font-semibold vp-t1">
                          {searchPlatform === 'all' ? '国内四大平台' : PLATFORM_LABELS[searchPlatform]} ·{' '}
                          {activeBrowseTag.name}
                        </span>
                        <span>点击任意歌单预览并一键抓歌</span>
                      </div>
                      {loadingToplists ? (
                        <div className="vp-card-flat p-6 flex items-center justify-center gap-2 text-xs vp-t2">
                          <Loader2 className="w-4 h-4 animate-spin vp-pt" />
                          <span>
                            正在动态获取{' '}
                            {searchPlatform === 'all' ? '国内各大平台' : PLATFORM_LABELS[searchPlatform]} 歌单...
                          </span>
                        </div>
                      ) : toplists.length > 0 ? (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[38vh] overflow-y-auto pr-1">
                          {toplists.map((item) => (
                            <button
                              key={`top-${item.platform}-${item.id}`}
                              type="button"
                              disabled={parsing}
                              onClick={() => void handleSelectSearchItem(item)}
                              className="flex items-center gap-3 p-2.5 rounded-2xl text-left transition-colors cursor-pointer disabled:opacity-50 hover:border-[var(--vp-primary)]"
                              style={{
                                background: 'var(--vp-surface-2)',
                                border: '1px solid var(--vp-border)',
                              }}
                            >
                              <div className="vp-cover w-12 h-12 shrink-0">
                                <CoverArt
                                  src={item.coverUrl}
                                  alt={item.name}
                                  className="w-full h-full"
                                  size="sm"
                                />
                              </div>
                              <div className="min-w-0 flex-1 space-y-1">
                                <p className="text-xs sm:text-sm font-semibold vp-t1 truncate">{item.name}</p>
                                <p className="text-[11px] vp-t2 truncate">
                                  {PLATFORM_LABELS[item.platform]}
                                  {item.trackCount > 0 ? ` · ${item.trackCount} 首` : ''} · {item.creator}
                                </p>
                              </div>
                            </button>
                          ))}
                        </div>
                      ) : (
                        <div className="vp-card-flat p-6 text-center text-xs vp-t2">
                          该分类下暂未拉取到歌单，请切换其他标签或直接输入关键词搜索。
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold vp-t2">
                        歌单分享链接 / 歌单 ID / 多行歌曲文本
                      </label>
                      <select
                        value={linkPlatformHint}
                        onChange={(e) =>
                          setLinkPlatformHint(e.target.value as ExternalPlaylistPlatform | '')
                        }
                        aria-label="指定来源平台"
                        className="h-9 rounded-xl px-2.5 text-xs font-medium focus:outline-none"
                        style={{
                          background: 'var(--vp-surface-2)',
                          border: '1px solid var(--vp-border)',
                          color: 'var(--vp-text)',
                        }}
                      >
                        <option value="">自动识别平台</option>
                        <option value="netease">网易云音乐</option>
                        <option value="qq">QQ 音乐</option>
                        <option value="kugou">酷狗音乐</option>
                        <option value="kuwo">酷我音乐</option>
                        <option value="spotify">Spotify</option>
                        <option value="apple">Apple Music</option>
                        <option value="deezer">Deezer</option>
                        <option value="audius">Audius</option>
                        <option value="youtube">YouTube 合集</option>
                        <option value="bilibili">B站合集</option>
                        <option value="text">纯文本清单</option>
                      </select>
                    </div>
                    <textarea
                      rows={5}
                      value={linkInput}
                      onChange={(e) => setLinkInput(e.target.value)}
                      placeholder={`支持粘贴以下任意平台链接或歌曲文本：\n1) 网易云 / QQ音乐 / 酷狗 / 酷我 歌单分享链接或短链\n2) Spotify：https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M\n3) Apple Music：https://music.apple.com/cn/playlist/.../pl.xxx\n4) Deezer / Audius / YouTube / B站合集链接，或每行一首歌：稻香 - 周杰伦`}
                      className="w-full rounded-2xl p-3.5 text-xs sm:text-sm outline-none focus:border-[var(--vp-primary)]"
                      style={{
                        background: 'var(--vp-surface-2)',
                        border: '1px solid var(--vp-border)',
                        color: 'var(--vp-text)',
                      }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {onOpenPlatformAccounts ? (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenPlatformAccounts(
                            linkPlatformHint === 'youtube' ? 'youtube' : 'bilibili'
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-semibold vp-pt hover:underline cursor-pointer"
                      >
                        <KeyRound className="w-3.5 h-3.5" />
                        <span>配置 YouTube / B站账号与 Cookie</span>
                      </button>
                    ) : (
                      <span />
                    )}
                    <button
                      type="button"
                      onClick={() => void handleParseInput()}
                      disabled={!linkInput.trim() || parsing}
                      className="vp-btn vp-btn-primary vp-btn-sm"
                    >
                      {parsing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ListMusic className="w-4 h-4" />
                      )}
                      <span>{parsing ? '正在解析...' : '解析歌单曲目'}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* Step 2: Preview, Categorize & Confirm Import */
            <div className="space-y-5">
              <div
                className="flex flex-col sm:flex-row gap-4 rounded-2xl p-4"
                style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
              >
                <div className="vp-cover w-24 h-24 shrink-0 shadow-md">
                  <CoverArt
                    src={detail.coverUrl}
                    alt={editedName || detail.name}
                    className="w-full h-full"
                    size="md"
                  />
                </div>
                <div className="flex-1 min-w-0 space-y-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold vp-t2 mb-1">歌单名称</label>
                    <input
                      type="text"
                      value={editedName}
                      onChange={(e) => setEditedName(e.target.value)}
                      className="vp-input font-semibold"
                      style={{minHeight: '40px'}}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold vp-t2 mb-1">简介</label>
                    <input
                      type="text"
                      value={editedDesc}
                      onChange={(e) => setEditedDesc(e.target.value)}
                      className="vp-input text-xs"
                      style={{minHeight: '38px'}}
                    />
                  </div>
                </div>
              </div>

              {/* Category Selection + Inline Custom Category */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold vp-t1">分配歌单分类</span>
                  <span className="text-[11px] vp-t2">
                    已推荐「{detail.suggestedCategory}」· 抓取后的歌曲也会自动归入该分类
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {availableCategories.map((cat) => {
                    const active = selectedCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`vp-chip ${active ? 'vp-chip-active' : ''}`}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newCategoryInput}
                    onChange={(e) => setNewCategoryInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleCreateCategory();
                      }
                    }}
                    placeholder="新建自定义分类，如：粤语金曲、深夜睡前"
                    className="vp-input flex-1 text-xs"
                    style={{minHeight: '40px'}}
                  />
                  <button
                    type="button"
                    onClick={() => void handleCreateCategory()}
                    disabled={!newCategoryInput.trim() || addingCategory}
                    className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                  >
                    <FolderPlus className="w-3.5 h-3.5" />
                    <span>新增分类</span>
                  </button>
                </div>
              </div>

              {/* Parsed Tracks Checklist */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold vp-t1">
                    歌单曲目（已选 {previewStats.selectedCount} / {detail.tracks.length} 首
                    {previewStats.alreadyInLib > 0 ? ` · 云端曲库已命中 ${previewStats.alreadyInLib} 首` : ''}）
                  </span>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedKeys(new Set(detail.tracks.map((t, idx) => `${idx}:${t.keyword}`)))
                      }
                      className="font-semibold vp-pt hover:underline cursor-pointer"
                    >
                      全选
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedKeys(new Set())}
                      className="vp-t2 hover:vp-t1 cursor-pointer"
                    >
                      清空
                    </button>
                  </div>
                </div>

                <div
                  className="rounded-2xl max-h-56 overflow-y-auto divide-y"
                  style={{
                    background: 'var(--vp-surface-2)',
                    border: '1px solid var(--vp-border)',
                  }}
                >
                  {detail.tracks.map((t, idx) => {
                    const key = `${idx}:${t.keyword}`;
                    const checked = selectedKeys.has(key);
                    const inLib = matchedTitleSet.has(normText(t.title));
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          setSelectedKeys((prev) => {
                            const next = new Set(prev);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            return next;
                          });
                        }}
                        className="w-full flex items-center gap-3 px-3.5 py-2.5 text-left hover:bg-[var(--vp-surface)] transition-colors cursor-pointer"
                        style={{borderColor: 'var(--vp-border)'}}
                      >
                        <div
                          className="w-4 h-4 rounded flex items-center justify-center shrink-0 transition-colors"
                          style={
                            checked
                              ? {
                                  background: 'var(--vp-primary)',
                                  border: '1px solid var(--vp-primary)',
                                  color: '#fff',
                                }
                              : {
                                  border: '1px solid var(--vp-text-3)',
                                  background: 'transparent',
                                }
                          }
                        >
                          {checked && <Check className="w-3 h-3 stroke-[3]" />}
                        </div>
                        <span className="w-6 text-[11px] font-mono-num vp-t3 shrink-0">{idx + 1}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold vp-t1 truncate">{t.title}</p>
                          <p className="text-[11px] vp-t2 truncate">
                            {t.artist}
                            {t.album ? ` · ${t.album}` : ''}
                          </p>
                        </div>
                        {inLib && <span className="vp-badge-sq">曲库已有</span>}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        {detail && (
          <div
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-6 py-3.5"
            style={{
              borderTop: '1px solid var(--vp-border)',
              background: 'var(--vp-surface-2)',
            }}
          >
            <span className="text-xs vp-t2">
              分类：{selectedCategory || '流行榜单'} · 待抓取约{' '}
              {Math.max(0, previewStats.selectedCount - previewStats.alreadyInLib)} 首
            </span>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleConfirmImport(false)}
                disabled={importing || previewStats.selectedCount === 0}
                className="vp-btn vp-btn-outline vp-btn-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>仅保存歌单</span>
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmImport(true)}
                disabled={importing || previewStats.selectedCount === 0}
                className="vp-btn vp-btn-primary vp-btn-sm"
              >
                {importing ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>导入并开始抓取</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

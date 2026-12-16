import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  CheckCircle2,
  Circle,
  Download,
  KeyRound,
  ListMusic,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Server,
  Trash2,
  X,
} from 'lucide-react';
import type {Track, WishlistCandidate} from '../types/music';

interface WishlistItem {
  keyword: string;
  line: number;
}

interface SyncStatus {
  running: boolean;
  mode?: 'incremental' | 'all';
  startedAt: number | null;
  finishedAt: number | null;
  exitCode: number | null;
  logs: string[];
}

interface WishlistModalProps {
  open: boolean;
  serverTracks?: Track[];
  onClose: () => void;
  onSyncComplete: () => Promise<void> | void;
  onPlayTrack?: (track: Track) => void;
  onRequestDeleteServerTrack?: (track: Track) => void;
  onOpenPlatformAccounts?: () => void;
  platformAccountsSummary?: string;
  onToast?: (msg: string) => void;
}

export const WishlistModal: React.FC<WishlistModalProps> = ({
  open,
  serverTracks = [],
  onClose,
  onSyncComplete,
  onPlayTrack,
  onRequestDeleteServerTrack,
  onOpenPlatformAccounts,
  platformAccountsSummary,
  onToast,
}) => {
  const [modalTab, setModalTab] = useState<'wishlist' | 'fetched'>('wishlist');
  const [libraryFilterText, setLibraryFilterText] = useState('');
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [wishlistPath, setWishlistPath] = useState('/var/www/music/wishlist.txt');
  const [loadingList, setLoadingList] = useState(false);

  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<WishlistCandidate[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);
  const [searchElapsed, setSearchElapsed] = useState<number | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [fetchingKeyword, setFetchingKeyword] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [confirmAll, setConfirmAll] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    running: false,
    mode: 'incremental',
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    logs: [],
  });
  const wasRunningRef = useRef(false);
  const logBoxRef = useRef<HTMLDivElement | null>(null);
  const onSyncCompleteRef = useRef(onSyncComplete);
  const onToastRef = useRef(onToast);

  useEffect(() => {
    onSyncCompleteRef.current = onSyncComplete;
  }, [onSyncComplete]);

  useEffect(() => {
    onToastRef.current = onToast;
  }, [onToast]);

  const fetchWishlist = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await fetch('/api/wishlist');
      const data = await res.json();
      if (res.ok) {
        setItems(Array.isArray(data.items) ? data.items : []);
        if (data.path) setWishlistPath(data.path);
      }
    } finally {
      setLoadingList(false);
    }
  }, []);

  const fetchSyncStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/wishlist/sync/status');
      if (!res.ok) return;
      const data: SyncStatus = await res.json();
      setSyncStatus(data);
      if (wasRunningRef.current && !data.running) {
        wasRunningRef.current = false;
        await onSyncCompleteRef.current();
        onToastRef.current?.(data.exitCode === 0 ? '曲库同步完成' : '同步任务已结束');
      } else if (data.running) {
        wasRunningRef.current = true;
      }
    } catch {
      // ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void fetchWishlist();
    void fetchSyncStatus();
  }, [open, fetchWishlist, fetchSyncStatus]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || !syncStatus.running) return;
    const timer = window.setInterval(() => {
      void fetchSyncStatus();
    }, 1500);
    return () => window.clearInterval(timer);
  }, [open, syncStatus.running, fetchSyncStatus]);

  useEffect(() => {
    if (logBoxRef.current) {
      logBoxRef.current.scrollTop = logBoxRef.current.scrollHeight;
    }
  }, [syncStatus.logs, showLogs]);

  // 由真实日志推导进度（处理了几首 / 总清单数），不做虚假进度
  const progressInfo = useMemo(() => {
    const logs = syncStatus.logs || [];
    const processed = logs.filter((line) => /处理:/.test(line)).length;
    const total = items.length;
    const summaryLine = [...logs].reverse().find((line) => /本轮结束|新增/.test(line)) || '';
    const pick = (re: RegExp) => {
      const m = summaryLine.match(re);
      return m ? Number(m[1]) : null;
    };
    const added = pick(/新增\s*(\d+)/);
    const skipped = pick(/跳过\s*(\d+)/);
    const failed = pick(/失败\s*(\d+)/);
    const finished = !syncStatus.running && logs.length > 0;
    const pct = finished ? 100 : syncStatus.running ? (total > 0 ? Math.min(96, Math.round((processed / total) * 100)) : 8) : 0;
    const currentKeyword =
      [...logs].reverse().find((line) => /处理:/.test(line))?.replace(/^.*处理:\s*/, '').trim() || null;
    const phaseIndex = finished ? 2 : syncStatus.running ? (processed > 0 ? 1 : 0) : -1;
    return {processed, total, added, skipped, failed, finished, pct, currentKeyword, phaseIndex, hasData: logs.length > 0 || syncStatus.running};
  }, [syncStatus, items.length]);

  const matchTrackForKeyword = useCallback(
    (kw: string): Track | undefined => {
      const tokens = kw
        .toLowerCase()
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (tokens.length === 0) return undefined;
      return serverTracks.find((t) => {
        const hay = `${t.title} ${t.artist} ${t.sourceId}`.toLowerCase();
        return tokens.every((tok) => hay.includes(tok));
      });
    },
    [serverTracks]
  );

  const filteredServerTracks = useMemo(() => {
    const q = libraryFilterText.trim().toLowerCase();
    if (!q) return serverTracks;
    return serverTracks.filter((t) =>
      `${t.title} ${t.artist} ${t.album} ${t.sourceId}`.toLowerCase().includes(q)
    );
  }, [serverTracks, libraryFilterText]);

  if (!open) return null;

  const handleAdd = async (kwToAdd?: string) => {
    const target = (kwToAdd ?? keyword).trim();
    if (!target || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/wishlist', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({keyword: target}),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast?.(data.error || '添加失败');
        return;
      }
      setItems(Array.isArray(data.items) ? data.items : []);
      if (!kwToAdd) setKeyword('');
      onToast?.(data.added ? `已加入心愿单：${target}` : `已在心愿单中：${target}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRemove = async (target: string) => {
    const res = await fetch('/api/wishlist', {
      method: 'DELETE',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({keyword: target}),
    });
    const data = await res.json();
    if (res.ok) {
      setItems(Array.isArray(data.items) ? data.items : []);
      onToast?.(`已移除：${target}`);
    }
  };

  const handleSearch = async () => {
    const q = keyword.trim();
    if (!q || searching) return;
    const startedAt = performance.now();
    setSearching(true);
    setSearchError(null);
    setSearchMessage(null);
    setSearchElapsed(null);
    setHasSearched(true);
    setCandidates([]);
    try {
      const res = await fetch(`/api/wishlist/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      const elapsed = Math.round((performance.now() - startedAt) / 100) / 10;
      setSearchElapsed(elapsed);
      if (!res.ok) {
        setSearchError(data.error || '搜索失败');
        return;
      }
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
      if (typeof data.message === 'string' && data.message) {
        setSearchMessage(data.message);
      }
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '搜索请求失败');
    } finally {
      setSearching(false);
    }
  };

  const handleFetchOne = async (targetKeyword: string, candidate?: WishlistCandidate) => {
    const q = targetKeyword.trim();
    if (!q || fetchingKeyword || syncStatus.running) return;
    setFetchingKeyword(q);
    try {
      const res = await fetch('/api/wishlist/fetch-one', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          keyword: q,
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
      const data = await res.json();
      if (!res.ok || !data.ok) {
        const msg = data.message || data.error || '抓取失败';
        setSearchError(msg);
        onToast?.(msg);
        return;
      }
      setSearchError(null);
      await onSyncComplete();
      onToast?.(data.message || `「${q}」抓取完成`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '单曲抓取请求失败';
      setSearchError(msg);
      onToast?.(msg);
    } finally {
      setFetchingKeyword(null);
    }
  };

  const handleSync = async (all = false) => {
    if (syncStatus.running || fetchingKeyword) return;
    setConfirmAll(false);
    try {
      const res = await fetch('/api/wishlist/sync', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({all}),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast?.(data.error || '启动同步失败');
        return;
      }
      wasRunningRef.current = true;
      setSyncStatus(data.status);
      setShowLogs(true);
      onToast?.(all ? '已启动全部重抓（并发重新抓取覆盖）' : '已启动高速增量同步（只抓新增）');
    } catch {
      onToast?.('启动同步失败');
    }
  };

  const steps = [
    {label: '解析心愿单并比对已下载曲目', done: progressInfo.phaseIndex > 0, active: progressInfo.phaseIndex === 0},
    {
      label: progressInfo.currentKeyword ? `抓取新增曲目：${progressInfo.currentKeyword}` : '抓取新增曲目',
      done: progressInfo.phaseIndex > 1,
      active: progressInfo.phaseIndex === 1,
    },
    {label: '写入曲库并刷新索引', done: progressInfo.finished && syncStatus.exitCode === 0, active: false},
  ];

  const ringRadius = 34;
  const ringCirc = 2 * Math.PI * ringRadius;
  const ringOffset = ringCirc * (1 - progressInfo.pct / 100);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{
        background: 'var(--vp-scrim)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
      }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[93vh] sm:max-h-[88vh] flex flex-col rounded-t-[28px] sm:rounded-[28px] border border-[var(--vp-border)] vp-sheet-enter overflow-hidden"
        style={{background: 'var(--vp-surface)', boxShadow: 'var(--vp-shadow-lg)'}}
        onClick={(e) => e.stopPropagation()}
      >
        {/* 渐变头部 */}
        <div
          className="relative shrink-0 px-5 sm:px-6 pt-4 pb-5"
          style={{
            background:
              'radial-gradient(120% 130% at 85% -10%, color-mix(in srgb, var(--vp-primary) 34%, transparent) 0%, transparent 62%), radial-gradient(90% 100% at 0% 0%, color-mix(in srgb, var(--vp-primary-light) 26%, transparent) 0%, transparent 60%), var(--vp-surface-2)',
          }}
        >
          <div className="sm:hidden">
            <div className="vp-sheet-handle -mt-1 mb-3" />
          </div>
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div
                className="w-12 h-12 rounded-2xl flex items-center justify-center text-white shrink-0 shadow-lg"
                style={{background: 'var(--vp-btn-grad)'}}
              >
                <Rocket className="w-6 h-6" />
              </div>
              <div className="min-w-0">
                <h3 className="text-xl font-semibold vp-t1 truncate">心愿单抓歌</h3>
                <p className="text-xs vp-t2 truncate">输入「歌名 歌手」，一键抓取你想要的音乐</p>
                <p className="text-[10px] font-mono-num vp-t3 truncate mt-0.5">{wishlistPath}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭心愿单"
              className="vp-icon-btn -mr-1 shrink-0"
              style={{background: 'var(--vp-surface)'}}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* 内容 */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* 顶部模式切换：心愿单抓歌 / 已入库服务器曲目 */}
          <div
            className="inline-flex items-center gap-1 p-1 rounded-2xl"
            style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
          >
            <button
              type="button"
              onClick={() => setModalTab('wishlist')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                modalTab === 'wishlist' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
              }`}
              style={modalTab === 'wishlist' ? {background: 'var(--vp-btn-grad)'} : undefined}
            >
              <ListMusic className="w-3.5 h-3.5" />
              <span>抓歌清单 ({items.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setModalTab('fetched')}
              className={`min-h-[34px] inline-flex items-center gap-1.5 px-3.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                modalTab === 'fetched' ? 'text-white shadow-sm' : 'vp-t2 hover:vp-t1'
              }`}
              style={modalTab === 'fetched' ? {background: 'var(--vp-btn-grad)'} : undefined}
            >
              <Server className="w-3.5 h-3.5" />
              <span>已入库服务器曲库 ({serverTracks.length})</span>
            </button>
          </div>

          {modalTab === 'fetched' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={libraryFilterText}
                  onChange={(e) => setLibraryFilterText(e.target.value)}
                  placeholder="筛选已抓取或服务器曲库中的歌曲、歌手..."
                  className="vp-input flex-1 rounded-full px-4 text-xs"
                  style={{minHeight: '40px'}}
                />
                <button
                  type="button"
                  onClick={() => void onSyncComplete()}
                  className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>刷新</span>
                </button>
              </div>
              {filteredServerTracks.length === 0 ? (
                <div
                  className="rounded-2xl p-8 text-center text-xs vp-t2"
                  style={{background: 'var(--vp-surface-2)'}}
                >
                  {serverTracks.length === 0
                    ? '当前服务器曲库为空，请在左侧「抓歌清单」搜索并抓取歌曲。'
                    : '未找到匹配的已入库歌曲。'}
                </div>
              ) : (
                <div
                  className="rounded-2xl divide-y border border-[var(--vp-border)] max-h-[46vh] overflow-y-auto"
                  style={{background: 'var(--vp-surface)', borderColor: 'var(--vp-border)'}}
                >
                  {filteredServerTracks.map((track) => (
                    <div
                      key={track.id}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[var(--vp-surface-2)]"
                      style={{borderColor: 'var(--vp-border)'}}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium vp-t1 truncate">{track.title}</p>
                        <p className="text-[11px] vp-t2 truncate">
                          {track.artist} · {track.format}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {onPlayTrack && (
                          <button
                            type="button"
                            onClick={() => onPlayTrack(track)}
                            title="播放此曲"
                            className="vp-chip min-h-[30px] px-2.5"
                          >
                            <Play className="w-3 h-3 fill-current vp-pt" />
                            <span>播放</span>
                          </button>
                        )}
                        {onRequestDeleteServerTrack && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteServerTrack(track)}
                            aria-label={`删除 ${track.title}`}
                            title="从服务器曲库删除"
                            className="vp-icon-btn w-8 h-8 hover:text-[var(--vp-danger)]"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
          {/* 输入与搜索 */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSearch();
                  }
                }}
                placeholder="输入歌名 + 歌手，如：晴天 周杰伦"
                className="vp-input flex-1 rounded-full px-5"
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  disabled={!keyword.trim() || searching}
                  className="vp-btn vp-btn-primary flex-1 sm:flex-none rounded-full"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>{searching ? '搜索中' : '搜索候选'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAdd()}
                  disabled={!keyword.trim() || submitting}
                  className="vp-btn vp-btn-soft rounded-full shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>加入清单</span>
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-[11px] vp-t3">
                支持「歌名 歌手」或「歌手 歌名」；回车直接并发检索
              </p>
              {onOpenPlatformAccounts && (
                <button
                  type="button"
                  onClick={onOpenPlatformAccounts}
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold vp-pt hover:underline cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>
                    {platformAccountsSummary
                      ? `抓歌账号：${platformAccountsSummary}`
                      : '配置 YouTube / B站账号与 Cookie'}
                  </span>
                </button>
              )}
            </div>
          </div>

          {/* 候选预览 */}
          {(searching || hasSearched) && (
            <div className="rounded-2xl p-4 space-y-2.5" style={{background: 'var(--vp-surface-2)'}}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold vp-t1">候选源预览</span>
                  {!searching && searchElapsed !== null && (
                    <span className="text-[11px] font-mono-num vp-t3">耗时 {searchElapsed}s</span>
                  )}
                </div>
                {searching ? (
                  <span className="text-xs vp-t2">正在并发检索音源...</span>
                ) : (
                  candidates.length > 0 &&
                  keyword.trim() && (
                    <button
                      type="button"
                      onClick={() => void handleFetchOne(keyword.trim())}
                      disabled={Boolean(fetchingKeyword) || syncStatus.running}
                      className="vp-btn vp-btn-primary vp-btn-sm rounded-full"
                    >
                      {fetchingKeyword === keyword.trim() ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>{fetchingKeyword === keyword.trim() ? '抓取中...' : '立即抓这一首'}</span>
                    </button>
                  )
                )}
              </div>
              {searchError && (
                <div
                  className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                  style={{
                    background: 'color-mix(in srgb, var(--vp-danger) 10%, transparent)',
                    color: 'var(--vp-danger)',
                  }}
                >
                  <span>{searchError}</span>
                  <button
                    type="button"
                    onClick={() => void handleSearch()}
                    className="shrink-0 underline font-semibold cursor-pointer"
                  >
                    重试
                  </button>
                </div>
              )}
              {!searching && !searchError && candidates.length === 0 && (
                <p className="text-xs vp-t2">
                  {searchMessage || '未搜索到匹配候选，可尝试调整「歌名 歌手」关键词。'}
                </p>
              )}
              {candidates.length > 0 && (
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {candidates.map((c) => {
                    const rowKw = c.title.includes(' - ')
                      ? `${c.title.split(' - ').slice(1).join(' - ').trim()} ${c.title.split(' - ')[0].trim()}`
                      : keyword.trim();
                    const isFetchingThis = fetchingKeyword === rowKw;
                    return (
                      <div
                        key={`${c.index}-${c.source}`}
                        className="flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs border border-[var(--vp-border)]"
                        style={{background: 'var(--vp-surface)'}}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="vp-t1 font-medium truncate">{c.title}</p>
                          <p className="vp-t2 truncate mt-0.5">
                            {c.source} · {c.format.toUpperCase()} · {c.size}
                            {c.duration && c.duration !== '-' ? ` · ${c.duration}` : ''}
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => void handleFetchOne(rowKw, c)}
                            disabled={Boolean(fetchingKeyword) || syncStatus.running}
                            className="vp-chip min-h-[30px] px-3 vp-chip-active"
                          >
                            {isFetchingThis ? '抓取中...' : '抓取'}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAdd(rowKw)}
                            className="vp-chip min-h-[30px] px-3"
                          >
                            + 清单
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 抓取进度 / 统计 */}
          {progressInfo.hasData && (
            <div className="rounded-2xl p-4" style={{background: 'var(--vp-surface-2)'}}>
              <div className="flex items-center gap-4">
                {/* 圆环进度 */}
                <div className="relative w-[92px] h-[92px] shrink-0">
                  <svg viewBox="0 0 80 80" className="w-full h-full -rotate-90">
                    <circle
                      cx="40"
                      cy="40"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--vp-surface-3)"
                      strokeWidth="7"
                    />
                    <circle
                      cx="40"
                      cy="40"
                      r={ringRadius}
                      fill="none"
                      stroke="var(--vp-primary)"
                      strokeWidth="7"
                      strokeLinecap="round"
                      strokeDasharray={ringCirc}
                      strokeDashoffset={ringOffset}
                      style={{transition: 'stroke-dashoffset 0.4s ease'}}
                    />
                  </svg>
                  <div className="absolute inset-0 flex items-center justify-center">
                    <span className="text-lg font-semibold font-mono-num vp-t1">{progressInfo.pct}%</span>
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold vp-t1">
                      {syncStatus.running
                        ? '正在抓取中...'
                        : syncStatus.exitCode === 0
                        ? '同步完成'
                        : '同步已结束'}
                    </span>
                    <span className="vp-badge-sq">{syncStatus.mode === 'all' ? '全部重抓' : '只抓新增'}</span>
                  </div>
                  <p className="text-xs vp-t2">
                    {syncStatus.running
                      ? progressInfo.total > 0
                        ? `已处理 ${progressInfo.processed}/${progressInfo.total} 首 · 预计剩余取决于网络`
                        : '正在比对已下载曲目…'
                      : `已处理 ${progressInfo.processed} 首`}
                  </p>
                  {(progressInfo.added !== null || progressInfo.skipped !== null || progressInfo.failed !== null) && (
                    <div className="flex items-center flex-wrap gap-1.5 pt-0.5">
                      {progressInfo.added !== null && (
                        <span className="vp-badge-sq">新增 {progressInfo.added}</span>
                      )}
                      {progressInfo.skipped !== null && (
                        <span className="vp-chip min-h-[22px] px-2 text-[10px]">跳过 {progressInfo.skipped}</span>
                      )}
                      {progressInfo.failed !== null && (
                        <span
                          className="vp-badge-sq"
                          style={{
                            background: 'color-mix(in srgb, var(--vp-danger) 12%, transparent)',
                            color: 'var(--vp-danger)',
                          }}
                        >
                          失败 {progressInfo.failed}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* 步骤清单 */}
              <div className="mt-3.5 grid gap-2">
                {steps.map((step) => (
                  <div key={step.label} className="flex items-center gap-2.5 text-xs">
                    {step.done ? (
                      <CheckCircle2 className="w-4 h-4 vp-pt shrink-0" />
                    ) : step.active ? (
                      <Loader2 className="w-4 h-4 vp-pt animate-spin shrink-0" />
                    ) : (
                      <Circle className="w-4 h-4 vp-t3 shrink-0" />
                    )}
                    <span className={step.done || step.active ? 'vp-t1' : 'vp-t3'}>{step.label}</span>
                  </div>
                ))}
              </div>

              {syncStatus.logs.length > 0 && (
                <div className="mt-3">
                  <button
                    type="button"
                    onClick={() => setShowLogs((v) => !v)}
                    className="text-[11px] font-semibold vp-pt cursor-pointer"
                  >
                    {showLogs ? '收起实时日志' : `展开实时日志（${syncStatus.logs.length} 行）`}
                  </button>
                  {showLogs && (
                    <div
                      ref={logBoxRef}
                      className="mt-2 rounded-xl p-3 max-h-40 overflow-y-auto font-mono text-[11px] leading-relaxed vp-t2 whitespace-pre-wrap border border-[var(--vp-border)]"
                      style={{background: 'var(--vp-surface)'}}
                    >
                      {syncStatus.logs.join('\n')}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 当前心愿单 */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold vp-t2">当前心愿单（{items.length} 首）</span>
              <button
                type="button"
                onClick={() => void fetchWishlist()}
                disabled={loadingList}
                className="vp-btn vp-btn-ghost vp-btn-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                <span>刷新</span>
              </button>
            </div>

            {items.length === 0 ? (
              <div
                className="rounded-2xl p-6 text-center text-xs vp-t2"
                style={{background: 'var(--vp-surface-2)'}}
              >
                <ListMusic className="w-6 h-6 vp-t3 mx-auto mb-2" />
                心愿单暂无歌曲，请在上方输入「歌名 歌手」添加。
              </div>
            ) : (
              <div
                className="rounded-2xl divide-y border border-[var(--vp-border)] max-h-56 overflow-y-auto"
                style={{background: 'var(--vp-surface)', borderColor: 'var(--vp-border)'}}
              >
                {items.map((item) => {
                  const isFetchingItem = fetchingKeyword === item.keyword;
                  const matchedTrack = matchTrackForKeyword(item.keyword);
                  return (
                    <div
                      key={`${item.line}-${item.keyword}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-[var(--vp-surface-2)]"
                      style={{borderColor: 'var(--vp-border)'}}
                    >
                      <div className="min-w-0 flex-1 flex items-center gap-2">
                        <span className="text-sm vp-t1 truncate">{item.keyword}</span>
                        {matchedTrack && <span className="vp-badge-sq shrink-0">已入库</span>}
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {matchedTrack && onPlayTrack ? (
                          <button
                            type="button"
                            onClick={() => onPlayTrack(matchedTrack)}
                            title="直接播放已入库曲目"
                            className="vp-chip min-h-[30px] px-2.5 vp-chip-active"
                          >
                            <Play className="w-3 h-3 fill-current" />
                            <span>播放</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => void handleFetchOne(item.keyword)}
                            disabled={Boolean(fetchingKeyword) || syncStatus.running}
                            title="立即抓取此曲目"
                            className="vp-chip min-h-[30px] px-3"
                          >
                            {isFetchingItem ? '抓取中...' : '单曲抓取'}
                          </button>
                        )}
                        {matchedTrack && onRequestDeleteServerTrack && (
                          <button
                            type="button"
                            onClick={() => onRequestDeleteServerTrack(matchedTrack)}
                            title="删除服务器曲库中的该音频文件"
                            aria-label={`删除已抓歌曲 ${matchedTrack.title}`}
                            className="vp-icon-btn w-8 h-8 hover:text-[var(--vp-danger)]"
                          >
                            <Server className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleRemove(item.keyword)}
                          title="从心愿单移除"
                          aria-label={`移除 ${item.keyword}`}
                          className="vp-icon-btn w-8 h-8 hover:text-[var(--vp-danger)]"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
            </>
          )}
        </div>

        {/* 全部重抓二次确认 */}
        {confirmAll && (
          <div
            className="px-4 sm:px-5 py-3 border-t border-[var(--vp-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
            style={{background: 'color-mix(in srgb, var(--vp-danger) 8%, var(--vp-surface))'}}
          >
            <p className="text-xs vp-t1">
              全部重抓会忽略已下载记录、逐首重新下载并覆盖原文件，耗时较长，确定继续？
            </p>
            <div className="flex items-center gap-2 justify-end shrink-0">
              <button type="button" onClick={() => setConfirmAll(false)} className="vp-btn vp-btn-ghost vp-btn-sm">
                取消
              </button>
              <button
                type="button"
                onClick={() => void handleSync(true)}
                className="vp-btn vp-btn-sm"
                style={{background: 'var(--vp-danger)', color: '#fff'}}
              >
                确定重抓
              </button>
            </div>
          </div>
        )}

        {/* 底部操作 */}
        <div
          className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-4 sm:px-5 py-3.5 border-t border-[var(--vp-border)]"
          style={{
            background: 'var(--vp-surface-2)',
            paddingBottom: 'calc(0.875rem + env(safe-area-inset-bottom, 0px))',
          }}
        >
          <p className="text-[11px] vp-t2 text-center sm:text-left">
            默认只抓新增，已下载的自动跳过
          </p>
          <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
            <button type="button" onClick={onClose} className="vp-btn vp-btn-ghost vp-btn-sm">
              关闭
            </button>
            <button
              type="button"
              onClick={() => setConfirmAll(true)}
              disabled={syncStatus.running || Boolean(fetchingKeyword)}
              title="忽略已下载记录，逐首重新抓取并覆盖"
              className="vp-btn vp-btn-outline vp-btn-sm"
            >
              <RefreshCw className="w-4 h-4" />
              <span>全部重抓</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSync(false)}
              disabled={syncStatus.running || Boolean(fetchingKeyword)}
              className="vp-btn vp-btn-primary vp-btn-sm rounded-full px-5"
            >
              {syncStatus.running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
              <span>{syncStatus.running ? '正在同步...' : '同步新增'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

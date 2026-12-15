import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Download, ListMusic, Loader2, Plus, RefreshCw, Search, Trash2, X} from 'lucide-react';

interface WishlistItem {
  keyword: string;
  line: number;
}

interface WishlistCandidate {
  index: number;
  source: string;
  title: string;
  format: string;
  size: string;
  duration: string;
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
  onClose: () => void;
  onSyncComplete: () => Promise<void> | void;
  onToast?: (msg: string) => void;
}

export const WishlistModal: React.FC<WishlistModalProps> = ({
  open,
  onClose,
  onSyncComplete,
  onToast,
}) => {
  const [keyword, setKeyword] = useState('');
  const [items, setItems] = useState<WishlistItem[]>([]);
  const [wishlistPath, setWishlistPath] = useState('/var/www/music/wishlist.txt');
  const [loadingList, setLoadingList] = useState(false);

  const [searching, setSearching] = useState(false);
  const [candidates, setCandidates] = useState<WishlistCandidate[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const [submitting, setSubmitting] = useState(false);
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
        await onSyncComplete();
        onToast?.(data.exitCode === 0 ? '曲库同步完成' : '同步任务已结束');
      } else if (data.running) {
        wasRunningRef.current = true;
      }
    } catch {
      // ignore transient poll errors
    }
  }, [onSyncComplete, onToast]);

  useEffect(() => {
    if (!open) return;
    void fetchWishlist();
    void fetchSyncStatus();
  }, [open, fetchWishlist, fetchSyncStatus]);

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
  }, [syncStatus.logs]);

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
    setSearching(true);
    setSearchError(null);
    setHasSearched(true);
    setCandidates([]);
    try {
      const res = await fetch(`/api/wishlist/search?q=${encodeURIComponent(q)}`);
      const data = await res.json();
      if (!res.ok) {
        setSearchError(data.error || '搜索失败');
        return;
      }
      setCandidates(Array.isArray(data.candidates) ? data.candidates : []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : '搜索请求失败');
    } finally {
      setSearching(false);
    }
  };

  const handleSync = async (all = false) => {
    if (syncStatus.running) return;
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
      onToast?.(all ? '已启动全部重抓（忽略已下载，较慢）' : '已启动增量同步（只抓新增）');
    } catch {
      onToast?.('启动同步失败');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-xl bg-[#282828] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#1ED760]/15 text-[#1ED760] flex items-center justify-center shrink-0">
              <ListMusic className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-white truncate">心愿单抓歌与同步</h3>
              <p className="text-xs text-[#B3B3B3] truncate font-mono-num">{wishlistPath}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-full text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Search & Add */}
          <div className="space-y-2.5">
            <label className="block text-xs font-bold uppercase tracking-wider text-[#B3B3B3]">
              添加或搜索歌源（格式：歌名 歌手）
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleAdd();
                  }
                }}
                placeholder="例如：稻香 周杰伦"
                className="flex-1 min-h-[42px] rounded-lg bg-[#181818] border border-white/15 px-3.5 text-sm text-white placeholder-[#727272] focus:outline-none focus:border-[#1ED760]"
              />
              <div className="flex gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleSearch()}
                  disabled={!keyword.trim() || searching}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg border border-white/25 hover:border-white px-4 text-xs font-bold text-white cursor-pointer disabled:opacity-40"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span>搜索候选</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleAdd()}
                  disabled={!keyword.trim() || submitting}
                  className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1ED760] hover:bg-[#1fdf64] px-4 text-xs font-bold text-black cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-4 h-4" />
                  <span>加入清单</span>
                </button>
              </div>
            </div>
          </div>

          {/* Search Candidates */}
          {(searching || hasSearched) && (
            <div className="rounded-lg bg-[#181818] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-white">候选源预览</span>
                {searching && <span className="text-xs text-[#B3B3B3]">正在检索音源（约需几秒）...</span>}
              </div>
              {searchError && <p className="text-xs text-red-400">{searchError}</p>}
              {!searching && !searchError && candidates.length === 0 && (
                <p className="text-xs text-[#B3B3B3]">未搜索到匹配候选，可尝试调整「歌名 歌手」关键词。</p>
              )}
              {candidates.length > 0 && (
                <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                  {candidates.map((c) => (
                    <div
                      key={`${c.index}-${c.source}`}
                      className="flex items-center justify-between gap-3 rounded-md bg-white/5 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="text-white font-medium truncate">{c.title}</p>
                        <p className="text-[#B3B3B3] truncate">
                          {c.source} · {c.format.toUpperCase()} · {c.size}
                          {c.duration && c.duration !== '-' ? ` · ${c.duration}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleAdd(keyword.trim())}
                        className="shrink-0 rounded-full bg-white/10 hover:bg-[#1ED760] hover:text-black px-3 py-1 text-[11px] font-bold text-white cursor-pointer transition-colors"
                      >
                        + 清单
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Current Wishlist */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-[#B3B3B3]">
                当前心愿单（{items.length} 首）
              </span>
              <button
                type="button"
                onClick={() => void fetchWishlist()}
                disabled={loadingList}
                className="inline-flex items-center gap-1 text-xs text-[#B3B3B3] hover:text-white cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
                <span>刷新</span>
              </button>
            </div>

            {items.length === 0 ? (
              <div className="rounded-lg bg-[#181818] p-6 text-center text-xs text-[#B3B3B3]">
                心愿单暂无歌曲，请在上方输入「歌名 歌手」添加。
              </div>
            ) : (
              <div className="rounded-lg bg-[#181818] divide-y divide-white/5 max-h-52 overflow-y-auto">
                {items.map((item) => (
                  <div
                    key={`${item.line}-${item.keyword}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-white/5"
                  >
                    <span className="text-sm text-white truncate">{item.keyword}</span>
                    <button
                      type="button"
                      onClick={() => void handleRemove(item.keyword)}
                      title="从心愿单移除"
                      className="p-1.5 rounded-md text-[#B3B3B3] hover:text-red-400 hover:bg-white/10 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Sync Logs */}
          {(syncStatus.running || syncStatus.logs.length > 0) && (
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-[#B3B3B3]">
                  同步日志
                  {syncStatus.mode === 'all' ? ' · 全部重抓' : ' · 只抓新增'}
                  {syncStatus.running ? '（运行中...）' : syncStatus.exitCode === 0 ? '（已完成）' : ''}
                </span>
              </div>
              <div
                ref={logBoxRef}
                className="rounded-lg bg-black/60 p-3 max-h-40 overflow-y-auto font-mono text-[11px] leading-relaxed text-[#D4D4D4] whitespace-pre-wrap"
              >
                {syncStatus.logs.join('\n')}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-white/10 bg-[#202020]">
          <p className="text-[11px] sm:text-xs text-[#B3B3B3] text-center sm:text-left">
            默认只抓新增，已下载的自动跳过
          </p>
          <div className="flex items-center justify-end gap-2 shrink-0 w-full sm:w-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 rounded-full border border-white/25 text-xs font-bold text-white hover:border-white cursor-pointer"
            >
              关闭
            </button>
            <button
              type="button"
              onClick={() => void handleSync(true)}
              disabled={syncStatus.running}
              title="忽略已下载记录，逐首重新抓取并覆盖"
              className="min-h-[40px] inline-flex items-center gap-2 px-4 rounded-full border border-white/25 hover:border-white text-xs font-bold text-white cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className="w-4 h-4" />
              <span>全部重抓</span>
            </button>
            <button
              type="button"
              onClick={() => void handleSync(false)}
              disabled={syncStatus.running}
              className="min-h-[40px] inline-flex items-center gap-2 px-5 rounded-full bg-[#1ED760] hover:bg-[#1fdf64] text-xs font-bold text-black cursor-pointer disabled:opacity-60"
            >
              {syncStatus.running ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>{syncStatus.running ? '正在同步...' : '同步新增'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

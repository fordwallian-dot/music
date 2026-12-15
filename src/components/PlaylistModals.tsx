import React, {useState} from 'react';
import {Check, FolderSearch, Plus, Upload, X} from 'lucide-react';
import type {Playlist, Track} from '../types/music';

interface CreatePlaylistModalProps {
  open: boolean;
  categories?: string[];
  onClose: () => void;
  onCreate: (name: string, description: string, category?: string) => Promise<void>;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({
  open,
  categories = ['8090经典歌曲', '网络流行', '摇滚', '经典英文歌曲', '流行榜单'],
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState(categories[0] || '流行榜单');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate(name.trim(), description.trim(), category.trim() || undefined);
      setName('');
      setDescription('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="vp-modal-backdrop" onClick={onClose}>
      <form
        onSubmit={handleSubmit}
        className="vp-modal-panel max-w-md p-5 sm:p-6 space-y-5 vp-sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-xl font-semibold vp-t1">创建歌单</h3>
          <button type="button" onClick={onClose} aria-label="关闭创建歌单" className="vp-icon-btn -mr-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-4">
          <div>
            <label className="block text-xs font-semibold vp-t2 mb-1.5">歌单名称</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：深夜无损试音集"
              className="vp-input"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold vp-t2 mb-1.5">歌单分类</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {categories.slice(0, 8).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`vp-chip ${category === cat ? 'vp-chip-active' : ''}`}
                >
                  {cat}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="也可直接输入新分类名称"
              className="vp-input"
              style={{minHeight: '42px'}}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold vp-t2 mb-1.5">添加简介（可选）</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="记录这张歌单的心情或流派"
              className="vp-input"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="vp-btn vp-btn-ghost">
            取消
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="vp-btn vp-btn-primary"
          >
            {submitting ? '保存中...' : '保存'}
          </button>
        </div>
      </form>
    </div>
  );
};

interface AddToPlaylistModalProps {
  track: Track | null;
  playlists: Playlist[];
  onClose: () => void;
  onSelectPlaylist: (playlistId: string, track: Track) => Promise<void>;
  onOpenCreate: () => void;
}

export const AddToPlaylistModal: React.FC<AddToPlaylistModalProps> = ({
  track,
  playlists,
  onClose,
  onSelectPlaylist,
  onOpenCreate,
}) => {
  if (!track) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{background: 'var(--vp-scrim)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)'}}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-[24px] sm:rounded-[24px] p-5 sm:p-6 max-h-[78vh] flex flex-col vp-sheet-enter border border-[var(--vp-border)]"
        style={{
          background: 'var(--vp-surface)',
          boxShadow: 'var(--vp-shadow-lg)',
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden">
          <div className="vp-sheet-handle -mt-2 mb-3" />
        </div>
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0 pr-3">
            <h3 className="text-lg font-semibold vp-t1 truncate">添加到歌单</h3>
            <p className="text-xs vp-t2 truncate mt-0.5">
              {track.title} · {track.artist}
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭" className="vp-icon-btn -mr-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1">
          {playlists.map((pl) => {
            const exists = pl.trackIds.includes(track.id);
            return (
              <button
                key={pl.id}
                type="button"
                onClick={async () => {
                  await onSelectPlaylist(pl.id, track);
                  onClose();
                }}
                className="w-full min-h-[56px] flex items-center justify-between px-3.5 py-2.5 rounded-2xl hover:bg-[var(--vp-surface-2)] text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-medium vp-t1 truncate">{pl.name}</p>
                  <p className="text-xs font-mono-num vp-t2">{pl.trackIds.length} 首歌曲</p>
                </div>
                {exists && <Check className="w-4 h-4 vp-pt shrink-0" />}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenCreate();
          }}
          className="vp-btn vp-btn-primary w-full mt-4"
        >
          <Plus className="w-4 h-4" />
          新建歌单
        </button>
      </div>
    </div>
  );
};

interface LocalScanModalProps {
  open: boolean;
  scanning: boolean;
  scanStatus: string;
  musicDir: string;
  onClose: () => void;
  onScanDeviceFiles: (files: FileList) => void;
  onUploadToServer: (files: FileList) => void;
  onRescanServer: () => void;
}

export const LocalScanModal: React.FC<LocalScanModalProps> = ({
  open,
  scanning,
  scanStatus,
  musicDir,
  onClose,
  onScanDeviceFiles,
  onUploadToServer,
  onRescanServer,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{background: 'var(--vp-scrim)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)'}}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-[24px] sm:rounded-[24px] p-5 sm:p-6 space-y-5 vp-sheet-enter border border-[var(--vp-border)] max-h-[88vh] overflow-y-auto"
        style={{
          background: 'var(--vp-surface)',
          boxShadow: 'var(--vp-shadow-lg)',
          paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom, 0px))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden">
          <div className="vp-sheet-handle -mt-2 mb-3" />
        </div>
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold vp-t1">导入本地与云端无损音频</h3>
            <p className="text-xs vp-t2 mt-0.5">
              支持 FLAC · WAV · ALAC · M4A · OGG · OPUS · MP3 原生解码与内嵌封面提取
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="关闭" className="vp-icon-btn -mr-1 -mt-1">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3">
          {/* 扫描本机音频 */}
          <label
            className="flex items-center gap-4 p-4 rounded-2xl transition-colors cursor-pointer hover:border-[var(--vp-primary)]"
            style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
          >
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center vp-pt shrink-0"
              style={{background: 'var(--vp-soft)'}}
            >
              <FolderSearch className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium vp-t1">扫描手机 / 本机本地音频</p>
              <p className="text-xs vp-t2 mt-0.5">
                不消耗流量上传，支持同时选中同名 .lrc 歌词文件自动配对并离线保存
              </p>
            </div>
            <input
              type="file"
              multiple
              accept=".flac,.wav,.alac,.m4a,.aac,.ogg,.opus,.mp3,.lrc,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onScanDeviceFiles(e.target.files);
                }
              }}
            />
          </label>

          {/* 上传到云服务器 */}
          <label
            className="flex items-center gap-4 p-4 rounded-2xl transition-colors cursor-pointer hover:border-[var(--vp-primary)]"
            style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
          >
            <div
              className="w-11 h-11 rounded-2xl flex items-center justify-center vp-pt shrink-0"
              style={{background: 'var(--vp-soft)'}}
            >
              <Upload className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium vp-t1">上传无损音乐到我的云服务器</p>
              <p className="text-xs vp-t2 mt-0.5">
                存入服务器媒体库，支持多设备流式播放与按需离线下载
              </p>
            </div>
            <input
              type="file"
              multiple
              accept=".flac,.wav,.alac,.m4a,.aac,.ogg,.opus,.mp3,audio/*"
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  onUploadToServer(e.target.files);
                }
              }}
            />
          </label>

          {/* 重新扫描服务器目录 */}
          <div
            className="flex items-center justify-between gap-3 p-3.5 rounded-2xl"
            style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
          >
            <div className="min-w-0">
              <p className="text-xs font-medium vp-t2">服务器媒体目录</p>
              <p className="text-xs font-mono-num vp-t3 truncate mt-0.5">{musicDir || 'media_library'}</p>
            </div>
            <button
              type="button"
              onClick={onRescanServer}
              disabled={scanning}
              className="vp-btn vp-btn-soft vp-btn-sm shrink-0"
            >
              重新扫描目录
            </button>
          </div>
        </div>

        {scanStatus && (
          <div className="rounded-2xl px-4 py-2.5 text-xs vp-pt" style={{background: 'var(--vp-soft)'}}>
            {scanStatus}
          </div>
        )}
      </div>
    </div>
  );
};

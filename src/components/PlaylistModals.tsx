import React, {useState} from 'react';
import {Check, FolderSearch, Plus, Upload, X} from 'lucide-react';
import type {Playlist, Track} from '../types/music';

interface CreatePlaylistModalProps {
  open: boolean;
  onClose: () => void;
  onCreate: (name: string, description: string) => Promise<void>;
}

export const CreatePlaylistModal: React.FC<CreatePlaylistModalProps> = ({open, onClose, onCreate}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onCreate(name.trim(), description.trim());
      setName('');
      setDescription('');
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md rounded-2xl border border-white/10 bg-[#14141A] p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-white">新建歌单</h3>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3">
          <div>
            <label className="block text-xs text-[#A2A2B2] mb-1.5">歌单名称</label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：深夜无损试音集"
              className="w-full h-11 rounded-xl bg-[#0A0A0E] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-[#E5A93C]"
            />
          </div>
          <div>
            <label className="block text-xs text-[#A2A2B2] mb-1.5">简介（可选）</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="记录这张歌单的心情或流派"
              className="w-full h-11 rounded-xl bg-[#0A0A0E] border border-white/10 px-3.5 text-sm text-white focus:outline-none focus:border-[#E5A93C]"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl text-sm text-[#A2A2B2] hover:text-white cursor-pointer"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!name.trim() || submitting}
            className="min-h-[44px] px-5 rounded-xl text-sm font-semibold text-[#0A0A0E] disabled:opacity-50 cursor-pointer"
            style={{backgroundColor: 'var(--accent-dynamic)'}}
          >
            {submitting ? '创建中...' : '创建歌单'}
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl border border-white/10 bg-[#14141A] p-6 max-h-[75vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between mb-4">
          <div className="min-w-0 pr-3">
            <h3 className="text-base font-semibold text-white truncate">添加到歌单</h3>
            <p className="text-xs text-[#8E8E9E] truncate mt-0.5">{track.title} · {track.artist}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto space-y-1.5">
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
                className="w-full min-h-[52px] flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-white/[0.03] hover:bg-white/[0.08] text-left transition-colors cursor-pointer"
              >
                <div className="min-w-0 pr-3">
                  <p className="text-sm font-medium text-white truncate">{pl.name}</p>
                  <p className="text-xs font-mono-num text-[#8E8E9E]">{pl.trackIds.length} 首曲目</p>
                </div>
                {exists && <Check className="w-4 h-4 text-[#E5A93C] shrink-0" />}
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
          className="mt-4 w-full min-h-[44px] flex items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-sm font-medium text-white cursor-pointer"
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
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl border border-white/10 bg-[#14141A] p-6 space-y-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold text-white">无损音频扫描与云端上传</h3>
            <p className="text-xs text-[#8E8E9E] mt-0.5">
              支持 FLAC · WAV · ALAC · M4A · OGG · OPUS · MP3 原生解码与内嵌封面提取
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[40px] min-h-[40px] flex items-center justify-center text-[#8E8E9E] hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3">
          {/* Option 1: Scan local phone/computer files into IndexedDB */}
          <label className="flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-[#0A0A0E] hover:border-white/25 transition-colors cursor-pointer">
            <div className="w-11 h-11 rounded-xl bg-white/[0.06] flex items-center justify-center text-[#E5A93C] shrink-0">
              <FolderSearch className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white">扫描手机 / 本机本地音频</p>
              <p className="text-xs text-[#8E8E9E] mt-0.5">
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

          {/* Option 2: Upload audio to personal cloud server */}
          <label className="flex items-center gap-4 p-4 rounded-xl border border-white/10 bg-[#0A0A0E] hover:border-white/25 transition-colors cursor-pointer">
            <div className="w-11 h-11 rounded-xl bg-white/[0.06] flex items-center justify-center text-emerald-400 shrink-0">
              <Upload className="w-5 h-5" />
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white">上传无损音乐到我的云服务器</p>
              <p className="text-xs text-[#8E8E9E] mt-0.5">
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

          {/* Option 3: Rescan Server Folder */}
          <div className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-white/[0.03] border border-white/[0.06]">
            <div className="min-w-0">
              <p className="text-xs text-[#A2A2B2]">服务器媒体目录</p>
              <p className="text-xs font-mono-num text-[#686878] truncate mt-0.5">{musicDir || 'media_library'}</p>
            </div>
            <button
              type="button"
              onClick={onRescanServer}
              disabled={scanning}
              className="min-h-[38px] px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              重新扫描目录
            </button>
          </div>
        </div>

        {scanStatus && (
          <div className="rounded-xl bg-white/[0.05] px-4 py-2.5 text-xs text-[#E5A93C]">
            {scanStatus}
          </div>
        )}
      </div>
    </div>
  );
};

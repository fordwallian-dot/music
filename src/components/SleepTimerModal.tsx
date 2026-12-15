import React, {useEffect, useState} from 'react';
import {Check, Clock3, Disc3, Moon, PowerOff, X} from 'lucide-react';

export type SleepTimerMode = 'off' | 'countdown' | 'end-of-track';

interface SleepTimerModalProps {
  open: boolean;
  mode: SleepTimerMode;
  remainingSec: number;
  currentTrackTitle?: string;
  onClose: () => void;
  onSelectMinutes: (minutes: number) => void;
  onSelectEndOfTrack: () => void;
  onCancelTimer: () => void;
}

const PRESET_MINUTES = [15, 30, 45, 60, 90];

export function formatSleepCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const SleepTimerModal: React.FC<SleepTimerModalProps> = ({
  open,
  mode,
  remainingSec,
  currentTrackTitle,
  onClose,
  onSelectMinutes,
  onSelectEndOfTrack,
  onCancelTimer,
}) => {
  const [customMin, setCustomMin] = useState('20');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isActive = mode !== 'off';

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Math.round(Number(customMin));
    if (!Number.isFinite(parsed) || parsed < 1 || parsed > 240) return;
    onSelectMinutes(parsed);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-sm sm:p-4"
      style={{
        paddingTop: 'env(safe-area-inset-top, 0px)',
      }}
      onClick={onClose}
    >
      <div
        className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl bg-[#1E1E1E] border border-white/10 shadow-2xl overflow-hidden"
        style={{
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.08]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-full bg-[#1ED760]/15 text-[#1ED760] flex items-center justify-center shrink-0">
              <Moon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">定时关闭</h3>
              <p className="text-[11px] text-[#B3B3B3]">到时将淡出音量并自动暂停播放</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭定时弹窗"
            className="min-w-[44px] min-h-[44px] -mr-2 rounded-full flex items-center justify-center text-[#B3B3B3] hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Active status banner */}
          {isActive && (
            <div className="rounded-xl bg-[#1ED760]/10 border border-[#1ED760]/30 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#1ED760]">
                  {mode === 'end-of-track' ? '播完当前歌曲后停止' : '倒计时关闭已开启'}
                </p>
                <p className="text-lg font-extrabold font-mono-num text-white mt-0.5 truncate">
                  {mode === 'end-of-track'
                    ? currentTrackTitle || '等待当前曲目结束'
                    : `剩余 ${formatSleepCountdown(remainingSec)}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onCancelTimer();
                  onClose();
                }}
                className="min-h-[36px] inline-flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-rose-500/20 hover:text-rose-300 px-3.5 text-xs font-bold text-white shrink-0 cursor-pointer transition-colors"
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>取消定时</span>
              </button>
            </div>
          )}

          {/* Presets */}
          <div className="space-y-2">
            <p className="text-xs font-bold text-[#B3B3B3]">常用时长</p>
            <div className="grid grid-cols-3 gap-2">
              {PRESET_MINUTES.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    onSelectMinutes(mins);
                    onClose();
                  }}
                  className="min-h-[44px] rounded-xl bg-[#282828] hover:bg-[#333333] active:scale-[0.98] px-3 text-sm font-bold text-white flex items-center justify-center gap-1.5 transition-all cursor-pointer"
                >
                  <Clock3 className="w-3.5 h-3.5 text-[#1ED760]" />
                  <span>{mins} 分钟</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  onSelectEndOfTrack();
                  onClose();
                }}
                className={`min-h-[44px] rounded-xl px-2.5 text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'end-of-track'
                    ? 'bg-[#1ED760] text-black'
                    : 'bg-[#282828] hover:bg-[#333333] text-white'
                }`}
              >
                {mode === 'end-of-track' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Disc3 className="w-3.5 h-3.5 text-[#1ED760]" />
                )}
                <span>播完本首</span>
              </button>
            </div>
          </div>

          {/* Custom Minutes */}
          <form onSubmit={handleCustomSubmit} className="space-y-2 pt-1">
            <label className="block text-xs font-bold text-[#B3B3B3]">
              自定义倒计时（1 - 240 分钟）
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={240}
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
                className="flex-1 min-h-[42px] rounded-xl bg-[#121212] border border-white/15 px-3.5 text-sm font-mono-num text-white focus:outline-none focus:border-[#1ED760]"
              />
              <button
                type="submit"
                className="min-h-[42px] px-5 rounded-xl bg-[#1ED760] hover:bg-[#1fdf64] text-xs font-bold text-black whitespace-nowrap cursor-pointer"
              >
                开始计时
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

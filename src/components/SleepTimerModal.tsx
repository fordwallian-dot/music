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
      className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{
        background: 'var(--vp-scrim)',
        backdropFilter: 'blur(10px)',
        WebkitBackdropFilter: 'blur(10px)',
        paddingTop: 'env(safe-area-inset-top, 0px)',
      }}
      onClick={onClose}
    >
      <div
        className="vp-modal-panel w-full sm:max-w-md rounded-b-none sm:rounded-b-[24px] rounded-t-[24px] vp-sheet-enter"
        style={{paddingBottom: 'env(safe-area-inset-bottom, 0px)'}}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sm:hidden">
          <div className="vp-sheet-handle" />
        </div>

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--vp-border)]">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center shrink-0"
              style={{background: 'var(--vp-soft)', color: 'var(--vp-primary)'}}
            >
              <Moon className="w-[18px] h-[18px]" />
            </div>
            <div>
              <h3 className="text-base font-semibold vp-t1">定时关闭</h3>
              <p className="text-[11px] vp-t2">到时将淡出音量并自动暂停播放</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭定时弹窗"
            className="vp-icon-btn -mr-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {isActive && (
            <div
              className="rounded-2xl px-4 py-3 flex items-center justify-between gap-3"
              style={{
                background: 'var(--vp-soft)',
                border: '1px solid color-mix(in srgb, var(--vp-primary) 28%, var(--vp-border))',
              }}
            >
              <div className="min-w-0">
                <p className="text-xs font-semibold vp-pt">
                  {mode === 'end-of-track' ? '播完当前歌曲后停止' : '倒计时关闭已开启'}
                </p>
                <p className="text-lg font-semibold font-mono-num vp-t1 mt-0.5 truncate">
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
                className="vp-btn vp-btn-sm shrink-0"
                style={{background: 'var(--vp-surface)', color: 'var(--vp-danger)', borderColor: 'var(--vp-border)'}}
              >
                <PowerOff className="w-3.5 h-3.5" />
                <span>取消定时</span>
              </button>
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold vp-t2">常用时长</p>
            <div className="grid grid-cols-3 gap-2">
              {PRESET_MINUTES.map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    onSelectMinutes(mins);
                    onClose();
                  }}
                  className="min-h-[46px] rounded-2xl px-3 text-sm font-medium vp-t1 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                  style={{background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)'}}
                >
                  <Clock3 className="w-3.5 h-3.5 vp-pt" />
                  <span>{mins} 分钟</span>
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  onSelectEndOfTrack();
                  onClose();
                }}
                className={`min-h-[46px] rounded-2xl px-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                  mode === 'end-of-track' ? 'vp-btn-primary' : ''
                }`}
                style={
                  mode === 'end-of-track'
                    ? undefined
                    : {background: 'var(--vp-surface-2)', border: '1px solid var(--vp-border)', color: 'var(--vp-text)'}
                }
              >
                {mode === 'end-of-track' ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Disc3 className="w-3.5 h-3.5 vp-pt" />
                )}
                <span>播完本首</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleCustomSubmit} className="space-y-2 pt-1">
            <label className="block text-xs font-semibold vp-t2">
              自定义倒计时（1 - 240 分钟）
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={1}
                max={240}
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
                className="vp-input flex-1 font-mono-num"
              />
              <button type="submit" className="vp-btn vp-btn-primary shrink-0">
                开始计时
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};

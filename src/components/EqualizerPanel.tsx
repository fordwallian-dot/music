import React from 'react';
import {RotateCcw, Sliders, X} from 'lucide-react';
import {EQ_FREQUENCIES, EQ_PRESETS} from '../services/audioEngine';

interface EqualizerPanelProps {
  gains: number[];
  activePresetId: string;
  onSelectPreset: (presetId: string, gains: number[]) => void;
  onChangeBand: (index: number, value: number) => void;
  onClose?: () => void;
  closeLabel?: string;
}

function formatFreq(freq: number): string {
  return freq >= 1000 ? `${freq / 1000}k` : String(freq);
}

export const EqualizerPanel: React.FC<EqualizerPanelProps> = ({
  gains,
  activePresetId,
  onSelectPreset,
  onChangeBand,
  onClose,
  closeLabel = '关闭均衡器',
}) => {
  return (
    <div className="vp-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="w-[18px] h-[18px] vp-pt shrink-0" />
          <h3 className="text-base font-semibold vp-t1 truncate">10 段均衡器</h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectPreset('flat', EQ_PRESETS[0].gains)}
            className="vp-btn vp-btn-ghost vp-btn-sm"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            重置直出
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label={closeLabel}
              title={closeLabel}
              className="vp-icon-btn w-9 h-9"
              style={{background: 'var(--vp-surface-2)'}}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 预设 */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 mb-4 no-scrollbar">
        {EQ_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id, preset.gains)}
              className={`vp-chip ${active ? 'vp-chip-active' : ''}`}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {/* 10 段滑杆 */}
      <div className="rounded-2xl p-3 sm:p-4" style={{background: 'var(--vp-surface-2)'}}>
        <div className="grid grid-cols-10 gap-0.5 sm:gap-2 items-end">
          {EQ_FREQUENCIES.map((freq, idx) => {
            const val = gains[idx] ?? 0;
            return (
              <div key={freq} className="flex flex-col items-center gap-1.5">
                <span className="text-[10px] font-mono-num vp-t2">
                  {val > 0 ? `+${val.toFixed(1)}` : val.toFixed(1)}
                </span>
                <div className="h-28 flex items-center justify-center">
                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.5}
                    value={val}
                    aria-label={`${formatFreq(freq)}Hz 增益`}
                    onChange={(e) => onChangeBand(idx, parseFloat(e.target.value))}
                    className="w-24 -rotate-90 vp-range cursor-pointer"
                  />
                </div>
                <span className="text-[10px] font-mono-num vp-t3">{formatFreq(freq)}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};

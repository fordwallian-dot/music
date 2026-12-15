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
    <div className="rounded-xl bg-[#181818] p-4 sm:p-5 border border-white/[0.06]">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2 min-w-0">
          <Sliders className="w-4 h-4 text-[#1ED760] shrink-0" />
          <h3 className="text-sm font-bold text-white truncate">均衡器 (Equalizer)</h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSelectPreset('flat', EQ_PRESETS[0].gains)}
            className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold text-[#B3B3B3] hover:text-white hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
              className="min-w-[36px] min-h-[36px] rounded-full flex items-center justify-center bg-white/[0.08] hover:bg-white/[0.18] text-white/85 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Interactive Preset Buttons */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 mb-4 no-scrollbar">
        {EQ_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id, preset.gains)}
              className={`min-h-[36px] px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[#1ED760] text-black'
                  : 'bg-[#282828] text-white hover:bg-[#333333]'
              }`}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {/* 10-band sliders */}
      <div className="grid grid-cols-10 gap-1 sm:gap-2 items-end pt-2">
        {EQ_FREQUENCIES.map((freq, idx) => {
          const val = gains[idx] ?? 0;
          return (
            <div key={freq} className="flex flex-col items-center gap-2">
              <span className="text-[10px] font-mono-num text-[#B3B3B3]">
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
                  className="w-24 -rotate-90 accent-[#1ED760] cursor-pointer"
                />
              </div>
              <span className="text-[10px] font-mono-num text-[#7C7C7C]">{formatFreq(freq)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

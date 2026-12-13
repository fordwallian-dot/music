import React from 'react';
import {RotateCcw, Sliders} from 'lucide-react';
import {EQ_FREQUENCIES, EQ_PRESETS} from '../services/audioEngine';

interface EqualizerPanelProps {
  gains: number[];
  activePresetId: string;
  onSelectPreset: (presetId: string, gains: number[]) => void;
  onChangeBand: (index: number, value: number) => void;
}

function formatFreq(freq: number): string {
  return freq >= 1000 ? `${freq / 1000}k` : String(freq);
}

export const EqualizerPanel: React.FC<EqualizerPanelProps> = ({
  gains,
  activePresetId,
  onSelectPreset,
  onChangeBand,
}) => {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#14141A] p-4 sm:p-5">
      <div className="flex items-center justify-between gap-4 mb-4">
        <div className="flex items-center gap-2">
          <Sliders className="w-4 h-4 text-[#E5A93C]" />
          <h3 className="text-sm font-semibold text-white">10 段 Hi-Fi 参量均衡器</h3>
        </div>
        <button
          type="button"
          onClick={() => onSelectPreset('flat', EQ_PRESETS[0].gains)}
          className="min-h-[36px] inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-[#A2A2B2] hover:text-white hover:bg-white/[0.06] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          重置直出
        </button>
      </div>

      {/* Interactive Preset Buttons */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-2 mb-4">
        {EQ_PRESETS.map((preset) => {
          const active = activePresetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id, preset.gains)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'text-[#0A0A0E]'
                  : 'bg-white/[0.04] text-[#B4B4C2] hover:text-white hover:bg-white/[0.08]'
              }`}
              style={active ? {backgroundColor: 'var(--accent-dynamic)'} : undefined}
            >
              {preset.name}
            </button>
          );
        })}
      </div>

      {/* 10-band sliders */}
      <div className="grid grid-cols-10 gap-1.5 sm:gap-2 items-end pt-2">
        {EQ_FREQUENCIES.map((freq, idx) => {
          const val = gains[idx] ?? 0;
          return (
            <div key={freq} className="flex flex-col items-center gap-2">
              <span className="text-[10px] font-mono-num text-[#8E8E9E]">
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
                  className="w-24 -rotate-90 accent-[#E5A93C] cursor-pointer"
                />
              </div>
              <span className="text-[10px] font-mono-num text-[#686878]">{formatFreq(freq)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

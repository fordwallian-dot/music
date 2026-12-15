import React, {useEffect, useState} from 'react';
import {Check, ChevronLeft} from 'lucide-react';
import {THEMES, type ThemeId} from '../theme';

interface ThemePickerProps {
  open: boolean;
  current: ThemeId;
  onApply: (theme: ThemeId) => void;
  onClose: () => void;
}

export const ThemePicker: React.FC<ThemePickerProps> = ({open, current, onApply, onClose}) => {
  const [selected, setSelected] = useState<ThemeId>(current);

  useEffect(() => {
    if (open) setSelected(current);
  }, [open, current]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[65] overflow-y-auto vp-app vp-sheet-enter">
      <div
        className="sticky top-0 z-10 flex items-center justify-between px-4 h-14"
        style={{paddingTop: 'env(safe-area-inset-top, 0px)'}}
      >
        <button type="button" onClick={onClose} aria-label="返回" className="vp-icon-btn vp-icon-btn-soft">
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h2 className="text-base font-semibold vp-t1">选择主题</h2>
        <span className="w-[42px]" />
      </div>

      <div className="mx-auto w-full max-w-[560px] px-4 pt-2 pb-10 space-y-4">
        {THEMES.map((theme) => {
          const active = selected === theme.id;
          const p = theme.preview;
          return (
            <button
              key={theme.id}
              type="button"
              onClick={() => setSelected(theme.id)}
              aria-pressed={active}
              className="w-full text-left rounded-[24px] p-3 flex items-center gap-4 transition-all cursor-pointer"
              style={{
                background: p.bg,
                color: p.text,
                border: active
                  ? '2px solid var(--vp-primary)'
                  : '2px solid color-mix(in srgb, var(--vp-border) 80%, transparent)',
                boxShadow: active ? 'var(--vp-shadow-lg)' : 'var(--vp-shadow)',
              }}
            >
              {/* 迷你界面示意 */}
              <span
                className="relative block w-[132px] h-[104px] rounded-2xl overflow-hidden shrink-0"
                aria-hidden="true"
                style={{
                  background: `radial-gradient(90% 80% at 20% 0%, ${p.glowA} 0%, transparent 60%), radial-gradient(70% 70% at 100% 10%, ${p.glowB} 0%, transparent 55%), ${p.bg}`,
                }}
              >
                <span className="absolute left-2.5 top-2.5 flex items-center gap-1">
                  <span
                    className="block w-4 h-4 rounded-md"
                    style={{background: p.button}}
                  />
                  <span className="block w-9 h-1.5 rounded-full" style={{background: p.text, opacity: 0.75}} />
                </span>
                <span
                  className="absolute left-2.5 right-2.5 top-9 h-8 rounded-lg"
                  style={{background: p.surface, opacity: 0.92}}
                />
                <span
                  className="absolute left-4 top-11 w-8 h-1.5 rounded-full"
                  style={{background: p.primary, opacity: 0.8}}
                />
                <span
                  className="absolute left-4 top-[54px] w-12 h-1 rounded-full"
                  style={{background: p.sub, opacity: 0.7}}
                />
                <span className="absolute left-2.5 bottom-2.5 flex gap-1.5">
                  <span className="block w-7 h-7 rounded-md" style={{background: p.surface}} />
                  <span className="block w-7 h-7 rounded-md" style={{background: p.surface}} />
                  <span className="block w-7 h-7 rounded-md" style={{background: p.surface}} />
                </span>
                <span
                  className="absolute right-2 bottom-2.5 block w-5 h-5 rounded-full"
                  style={{background: p.button}}
                />
              </span>

              <span className="min-w-0 flex-1">
                <span className="block text-base font-semibold" style={{color: p.text}}>
                  {theme.name}
                </span>
                <span className="block text-xs mt-0.5" style={{color: p.sub}}>
                  {theme.tagline}
                </span>
                <span className="block text-[11px] mt-1.5 leading-relaxed" style={{color: p.sub}}>
                  {theme.description}
                </span>
              </span>

              <span
                className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 self-start mt-1"
                style={{
                  background: active ? p.button : 'transparent',
                  border: active ? 'none' : `1.5px solid ${p.sub}`,
                  color: '#fff',
                }}
              >
                {active && <Check className="w-3.5 h-3.5" strokeWidth={3} />}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onApply(selected)}
          className="vp-btn vp-btn-primary w-full min-h-[52px] text-base mt-2"
        >
          应用主题
        </button>
        <p className="text-center text-[11px] vp-t3">主题偏好会保存在本机浏览器，不会修改服务器数据</p>
      </div>
    </div>
  );
};

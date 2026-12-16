import React, {useEffect} from 'react';
import {AlertTriangle, Loader2, X} from 'lucide-react';

interface ConfirmDialogModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmDialogModal: React.FC<ConfirmDialogModalProps> = ({
  open,
  title,
  description,
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  danger = true,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <div
      className="vp-modal-backdrop"
      style={{zIndex: 70}}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        className="vp-modal-panel max-w-md p-5 sm:p-6 space-y-4 vp-sheet-enter"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
              style={{
                background: danger
                  ? 'color-mix(in srgb, var(--vp-danger) 14%, var(--vp-surface-2))'
                  : 'var(--vp-soft)',
                color: danger ? 'var(--vp-danger)' : 'var(--vp-primary)',
              }}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base sm:text-lg font-semibold vp-t1 truncate">{title}</h3>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="关闭确认框"
            className="vp-icon-btn -mr-1 -mt-1"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm vp-t2 leading-relaxed">{description}</p>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="vp-btn vp-btn-ghost vp-btn-sm"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void onConfirm()}
            className="vp-btn vp-btn-sm rounded-full px-5"
            style={
              danger
                ? {background: 'var(--vp-danger)', color: '#fff'}
                : {background: 'var(--vp-btn-grad)', color: '#fff'}
            }
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
            <span>{busy ? '处理中...' : confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

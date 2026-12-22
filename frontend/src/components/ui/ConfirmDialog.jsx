import { useState } from 'react';
import { X } from 'lucide-react';
import { Spinner } from './Primitives';

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  showReasonInput = false,
  reasonLabel = 'Reason (optional)',
  reasonPlaceholder = 'Enter a brief reason...',
  loading = false,
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState('');

  if (!open) return null;

  const confirmBtnClass =
    tone === 'danger'
      ? 'inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60'
      : 'btn-primary py-2';

  function handleConfirm() {
    onConfirm(reason.trim() || undefined);
    setReason('');
  }

  function handleClose() {
    setReason('');
    onClose();
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="bg-white rounded-xl border border-surface-border shadow-elevated max-w-md w-full p-6">
        <div className="flex items-start justify-between gap-4">
          <h2 id="confirm-dialog-title" className="text-base font-semibold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={handleClose}
            className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
            aria-label="Close dialog"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {description && <p className="mt-2 text-sm text-surface-muted">{description}</p>}

        {showReasonInput && (
          <div className="mt-4">
            <label htmlFor="dialog-reason" className="block text-xs font-medium text-slate-700 mb-1">
              {reasonLabel}
            </label>
            <textarea
              id="dialog-reason"
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="input-field resize-none"
            />
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button type="button" onClick={handleClose} disabled={loading} className="btn-secondary py-2">
            {cancelLabel}
          </button>
          <button type="button" onClick={handleConfirm} disabled={loading} className={confirmBtnClass}>
            {loading && <Spinner size="sm" className="border-white border-r-transparent" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

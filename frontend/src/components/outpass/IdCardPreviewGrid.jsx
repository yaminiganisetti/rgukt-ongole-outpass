import { useState } from 'react';
import { IdCard, X, ZoomIn } from 'lucide-react';

export function IdCardPreviewGrid({
  frontUrl,
  backUrl,
  undertakingUrl,
  title = 'College ID Card & Verification Documents',
  subtitle = 'Click any document to zoom in and verify details.',
}) {
  const [zoomed, setZoomed] = useState(null);

  if (!frontUrl && !backUrl && !undertakingUrl) return null;

  const cards = [
    { label: 'ID Card — Front', url: frontUrl },
    { label: 'ID Card — Back (Parent Phone)', url: backUrl },
    { label: 'Undertaking Letter', url: undertakingUrl },
  ].filter((c) => Boolean(c.url));

  const gridCols = cards.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2';

  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-2">
        <IdCard className="h-4 w-4 text-brand-700 shrink-0" />
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-slate-800">{title}</p>
          {subtitle && <p className="text-[11px] text-surface-muted">{subtitle}</p>}
        </div>
      </div>

      <div className={`grid grid-cols-1 ${gridCols} gap-3`}>
        {cards.map((card) => (
          <button
            key={card.label}
            type="button"
            onClick={() => setZoomed(card)}
            className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left hover:border-brand-400 transition-colors focus:outline-none focus:ring-2 focus:ring-brand-600/30"
          >
            <div className="aspect-[16/10] w-full overflow-hidden bg-white">
              <img
                src={card.url}
                alt={card.label}
                className="h-full w-full object-contain group-hover:scale-[1.02] transition-transform"
              />
            </div>
            <div className="flex items-center justify-between px-3 py-2 bg-white border-t border-slate-100">
              <span className="text-xs font-semibold text-slate-800 truncate">{card.label}</span>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 shrink-0">
                <ZoomIn className="h-3.5 w-3.5" />
                Zoom
              </span>
            </div>
          </button>
        ))}
      </div>

      {zoomed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={zoomed.label}
          onClick={() => setZoomed(null)}
        >
          <div
            className="relative max-w-4xl w-full rounded-2xl bg-white p-3 sm:p-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3 px-1">
              <p className="text-sm font-bold text-slate-900">{zoomed.label}</p>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close zoomed document"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto rounded-xl bg-slate-100 flex items-center justify-center p-2">
              <img
                src={zoomed.url}
                alt={`${zoomed.label} full view`}
                className="max-h-[70vh] w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

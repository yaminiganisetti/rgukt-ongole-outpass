import { useEffect, useState } from 'react';
import { Copy, Check, Download, LogIn, LogOut, QrCode, RefreshCw, X } from 'lucide-react';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';
import { Alert, Badge, Spinner } from '../ui/Primitives';

export function DigitalPassQrCard({ outpassId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');
  const [zoomed, setZoomed] = useState(null);

  async function loadQr() {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/outpasses/${outpassId}/qr`);
      setData(res.data?.data || null);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load digital QR passes.'));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (outpassId) loadQr();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outpassId]);

  async function copyToken(token, key) {
    if (!token) return;
    try {
      await navigator.clipboard.writeText(token);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 2000);
    } catch {
      // Clipboard unavailable in insecure contexts
    }
  }

  function downloadQr(dataUrl, label) {
    if (!dataUrl) return;
    const link = document.createElement('a');
    link.href = dataUrl;
    link.download = `${data?.passCode || 'campuspass'}-${label}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-2">
        <Spinner />
        <p className="text-xs text-surface-muted">Loading QR passes...</p>
      </div>
    );
  }

  if (error) return <Alert tone="warning">{error}</Alert>;
  if (!data) return null;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <QrCode className="h-4 w-4 text-brand-700" />
          <span className="font-mono text-sm font-bold text-slate-900">{data.passCode}</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-surface-muted">
            Valid until <strong>{formatDateTimeIST(data.validUntil)}</strong>
          </span>
          <button type="button" onClick={loadQr} className="btn-secondary py-1 px-2.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* OUT QR - Exit Gate */}
        <div
          className={`rounded-xl border p-4 flex flex-col items-center text-center gap-3 ${
            data.outUsed ? 'border-slate-200 bg-slate-50 opacity-75' : 'border-brand-200 bg-brand-50/40'
          }`}
        >
          <div className="flex items-center gap-2">
            <LogOut className="h-4 w-4 text-brand-700" />
            <span className="text-sm font-bold text-slate-900">OUT QR</span>
          </div>
          <Badge tone={data.outUsed ? 'neutral' : 'success'}>
            {data.outUsed ? 'USED' : 'Scan to EXIT'}
          </Badge>
          <button
            type="button"
            onClick={() => setZoomed({ label: 'OUT QR (Exit)', url: data.outQrDataUrl })}
            className="bg-white p-2 rounded-xl border border-surface-border shadow-card hover:border-brand-400 transition-colors cursor-zoom-in"
            aria-label="Enlarge OUT QR"
          >
            <img
              src={data.outQrDataUrl}
              alt={`OUT QR for ${data.passCode}`}
              className="h-44 w-44 block"
            />
          </button>
          <p className="text-[11px] text-surface-muted">
            {data.outUsed ? formatDateTimeIST(data.exitedAt) : 'Tap QR to enlarge'}
          </p>
          {!data.outUsed && (
            <div className="grid grid-cols-2 gap-2 w-full">
              <button
                type="button"
                onClick={() => downloadQr(data.outQrDataUrl, 'OUT-QR')}
                className="btn-primary py-1.5 px-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save PNG</span>
              </button>
              <button
                type="button"
                onClick={() => copyToken(data.outToken, 'out')}
                className="btn-secondary py-1.5 px-2 text-xs"
              >
                {copiedKey === 'out' ? <Check className="h-3.5 w-3.5 text-brand-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'out' ? 'Copied' : 'Token'}</span>
              </button>
            </div>
          )}
        </div>

        {/* IN QR - Return Gate */}
        <div
          className={`rounded-xl border p-4 flex flex-col items-center text-center gap-3 ${
            data.inUsed
              ? 'border-slate-200 bg-slate-50 opacity-75'
              : data.outUsed
                ? 'border-brand-200 bg-brand-50/40'
                : 'border-surface-border bg-white'
          }`}
        >
          <div className="flex items-center gap-2">
            <LogIn className="h-4 w-4 text-brand-700" />
            <span className="text-sm font-bold text-slate-900">IN QR</span>
          </div>
          <Badge tone={data.inUsed ? 'neutral' : data.outUsed ? 'success' : 'warning'}>
            {data.inUsed ? 'USED' : data.outUsed ? 'Scan to ENTER' : 'After OUT scan'}
          </Badge>
          <button
            type="button"
            onClick={() => setZoomed({ label: 'IN QR (Return)', url: data.inQrDataUrl })}
            className="bg-white p-2 rounded-xl border border-surface-border shadow-card hover:border-brand-400 transition-colors cursor-zoom-in"
            aria-label="Enlarge IN QR"
          >
            <img
              src={data.inQrDataUrl}
              alt={`IN QR for ${data.passCode}`}
              className="h-44 w-44 block"
            />
          </button>
          <p className="text-[11px] text-surface-muted">
            {data.inUsed ? formatDateTimeIST(data.enteredAt) : 'Tap QR to enlarge'}
          </p>
          {!data.inUsed && (
            <div className="grid grid-cols-2 gap-2 w-full">
              <button
                type="button"
                onClick={() => downloadQr(data.inQrDataUrl, 'IN-QR')}
                className="btn-primary py-1.5 px-2 text-xs"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Save PNG</span>
              </button>
              <button
                type="button"
                onClick={() => copyToken(data.inToken, 'in')}
                className="btn-secondary py-1.5 px-2 text-xs"
              >
                {copiedKey === 'in' ? <Check className="h-3.5 w-3.5 text-brand-700" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copiedKey === 'in' ? 'Copied' : 'Token'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Fullscreen High-Contrast Scan Lightbox */}
      {zoomed && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/85 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={zoomed.label}
          onClick={() => setZoomed(null)}
        >
          <div
            className="relative max-w-sm w-full rounded-2xl bg-white p-5 shadow-2xl text-center space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <p className="text-sm font-bold text-slate-900">{zoomed.label}</p>
              <button
                type="button"
                onClick={() => setZoomed(null)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="bg-white p-3 rounded-xl border border-slate-200 flex justify-center">
              <img src={zoomed.url} alt={zoomed.label} className="w-64 h-64 block" />
            </div>
            <p className="font-mono text-xs text-surface-muted">{data.passCode}</p>
          </div>
        </div>
      )}
    </div>
  );
}

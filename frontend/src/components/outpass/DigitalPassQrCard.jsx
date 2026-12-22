import { useEffect, useState } from 'react';
import { Copy, Check, LogIn, LogOut, QrCode, RefreshCw } from 'lucide-react';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';
import { Alert, Badge, Spinner } from '../ui/Primitives';

export function DigitalPassQrCard({ outpassId }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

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

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center py-8 gap-2">
        <Spinner />
        <p className="text-xs text-surface-muted">Loading OUT &amp; IN QR passes...</p>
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
        {/* OUT QR — Exit Gate */}
        <div className={`rounded-xl border p-4 flex flex-col items-center text-center gap-3 ${data.outUsed ? 'border-slate-200 bg-slate-50 opacity-75' : 'border-brand-200 bg-brand-50/40'}`}>
          <div className="flex items-center gap-2">
            <LogOut className="h-4 w-4 text-brand-700" />
            <span className="text-sm font-bold text-slate-900">OUT QR (Exit Gate)</span>
          </div>
          <Badge tone={data.outUsed ? 'neutral' : 'success'}>
            {data.outUsed ? 'USED — Exited' : 'Scan to EXIT'}
          </Badge>
          <div className="bg-white p-2 rounded-xl border border-surface-border shadow-card">
            <img src={data.outQrDataUrl} alt={`OUT QR for ${data.passCode}`} className="h-40 w-40 block" />
          </div>
          <p className="text-[11px] text-surface-muted">
            {data.outUsed
              ? `Exited at ${formatDateTimeIST(data.exitedAt)}`
              : 'Show this QR code to campus security when leaving.'}
          </p>
          {!data.outUsed && (
            <button
              type="button"
              onClick={() => copyToken(data.outToken, 'out')}
              className="btn-secondary py-1.5 px-3 text-xs w-full"
            >
              {copiedKey === 'out' ? <Check className="h-3.5 w-3.5 text-brand-700" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'out' ? 'OUT token copied' : 'Copy OUT token'}</span>
            </button>
          )}
        </div>

        {/* IN QR — Return Gate */}
        <div className={`rounded-xl border p-4 flex flex-col items-center text-center gap-3 ${data.inUsed ? 'border-slate-200 bg-slate-50 opacity-75' : data.outUsed ? 'border-brand-200 bg-brand-50/40' : 'border-surface-border bg-white'}`}>
          <div className="flex items-center gap-2">
            <LogIn className="h-4 w-4 text-brand-700" />
            <span className="text-sm font-bold text-slate-900">IN QR (Return Gate)</span>
          </div>
          <Badge tone={data.inUsed ? 'neutral' : data.outUsed ? 'success' : 'warning'}>
            {data.inUsed ? 'USED — Returned' : data.outUsed ? 'Scan to ENTER' : 'After OUT scan'}
          </Badge>
          <div className="bg-white p-2 rounded-xl border border-surface-border shadow-card">
            <img src={data.inQrDataUrl} alt={`IN QR for ${data.passCode}`} className="h-40 w-40 block" />
          </div>
          <p className="text-[11px] text-surface-muted">
            {data.inUsed
              ? `Returned at ${formatDateTimeIST(data.enteredAt)}`
              : 'Show this QR code to security when entering back into campus.'}
          </p>
          {!data.inUsed && (
            <button
              type="button"
              onClick={() => copyToken(data.inToken, 'in')}
              className="btn-secondary py-1.5 px-3 text-xs w-full"
            >
              {copiedKey === 'in' ? <Check className="h-3.5 w-3.5 text-brand-700" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copiedKey === 'in' ? 'IN token copied' : 'Copy IN token'}</span>
            </button>
          )}
        </div>
      </div>

      <p className="text-[11px] text-surface-muted text-center">
        Neither QR code stores personal data — both are opaque single-use tokens verified strictly by the server.
      </p>
    </div>
  );
}

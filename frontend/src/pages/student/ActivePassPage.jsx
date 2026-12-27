import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PlusCircle, QrCode } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { DigitalPassQrCard } from '../../components/outpass/DigitalPassQrCard';
import { Alert, Badge, EmptyState, ListSkeleton } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function ActivePassPage() {
  const [items, setItems] = useState(() => getCached('student:active-pass') || []);
  const [loading, setLoading] = useState(() => !getCached('student:active-pass'));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getCached('student:active-pass')) setLoading(true);
      setError('');
      try {
        const res = await api.get('/outpasses/my', { params: { scope: 'active', limit: 20 } });
        const next = res.data?.data || [];
        setCached('student:active-pass', next);
        if (active) setItems(next);
      } catch (err) {
        if (active && !getCached('student:active-pass')) {
          setError(extractApiError(err, 'Unable to load active passes.'));
        }
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  return (
    <AppShell
      title="Active Pass"
      actions={
        <Link to="/student/apply" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
          <PlusCircle className="h-4 w-4" />
          <span className="hidden sm:inline">Apply</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      )}

      {loading && items.length === 0 ? (
        <div className="card-panel p-5">
          <ListSkeleton rows={4} />
        </div>
      ) : items.length === 0 ? (
        <div className="card-panel p-6">
          <EmptyState icon={QrCode} title="No active pass" />
          <div className="flex justify-center mt-1">
            <Link to="/student/apply" className="btn-primary">
              Apply Outpass
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {items.map((item) => {
            const meta = getStatusMeta(item.status);
            return (
              <article key={item.id} className="card-panel p-5 flex flex-col justify-between gap-4">
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-medium uppercase tracking-wide text-surface-muted">
                        {formatCategoryLabel(item.category)}
                      </p>
                      <h2 className="text-base font-bold text-slate-900 mt-0.5">{item.requestCode}</h2>
                    </div>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                  </div>

                  <dl className="mt-3 space-y-2 text-sm">
                    <div className="flex justify-between gap-2">
                      <dt className="text-surface-muted">Destination</dt>
                      <dd className="font-medium text-slate-900 text-right">{item.destination}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-surface-muted">Departure</dt>
                      <dd className="font-medium text-slate-900">{formatDateTimeIST(item.departureAt)}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-surface-muted">Return</dt>
                      <dd className="font-medium text-slate-900">{formatDateTimeIST(item.expectedReturnAt)}</dd>
                    </div>
                    {item.digitalPass && (
                      <div className="flex justify-between gap-2 pt-2 border-t border-surface-border">
                        <dt className="text-surface-muted">Pass Code</dt>
                        <dd className="font-mono font-semibold text-brand-800">{item.digitalPass.passCode}</dd>
                      </div>
                    )}
                  </dl>
                  {item.digitalPass?.status === 'ACTIVE' && (
                    <div className="mt-4">
                      <DigitalPassQrCard outpassId={item.id} />
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-surface-border flex justify-end">
                  <Link to={`/student/applications/${item.id}`} className="btn-secondary py-1.5 px-3 text-xs">
                    Details
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}

import { useEffect, useState } from 'react';
import { AlertTriangle, Building2, MapPin, Users } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function AdminReportsPage() {
  const [occupancy, setOccupancy] = useState(null);
  const [overdue, setOverdue] = useState([]);
  const [movements, setMovements] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const [occ, ov, mv] = await Promise.all([
          api.get('/reports/occupancy'),
          api.get('/reports/overdue', { params: { limit: 20 } }),
          api.get('/reports/movements', { params: { limit: 20 } }),
        ]);
        if (active) {
          setOccupancy(occ.data?.data || null);
          setOverdue(ov.data?.data || []);
          setMovements(mv.data?.data || []);
        }
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load occupancy and reports.'));
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => { active = false; };
  }, []);

  const totals = occupancy?.totals;

  return (
    <AppShell
      title="Live Hostel Occupancy & Reports"
      subtitle="Calculated strictly from verified gate movement events"
    >
      {error && <Alert tone="error" className="mb-5">{error}</Alert>}

      {loading ? (
        <div className="py-16 flex justify-center"><Spinner size="lg" /></div>
      ) : (
        <div className="space-y-6">
          {totals && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard label="Total Students" value={totals.totalStudents} icon={Users} />
              <StatCard label="Verified Inside" value={totals.insideCount} icon={Building2} />
              <StatCard label="Verified Outside" value={totals.outsideCount} icon={MapPin} tone="warning" />
              <StatCard label="Overdue Now" value={totals.overdueCount} icon={AlertTriangle} tone={totals.overdueCount > 0 ? 'danger' : 'neutral'} />
            </div>
          )}

          {/* Per-hostel occupancy */}
          <section className="card-panel p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-4">Hostel-wise Live Occupancy</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Hostel</th>
                    <th className="py-2.5 pr-4 font-medium">Total</th>
                    <th className="py-2.5 pr-4 font-medium">Inside</th>
                    <th className="py-2.5 pr-4 font-medium">Outside</th>
                    <th className="py-2.5 pr-4 font-medium">Overdue</th>
                    <th className="py-2.5 pr-4 font-medium">Expected Today</th>
                    <th className="py-2.5 font-medium">Pending</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {(occupancy?.blocks || []).map((b) => (
                    <tr key={b.hostelBlockId}>
                      <td className="py-3 pr-4 font-medium text-slate-900">{b.code} — {b.name}</td>
                      <td className="py-3 pr-4 tabular-nums">{b.totalStudents}</td>
                      <td className="py-3 pr-4 tabular-nums text-brand-800 font-semibold">{b.insideCount}</td>
                      <td className="py-3 pr-4 tabular-nums text-amber-800 font-semibold">{b.outsideCount}</td>
                      <td className="py-3 pr-4 tabular-nums text-red-700 font-semibold">{b.overdueCount}</td>
                      <td className="py-3 pr-4 tabular-nums">{b.expectedReturnsToday}</td>
                      <td className="py-3 tabular-nums">{b.pendingRequests}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="card-panel p-6">
              <h2 className="text-base font-semibold text-slate-900 mb-3">Overdue Outpasses</h2>
              {overdue.length === 0 ? (
                <p className="text-sm text-surface-muted py-4">No overdue students right now.</p>
              ) : (
                <ul className="divide-y divide-surface-border text-sm">
                  {overdue.map((o) => (
                    <li key={o.id} className="py-2.5 flex justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">{o.student?.user?.fullName} ({o.student?.rollNumber})</p>
                        <p className="text-xs text-surface-muted">{o.requestCode} · Due {formatDateTimeIST(o.expectedReturnAt)}</p>
                      </div>
                      <Badge tone={getStatusMeta(o.status).tone}>{getStatusMeta(o.status).label}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="card-panel p-6">
              <h2 className="text-base font-semibold text-slate-900 mb-3">Recent Gate Movements</h2>
              {movements.length === 0 ? (
                <p className="text-sm text-surface-muted py-4">No verified gate scans recorded yet.</p>
              ) : (
                <ul className="divide-y divide-surface-border text-sm">
                  {movements.map((m) => (
                    <li key={m.id} className="py-2.5 flex justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">
                          {m.student ? `${m.student.user?.fullName} (${m.student.rollNumber})` : 'Unidentified'}
                        </p>
                        <p className="text-xs text-surface-muted">
                          {m.movementType} · {m.gate?.code} · {formatDateTimeIST(m.scannedAt)}
                        </p>
                      </div>
                      <Badge tone={m.isSuccess ? 'success' : 'danger'}>
                        {m.isSuccess ? 'Verified' : m.rejectionCode || 'Rejected'}
                      </Badge>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}

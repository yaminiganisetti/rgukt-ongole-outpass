import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QrCode, MapPin, LogOut, LogIn, ShieldAlert, ArrowRight } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, DashboardSkeleton, EmptyState, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatDateTimeIST } from '../../lib/format';

export function SecurityDashboardPage() {
  const [data, setData] = useState(() => getCached('security:dashboard'));
  const [loading, setLoading] = useState(() => !getCached('security:dashboard'));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getCached('security:dashboard')) setLoading(true);
      setError('');
      try {
        const res = await api.get('/security/dashboard');
        const next = res.data?.data || null;
        if (next) setCached('security:dashboard', next);
        if (active) setData(next);
      } catch (err) {
        if (active && !getCached('security:dashboard')) {
          setError(extractApiError(err, 'Unable to load security dashboard.'));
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

  const summary = data?.summary;

  return (
    <AppShell
      title="Security Dashboard"
      actions={
        <Link to="/security/scan" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
          <QrCode className="h-4 w-4" />
          <span>Scan QR</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={5} />
      ) : data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <StatCard label="Active" value={summary.activePasses} icon={QrCode} />
            <StatCard label="Outside" value={summary.studentsOutside} icon={MapPin} />
            <StatCard label="Exits Today" value={summary.todayExits} icon={LogOut} />
            <StatCard label="Entries Today" value={summary.todayEntries} icon={LogIn} />
            <StatCard
              label="Rejected"
              value={summary.failedScansToday}
              icon={ShieldAlert}
              tone={summary.failedScansToday > 0 ? 'danger' : 'neutral'}
            />
          </div>

          <section className="card-panel p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent Movements</h2>
              <Link
                to="/security/movements"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {data.recentMovements.length === 0 ? (
              <EmptyState icon={QrCode} title="No scans yet" />
            ) : (
              <>
                <ul className="md:hidden divide-y divide-surface-border -mx-5">
                  {data.recentMovements.map((m) => (
                    <li key={m.id} className="px-5 py-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {m.student ? m.student.user.fullName : 'Unknown'}
                        </span>
                        <Badge tone={m.isSuccess ? 'success' : 'danger'}>
                          {m.isSuccess ? m.movementType : m.rejectionCode || 'Rejected'}
                        </Badge>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-surface-muted">
                        <span className="truncate">
                          {m.student?.rollNumber || '-'} · {m.gate?.code || '-'}
                        </span>
                        <span className="shrink-0">{formatDateTimeIST(m.scannedAt)}</span>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Time</th>
                        <th className="py-2 pr-4 font-medium">Student</th>
                        <th className="py-2 pr-4 font-medium">Gate</th>
                        <th className="py-2 pr-4 font-medium">Type</th>
                        <th className="py-2 font-medium">Result</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {data.recentMovements.map((m) => (
                        <tr key={m.id} className="hover:bg-slate-50/70">
                          <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                            {formatDateTimeIST(m.scannedAt)}
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            {m.student ? (
                              <>
                                <span className="font-medium text-slate-900">{m.student.user.fullName}</span>
                                <span className="text-xs text-surface-muted ml-1.5">{m.student.rollNumber}</span>
                              </>
                            ) : (
                              <span className="text-surface-muted">Unknown</span>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                            {m.gate?.code || '-'}
                          </td>
                          <td className="py-3 pr-4 font-medium text-slate-900">{m.movementType}</td>
                          <td className="py-3 whitespace-nowrap">
                            <Badge tone={m.isSuccess ? 'success' : 'danger'}>
                              {m.isSuccess ? 'Verified' : m.rejectionCode || 'Rejected'}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}

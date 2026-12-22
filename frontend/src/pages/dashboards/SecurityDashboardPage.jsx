import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { QrCode, MapPin, LogOut, LogIn, ShieldAlert, ArrowRight } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, Spinner, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';

export function SecurityDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/security/dashboard');
        if (active) setData(res.data?.data || null);
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load security dashboard.'));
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
  const officer = data?.officer;

  return (
    <AppShell
      title="Security Gate Portal"
      subtitle={
        officer
          ? `${officer.employeeCode} · ${officer.assignedGates.map((g) => g.name).join(', ') || 'Campus Gate'}`
          : 'Gate verification and movement ledger'
      }
      actions={
        <Link to="/security/scan" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
          <QrCode className="h-4 w-4" />
          <span>Open Scanner</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}

      {loading ? (
        <div className="py-16 flex justify-center">
          <Spinner size="lg" />
        </div>
      ) : data ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard label="Active Passes" value={summary.activePasses} icon={QrCode} />
            <StatCard label="Students Outside" value={summary.studentsOutside} icon={MapPin} />
            <StatCard label="Today Exits" value={summary.todayExits} icon={LogOut} />
            <StatCard label="Today Entries" value={summary.todayEntries} icon={LogIn} />
            <StatCard
              label="Rejected Scans"
              value={summary.failedScansToday}
              icon={ShieldAlert}
              tone={summary.failedScansToday > 0 ? 'danger' : 'neutral'}
            />
          </div>

          <section className="card-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Recent gate movements</h2>
                <p className="text-xs text-surface-muted">
                  All verified exits, entries, and rejected scan attempts are immutably logged.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {officer.assignedGates.map((g) => (
                  <Badge key={g.id} tone="success">
                    {g.code} · {g.name}
                  </Badge>
                ))}
                <Link
                  to="/security/movements"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                >
                  <span>Full history</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {data.recentMovements.length === 0 ? (
              <EmptyState
                icon={QrCode}
                title="No gate scans recorded yet"
                description="Verified EXIT and ENTRY scans recorded at assigned campus gates will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Time (IST)</th>
                      <th className="py-2.5 pr-4 font-medium">Student</th>
                      <th className="py-2.5 pr-4 font-medium">Gate</th>
                      <th className="py-2.5 pr-4 font-medium">Type</th>
                      <th className="py-2.5 font-medium">Result</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {data.recentMovements.map((m) => (
                      <tr key={m.id}>
                        <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                          {formatDateTimeIST(m.scannedAt)}
                        </td>
                        <td className="py-3 pr-4 text-slate-800 whitespace-nowrap">
                          {m.student
                            ? `${m.student.user.fullName} (${m.student.rollNumber})`
                            : 'Unidentified token'}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                          {m.gate?.code || '—'}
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
            )}
          </section>
        </div>
      ) : null}
    </AppShell>
  );
}

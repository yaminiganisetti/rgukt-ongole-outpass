import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Building2,
  DoorOpen,
  MapPin,
  AlertTriangle,
  ShieldCheck,
  ArrowRight,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, DashboardSkeleton, EmptyState, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatDateTimeIST, formatRoleLabel } from '../../lib/format';

export function AdminDashboardPage() {
  const [data, setData] = useState(() => getCached('admin:dashboard'));
  const [loading, setLoading] = useState(() => !getCached('admin:dashboard'));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getCached('admin:dashboard')) setLoading(true);
      setError('');
      try {
        const res = await api.get('/admin/dashboard');
        const next = res.data?.data || null;
        if (next) setCached('admin:dashboard', next);
        if (active) setData(next);
      } catch (err) {
        if (active && !getCached('admin:dashboard')) {
          setError(extractApiError(err, 'Unable to load admin dashboard.'));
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
    <AppShell title="Admin Dashboard">
      {error && (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={6} />
      ) : data ? (
        <div className="space-y-5">
          {summary.unassignedRequests > 0 && (
            <Alert tone="warning" title={`${summary.unassignedRequests} unassigned outpass request(s)`}>
              No warden was on duty when submitted.{' '}
              <Link to="/admin/staff" className="font-semibold underline">
                View Duty Roster
              </Link>
            </Alert>
          )}

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StatCard
              label="Accounts"
              value={summary.totalUsers}
              hint={`${summary.activeUsers} active`}
              icon={Users}
            />
            <Link to="/admin/staff" className="block hover:opacity-95 transition-opacity">
              <StatCard
                label="On Duty"
                value={`${summary.wardensOnDuty ?? 0}/${summary.totalWardens}`}
                icon={ShieldCheck}
                tone={summary.wardensOnDuty > 0 ? 'default' : 'danger'}
              />
            </Link>
            <StatCard label="Hostels" value={summary.hostelBlocks} icon={Building2} />
            <StatCard label="Gates" value={summary.gates} icon={DoorOpen} />
            <StatCard label="Outside" value={summary.studentsOutside} icon={MapPin} />
            <StatCard
              label="Overdue"
              value={summary.overdueRequests}
              icon={AlertTriangle}
              tone={summary.overdueRequests > 0 ? 'danger' : 'neutral'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            {/* Role Breakdown */}
            <section className="card-panel p-5 flex flex-col justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 mb-3">Accounts</h2>
                <dl className="space-y-2.5 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Students</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {summary.totalStudents}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Wardens & Caretakers</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {summary.totalWardens}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Security</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {summary.totalSecurity}
                    </dd>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-surface-border">
                    <dt className="text-surface-muted">Active Outpasses</dt>
                    <dd className="font-semibold text-brand-700 tabular-nums">
                      {summary.activeOutpasses}
                    </dd>
                  </div>
                </dl>
              </div>
              <Link to="/admin/users" className="btn-primary mt-5 w-full">
                <span>Manage Accounts</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </section>

            {/* Recent Audit Logs */}
            <section className="card-panel p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-semibold text-slate-900">Recent Audit Logs</h2>
                <ShieldCheck className="h-4 w-4 text-brand-700" />
              </div>

              {data.recentAuditLogs.length === 0 ? (
                <EmptyState icon={ShieldCheck} title="No audit events yet" />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Action</th>
                        <th className="py-2 pr-4 font-medium">Actor</th>
                        <th className="py-2 pr-4 font-medium">Role</th>
                        <th className="py-2 font-medium">Time</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {data.recentAuditLogs.map((log) => (
                        <tr key={log.id}>
                          <td className="py-3 pr-4 font-mono text-xs text-slate-900 whitespace-nowrap">
                            {log.action}
                          </td>
                          <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                            {log.actor?.fullName || 'System / Anonymous'}
                          </td>
                          <td className="py-3 pr-4 whitespace-nowrap">
                            {log.actorRole ? (
                              <Badge tone="neutral">{formatRoleLabel(log.actorRole)}</Badge>
                            ) : (
                              '-'
                            )}
                          </td>
                          <td className="py-3 text-surface-muted whitespace-nowrap">
                            {formatDateTimeIST(log.createdAt)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}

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
import { Alert, Badge, EmptyState, Spinner, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST, formatRoleLabel } from '../../lib/format';

export function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/admin/dashboard');
        if (active) setData(res.data?.data || null);
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load admin dashboard.'));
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
      title="Administration Console"
      subtitle="Institutional overview, user governance, and audit log"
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
          {summary.unassignedRequests > 0 && (
            <Alert tone="warning" title={`${summary.unassignedRequests} unassigned outpass request(s) need attention`}>
              No warden was on duty when these requests were submitted.{' '}
              <Link to="/admin/staff" className="font-semibold underline">
                View Live Warden Duty Roster
              </Link>
            </Alert>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
            <StatCard
              label="Total Accounts"
              value={summary.totalUsers}
              hint={`${summary.activeUsers} active`}
              icon={Users}
            />
            <Link to="/admin/staff" className="block hover:opacity-95 transition-opacity">
              <StatCard
                label="Wardens On Duty"
                value={`${summary.wardensOnDuty ?? 0}/${summary.totalWardens}`}
                hint={summary.unassignedRequests > 0 ? `${summary.unassignedRequests} escalated` : 'All covered'}
                icon={ShieldCheck}
                tone={summary.wardensOnDuty > 0 ? 'default' : 'danger'}
              />
            </Link>
            <StatCard label="Hostel Blocks" value={summary.hostelBlocks} icon={Building2} />
            <StatCard label="Campus Gates" value={summary.gates} icon={DoorOpen} />
            <StatCard label="Outside Campus" value={summary.studentsOutside} icon={MapPin} />
            <StatCard
              label="Overdue Passes"
              value={summary.overdueRequests}
              icon={AlertTriangle}
              tone={summary.overdueRequests > 0 ? 'danger' : 'neutral'}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Role Breakdown */}
            <section className="card-panel p-6 flex flex-col justify-between">
              <div>
                <h2 className="text-base font-semibold text-slate-900 mb-4">Accounts by role</h2>
                <dl className="space-y-3 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Students</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {summary.totalStudents}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Wardens</dt>
                    <dd className="font-semibold text-slate-900 tabular-nums">
                      {summary.totalWardens}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-surface-muted">Security Staff</dt>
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
              <Link to="/admin/users" className="btn-primary mt-6 w-full">
                <span>Manage user accounts</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </section>

            {/* Recent Audit Logs */}
            <section className="card-panel p-6 lg:col-span-2">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Recent audit events</h2>
                  <p className="text-xs text-surface-muted">
                    Append-only authentication and governance activity trail.
                  </p>
                </div>
                <ShieldCheck className="h-5 w-5 text-brand-700" />
              </div>

              {data.recentAuditLogs.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No audit events yet"
                  description="Sign-ins, password changes, and administrative actions will be logged here."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">Action</th>
                        <th className="py-2.5 pr-4 font-medium">Actor</th>
                        <th className="py-2.5 pr-4 font-medium">Role</th>
                        <th className="py-2.5 font-medium">Timestamp (IST)</th>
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
                              '—'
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

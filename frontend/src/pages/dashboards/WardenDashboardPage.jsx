import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Clock,
  CheckCircle2,
  MapPin,
  AlertTriangle,
  Siren,
  ArrowRight,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { WardenDutyCard } from '../../components/warden/WardenDutyCard';
import { Alert, Badge, DashboardSkeleton, EmptyState, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function WardenDashboardPage() {
  const [data, setData] = useState(() => getCached('warden:dashboard'));
  const [loading, setLoading] = useState(() => !getCached('warden:dashboard'));
  const [error, setError] = useState('');
  const lastDutyRef = useRef(null);

  const loadDashboard = useCallback(async ({ silent = false } = {}) => {
    if (!silent && !getCached('warden:dashboard')) setLoading(true);
    setError('');
    try {
      const res = await api.get('/warden/dashboard');
      const next = res.data?.data || null;
      if (next?.warden) {
        lastDutyRef.current = Boolean(next.warden.isOnDuty);
      }
      if (next) setCached('warden:dashboard', next);
      setData(next);
    } catch (err) {
      if (!getCached('warden:dashboard')) {
        setError(extractApiError(err, 'Unable to load warden dashboard.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleDutyChange = useCallback(
    (dutyData) => {
      if (!dutyData) return;
      const nextOnDuty = Boolean(dutyData.isOnDuty);
      if (lastDutyRef.current !== null && lastDutyRef.current !== nextOnDuty) {
        lastDutyRef.current = nextOnDuty;
        loadDashboard({ silent: true });
      }
    },
    [loadDashboard]
  );

  const summary = data?.summary;

  return (
    <AppShell
      title="Warden Dashboard"
      actions={
        <Link to="/warden/pending" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
          <Clock className="h-4 w-4" />
          <span className="hidden sm:inline">Pending</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-6">
          {error}
        </Alert>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={6} />
      ) : data ? (
        <div className="space-y-5">
          <WardenDutyCard onStatusChange={handleDutyChange} />

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <StatCard label="Students" value={summary.totalStudents} icon={Users} />
            <Link to="/warden/pending" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Pending" value={summary.pendingApprovals} icon={Clock} tone="warning" />
            </Link>
            <Link to="/warden/approved" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Approved" value={summary.approvedOutpasses} icon={CheckCircle2} />
            </Link>
            <Link to="/warden/outside" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Outside" value={summary.studentsOutside} icon={MapPin} />
            </Link>
            <Link to="/warden/overdue" className="block hover:opacity-95 transition-opacity">
              <StatCard
                label="Overdue"
                value={summary.overdueStudents}
                icon={AlertTriangle}
                tone={summary.overdueStudents > 0 ? 'danger' : 'neutral'}
              />
            </Link>
            <Link to="/warden/emergency" className="block hover:opacity-95 transition-opacity">
              <StatCard
                label="Emergency"
                value={summary.emergencyRequests}
                icon={Siren}
                tone={summary.emergencyRequests > 0 ? 'danger' : 'neutral'}
              />
            </Link>
          </div>

          <section className="card-panel p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-slate-900">Recent Requests</h2>
              <Link
                to="/warden/pending"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
              >
                <span>View all</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {data.requiresOnDuty && (
              <Alert tone="warning" className="mb-4">
                Go On Duty to receive outpass requests and notifications.
              </Alert>
            )}

            {data.recentRequests.length === 0 ? (
              <EmptyState
                icon={Clock}
                title={data.requiresOnDuty ? 'Off Duty' : 'No requests yet'}
              />
            ) : (
              <>
                <ul className="md:hidden divide-y divide-surface-border -mx-5">
                  {data.recentRequests.map((req) => {
                    const meta = getStatusMeta(req.status);
                    return (
                      <li key={req.id}>
                        <Link
                          to={`/warden/requests/${req.id}`}
                          className="block px-5 py-3.5 active:bg-slate-50 transition-colors"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-sm font-semibold text-brand-700 truncate">{req.requestCode}</span>
                              {req.isEmergency && <Badge tone="danger">Urgent</Badge>}
                            </div>
                            <Badge tone={meta.tone}>{meta.label}</Badge>
                          </div>
                          <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                            {req.student.user.fullName}{' '}
                            <span className="text-xs font-normal text-surface-muted">{req.student.rollNumber}</span>
                          </p>
                          <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-surface-muted">
                            <span className="truncate">{req.hostelBlock?.code || '-'} · {req.destination}</span>
                            <span className="shrink-0">{formatDateTimeIST(req.departureAt)}</span>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2 pr-4 font-medium">Ref</th>
                        <th className="py-2 pr-4 font-medium">Student</th>
                        <th className="py-2 pr-4 font-medium">Hostel</th>
                        <th className="py-2 pr-4 font-medium">Category</th>
                        <th className="py-2 pr-4 font-medium">Destination</th>
                        <th className="py-2 pr-4 font-medium">Departure</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {data.recentRequests.map((req) => {
                        const meta = getStatusMeta(req.status);
                        return (
                          <tr key={req.id} className="hover:bg-slate-50/70">
                            <td className="py-3 pr-4 font-medium whitespace-nowrap">
                              <Link
                                to={`/warden/requests/${req.id}`}
                                className="text-brand-700 hover:underline"
                              >
                                {req.requestCode}
                              </Link>
                              {req.isEmergency && (
                                <Badge tone="danger" className="ml-2">
                                  Urgent
                                </Badge>
                              )}
                              {req.isUnassigned && (
                                <Badge tone="warning" className="ml-2">
                                  Unassigned
                                </Badge>
                              )}
                            </td>
                            <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                              <span className="font-medium text-slate-900">{req.student.user.fullName}</span>
                              <span className="text-xs text-surface-muted ml-1.5">{req.student.rollNumber}</span>
                            </td>
                            <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                              {req.hostelBlock?.code || '-'}
                            </td>
                            <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                              {formatCategoryLabel(req.category)}
                            </td>
                            <td className="py-3 pr-4 text-slate-700 max-w-[160px] truncate">{req.destination}</td>
                            <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                              {formatDateTimeIST(req.departureAt)}
                            </td>
                            <td className="py-3 whitespace-nowrap">
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </td>
                          </tr>
                        );
                      })}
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

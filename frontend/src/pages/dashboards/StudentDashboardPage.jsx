import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FileText,
  Clock,
  CheckCircle2,
  MapPin,
  Archive,
  Bell,
  PlusCircle,
  ArrowRight,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, DashboardSkeleton, EmptyState, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function StudentDashboardPage() {
  const [data, setData] = useState(() => getCached('student:dashboard'));
  const [loading, setLoading] = useState(() => !getCached('student:dashboard'));
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      if (!getCached('student:dashboard')) setLoading(true);
      setError('');
      try {
        const res = await api.get('/students/dashboard');
        const next = res.data?.data || null;
        if (next) setCached('student:dashboard', next);
        if (active) setData(next);
      } catch (err) {
        if (active && !getCached('student:dashboard')) {
          setError(extractApiError(err, 'Unable to load student dashboard.'));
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
  const student = data?.student;

  return (
    <AppShell
      title="Student Dashboard"
      subtitle={
        student
          ? `${student.rollNumber} · ${student.departmentName} (${student.academicYear})`
          : undefined
      }
      actions={
        <Link to="/student/apply" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
          <PlusCircle className="h-4 w-4" />
          <span className="hidden sm:inline">Apply Outpass</span>
          <span className="sm:hidden">Apply</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      )}

      {loading && !data ? (
        <DashboardSkeleton cards={5} />
      ) : data ? (
        <div className="space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <StatCard label="Total" value={summary.totalRequests} icon={FileText} />
            <StatCard label="Pending" value={summary.pendingRequests} icon={Clock} tone="warning" />
            <StatCard label="Approved" value={summary.approvedRequests} icon={CheckCircle2} />
            <StatCard label="Active" value={summary.activeOutpasses} icon={MapPin} />
            <StatCard
              label="Completed"
              value={summary.completedOutpasses}
              icon={Archive}
              tone="neutral"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <section className="card-panel p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Status</h2>
                <Badge tone={student.isOutsideCampus ? 'info' : 'success'}>
                  {student.isOutsideCampus ? 'Outside Campus' : 'On Campus'}
                </Badge>
              </div>
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Hostel</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock
                      ? `${student.hostelBlock.code} · Room ${student.hostelRoom?.roomNumber || '-'}`
                      : 'Unassigned'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Curfew</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock?.curfewTime || '-'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Unread alerts</dt>
                  <dd>
                    <Link
                      to="/student/notifications"
                      className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                    >
                      <Bell className="h-3.5 w-3.5" />
                      {summary.unreadNotifications}
                    </Link>
                  </dd>
                </div>
              </dl>

              <div className="pt-3 border-t border-surface-border flex gap-2">
                <Link to="/student/profile" className="btn-secondary py-1.5 text-xs flex-1">
                  Profile
                </Link>
                <Link to="/student/active-pass" className="btn-secondary py-1.5 text-xs flex-1">
                  Active Pass
                </Link>
              </div>
            </section>

            <section className="card-panel p-5 lg:col-span-2">
              <div className="flex items-center justify-between mb-3 gap-2">
                <h2 className="text-sm font-semibold text-slate-900">Recent Applications</h2>
                <Link
                  to="/student/applications"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline whitespace-nowrap"
                >
                  <span>View all</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {data.recentRequests.length === 0 ? (
                <EmptyState icon={FileText} title="No applications yet" />
              ) : (
                <>
                  <ul className="md:hidden divide-y divide-surface-border -mx-5">
                    {data.recentRequests.map((req) => {
                      const meta = getStatusMeta(req.status);
                      return (
                        <li key={req.id}>
                          <Link
                            to={`/student/applications/${req.id}`}
                            className="block px-5 py-3.5 active:bg-slate-50 transition-colors"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-semibold text-brand-700 truncate">{req.requestCode}</span>
                              <Badge tone={meta.tone}>{meta.label}</Badge>
                            </div>
                            <p className="mt-1 text-sm font-medium text-slate-900 truncate">{req.destination}</p>
                            <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-surface-muted">
                              <span className="truncate">{formatCategoryLabel(req.category)}</span>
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
                            <tr key={req.id} className="hover:bg-slate-50/70 transition-colors">
                              <td className="py-3 pr-4 font-medium whitespace-nowrap">
                                <Link
                                  to={`/student/applications/${req.id}`}
                                  className="text-brand-700 hover:underline"
                                >
                                  {req.requestCode}
                                </Link>
                              </td>
                              <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                                {formatCategoryLabel(req.category)}
                              </td>
                              <td className="py-3 pr-4 text-slate-700">{req.destination}</td>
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
        </div>
      ) : null}
    </AppShell>
  );
}

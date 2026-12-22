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
import { Alert, Badge, EmptyState, Spinner, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function StudentDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/students/dashboard');
        if (active) setData(res.data?.data || null);
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load student dashboard.'));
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
          : 'Your campus outpass overview'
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
            <StatCard label="Total Requests" value={summary.totalRequests} icon={FileText} />
            <StatCard label="Pending" value={summary.pendingRequests} icon={Clock} tone="warning" />
            <StatCard label="Approved" value={summary.approvedRequests} icon={CheckCircle2} />
            <StatCard label="Active Passes" value={summary.activeOutpasses} icon={MapPin} />
            <StatCard
              label="Completed"
              value={summary.completedOutpasses}
              icon={Archive}
              tone="neutral"
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <section className="card-panel p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold text-slate-900">Resident profile</h2>
                <Badge tone={student.isOutsideCampus ? 'info' : 'success'}>
                  {student.isOutsideCampus ? 'Outside Campus' : 'On Campus'}
                </Badge>
              </div>
              <dl className="space-y-2.5 text-sm">
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Full name</dt>
                  <dd className="font-medium text-slate-900 text-right">{student.fullName}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Roll number</dt>
                  <dd className="font-medium text-slate-900">{student.rollNumber}</dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Hostel</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock
                      ? `${student.hostelBlock.code} · Room ${student.hostelRoom?.roomNumber || '—'}`
                      : 'Unassigned'}
                  </dd>
                </div>
                <div className="flex justify-between gap-2">
                  <dt className="text-surface-muted">Curfew</dt>
                  <dd className="font-medium text-slate-900">
                    {student.hostelBlock?.curfewTime || '—'} IST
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

              <div className="pt-4 border-t border-surface-border flex gap-2">
                <Link to="/student/profile" className="btn-secondary py-2 text-xs flex-1">
                  My Profile
                </Link>
                <Link to="/student/active-pass" className="btn-secondary py-2 text-xs flex-1">
                  Active Pass
                </Link>
              </div>
            </section>

            <section className="card-panel p-6 lg:col-span-2">
              <div className="flex items-center justify-between mb-4 gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Recent applications</h2>
                  <p className="text-xs text-surface-muted">
                    Select any row to inspect its approval timeline or manage the request.
                  </p>
                </div>
                <Link
                  to="/student/applications"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline whitespace-nowrap"
                >
                  <span>View all</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>

              {data.recentRequests.length === 0 ? (
                <EmptyState
                  icon={FileText}
                  title="No outpass applications yet"
                  description="Apply for a digital outpass to start your paperless approval workflow."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2.5 pr-4 font-medium">Reference</th>
                        <th className="py-2.5 pr-4 font-medium">Category</th>
                        <th className="py-2.5 pr-4 font-medium">Destination</th>
                        <th className="py-2.5 pr-4 font-medium">Departure (IST)</th>
                        <th className="py-2.5 font-medium">Status</th>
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
              )}
            </section>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}

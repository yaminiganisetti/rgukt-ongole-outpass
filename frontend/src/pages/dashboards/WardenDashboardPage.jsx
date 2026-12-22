import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Clock,
  CheckCircle2,
  MapPin,
  AlertTriangle,
  Siren,
  ArrowRight,
  BarChart3,
} from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { WardenDutyCard } from '../../components/warden/WardenDutyCard';
import { Alert, Badge, EmptyState, Spinner, StatCard } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function WardenDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError('');
      try {
        const res = await api.get('/warden/dashboard');
        if (active) setData(res.data?.data || null);
      } catch (err) {
        if (active) setError(extractApiError(err, 'Unable to load warden dashboard.'));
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
  const warden = data?.warden;

  return (
    <AppShell
      title="Warden Dashboard"
      subtitle={
        warden
          ? `${warden.employeeCode} · ${warden.assignedHostels.map((h) => h.code).join(', ') || 'All Hostels'}`
          : 'Hostel approval and movement overview'
      }
      actions={
        <div className="flex items-center gap-2">
          <Link to="/warden/reports" className="btn-secondary py-1.5 px-3 text-xs sm:text-sm">
            <BarChart3 className="h-4 w-4" />
            <span className="hidden sm:inline">Reports</span>
          </Link>
          <Link to="/warden/pending" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
            <Clock className="h-4 w-4" />
            <span className="hidden sm:inline">Pending Queue</span>
          </Link>
        </div>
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
          <WardenDutyCard />

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
            <StatCard label="Total Students" value={summary.totalStudents} icon={Users} />
            <Link to="/warden/pending" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Pending Queue" value={summary.pendingApprovals} icon={Clock} tone="warning" />
            </Link>
            <Link to="/warden/approved" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Approved" value={summary.approvedOutpasses} icon={CheckCircle2} />
            </Link>
            <Link to="/warden/outside" className="block hover:opacity-95 transition-opacity">
              <StatCard label="Outside Now" value={summary.studentsOutside} icon={MapPin} />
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

          <section className="card-panel p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Recent hostel requests</h2>
                <p className="text-xs text-surface-muted">
                  Review incoming hostel outpass requests and issue secure digital QR passes.
                </p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {warden.assignedHostels.map((h) => (
                  <Badge key={h.id} tone="success">
                    {h.code} · Curfew {h.curfewTime}
                  </Badge>
                ))}
                <Link
                  to="/warden/pending"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-700 hover:underline"
                >
                  <span>Open queue</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>

            {data.recentRequests.length === 0 ? (
              <EmptyState
                icon={Clock}
                title="No requests in queue"
                description="Outpass requests for your assigned hostel blocks will appear here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                    <tr>
                      <th className="py-2.5 pr-4 font-medium">Reference</th>
                      <th className="py-2.5 pr-4 font-medium">Student</th>
                      <th className="py-2.5 pr-4 font-medium">Hostel</th>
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
                                Emergency
                              </Badge>
                            )}
                            {req.isUnassigned && (
                              <Badge tone="warning" className="ml-2">
                                Unassigned
                              </Badge>
                            )}
                          </td>
                          <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                            {req.student.user.fullName} ({req.student.rollNumber})
                          </td>
                          <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                            {req.hostelBlock?.code || '—'}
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
      ) : null}
    </AppShell>
  );
}

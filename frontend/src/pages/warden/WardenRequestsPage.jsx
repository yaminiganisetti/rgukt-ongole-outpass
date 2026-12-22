import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';
import { OUTPASS_CATEGORY_OPTIONS } from '../../lib/outpassSchemas';

const SCOPE_TITLES = {
  pending: { title: 'Pending Requests', subtitle: 'Student outpass requests awaiting warden approval' },
  approved: { title: 'Approved Requests', subtitle: 'Outpasses approved and issued digital passes' },
  rejected: { title: 'Rejected Requests', subtitle: 'Requests declined by the hostel warden' },
  active: { title: 'Active Outpasses', subtitle: 'Approved, outside-campus, and overdue outpasses' },
  outside: { title: 'Students Outside', subtitle: 'Verified departures currently outside campus' },
  overdue: { title: 'Overdue Students', subtitle: 'Students past their expected return time' },
  emergency: { title: 'Emergency Requests', subtitle: 'Priority emergency and medical outpass applications' },
  all: { title: 'All Hostel Requests', subtitle: 'Complete request history for assigned hostel blocks' },
};

export function WardenRequestsPage({ scope = 'pending' }) {
  const header = SCOPE_TITLES[scope] || SCOPE_TITLES.all;
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const loadList = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: 15, scope };
        if (category) params.category = category;
        if (search.trim()) params.search = search.trim();
        const res = await api.get('/warden/requests', { params });
        setItems(res.data?.data || []);
        setPagination(res.data?.meta || { page: 1, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractApiError(err, 'Unable to load hostel requests.'));
      } finally {
        setLoading(false);
      }
    },
    [scope, category, search]
  );

  useEffect(() => {
    const t = setTimeout(() => loadList(1), 200);
    return () => clearTimeout(t);
  }, [loadList]);

  return (
    <AppShell title={header.title} subtitle={header.subtitle}>
      <div className="card-panel p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search student, roll no, ref, destination..."
              className="input-field pl-10"
            />
          </div>

          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="input-field sm:w-52"
            aria-label="Filter by category"
          >
            <option value="">All categories</option>
            {OUTPASS_CATEGORY_OPTIONS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <Alert tone="error" className="mb-4">
            {error}
          </Alert>
        )}

        {loading ? (
          <div className="py-12 flex justify-center">
            <Spinner />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="No matching requests"
            description="No outpass records currently match this view and filter."
          />
        ) : (
          <>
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
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {items.map((item) => {
                    const meta = getStatusMeta(item.status);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <Link
                            to={`/warden/requests/${item.id}`}
                            className="font-semibold text-brand-700 hover:underline"
                          >
                            {item.requestCode}
                          </Link>
                          {item.isEmergency && (
                            <Badge tone="danger" className="ml-2">
                              Urgent
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <p className="font-medium text-slate-900">{item.student?.user?.fullName}</p>
                          <p className="text-xs text-surface-muted">{item.student?.rollNumber}</p>
                        </td>
                        <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                          {item.hostelBlock?.code || '—'} · R{item.student?.hostelRoom?.roomNumber || '—'}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                          {formatCategoryLabel(item.category)}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 max-w-[160px] truncate">
                          {item.destination}
                        </td>
                        <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                          {formatDateTimeIST(item.departureAt)}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <Link
                            to={`/warden/requests/${item.id}`}
                            className={
                              item.canDecide || item.canEmergencyOverride
                                ? 'btn-primary py-1.5 px-3 text-xs'
                                : 'btn-secondary py-1.5 px-3 text-xs'
                            }
                          >
                            {item.canDecide ? 'Review' : item.canEmergencyOverride ? 'Override' : 'View'}
                          </Link>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 pt-4 border-t border-surface-border flex items-center justify-between text-xs text-surface-muted">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} records)
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => loadList(pagination.page - 1)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadList(pagination.page + 1)}
                  className="btn-secondary py-1.5 px-3 text-xs"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

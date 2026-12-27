import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { WardenDutyCard } from '../../components/warden/WardenDutyCard';
import { Alert, Badge, EmptyState, ListSkeleton } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';
import { OUTPASS_CATEGORY_OPTIONS } from '../../lib/outpassSchemas';

const SCOPE_TITLES = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  active: 'Active Outpasses',
  outside: 'Outside Campus',
  overdue: 'Overdue',
  emergency: 'Emergency',
  all: 'All Requests',
};

export function WardenRequestsPage({ scope = 'pending' }) {
  const title = SCOPE_TITLES[scope] || SCOPE_TITLES.all;
  const initialCache = getCached(`warden:req:${scope}:1:`);
  const [items, setItems] = useState(() => initialCache?.items || []);
  const [pagination, setPagination] = useState(() => initialCache?.meta || { page: 1, totalPages: 1, total: 0 });
  const [requiresOnDuty, setRequiresOnDuty] = useState(() => Boolean(initialCache?.meta?.requiresOnDuty));
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const lastDutyRef = useRef(null);

  const loadList = useCallback(
    async (page = 1) => {
      const trimmedSearch = search.trim();
      const cacheKey = trimmedSearch ? null : `warden:req:${scope}:${page}:${category}`;
      const cached = cacheKey ? getCached(cacheKey) : null;
      if (cached) {
        setItems(cached.items);
        setPagination(cached.meta);
        setRequiresOnDuty(Boolean(cached.meta?.requiresOnDuty));
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const params = { page, limit: 15, scope };
        if (category) params.category = category;
        if (trimmedSearch) params.search = trimmedSearch;
        const res = await api.get('/warden/requests', { params });
        const meta = res.data?.meta || { page: 1, totalPages: 1, total: 0 };
        const nextItems = res.data?.data || [];
        if (cacheKey) setCached(cacheKey, { items: nextItems, meta });
        setItems(nextItems);
        setPagination(meta);
        setRequiresOnDuty(Boolean(meta.requiresOnDuty));
        if (meta.requiresOnDuty) {
          lastDutyRef.current = false;
        }
      } catch (err) {
        if (!cached) setError(extractApiError(err, 'Unable to load hostel requests.'));
      } finally {
        setLoading(false);
      }
    },
    [scope, category, search]
  );

  const handleDutyChange = useCallback(
    (dutyData) => {
      if (!dutyData) return;
      const nextOnDuty = Boolean(dutyData.isOnDuty);
      if (nextOnDuty && lastDutyRef.current === false) {
        lastDutyRef.current = true;
        loadList(1);
      } else {
        lastDutyRef.current = nextOnDuty;
      }
    },
    [loadList]
  );

  useEffect(() => {
    if (!search.trim()) {
      loadList(1);
      return undefined;
    }
    const t = setTimeout(() => loadList(1), 200);
    return () => clearTimeout(t);
  }, [loadList, search]);

  return (
    <AppShell title={title}>
      {requiresOnDuty && (
        <div className="mb-5">
          <WardenDutyCard onStatusChange={handleDutyChange} />
        </div>
      )}

      <div className="card-panel p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, ref..."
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

        {loading && items.length === 0 ? (
          <ListSkeleton rows={5} />
        ) : requiresOnDuty ? (
          <EmptyState
            icon={FileText}
            title="You are Off Duty. Click On Duty to receive pending requests."
          />
        ) : items.length === 0 ? (
          <EmptyState icon={FileText} title="No requests" />
        ) : (
          <>
            <ul className="md:hidden divide-y divide-surface-border -mx-6">
              {items.map((item) => {
                const meta = getStatusMeta(item.status);
                return (
                  <li key={item.id}>
                    <Link
                      to={`/warden/requests/${item.id}`}
                      className="block px-6 py-3.5 active:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold text-brand-700 truncate">{item.requestCode}</span>
                          {item.isEmergency && <Badge tone="danger">Urgent</Badge>}
                        </div>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-900 truncate">
                        {item.student?.user?.fullName}{' '}
                        <span className="text-xs font-normal text-surface-muted">{item.student?.rollNumber}</span>
                      </p>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-surface-muted">
                        <span className="truncate">{item.destination}</span>
                        <span className="shrink-0">{formatDateTimeIST(item.departureAt)}</span>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Ref</th>
                    <th className="py-2.5 pr-4 font-medium">Student</th>
                    <th className="py-2.5 pr-4 font-medium">Room</th>
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 pr-4 font-medium">Destination</th>
                    <th className="py-2.5 pr-4 font-medium">Departure</th>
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
                          {item.hostelBlock?.code || '-'} · R{item.student?.hostelRoom?.roomNumber || '-'}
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

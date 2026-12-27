import { useCallback, useEffect, useState } from 'react';
import { History, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, ListSkeleton } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatDateTimeIST } from '../../lib/format';

export function SecurityMovementsPage() {
  const initialCache = getCached('security:movements:1::');
  const [items, setItems] = useState(() => initialCache?.items || []);
  const [pagination, setPagination] = useState(() => initialCache?.meta || { page: 1, totalPages: 1, total: 0 });
  const [movementType, setMovementType] = useState('');
  const [isSuccess, setIsSuccess] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');

  const loadList = useCallback(
    async (page = 1) => {
      const trimmedSearch = search.trim();
      const cacheKey = trimmedSearch ? null : `security:movements:${page}:${movementType}:${isSuccess}`;
      const cached = cacheKey ? getCached(cacheKey) : null;
      if (cached) {
        setItems(cached.items);
        setPagination(cached.meta);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError('');
      try {
        const params = { page, limit: 20 };
        if (movementType) params.movementType = movementType;
        if (isSuccess) params.isSuccess = isSuccess;
        if (trimmedSearch) params.search = trimmedSearch;
        const res = await api.get('/security/movements', { params });
        const nextItems = res.data?.data || [];
        const nextMeta = res.data?.meta || { page: 1, totalPages: 1, total: 0 };
        if (cacheKey) setCached(cacheKey, { items: nextItems, meta: nextMeta });
        setItems(nextItems);
        setPagination(nextMeta);
      } catch (err) {
        if (!cached) setError(extractApiError(err, 'Unable to load movement logs.'));
      } finally {
        setLoading(false);
      }
    },
    [movementType, isSuccess, search]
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
    <AppShell title="Movements">
      <div className="card-panel p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ID, code..."
              className="input-field pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <select
              value={movementType}
              onChange={(e) => setMovementType(e.target.value)}
              className="input-field sm:w-32"
              aria-label="Filter by type"
            >
              <option value="">All types</option>
              <option value="EXIT">EXIT</option>
              <option value="ENTRY">ENTRY</option>
            </select>
            <select
              value={isSuccess}
              onChange={(e) => setIsSuccess(e.target.value)}
              className="input-field sm:w-36"
              aria-label="Filter by result"
            >
              <option value="">All results</option>
              <option value="true">Verified</option>
              <option value="false">Rejected</option>
            </select>
          </div>
        </div>

        {error && <Alert tone="error" className="mb-4">{error}</Alert>}

        {loading && items.length === 0 ? (
          <ListSkeleton rows={5} />
        ) : items.length === 0 ? (
          <EmptyState icon={History} title="No records" />
        ) : (
          <>
            <ul className="md:hidden divide-y divide-surface-border -mx-6">
              {items.map((m) => (
                <li key={m.id} className="px-6 py-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 truncate">
                      {m.student ? m.student.user?.fullName : 'Unidentified'}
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
                <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Time</th>
                    <th className="py-2.5 pr-4 font-medium">Student</th>
                    <th className="py-2.5 pr-4 font-medium">Ref</th>
                    <th className="py-2.5 pr-4 font-medium">Gate</th>
                    <th className="py-2.5 pr-4 font-medium">Type</th>
                    <th className="py-2.5 pr-4 font-medium">Result</th>
                    <th className="py-2.5 font-medium">Officer</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {items.map((m) => (
                    <tr key={m.id}>
                      <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                        {formatDateTimeIST(m.scannedAt)}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {m.student ? (
                          <div>
                            <p className="font-medium text-slate-900">{m.student.user?.fullName}</p>
                            <p className="text-xs text-surface-muted">{m.student.rollNumber}</p>
                          </div>
                        ) : (
                          <span className="text-surface-muted">Unidentified</span>
                        )}
                      </td>
                      <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                        {m.request?.requestCode || '-'}
                      </td>
                      <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">{m.gate?.code || '-'}</td>
                      <td className="py-3 pr-4 font-semibold text-slate-900">{m.movementType}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <Badge tone={m.isSuccess ? 'success' : 'danger'}>
                          {m.isSuccess ? 'Verified' : m.rejectionCode || 'Rejected'}
                        </Badge>
                      </td>
                      <td className="py-3 text-xs text-surface-muted whitespace-nowrap">
                        {m.scannedBy?.user?.fullName || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 pt-4 border-t border-surface-border flex items-center justify-between text-xs text-surface-muted">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} logs)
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

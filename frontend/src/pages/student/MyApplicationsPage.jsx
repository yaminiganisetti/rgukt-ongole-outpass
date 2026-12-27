import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, PlusCircle, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, ListSkeleton } from '../../components/ui/Primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';
import { OUTPASS_CATEGORY_OPTIONS } from '../../lib/outpassSchemas';

export function MyApplicationsPage({ mode = 'all' }) {
  const isHistory = mode === 'history';
  const initialScope = isHistory ? 'history' : 'all';
  const initialCache = getCached(`student:my:${initialScope}:1:`);
  const [items, setItems] = useState(() => initialCache?.items || []);
  const [pagination, setPagination] = useState(() => initialCache?.meta || { page: 1, totalPages: 1, total: 0 });
  const [scope, setScope] = useState(initialScope);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setScope(isHistory ? 'history' : 'all');
  }, [isHistory]);

  const loadList = useCallback(
    async (page = 1) => {
      const trimmedSearch = search.trim();
      const cacheKey = trimmedSearch ? null : `student:my:${scope}:${page}:${category}`;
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
        const params = { page, limit: 15, scope };
        if (category) params.category = category;
        if (trimmedSearch) params.search = trimmedSearch;
        const res = await api.get('/outpasses/my', { params });
        const nextItems = res.data?.data || [];
        const nextMeta = res.data?.meta || { page: 1, totalPages: 1, total: 0 };
        if (cacheKey) setCached(cacheKey, { items: nextItems, meta: nextMeta });
        setItems(nextItems);
        setPagination(nextMeta);
      } catch (err) {
        if (!cached) setError(extractApiError(err, 'Unable to load outpass applications.'));
      } finally {
        setLoading(false);
      }
    },
    [scope, category, search]
  );

  useEffect(() => {
    if (!search.trim()) {
      loadList(1);
      return undefined;
    }
    const t = setTimeout(() => loadList(1), 200);
    return () => clearTimeout(t);
  }, [loadList, search]);

  async function handleConfirmCancel(reason) {
    if (!cancelTarget) return;
    setCancelling(true);
    setError('');
    setFeedback('');
    try {
      await api.post(`/outpasses/${cancelTarget.id}/cancel`, { reason });
      setFeedback(`Outpass ${cancelTarget.requestCode} has been cancelled.`);
      setCancelTarget(null);
      loadList(pagination.page);
    } catch (err) {
      setError(extractApiError(err, 'Unable to cancel outpass application.'));
    } finally {
      setCancelling(false);
    }
  }

  return (
    <AppShell
      title={isHistory ? 'History' : 'My Applications'}
      actions={
        !isHistory && (
          <Link to="/student/apply" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
            <PlusCircle className="h-4 w-4" />
            <span className="hidden sm:inline">Apply</span>
          </Link>
        )
      }
    >
      <div className="card-panel p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-4">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ref, destination..."
              className="input-field pl-10"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            {!isHistory && (
              <select
                value={scope}
                onChange={(e) => setScope(e.target.value)}
                className="input-field sm:w-40"
                aria-label="Filter by status group"
              >
                <option value="all">All applications</option>
                <option value="pending">Pending approval</option>
                <option value="active">Active passes</option>
                <option value="history">Closed / history</option>
              </select>
            )}
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input-field sm:w-48"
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
        </div>

        {error && (
          <Alert tone="error" className="mb-4">
            {error}
          </Alert>
        )}
        {feedback && (
          <Alert tone="success" className="mb-4">
            {feedback}
          </Alert>
        )}

        {loading && items.length === 0 ? (
          <ListSkeleton rows={5} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={isHistory ? 'No history yet' : 'No applications found'}
          />
        ) : (
          <>
            <ul className="md:hidden divide-y divide-surface-border -mx-5">
              {items.map((item) => {
                const meta = getStatusMeta(item.status);
                return (
                  <li key={item.id} className="px-5 py-3.5 space-y-2">
                    <Link to={`/student/applications/${item.id}`} className="block">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-sm font-semibold text-brand-700 truncate">{item.requestCode}</span>
                          {item.isEmergency && <Badge tone="danger">Urgent</Badge>}
                        </div>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                      </div>
                      <p className="mt-1 text-sm font-medium text-slate-900 truncate">{item.destination}</p>
                      <div className="mt-0.5 flex items-center justify-between gap-2 text-xs text-surface-muted">
                        <span className="truncate">{formatCategoryLabel(item.category)}</span>
                        <span className="shrink-0">{formatDateTimeIST(item.departureAt)}</span>
                      </div>
                    </Link>
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        to={`/student/applications/${item.id}`}
                        className="btn-secondary py-1.5 px-3 text-xs"
                      >
                        View
                      </Link>
                      {item.canCancel && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(item)}
                          className="btn-secondary py-1.5 px-3 text-xs text-red-700 hover:bg-red-50"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Ref</th>
                    <th className="py-2 pr-4 font-medium">Type</th>
                    <th className="py-2 pr-4 font-medium">Destination</th>
                    <th className="py-2 pr-4 font-medium">Departure</th>
                    <th className="py-2 pr-4 font-medium">Return</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {items.map((item) => {
                    const meta = getStatusMeta(item.status);
                    return (
                      <tr key={item.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <Link
                            to={`/student/applications/${item.id}`}
                            className="font-semibold text-brand-700 hover:underline"
                          >
                            {item.requestCode}
                          </Link>
                          {item.isEmergency && (
                            <Badge tone="danger" className="ml-2">
                              Emergency
                            </Badge>
                          )}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 whitespace-nowrap">
                          {formatCategoryLabel(item.category)}
                        </td>
                        <td className="py-3 pr-4 text-slate-700 max-w-[180px] truncate">
                          {item.destination}
                        </td>
                        <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                          {formatDateTimeIST(item.departureAt)}
                        </td>
                        <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">
                          {formatDateTimeIST(item.expectedReturnAt)}
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap space-x-2">
                          <Link
                            to={`/student/applications/${item.id}`}
                            className="btn-secondary py-1.5 px-2.5 text-xs"
                          >
                            View
                          </Link>
                          {item.canCancel && (
                            <button
                              type="button"
                              onClick={() => setCancelTarget(item)}
                              className="btn-secondary py-1.5 px-2.5 text-xs text-red-700 hover:bg-red-50"
                            >
                              Cancel
                            </button>
                          )}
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

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title={`Cancel ${cancelTarget?.requestCode || 'outpass'}?`}
        description="This action permanently cancels the application. If a pass was already issued, it will be revoked immediately."
        confirmLabel="Yes, cancel outpass"
        cancelLabel="Keep application"
        showReasonInput
        reasonLabel="Cancellation reason (optional)"
        loading={cancelling}
        onConfirm={handleConfirmCancel}
        onClose={() => setCancelTarget(null)}
      />
    </AppShell>
  );
}

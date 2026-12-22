import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FileText, PlusCircle, Search } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, Spinner } from '../../components/ui/Primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';
import { OUTPASS_CATEGORY_OPTIONS } from '../../lib/outpassSchemas';

export function MyApplicationsPage({ mode = 'all' }) {
  const isHistory = mode === 'history';
  const [items, setItems] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [scope, setScope] = useState(isHistory ? 'history' : 'all');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [cancelTarget, setCancelTarget] = useState(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    setScope(isHistory ? 'history' : 'all');
  }, [isHistory]);

  const loadList = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: 15, scope };
        if (category) params.category = category;
        if (search.trim()) params.search = search.trim();
        const res = await api.get('/outpasses/my', { params });
        setItems(res.data?.data || []);
        setPagination(res.data?.meta || { page: 1, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractApiError(err, 'Unable to load outpass applications.'));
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
      title={isHistory ? 'Outpass History' : 'My Applications'}
      subtitle={
        isHistory
          ? 'Completed, rejected, cancelled, and expired outpass records'
          : 'Track approval progress, cancel eligible requests, and view past passes'
      }
      actions={
        !isHistory && (
          <Link to="/student/apply" className="btn-primary py-1.5 px-3 text-xs sm:text-sm">
            <PlusCircle className="h-4 w-4" />
            <span className="hidden sm:inline">Apply Outpass</span>
          </Link>
        )
      }
    >
      <div className="card-panel p-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search reference, destination, reason..."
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

        {loading ? (
          <div className="py-12 flex justify-center">
            <Spinner />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={FileText}
            title={isHistory ? 'No past outpasses yet' : 'No matching applications'}
            description={
              isHistory
                ? 'Closed outpass applications will be archived here for your records.'
                : 'Submit a new outpass request or adjust your active filters.'
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">Reference</th>
                    <th className="py-2.5 pr-4 font-medium">Category</th>
                    <th className="py-2.5 pr-4 font-medium">Destination</th>
                    <th className="py-2.5 pr-4 font-medium">Departure (IST)</th>
                    <th className="py-2.5 pr-4 font-medium">Return (IST)</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 text-right font-medium">Actions</th>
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

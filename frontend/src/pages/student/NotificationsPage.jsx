import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, EmptyState, ListSkeleton } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { getCached, setCached } from '../../lib/queryCache';
import { formatDateTimeIST } from '../../lib/format';
import { useAuth } from '../../context/AuthContext';

export function NotificationsPage() {
  const { user } = useAuth();
  const initialCache = getCached('notifications:false');
  const [items, setItems] = useState(() => initialCache?.items || []);

  function getOutpassLink(outpassId) {
    if (user?.role === 'WARDEN') return `/warden/requests/${outpassId}`;
    return `/student/applications/${outpassId}`;
  }
  const [unreadCount, setUnreadCount] = useState(() => initialCache?.unreadCount || 0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  const loadNotifications = useCallback(async () => {
    const cacheKey = `notifications:${unreadOnly}`;
    const cached = getCached(cacheKey);
    if (cached) {
      setItems(cached.items);
      setUnreadCount(cached.unreadCount);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError('');
    try {
      const res = await api.get('/notifications', {
        params: { page: 1, limit: 30, ...(unreadOnly ? { unreadOnly: 'true' } : {}) },
      });
      const payload = res.data?.data || {};
      const nextItems = payload.items || [];
      const nextUnread = payload.unreadCount || 0;
      setCached(cacheKey, { items: nextItems, unreadCount: nextUnread });
      setItems(nextItems);
      setUnreadCount(nextUnread);
    } catch (err) {
      if (!cached) setError(extractApiError(err, 'Unable to load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [unreadOnly]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  async function markRead(id) {
    setBusyId(id);
    try {
      await api.patch(`/notifications/${id}/read`);
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch (err) {
      setError(extractApiError(err, 'Unable to update notification.'));
    } finally {
      setBusyId(null);
    }
  }

  async function markAllRead() {
    setBusyId('all');
    try {
      await api.patch('/notifications/read-all');
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch (err) {
      setError(extractApiError(err, 'Unable to mark notifications as read.'));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <AppShell
      title="Notifications"
      subtitle={`${unreadCount} unread alert${unreadCount === 1 ? '' : 's'}`}
      actions={
        unreadCount > 0 && (
          <button
            type="button"
            disabled={busyId === 'all'}
            onClick={markAllRead}
            className="btn-secondary py-1.5 px-3 text-xs sm:text-sm"
          >
            <CheckCheck className="h-4 w-4" />
            <span className="hidden sm:inline">Mark all read</span>
          </button>
        )
      }
    >
      <div className="card-panel p-6">
        <div className="flex items-center justify-between gap-3 mb-4">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setUnreadOnly(false)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                !unreadOnly ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setUnreadOnly(true)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                unreadOnly ? 'bg-brand-700 text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              Unread ({unreadCount})
            </button>
          </div>
        </div>

        {error && (
          <Alert tone="error" className="mb-4">
            {error}
          </Alert>
        )}

        {loading && items.length === 0 ? (
          <ListSkeleton rows={5} />
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={unreadOnly ? 'You are all caught up' : 'No notifications yet'}
            description="Submission updates, approval decisions, and gate alerts will appear here."
          />
        ) : (
          <ul className="divide-y divide-surface-border">
            {items.map((n) => (
              <li
                key={n.id}
                className={`py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 ${
                  n.isRead ? '' : 'bg-brand-50/40 -mx-6 px-6'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-sm font-semibold text-slate-900">{n.title}</p>
                    {!n.isRead && <Badge tone="success">New</Badge>}
                  </div>
                  <p className="text-sm text-slate-700">{n.message}</p>
                  <p className="text-xs text-surface-muted">{formatDateTimeIST(n.createdAt)}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {n.metadata?.outpassId && (
                    <Link
                      to={getOutpassLink(n.metadata.outpassId)}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      View pass
                    </Link>
                  )}
                  {!n.isRead && (
                    <button
                      type="button"
                      disabled={busyId === n.id}
                      onClick={() => markRead(n.id)}
                      className="btn-secondary py-1.5 px-2.5 text-xs"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppShell>
  );
}

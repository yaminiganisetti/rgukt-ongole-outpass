import { useCallback, useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { KeyRound, Laptop, Trash2 } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { Alert, Badge, EmptyState, Spinner } from '../components/ui/Primitives';
import { api, extractApiError } from '../lib/api';
import { changePasswordSchema } from '../lib/authSchemas';
import { formatDateTimeIST } from '../lib/format';

export function AccountSecurityPage() {
  const [sessions, setSessions] = useState([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [pwdError, setPwdError] = useState('');
  const [revokingId, setRevokingId] = useState(null);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });

  const loadSessions = useCallback(async () => {
    setLoadingSessions(true);
    setSessionError('');
    try {
      const res = await api.get('/auth/sessions');
      setSessions(res.data?.data?.sessions || []);
    } catch (err) {
      setSessionError(extractApiError(err, 'Unable to load active sessions.'));
    } finally {
      setLoadingSessions(false);
    }
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  async function onChangePassword(values) {
    setPwdError('');
    setPwdSuccess('');
    try {
      const res = await api.post('/auth/change-password', {
        currentPassword: values.currentPassword,
        newPassword: values.newPassword,
      });
      setPwdSuccess(res.data?.message || 'Password updated successfully.');
      reset();
      loadSessions();
    } catch (err) {
      setPwdError(extractApiError(err, 'Failed to change password.'));
    }
  }

  async function handleRevoke(id) {
    setRevokingId(id);
    setSessionError('');
    try {
      await api.delete(`/auth/sessions/${id}`);
      setSessions((prev) => prev.filter((s) => s.id !== id));
    } catch (err) {
      setSessionError(extractApiError(err, 'Failed to revoke session.'));
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <AppShell
      title="Account Security"
      subtitle="Manage your password and active authenticated sessions"
    >
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Change Password */}
        <section className="card-panel p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Change password</h2>
              <p className="text-xs text-surface-muted">
                Updating your password signs out all other active devices.
              </p>
            </div>
          </div>

          {pwdError && (
            <Alert tone="error" className="mb-4">
              {pwdError}
            </Alert>
          )}
          {pwdSuccess && (
            <Alert tone="success" className="mb-4">
              {pwdSuccess}
            </Alert>
          )}

          <form onSubmit={handleSubmit(onChangePassword)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="currentPassword" className="block text-sm font-medium text-slate-700 mb-1">
                Current password
              </label>
              <input
                id="currentPassword"
                type="password"
                autoComplete="current-password"
                className="input-field"
                {...register('currentPassword')}
              />
              {errors.currentPassword && (
                <p className="mt-1 text-xs text-red-700">{errors.currentPassword.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="newPassword" className="block text-sm font-medium text-slate-700 mb-1">
                New password
              </label>
              <input
                id="newPassword"
                type="password"
                autoComplete="new-password"
                className="input-field"
                {...register('newPassword')}
              />
              {errors.newPassword && (
                <p className="mt-1 text-xs text-red-700">{errors.newPassword.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700 mb-1">
                Confirm new password
              </label>
              <input
                id="confirmPassword"
                type="password"
                autoComplete="new-password"
                className="input-field"
                {...register('confirmPassword')}
              />
              {errors.confirmPassword && (
                <p className="mt-1 text-xs text-red-700">{errors.confirmPassword.message}</p>
              )}
            </div>

            <button type="submit" disabled={isSubmitting} className="btn-primary">
              {isSubmitting ? (
                <>
                  <Spinner size="sm" className="border-white border-r-transparent" />
                  <span>Updating...</span>
                </>
              ) : (
                'Update password'
              )}
            </button>
          </form>
        </section>

        {/* Active Sessions */}
        <section className="card-panel p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
              <Laptop className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900">Active sessions</h2>
              <p className="text-xs text-surface-muted">
                Devices currently holding valid refresh tokens for your account.
              </p>
            </div>
          </div>

          {sessionError && (
            <Alert tone="error" className="mb-4">
              {sessionError}
            </Alert>
          )}

          {loadingSessions ? (
            <div className="py-10 flex justify-center">
              <Spinner />
            </div>
          ) : sessions.length === 0 ? (
            <EmptyState
              icon={Laptop}
              title="No active sessions"
              description="Active device sessions will appear here after signing in."
            />
          ) : (
            <ul className="divide-y divide-surface-border">
              {sessions.map((s) => (
                <li key={s.id} className="py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-sm font-medium text-slate-900 truncate max-w-[260px]">
                        {s.userAgent || 'Browser session'}
                      </p>
                      {s.isCurrent && <Badge tone="success">Current device</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-surface-muted">
                      IP: {s.ipAddress || 'Unknown'} · Created {formatDateTimeIST(s.createdAt)}
                    </p>
                    <p className="text-xs text-surface-muted">
                      Expires {formatDateTimeIST(s.expiresAt)}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => handleRevoke(s.id)}
                      disabled={revokingId === s.id}
                      className="btn-secondary py-1.5 px-2.5 text-xs text-red-700 hover:bg-red-50"
                      aria-label="Revoke session"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{revokingId === s.id ? 'Revoking...' : 'Revoke'}</span>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </AppShell>
  );
}

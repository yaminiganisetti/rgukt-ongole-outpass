import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { api, extractApiError } from '../lib/api';
import { resetPasswordSchema } from '../lib/authSchemas';
import { Alert, BrandLogo, Spinner } from '../components/ui/Primitives';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [doneMsg, setDoneMsg] = useState('');
  const [serverError, setServerError] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  async function onSubmit(values) {
    if (!token) {
      setServerError('Reset token is missing from this link. Please request a new reset email.');
      return;
    }
    setServerError('');
    try {
      const res = await api.post(
        '/auth/reset-password',
        { token, newPassword: values.newPassword },
        { _skipRefresh: true }
      );
      setDoneMsg(res.data?.message || 'Your password has been reset. You may now sign in.');
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to reset password. The link may have expired.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-6 bg-surface-bg">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <BrandLogo />
        </div>

        <div className="card-panel border-t-[4px] border-t-brand-700 p-7 sm:p-8 shadow-elevated">
          <h1 className="text-xl font-bold text-slate-900">Set a new password</h1>
          <p className="mt-1 text-sm text-surface-muted">
            Choose a strong password with uppercase, lowercase, numeric, and special characters.
          </p>

          {!token && (
            <Alert tone="warning" className="mt-5">
              This page requires a valid password reset token link.
            </Alert>
          )}

          {serverError && (
            <Alert tone="error" className="mt-5">
              {serverError}
            </Alert>
          )}

          {doneMsg ? (
            <div className="mt-5 space-y-4">
              <Alert tone="success" title="Password updated">
                {doneMsg}
              </Alert>
              <Link to="/login" className="btn-primary w-full">
                Proceed to sign in
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
              <div>
                <label
                  htmlFor="newPassword"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  New password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="input-field pl-10 pr-10"
                    {...register('newPassword')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showNewPassword ? 'Hide password' : 'Show password'}
                  >
                    {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.newPassword && (
                  <p className="mt-1 text-xs text-red-700">{errors.newPassword.message}</p>
                )}
              </div>

              <div>
                <label
                  htmlFor="confirmPassword"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Confirm new password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="input-field pl-10 pr-10"
                    {...register('confirmPassword')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((prev) => !prev)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                    aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                  >
                    {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.confirmPassword && (
                  <p className="mt-1 text-xs text-red-700">{errors.confirmPassword.message}</p>
                )}
              </div>

              <button type="submit" disabled={isSubmitting || !token} className="btn-primary w-full">
                {isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Updating password...</span>
                  </>
                ) : (
                  'Reset password'
                )}
              </button>
            </form>
          )}

          <div className="mt-6 pt-4 border-t border-surface-border text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-700 hover:text-brand-800 hover:underline"
            >
              <ArrowLeft className="h-4 w-4" />
              <span>Back to sign in</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

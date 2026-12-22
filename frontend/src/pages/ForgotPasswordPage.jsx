import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Mail } from 'lucide-react';
import { api, extractApiError } from '../lib/api';
import { forgotPasswordSchema } from '../lib/authSchemas';
import { Alert, BrandLogo, Spinner } from '../components/ui/Primitives';

export function ForgotPasswordPage() {
  const [submittedMsg, setSubmittedMsg] = useState('');
  const [serverError, setServerError] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  async function onSubmit(values) {
    setServerError('');
    setSubmittedMsg('');
    try {
      const res = await api.post('/auth/forgot-password', values, { _skipRefresh: true });
      setSubmittedMsg(
        res.data?.message ||
          'If an active account matches that email address, a password reset link has been sent.'
      );
    } catch (err) {
      setServerError(extractApiError(err, 'Unable to process reset request right now.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-6 bg-surface-bg">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <BrandLogo />
        </div>

        <div className="card-panel border-t-[4px] border-t-brand-700 p-7 sm:p-8 shadow-elevated">
          <h1 className="text-xl font-bold text-slate-900">Reset your password</h1>
          <p className="mt-1 text-sm text-surface-muted">
            Enter your registered email address to receive a time-limited reset link.
          </p>

          {serverError && (
            <Alert tone="error" className="mt-5">
              {serverError}
            </Alert>
          )}

          {submittedMsg && (
            <Alert tone="success" title="Request received" className="mt-5">
              {submittedMsg}
            </Alert>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="mt-5 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-slate-700 mb-1.5">
                Email address
              </label>
              <div className="relative">
                <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  placeholder="name@college.edu"
                  className="input-field pl-10"
                  {...register('email')}
                />
              </div>
              {errors.email && (
                <p className="mt-1 text-xs text-red-700">{errors.email.message}</p>
              )}
            </div>

            <button type="submit" disabled={isSubmitting} className="btn-primary w-full">
              {isSubmitting ? (
                <>
                  <Spinner size="sm" className="border-white border-r-transparent" />
                  <span>Sending link...</span>
                </>
              ) : (
                'Send reset link'
              )}
            </button>
          </form>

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

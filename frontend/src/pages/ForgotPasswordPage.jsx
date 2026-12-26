import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, Mail, UserPlus } from 'lucide-react';
import { api, extractApiError } from '../lib/api';
import { forgotPasswordSchema, resetPasswordOtpSchema } from '../lib/authSchemas';
import { Alert, BrandLogo, Spinner } from '../components/ui/Primitives';

export function ForgotPasswordPage() {
  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'done'
  const [targetIdentifier, setTargetIdentifier] = useState('');
  const [destinationLabel, setDestinationLabel] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [providerNotConfigured, setProviderNotConfigured] = useState(false);
  const [accountNotFound, setAccountNotFound] = useState(false);
  const [serverError, setServerError] = useState('');
  const [resending, setResending] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const emailForm = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { identifier: '' },
  });

  const otpForm = useForm({
    resolver: zodResolver(resetPasswordOtpSchema),
    defaultValues: { otp: '', newPassword: '', confirmPassword: '' },
  });

  async function requestOtp(identifier) {
    setServerError('');
    setInfoMsg('');
    setAccountNotFound(false);
    setProviderNotConfigured(false);

    try {
      const clean = identifier.trim();
      const res = await api.post('/auth/forgot-password', { identifier: clean }, { _skipRefresh: true });
      const data = res.data?.data || {};
      setTargetIdentifier(clean);
      setDestinationLabel(data.destinationMasked || clean);
      setInfoMsg(res.data?.message || data.message || 'OTP generated.');
      setProviderNotConfigured(data.providerConfigured === false);
      setStep('otp');
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      if (code === 'ACCOUNT_NOT_FOUND' || err?.response?.status === 404) {
        setAccountNotFound(true);
        setServerError(
          extractApiError(err, "You don't have an account with this email or phone number. Please register first.")
        );
      } else {
        setServerError(extractApiError(err, 'Unable to send OTP right now.'));
      }
    }
  }

  async function onEmailSubmit(values) {
    await requestOtp(values.identifier);
  }

  async function handleResendOtp() {
    if (!targetIdentifier) return;
    setResending(true);
    try {
      await requestOtp(targetIdentifier);
    } finally {
      setResending(false);
    }
  }

  async function onOtpSubmit(values) {
    setServerError('');
    try {
      const res = await api.post(
        '/auth/reset-password',
        {
          identifier: targetIdentifier,
          otp: values.otp.trim(),
          newPassword: values.newPassword,
        },
        { _skipRefresh: true }
      );
      setInfoMsg(res.data?.message || 'Password reset successfully. Please sign in.');
      setStep('done');
    } catch (err) {
      setServerError(extractApiError(err, 'Invalid or expired OTP. Please try again.'));
    }
  }

  return (
    <div className="min-h-screen flex flex-col justify-center items-center p-6 bg-surface-bg">
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <BrandLogo />
        </div>

        <div className="card-panel border-t-[4px] border-t-brand-700 p-7 sm:p-8 shadow-elevated">
          <h1 className="text-xl font-bold text-slate-900">
            {step === 'email'
              ? 'Forgot password'
              : step === 'otp'
                ? 'Reset password'
                : 'Password updated'}
          </h1>
          <p className="mt-1 text-xs text-surface-muted">
            {step === 'email'
              ? 'Enter your registered email or phone number for a 6-digit OTP.'
              : step === 'otp'
                ? `Code sent to ${destinationLabel}`
                : 'You can now sign in with your new password.'}
          </p>

          {serverError && (
            <Alert tone="error" className="mt-5">
              <p>{serverError}</p>
              {accountNotFound && (
                <Link
                  to="/login"
                  className="mt-2 inline-flex items-center gap-1.5 font-semibold text-brand-700 hover:underline"
                >
                  <UserPlus className="h-4 w-4" />
                  <span>Go to Login / Create Account</span>
                </Link>
              )}
            </Alert>
          )}

          {step === 'otp' && infoMsg && (
            <Alert tone={providerNotConfigured ? 'warning' : 'success'} className="mt-5">
              {infoMsg}
            </Alert>
          )}

          {step === 'email' && (
            <form onSubmit={emailForm.handleSubmit(onEmailSubmit)} className="mt-5 space-y-4" noValidate>
              <div>
                <label htmlFor="identifier" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Email or phone number
                </label>
                <div className="relative">
                  <Mail className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="identifier"
                    type="text"
                    autoComplete="username"
                    placeholder="Email or 10-digit phone"
                    className="input-field pl-10"
                    {...emailForm.register('identifier')}
                  />
                </div>
                {emailForm.formState.errors.identifier && (
                  <p className="mt-1 text-xs text-red-700">{emailForm.formState.errors.identifier.message}</p>
                )}
              </div>

              <button type="submit" disabled={emailForm.formState.isSubmitting} className="btn-primary w-full">
                {emailForm.formState.isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Sending OTP...</span>
                  </>
                ) : (
                  'Send OTP'
                )}
              </button>
            </form>
          )}

          {step === 'otp' && (
            <form onSubmit={otpForm.handleSubmit(onOtpSubmit)} className="mt-5 space-y-4" noValidate>
              <div>
                <label htmlFor="otp" className="block text-sm font-medium text-slate-700 mb-1.5">
                  6-digit OTP
                </label>
                <div className="relative">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="otp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="123456"
                    className="input-field pl-10 tracking-[0.25em] font-semibold"
                    {...otpForm.register('otp')}
                  />
                </div>
                {otpForm.formState.errors.otp && (
                  <p className="mt-1 text-xs text-red-700">{otpForm.formState.errors.otp.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="newPassword" className="block text-sm font-medium text-slate-700 mb-1.5">
                  New password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="newPassword"
                    type={showNewPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="input-field pl-10 pr-10"
                    {...otpForm.register('newPassword')}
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
                {otpForm.formState.errors.newPassword && (
                  <p className="mt-1 text-xs text-red-700">{otpForm.formState.errors.newPassword.message}</p>
                )}
              </div>

              <div>
                <label htmlFor="confirmPassword" className="block text-sm font-medium text-slate-700 mb-1.5">
                  Confirm new password
                </label>
                <div className="relative">
                  <Lock className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    id="confirmPassword"
                    type={showConfirmPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="input-field pl-10 pr-10"
                    {...otpForm.register('confirmPassword')}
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
                {otpForm.formState.errors.confirmPassword && (
                  <p className="mt-1 text-xs text-red-700">{otpForm.formState.errors.confirmPassword.message}</p>
                )}
              </div>

              <button type="submit" disabled={otpForm.formState.isSubmitting} className="btn-primary w-full">
                {otpForm.formState.isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Resetting password...</span>
                  </>
                ) : (
                  'Verify OTP & Reset Password'
                )}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setServerError('');
                    setInfoMsg('');
                  }}
                  className="text-slate-600 hover:underline"
                >
                  Change email/phone
                </button>
                <button
                  type="button"
                  disabled={resending}
                  onClick={handleResendOtp}
                  className="font-semibold text-brand-700 hover:underline disabled:opacity-60"
                >
                  {resending ? 'Resending...' : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {step === 'done' && (
            <div className="mt-5 space-y-4">
              <Alert tone="success" title="Success">
                {infoMsg}
              </Alert>
              <Link to="/login" className="btn-primary w-full">
                Sign in with new password
              </Link>
            </div>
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

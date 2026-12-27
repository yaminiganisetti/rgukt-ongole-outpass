import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Eye, EyeOff, KeyRound, Lock, Mail, UserPlus } from 'lucide-react';
import { api, extractApiError } from '../lib/api';
import { forgotPasswordSchema, verifyOtpSchema, resetPasswordSchema } from '../lib/authSchemas';
import { Alert, BrandLogo, Spinner } from '../components/ui/Primitives';

export function ForgotPasswordPage() {
  const [step, setStep] = useState('email'); // 'email' | 'verify' | 'password' | 'done'
  const [targetIdentifier, setTargetIdentifier] = useState('');
  const [destinationLabel, setDestinationLabel] = useState('');
  const [verifiedResetToken, setVerifiedResetToken] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [expiresMinutes, setExpiresMinutes] = useState(10);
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

  const verifyForm = useForm({
    resolver: zodResolver(verifyOtpSchema),
    defaultValues: { otp: '' },
  });

  const passwordForm = useForm({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { newPassword: '', confirmPassword: '' },
  });

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const t = setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [cooldown]);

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
      setExpiresMinutes(data.expiresInMinutes || 10);
      setProviderNotConfigured(data.providerConfigured === false);
      if (data.delivered === false) {
        setServerError(
          res.data?.message || data.message || 'Could not deliver the OTP right now. Please try again shortly.'
        );
        return;
      }
      setCooldown(data.resendCooldownSeconds || 60);
      setInfoMsg(res.data?.message || data.message || 'OTP sent.');
      verifyForm.reset({ otp: '' });
      setStep('verify');
    } catch (err) {
      const code = err?.response?.data?.error?.code;
      const details = err?.response?.data?.error?.details;
      if (code === 'OTP_COOLDOWN' && details?.retryAfterSeconds) {
        setCooldown(Number(details.retryAfterSeconds));
      }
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
    if (!targetIdentifier || cooldown > 0) return;
    setResending(true);
    try {
      await requestOtp(targetIdentifier);
    } finally {
      setResending(false);
    }
  }

  async function onVerifySubmit(values) {
    setServerError('');
    setInfoMsg('');
    try {
      const res = await api.post(
        '/auth/verify-reset-otp',
        {
          identifier: targetIdentifier,
          otp: values.otp.trim(),
        },
        { _skipRefresh: true }
      );
      const data = res.data?.data || {};
      setVerifiedResetToken(data.resetToken || '');
      setInfoMsg(res.data?.message || 'OTP verified. Enter your new password.');
      passwordForm.reset({ newPassword: '', confirmPassword: '' });
      setStep('password');
    } catch (err) {
      setServerError(extractApiError(err, 'Invalid or expired OTP. Please try again.'));
    }
  }

  async function onPasswordSubmit(values) {
    setServerError('');
    try {
      const res = await api.post(
        '/auth/reset-password',
        {
          token: verifiedResetToken,
          newPassword: values.newPassword,
        },
        { _skipRefresh: true }
      );
      setVerifiedResetToken('');
      setInfoMsg(res.data?.message || 'Password reset successfully. Please sign in.');
      setStep('done');
    } catch (err) {
      setServerError(extractApiError(err, 'Reset session expired. Please request a new OTP.'));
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
              : step === 'verify'
                ? 'Verify OTP'
                : step === 'password'
                  ? 'Set new password'
                  : 'Password updated'}
          </h1>
          <p className="mt-1 text-xs text-surface-muted">
            {step === 'email'
              ? 'Enter your registered email or phone number.'
              : step === 'verify'
                ? `Code sent to ${destinationLabel} (expires in ${expiresMinutes} min)`
                : step === 'password'
                  ? 'OTP verified. Choose a strong new password.'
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

          {step === 'verify' && infoMsg && (
            <Alert tone={providerNotConfigured ? 'warning' : 'success'} className="mt-5">
              {infoMsg}
            </Alert>
          )}

          {step === 'password' && infoMsg && (
            <Alert tone="success" className="mt-5">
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

          {step === 'verify' && (
            <form onSubmit={verifyForm.handleSubmit(onVerifySubmit)} className="mt-5 space-y-4" noValidate>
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
                    {...verifyForm.register('otp')}
                  />
                </div>
                {verifyForm.formState.errors.otp && (
                  <p className="mt-1 text-xs text-red-700">{verifyForm.formState.errors.otp.message}</p>
                )}
              </div>

              <button type="submit" disabled={verifyForm.formState.isSubmitting} className="btn-primary w-full">
                {verifyForm.formState.isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Verifying...</span>
                  </>
                ) : (
                  'Verify OTP'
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
                  disabled={resending || cooldown > 0}
                  onClick={handleResendOtp}
                  className="font-semibold text-brand-700 hover:underline disabled:opacity-60 disabled:no-underline"
                >
                  {resending ? 'Resending...' : cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend OTP'}
                </button>
              </div>
            </form>
          )}

          {step === 'password' && (
            <form onSubmit={passwordForm.handleSubmit(onPasswordSubmit)} className="mt-5 space-y-4" noValidate>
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
                    {...passwordForm.register('newPassword')}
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
                {passwordForm.formState.errors.newPassword && (
                  <p className="mt-1 text-xs text-red-700">{passwordForm.formState.errors.newPassword.message}</p>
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
                    {...passwordForm.register('confirmPassword')}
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
                {passwordForm.formState.errors.confirmPassword && (
                  <p className="mt-1 text-xs text-red-700">{passwordForm.formState.errors.confirmPassword.message}</p>
                )}
              </div>

              <button type="submit" disabled={passwordForm.formState.isSubmitting} className="btn-primary w-full">
                {passwordForm.formState.isSubmitting ? (
                  <>
                    <Spinner size="sm" className="border-white border-r-transparent" />
                    <span>Resetting password...</span>
                  </>
                ) : (
                  'Reset Password'
                )}
              </button>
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

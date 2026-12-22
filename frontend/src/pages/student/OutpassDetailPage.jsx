import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, CalendarPlus, QrCode, XCircle } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { OutpassTimeline } from '../../components/outpass/OutpassTimeline';
import { DigitalPassQrCard } from '../../components/outpass/DigitalPassQrCard';
import { IdCardPreviewGrid } from '../../components/outpass/IdCardPreviewGrid';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateIST, formatDateTimeIST, getStatusMeta } from '../../lib/format';
import { combineLocalDateTimeToISO, extensionSchema } from '../../lib/outpassSchemas';

export function OutpassDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState(
    location.state?.justSubmitted ? 'Outpass application submitted successfully.' : ''
  );
  const [warnings] = useState(location.state?.warnings || []);
  const [showCancelDialog, setShowCancelDialog] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [extError, setExtError] = useState('');

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting: submittingExt },
  } = useForm({
    resolver: zodResolver(extensionSchema),
    defaultValues: { returnDate: '', returnTime: '', reason: '' },
  });

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/outpasses/${id}`);
      setData(res.data?.data || null);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load outpass details.'));
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function handleCancel(reason) {
    setCancelling(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.post(`/outpasses/${id}/cancel`, { reason });
      setData(res.data?.data || null);
      setShowCancelDialog(false);
      setFeedback('Outpass application has been cancelled.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to cancel outpass.'));
    } finally {
      setCancelling(false);
    }
  }

  async function onSubmitExtension(values) {
    setExtError('');
    setFeedback('');
    const requestedReturnAt = combineLocalDateTimeToISO(values.returnDate, values.returnTime);
    if (!requestedReturnAt) {
      setExtError('Provide a valid date and time.');
      return;
    }
    try {
      await api.post(`/outpasses/${id}/extension`, {
        requestedReturnAt,
        reason: values.reason,
      });
      setFeedback('Extension request submitted for warden approval.');
      reset();
      loadDetail();
    } catch (err) {
      setExtError(extractApiError(err, 'Unable to submit extension request.'));
    }
  }

  const statusMeta = getStatusMeta(data?.status);
  const hasPendingExtension = Boolean(data?.extensions?.some((e) => e.status === 'PENDING'));

  return (
    <AppShell
      title={data ? `Outpass ${data.requestCode}` : 'Outpass Details'}
      subtitle="Application timeline, approvals, and movement status"
      actions={
        <Link to="/student/applications" className="btn-secondary py-1.5 px-3 text-xs sm:text-sm">
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back to list</span>
        </Link>
      }
    >
      {error && (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      )}
      {feedback && (
        <Alert tone="success" className="mb-5">
          {feedback}
        </Alert>
      )}
      {warnings.length > 0 && (
        <Alert tone="warning" title="Calendar notice" className="mb-5">
          {warnings.join(' · ')}
        </Alert>
      )}

      {loading ? (
        <div className="py-16 flex justify-center">
          <Spinner size="lg" />
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left: Details + Actions */}
          <div className="lg:col-span-2 space-y-6">
            <section className="card-panel p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-lg font-bold text-slate-900">{data.requestCode}</h2>
                    <Badge tone={statusMeta.tone}>{statusMeta.label}</Badge>
                    {data.isEmergency && <Badge tone="danger">Emergency</Badge>}
                  </div>
                  <p className="mt-1 text-xs text-surface-muted">
                    {formatCategoryLabel(data.category)} · Submitted {formatDateTimeIST(data.submittedAt || data.createdAt)}
                  </p>
                </div>

                {data.canCancel && (
                  <button
                    type="button"
                    onClick={() => setShowCancelDialog(true)}
                    className="btn-secondary py-1.5 px-3 text-xs text-red-700 hover:bg-red-50"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>Cancel request</span>
                  </button>
                )}
              </div>

              {data.isUnassigned && data.status === 'WARDEN_PENDING' && (
                <Alert tone="warning" className="mb-4">
                  No warden was on duty for your hostel when you submitted this request. It has been escalated to Administration and will notify the next on-duty warden.
                </Alert>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-surface-muted">Destination</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{data.destination}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Emergency Contact</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{data.emergencyContact}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Departure (IST)</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {formatDateTimeIST(data.departureAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Expected Return Date</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {formatDateIST(data.expectedReturnAt)}
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-surface-muted">Reason for Leaving</dt>
                  <dd className="text-slate-800 mt-0.5">{data.reason}</dd>
                </div>
                {data.remarks && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-surface-muted">Additional Remarks</dt>
                    <dd className="text-slate-800 mt-0.5">{data.remarks}</dd>
                  </div>
                )}
                {data.cancellationReason && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-surface-muted">Cancellation Reason</dt>
                    <dd className="text-red-800 mt-0.5">{data.cancellationReason}</dd>
                  </div>
                )}
              </dl>

              {(data.student?.idCardFrontUrl ||
                data.student?.idCardBackUrl ||
                data.student?.undertakingLetterUrl ||
                data.idCardFrontUrl ||
                data.idCardBackUrl) && (
                <div className="mt-5 pt-5 border-t border-surface-border">
                  <IdCardPreviewGrid
                    frontUrl={data.student?.idCardFrontUrl || data.idCardFrontUrl}
                    backUrl={data.student?.idCardBackUrl || data.idCardBackUrl}
                    undertakingUrl={data.student?.undertakingLetterUrl}
                    title="Verification Documents"
                    subtitle="Click any image to zoom in."
                  />
                </div>
              )}
            </section>

            {/* Digital Pass Summary */}
            {data.digitalPass && (
              <section className="card-panel p-6">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-brand-700" />
                    <h3 className="text-base font-semibold text-slate-900">Digital Gate Pass</h3>
                  </div>
                  <Badge tone={data.digitalPass.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {data.digitalPass.status}
                  </Badge>
                </div>
                {data.digitalPass.status === 'ACTIVE' ? (
                  <DigitalPassQrCard outpassId={data.id} />
                ) : (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
                    <div>
                      <dt className="text-xs text-surface-muted">Pass Code</dt>
                      <dd className="font-mono font-semibold text-slate-900">{data.digitalPass.passCode}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-surface-muted">Valid Until (IST)</dt>
                      <dd className="font-medium text-slate-900">{formatDateTimeIST(data.digitalPass.validUntil)}</dd>
                    </div>
                  </dl>
                )}
              </section>
            )}

            {/* Extension Request Form */}
            {data.canRequestExtension && (
              <section className="card-panel p-6">
                <div className="flex items-center gap-2 mb-2">
                  <CalendarPlus className="h-5 w-5 text-brand-700" />
                  <h3 className="text-base font-semibold text-slate-900">Request Extension</h3>
                </div>
                {hasPendingExtension ? (
                  <Alert tone="info">
                    You already have a pending extension request awaiting warden approval.
                  </Alert>
                ) : (
                  <>
                    <p className="text-xs text-surface-muted mb-4">
                      Submit a new expected return date and time. Institutional approval is required before your pass validity extends.
                    </p>
                    {extError && (
                      <Alert tone="error" className="mb-4">
                        {extError}
                      </Alert>
                    )}
                    <form onSubmit={handleSubmit(onSubmitExtension)} className="space-y-4" noValidate>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                          <label htmlFor="extDate" className="block text-xs font-medium text-slate-700 mb-1">
                            Requested return date
                          </label>
                          <input id="extDate" type="date" className="input-field" {...register('returnDate')} />
                          {errors.returnDate && (
                            <p className="mt-1 text-xs text-red-700">{errors.returnDate.message}</p>
                          )}
                        </div>
                        <div>
                          <label htmlFor="extTime" className="block text-xs font-medium text-slate-700 mb-1">
                            Requested return time
                          </label>
                          <input id="extTime" type="time" className="input-field" {...register('returnTime')} />
                          {errors.returnTime && (
                            <p className="mt-1 text-xs text-red-700">{errors.returnTime.message}</p>
                          )}
                        </div>
                      </div>
                      <div>
                        <label htmlFor="extReason" className="block text-xs font-medium text-slate-700 mb-1">
                          Reason for extension
                        </label>
                        <textarea id="extReason" rows={2} className="input-field resize-none" {...register('reason')} />
                        {errors.reason && (
                          <p className="mt-1 text-xs text-red-700">{errors.reason.message}</p>
                        )}
                      </div>
                      <button type="submit" disabled={submittingExt} className="btn-primary py-2">
                        {submittingExt ? 'Submitting...' : 'Submit extension request'}
                      </button>
                    </form>
                  </>
                )}
              </section>
            )}

            {/* Existing Extension Requests */}
            {data.extensions?.length > 0 && (
              <section className="card-panel p-6">
                <h3 className="text-base font-semibold text-slate-900 mb-3">Extension history</h3>
                <ul className="divide-y divide-surface-border text-sm">
                  {data.extensions.map((ext) => (
                    <li key={ext.id} className="py-3 flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-slate-900">
                          Requested: {formatDateTimeIST(ext.requestedReturnAt)}
                        </p>
                        <p className="text-xs text-surface-muted mt-0.5">{ext.reason}</p>
                      </div>
                      <Badge
                        tone={
                          ext.status === 'APPROVED'
                            ? 'success'
                            : ext.status === 'REJECTED'
                            ? 'danger'
                            : 'warning'
                        }
                      >
                        {ext.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          {/* Right: Timeline */}
          <aside className="card-panel p-6 h-fit">
            <h3 className="text-base font-semibold text-slate-900 mb-5">Application timeline</h3>
            <OutpassTimeline steps={data.timeline || []} />
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={showCancelDialog}
        title={`Cancel ${data?.requestCode || 'outpass'}?`}
        description="Once cancelled, this outpass cannot be reopened. Any issued digital pass will be revoked immediately."
        confirmLabel="Yes, cancel outpass"
        cancelLabel="Keep application"
        showReasonInput
        loading={cancelling}
        onConfirm={handleCancel}
        onClose={() => setShowCancelDialog(false)}
      />
    </AppShell>
  );
}

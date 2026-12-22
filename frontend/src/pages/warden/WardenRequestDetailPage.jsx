import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, PhoneCall, QrCode, ShieldAlert, XCircle } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { OutpassTimeline } from '../../components/outpass/OutpassTimeline';
import { IdCardPreviewGrid } from '../../components/outpass/IdCardPreviewGrid';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatCategoryLabel, formatDateIST, formatDateTimeIST, getStatusMeta } from '../../lib/format';

export function WardenRequestDetailPage() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [remarks, setRemarks] = useState('');
  const [parentCallConfirmed, setParentCallConfirmed] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [submitting, setSubmitting] = useState(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/warden/requests/${id}`);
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

  async function submitDecision(decision, isEmergencyOverride = false) {
    setDecisionError('');
    setFeedback('');
    const trimmed = remarks.trim();

    if (decision === 'APPROVED' && !isEmergencyOverride && !parentCallConfirmed) {
      setDecisionError('Please call the parent and tick the confirmation box before approving.');
      return;
    }
    if (isEmergencyOverride && trimmed.length < 10) {
      setDecisionError('Emergency override requires written justification (minimum 10 characters).');
      return;
    }
    if (decision === 'REJECTED' && trimmed.length < 5) {
      setDecisionError('Please enter rejection remarks (minimum 5 characters).');
      return;
    }

    const finalRemarks =
      decision === 'APPROVED' && parentCallConfirmed && !trimmed
        ? 'Parent contacted by phone and confirmed outpass permission'
        : decision === 'APPROVED' && parentCallConfirmed
        ? `Parent confirmed by phone — ${trimmed}`
        : trimmed;

    setSubmitting(`${decision}-${isEmergencyOverride ? 'ov' : 'norm'}`);
    try {
      const res = await api.post(`/warden/requests/${id}/decision`, {
        decision,
        remarks: finalRemarks || undefined,
        isEmergencyOverride,
      });
      setData((prev) => ({ ...(prev || {}), ...(res.data?.data || {}) }));
      setRemarks('');
      setParentCallConfirmed(false);
      setFeedback(
        decision === 'APPROVED'
          ? 'Outpass approved. Separate OUT QR and IN QR codes have been generated for the student.'
          : 'Outpass request rejected. Student has been notified.'
      );
      loadDetail();
    } catch (err) {
      setDecisionError(extractApiError(err, 'Unable to record warden decision.'));
    } finally {
      setSubmitting(null);
    }
  }

  async function decideExtension(extId, decision) {
    setDecisionError('');
    setFeedback('');
    const extRemarks =
      decision === 'REJECTED' ? window.prompt('Enter rejection remarks (min 5 characters):', '') || '' : 'Approved by warden';
    if (decision === 'REJECTED' && extRemarks.trim().length < 5) return;

    try {
      await api.post(`/warden/extensions/${extId}/decision`, {
        decision,
        remarks: extRemarks.trim(),
      });
      setFeedback(`Extension request ${decision.toLowerCase()}.`);
      loadDetail();
    } catch (err) {
      setDecisionError(extractApiError(err, 'Unable to update extension request.'));
    }
  }

  const meta = getStatusMeta(data?.status);

  return (
    <AppShell
      title={data ? `Review ${data.requestCode}` : 'Outpass Review'}
      subtitle="Final institutional approval, history verification, and emergency override"
      actions={
        <Link to="/warden/pending" className="btn-secondary py-1.5 px-3 text-xs sm:text-sm">
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back to queue</span>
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

      {loading ? (
        <div className="py-16 flex justify-center">
          <Spinner size="lg" />
        </div>
      ) : data ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-6">
            {/* Student & Outpass Details */}
            <section className="card-panel p-6">
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <h2 className="text-lg font-bold text-slate-900">{data.requestCode}</h2>
                <Badge tone={meta.tone}>{meta.label}</Badge>
                {data.isEmergency && <Badge tone="danger">Emergency</Badge>}
                {data.isUnassigned && <Badge tone="warning">Unassigned Escalation</Badge>}
                {data.emergencyOverride && <Badge tone="warning">Emergency Override</Badge>}
              </div>
              {data.assignedWardenNote && (
                <p className="text-xs text-surface-muted mb-3">{data.assignedWardenNote}</p>
              )}

              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <dt className="text-xs text-surface-muted">Student</dt>
                  <dd className="font-semibold text-slate-900 mt-0.5">
                    {data.student?.user?.fullName} ({data.student?.rollNumber})
                  </dd>
                  <dd className="text-xs text-surface-muted">
                    {data.student?.departmentName} · {data.student?.academicYear}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Hostel & Room</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {data.student?.hostelBlock?.code || '—'} · Room {data.student?.hostelRoom?.roomNumber || '—'}
                  </dd>
                  <dd className="text-xs text-surface-muted">
                    Curfew: {data.student?.hostelBlock?.curfewTime || '—'} IST
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Category</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{formatCategoryLabel(data.category)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Destination</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{data.destination}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Departure (IST)</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{formatDateTimeIST(data.departureAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Expected Return Date</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{formatDateIST(data.expectedReturnAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Emergency Contact</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{data.emergencyContact}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-surface-muted">Reason for Leaving</dt>
                  <dd className="text-slate-800 mt-0.5">{data.reason}</dd>
                </div>
                {data.remarks && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-surface-muted">Student Remarks</dt>
                    <dd className="text-slate-800 mt-0.5">{data.remarks}</dd>
                  </div>
                )}
              </dl>
            </section>

            {/* Approval / Emergency Override Controls */}
            {(data.canDecide || data.canEmergencyOverride) && (
              <section className="card-panel p-6 space-y-4">
                <div className="flex items-center gap-2">
                  {data.canEmergencyOverride && !data.canDecide && (
                    <ShieldAlert className="h-5 w-5 text-amber-700" />
                  )}
                  <h3 className="text-base font-semibold text-slate-900">
                    {data.canDecide ? 'Final Warden Decision' : 'Emergency Override Workflow'}
                  </h3>
                </div>

                {data.canEmergencyOverride && !data.canDecide && (
                  <Alert tone="warning" title="Emergency override">
                    Override actions require a written audit justification (minimum 10 characters) and are permanently audited.
                  </Alert>
                )}

                {/* Step 1: Call Parent & Confirm */}
                <div className="rounded-xl border border-brand-200 bg-brand-50/60 p-4 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wide text-brand-800">
                        Step 1: Verify ID Card &amp; Call Parent
                      </p>
                      <p className="text-base font-bold text-slate-900 mt-0.5 tabular-nums">
                        {data.emergencyContact || 'Not provided'}
                      </p>
                      <p className="text-[11px] text-surface-muted mt-0.5">
                        Cross-check the parent phone number printed on the ID card back before calling.
                      </p>
                    </div>
                    {data.emergencyContact && (
                      <a
                        href={`tel:${data.emergencyContact}`}
                        className="btn-primary py-2 px-4 text-xs shrink-0"
                      >
                        <PhoneCall className="h-4 w-4" />
                        <span>Call Parent</span>
                      </a>
                    )}
                  </div>

                  {data.student?.idCardFrontUrl ||
                  data.student?.idCardBackUrl ||
                  data.student?.undertakingLetterUrl ||
                  data.idCardFrontUrl ||
                  data.idCardBackUrl ? (
                    <IdCardPreviewGrid
                      frontUrl={data.student?.idCardFrontUrl || data.idCardFrontUrl}
                      backUrl={data.student?.idCardBackUrl || data.idCardBackUrl}
                      undertakingUrl={data.student?.undertakingLetterUrl}
                      title={
                        data.student?.gender === 'FEMALE' || data.student?.undertakingLetterUrl
                          ? 'Student ID Card & Undertaking Letter'
                          : 'Student College ID Card'
                      }
                      subtitle="Tap any document to zoom in and verify the student & parent phone number."
                    />
                  ) : (
                    <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                      No College ID card photos found on this student&apos;s profile.
                    </p>
                  )}
                </div>

                {data.canDecide && (
                  <label className="flex items-start gap-2.5 text-sm text-slate-800 cursor-pointer select-none rounded-lg border border-surface-border p-3 bg-white">
                    <input
                      type="checkbox"
                      checked={parentCallConfirmed}
                      onChange={(e) => setParentCallConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-brand-700"
                    />
                    <span>
                      <strong>I called the parent/guardian</strong> at the number above and confirmed permission for this outpass.
                    </span>
                  </label>
                )}

                {decisionError && <Alert tone="error">{decisionError}</Alert>}

                <div>
                  <label htmlFor="wardenRemarks" className="block text-sm font-medium text-slate-700 mb-1.5">
                    {data.canEmergencyOverride && !data.canDecide
                      ? 'Mandatory override justification'
                      : 'Decision remarks (optional for approval, required for rejection)'}
                  </label>
                  <textarea
                    id="wardenRemarks"
                    rows={3}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Add call confirmation notes, remarks, or rejection reason..."
                    className="input-field resize-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => submitDecision('APPROVED', !data.canDecide)}
                    className="btn-primary"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>{data.canDecide ? 'Approve & generate OUT / IN QR' : 'Override & approve'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(submitting)}
                    onClick={() => submitDecision('REJECTED', !data.canDecide)}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                  >
                    <XCircle className="h-4 w-4" />
                    <span>Reject request</span>
                  </button>
                </div>
              </section>
            )}

            {/* Digital Pass Info */}
            {data.digitalPass && (
              <section className="card-panel p-6">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-brand-700" />
                    <h3 className="text-base font-semibold text-slate-900">Issued Digital Pass</h3>
                  </div>
                  <Badge tone={data.digitalPass.status === 'ACTIVE' ? 'success' : 'neutral'}>
                    {data.digitalPass.status}
                  </Badge>
                </div>
                <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-sm">
                  <div>
                    <dt className="text-xs text-surface-muted">Pass Code</dt>
                    <dd className="font-mono font-semibold text-slate-900">{data.digitalPass.passCode}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-surface-muted">Actual Exit (IST)</dt>
                    <dd className="font-medium text-slate-900">{formatDateTimeIST(data.digitalPass.exitedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-surface-muted">Actual Return (IST)</dt>
                    <dd className="font-medium text-slate-900">{formatDateTimeIST(data.digitalPass.enteredAt)}</dd>
                  </div>
                </dl>
              </section>
            )}

            {/* Extension Requests */}
            {data.extensions?.length > 0 && (
              <section className="card-panel p-6">
                <h3 className="text-base font-semibold text-slate-900 mb-3">Extension requests</h3>
                <ul className="divide-y divide-surface-border text-sm">
                  {data.extensions.map((ext) => (
                    <li key={ext.id} className="py-3 flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-medium text-slate-900">
                          Requested: {formatDateTimeIST(ext.requestedReturnAt)}
                        </p>
                        <p className="text-xs text-surface-muted mt-0.5">{ext.reason}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={ext.status === 'APPROVED' ? 'success' : ext.status === 'REJECTED' ? 'danger' : 'warning'}>
                          {ext.status}
                        </Badge>
                        {ext.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => decideExtension(ext.id, 'APPROVED')}
                              className="btn-primary py-1 px-2.5 text-xs"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => decideExtension(ext.id, 'REJECTED')}
                              className="btn-secondary py-1 px-2.5 text-xs text-red-700"
                            >
                              Reject
                            </button>
                          </>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* Previous Student Outpasses */}
            {data.studentHistory?.length > 0 && (
              <section className="card-panel p-6">
                <h3 className="text-base font-semibold text-slate-900 mb-3">Previous student outpasses</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Reference</th>
                        <th className="py-2 pr-3 font-medium">Category</th>
                        <th className="py-2 pr-3 font-medium">Destination</th>
                        <th className="py-2 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-surface-border">
                      {data.studentHistory.map((h) => {
                        const hm = getStatusMeta(h.status);
                        return (
                          <tr key={h.id}>
                            <td className="py-2.5 pr-3">
                              <Link to={`/warden/requests/${h.id}`} className="text-brand-700 hover:underline">
                                {h.requestCode}
                              </Link>
                            </td>
                            <td className="py-2.5 pr-3 text-slate-700">{formatCategoryLabel(h.category)}</td>
                            <td className="py-2.5 pr-3 text-slate-700">{h.destination}</td>
                            <td className="py-2.5"><Badge tone={hm.tone}>{hm.label}</Badge></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            )}
          </div>

          <aside className="card-panel p-6 h-fit">
            <h3 className="text-base font-semibold text-slate-900 mb-5">Application timeline</h3>
            <OutpassTimeline steps={data.timeline || []} />
          </aside>
        </div>
      ) : null}
    </AppShell>
  );
}

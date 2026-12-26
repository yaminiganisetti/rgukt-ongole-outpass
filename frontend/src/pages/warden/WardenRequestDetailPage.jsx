import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, PhoneCall, QrCode, ScanSearch, Send, ShieldAlert, XCircle } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { OutpassTimeline } from '../../components/outpass/OutpassTimeline';
import { IdCardPreviewGrid } from '../../components/outpass/IdCardPreviewGrid';
import { ApprovalHistoryTable } from '../../components/outpass/ApprovalHistoryTable';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { api, extractApiError } from '../../lib/api';
import {
  extractParentPhoneFromIdBack,
  extractUndertakingPhones,
  formatPhoneDisplay,
  normalizePhoneList,
} from '../../lib/phoneOcr';
import { formatCategoryLabel, formatDateTimeIST, getStatusMeta } from '../../lib/format';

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
  const [extractingPhones, setExtractingPhones] = useState(false);
  const [extractMsg, setExtractMsg] = useState('');
  const [escalateTarget, setEscalateTarget] = useState('');
  const [pendingAction, setPendingAction] = useState(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get(`/warden/requests/${id}`);
      const next = res.data?.data || null;
      setData(next);
      if (next?.escalationTargets?.length) {
        setEscalateTarget((prev) =>
          next.escalationTargets.includes(prev) ? prev : next.escalationTargets[0]
        );
      }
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
      setDecisionError('Call parent and confirm before approving.');
      return;
    }
    if (isEmergencyOverride && trimmed.length < 10) {
      setDecisionError('Enter at least 10 characters.');
      return;
    }
    if (decision === 'REJECTED' && trimmed.length < 5) {
      setDecisionError('Enter at least 5 characters.');
      return;
    }

    const finalRemarks =
      decision === 'APPROVED' && parentCallConfirmed && !trimmed
        ? 'Parent contacted by phone and confirmed outpass permission'
        : decision === 'APPROVED' && parentCallConfirmed
        ? `Parent confirmed by phone - ${trimmed}`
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
      const escalated = Boolean(res.data?.data?.escalatedToWarden);
      setFeedback(
        escalated
          ? 'Forwarded to next authority.'
          : decision === 'APPROVED'
          ? 'Approved. OUT & IN QR codes generated.'
          : 'Request rejected.'
      );
      loadDetail();
    } catch (err) {
      setDecisionError(extractApiError(err, 'Unable to record warden decision.'));
    } finally {
      setSubmitting(null);
    }
  }

  async function escalateToWarden() {
    setDecisionError('');
    setFeedback('');
    const cleanReason = remarks.trim();
    if (cleanReason.length < 5) {
      setDecisionError('Enter a reason (at least 5 characters) to escalate.');
      return;
    }
    setSubmitting('escalate');
    try {
      const target = escalateTarget || data?.escalationTargets?.[0] || 'WARDEN';
      const res = await api.post(`/warden/requests/${id}/escalate`, {
        targetAuthority: target,
        remarks: cleanReason,
      });
      setData((prev) => ({ ...(prev || {}), ...(res.data?.data || {}) }));
      setRemarks('');
      setParentCallConfirmed(false);
      setFeedback(res.data?.message || 'Forwarded to next authority for review.');
      loadDetail();
    } catch (err) {
      setDecisionError(extractApiError(err, 'Unable to escalate request.'));
    } finally {
      setSubmitting(null);
    }
  }

  function requestConfirmation(type) {
    setDecisionError('');
    if (type === 'APPROVE') {
      if (data?.canDecide && !parentCallConfirmed) {
        setDecisionError('Call parent and confirm before approving.');
        return;
      }
      setPendingAction({
        type: 'APPROVE',
        title: data?.canDecide ? 'Confirm Approval' : 'Confirm Emergency Override',
        description: 'Final approval will generate single-use OUT and IN QR codes for this student.',
        confirmLabel: data?.canDecide ? 'Approve' : 'Override & Approve',
        tone: 'primary',
      });
      return;
    }
    if (type === 'REJECT') {
      if (remarks.trim().length < 5) {
        setDecisionError('Enter a rejection reason (at least 5 characters).');
        return;
      }
      setPendingAction({
        type: 'REJECT',
        title: 'Confirm Rejection',
        description: 'This will permanently reject the request. No QR code will be generated.',
        confirmLabel: 'Reject Request',
        tone: 'danger',
      });
      return;
    }
    if (type === 'ESCALATE') {
      if (remarks.trim().length < 5) {
        setDecisionError('Enter a reason (at least 5 characters) to escalate.');
        return;
      }
      const target = escalateTarget || data?.escalationTargets?.[0] || 'WARDEN';
      const label = target.replace(/_/g, ' ');
      setPendingAction({
        type: 'ESCALATE',
        title:
          data?.authorityRole === 'CARETAKER' && target === 'WARDEN'
            ? 'Request Warden Approval?'
            : `Escalate to ${label}?`,
        description: `The request and your reason will be routed to the assigned ${label}.`,
        confirmLabel:
          data?.authorityRole === 'CARETAKER' && target === 'WARDEN'
            ? 'Request Warden Approval'
            : `Escalate to ${label}`,
        tone: 'primary',
      });
    }
  }

  async function executeConfirmedAction() {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (action.type === 'APPROVE') await submitDecision('APPROVED', !data?.canDecide);
    else if (action.type === 'REJECT') await submitDecision('REJECTED', !data?.canDecide);
    else if (action.type === 'ESCALATE') await escalateToWarden();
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

  async function handleExtractPhonesFromDocs() {
    if (!data) return;
    const backUrl = data.student?.idCardBackUrl || data.idCardBackUrl;
    const undertakingUrl = data.student?.undertakingLetterUrl;
    if (!backUrl && !undertakingUrl) return;

    setExtractingPhones(true);
    setExtractMsg('');
    setDecisionError('');
    try {
      const idNums = backUrl ? await extractParentPhoneFromIdBack(backUrl) : [];
      const undNums = undertakingUrl ? await extractUndertakingPhones(undertakingUrl) : [];

      const extractedIdPhones = normalizePhoneList(idNums);
      const extractedUndertakingPhones = normalizePhoneList(undNums);

      if (extractedIdPhones.length === 0 && extractedUndertakingPhones.length === 0) {
        setExtractMsg('No clear phone numbers detected.');
        return;
      }

      await api.post(`/warden/requests/${id}/extracted-phones`, {
        extractedIdPhones,
        extractedUndertakingPhones,
      });

      setData((prev) =>
        prev
          ? {
              ...prev,
              student: {
                ...(prev.student || {}),
                extractedIdPhones,
                extractedUndertakingPhones,
              },
            }
          : prev
      );
      setExtractMsg(`Found ${extractedIdPhones.length + extractedUndertakingPhones.length} number(s).`);
    } catch (err) {
      setDecisionError(extractApiError(err, 'Unable to scan documents.'));
    } finally {
      setExtractingPhones(false);
    }
  }

  const contactEntries = (() => {
    if (!data) return [];
    const byNum = new Map();
    const add = (raw, source) => {
      const clean = normalizePhoneList([raw])[0] || String(raw || '').replace(/\D/g, '');
      if (!clean || clean.length < 10) return;
      const existing = byNum.get(clean);
      if (existing) {
        if (!existing.sources.includes(source)) existing.sources.push(source);
      } else {
        byNum.set(clean, { phone: clean, sources: [source] });
      }
    };
    if (data.emergencyContact) add(data.emergencyContact, 'Parent');
    for (const n of data.student?.extractedIdPhones || []) add(n, 'ID Card');
    for (const n of data.student?.extractedUndertakingPhones || []) add(n, 'Undertaking');
    return [...byNum.values()];
  })();

  const hasDocImages = Boolean(
    data?.student?.idCardFrontUrl ||
      data?.student?.idCardBackUrl ||
      data?.student?.undertakingLetterUrl ||
      data?.idCardFrontUrl ||
      data?.idCardBackUrl
  );

  const meta = getStatusMeta(data?.status);

  return (
    <AppShell
      title={data ? data.requestCode : 'Outpass'}
      actions={
        <Link to="/warden/pending" className="btn-secondary py-1.5 px-3 text-xs sm:text-sm">
          <ArrowLeft className="h-4 w-4" />
          <span className="hidden sm:inline">Back</span>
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
              {data.isEscalatedToWarden && !data.isDswViewer && (
                <Alert tone="warning" className="mb-4">
                  Forwarded to Warden / DSW for final decision.
                </Alert>
              )}
              {data.isEscalatedToWarden && data.isDswViewer && (
                <Alert tone="warning" className="mb-4">
                  {data.assignedWardenNote || 'Escalated by caretaker for final decision.'}
                </Alert>
              )}
              {!data.isEscalatedToWarden && data.assignedWardenNote && (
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
                  <dt className="text-xs text-surface-muted">Hostel</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">
                    {data.student?.hostelBlock?.code || '-'} · Room {data.student?.hostelRoom?.roomNumber || '-'}
                  </dd>
                  <dd className="text-xs text-surface-muted">
                    Curfew {data.student?.hostelBlock?.curfewTime || '-'}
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
                  <dt className="text-xs text-surface-muted">Departure</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{formatDateTimeIST(data.departureAt)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-surface-muted">Parent Phone</dt>
                  <dd className="font-medium text-slate-900 mt-0.5">{data.emergencyContact}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-xs text-surface-muted">Reason</dt>
                  <dd className="text-slate-800 mt-0.5">{data.reason}</dd>
                </div>
                {data.remarks && (
                  <div className="sm:col-span-2">
                    <dt className="text-xs text-surface-muted">Remarks</dt>
                    <dd className="text-slate-800 mt-0.5">{data.remarks}</dd>
                  </div>
                )}
              </dl>
            </section>

            {/* Standalone Call Contacts card for already-decided requests */}
            {!(data.canDecide || data.canEmergencyOverride) && (contactEntries.length > 0 || hasDocImages) && (
              <section className="card-panel p-6 space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-slate-900">Call Contacts</h3>
                  {hasDocImages && (
                    <button
                      type="button"
                      disabled={extractingPhones}
                      onClick={handleExtractPhonesFromDocs}
                      className="btn-secondary py-1 px-2.5 text-xs"
                    >
                      {extractingPhones ? <Spinner size="sm" /> : <ScanSearch className="h-3.5 w-3.5" />}
                      <span>{extractingPhones ? 'Scanning...' : 'Scan Docs'}</span>
                    </button>
                  )}
                </div>
                {extractMsg && <p className="text-xs font-medium text-brand-800">{extractMsg}</p>}
                {contactEntries.length > 0 && (
                  <ul className="space-y-2">
                    {contactEntries.map((entry) => (
                      <li
                        key={entry.phone}
                        className="flex items-center justify-between gap-3 rounded-lg border border-surface-border bg-surface-bg/60 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-bold text-slate-900 tabular-nums">
                            {formatPhoneDisplay(entry.phone)}
                          </p>
                          <div className="flex flex-wrap gap-1 mt-0.5">
                            {entry.sources.map((src) => (
                              <Badge
                                key={src}
                                tone={src === 'Undertaking' ? 'warning' : src === 'ID Card' ? 'success' : 'info'}
                              >
                                {src}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        <a
                          href={`tel:+91${entry.phone.slice(-10)}`}
                          className="btn-primary py-1.5 px-3.5 text-xs shrink-0"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          <span>Call</span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {/* Approval / Emergency Override Controls */}
            {(data.canDecide || data.canEmergencyOverride) && (
              <section className="card-panel p-6 space-y-4">
                <div className="flex items-center gap-2">
                  {data.canEmergencyOverride && !data.canDecide && (
                    <ShieldAlert className="h-5 w-5 text-amber-700" />
                  )}
                  <h3 className="text-base font-semibold text-slate-900">
                    {data.canDecide ? 'Decision' : 'Emergency Override'}
                  </h3>
                </div>

                {data.canEmergencyOverride && !data.canDecide && (
                  <Alert tone="warning">
                    Minimum 10-character reason required.
                  </Alert>
                )}

                {/* Parent Verification & Extracted Call List */}
                <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-4 space-y-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-bold uppercase tracking-wide text-brand-800">
                      Call Contacts
                    </p>
                    {hasDocImages && (
                      <button
                        type="button"
                        disabled={extractingPhones}
                        onClick={handleExtractPhonesFromDocs}
                        className="btn-secondary py-1 px-2.5 text-xs"
                      >
                        {extractingPhones ? (
                          <Spinner size="sm" />
                        ) : (
                          <ScanSearch className="h-3.5 w-3.5" />
                        )}
                        <span>{extractingPhones ? 'Scanning...' : 'Scan Docs'}</span>
                      </button>
                    )}
                  </div>

                  {extractMsg && (
                    <p className="text-xs font-medium text-brand-800">{extractMsg}</p>
                  )}

                  {contactEntries.length > 0 ? (
                    <ul className="space-y-2">
                      {contactEntries.map((entry) => (
                        <li
                          key={entry.phone}
                          className="flex items-center justify-between gap-3 rounded-lg border border-surface-border bg-white px-3.5 py-2.5"
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-slate-900 tabular-nums">
                              {formatPhoneDisplay(entry.phone)}
                            </p>
                            <div className="flex flex-wrap gap-1 mt-0.5">
                              {entry.sources.map((src) => (
                                <Badge
                                  key={src}
                                  tone={src === 'Undertaking' ? 'warning' : src === 'ID Card' ? 'success' : 'info'}
                                >
                                  {src}
                                </Badge>
                              ))}
                            </div>
                          </div>
                          <a
                            href={`tel:+91${entry.phone.slice(-10)}`}
                            className="btn-primary py-1.5 px-3.5 text-xs shrink-0"
                          >
                            <PhoneCall className="h-3.5 w-3.5" />
                            <span>Call</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-surface-muted">No phone numbers found.</p>
                  )}

                  {hasDocImages ? (
                    <IdCardPreviewGrid
                      frontUrl={data.student?.idCardFrontUrl || data.idCardFrontUrl}
                      backUrl={data.student?.idCardBackUrl || data.idCardBackUrl}
                      undertakingUrl={data.student?.undertakingLetterUrl}
                      title={
                        data.student?.gender === 'FEMALE' || data.student?.undertakingLetterUrl
                          ? 'ID Card & Undertaking'
                          : 'ID Card'
                      }
                    />
                  ) : null}
                </div>

                {data.canDecide && (
                  <label className="flex items-center gap-2.5 text-sm text-slate-800 cursor-pointer select-none rounded-lg border border-surface-border p-3 bg-white">
                    <input
                      type="checkbox"
                      checked={parentCallConfirmed}
                      onChange={(e) => setParentCallConfirmed(e.target.checked)}
                      className="h-4 w-4 accent-brand-700"
                    />
                    <span className="font-medium">Parent call confirmed</span>
                  </label>
                )}

                {decisionError && <Alert tone="error">{decisionError}</Alert>}

                <div>
                  <label htmlFor="wardenRemarks" className="block text-sm font-medium text-slate-700 mb-1.5">
                    Remarks
                  </label>
                  <textarea
                    id="wardenRemarks"
                    rows={2}
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder={
                      data.canDecide && !data.isDswViewer && data.canEscalateToWarden
                        ? 'Required for rejection (min 5 characters)'
                        : 'Optional'
                    }
                    className="input-field resize-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  {(data.canApprove !== false) && (
                    <button
                      type="button"
                      disabled={Boolean(submitting)}
                      onClick={() => requestConfirmation('APPROVE')}
                      className="btn-primary"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      <span>{data.canDecide ? 'Approve' : 'Override & Approve'}</span>
                    </button>
                  )}

                  {data.canDecide && data.canEscalate && data.escalationTargets?.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      {data.escalationTargets.length > 1 && (
                        <select
                          aria-label="Escalation authority"
                          value={escalateTarget}
                          onChange={(e) => setEscalateTarget(e.target.value)}
                          className="input-field py-2 text-xs w-40"
                        >
                          {data.escalationTargets.map((t) => (
                            <option key={t} value={t}>
                              {t.replace(/_/g, ' ')}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(submitting)}
                        onClick={() => requestConfirmation('ESCALATE')}
                        className="btn-secondary"
                      >
                        <Send className="h-4 w-4" />
                        <span>
                          {submitting === 'escalate'
                            ? 'Sending...'
                            : data.authorityRole === 'CARETAKER' &&
                                (escalateTarget || data.escalationTargets[0]) === 'WARDEN'
                              ? 'Request Warden Approval'
                              : 'Escalate'}
                        </span>
                      </button>
                    </div>
                  )}

                  {(data.canReject !== false) && (
                    <button
                      type="button"
                      disabled={Boolean(submitting)}
                      onClick={() => requestConfirmation('REJECT')}
                      className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                    >
                      <XCircle className="h-4 w-4" />
                      <span>Reject</span>
                    </button>
                  )}
                </div>
              </section>
            )}

            {/* Digital Pass Info */}
            {data.digitalPass && (
              <section className="card-panel p-6">
                <div className="flex items-center justify-between mb-3">
                  <div className="flex items-center gap-2">
                    <QrCode className="h-5 w-5 text-brand-700" />
                    <h3 className="text-base font-semibold text-slate-900">Digital Pass</h3>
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
                    <dt className="text-xs text-surface-muted">Exit Time</dt>
                    <dd className="font-medium text-slate-900">{formatDateTimeIST(data.digitalPass.exitedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-xs text-surface-muted">Return Time</dt>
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
                <h3 className="text-base font-semibold text-slate-900 mb-3">Past Outpasses</h3>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Ref</th>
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
            <ApprovalHistoryTable history={data.approvalHistory || []} />
          </div>

          <aside className="card-panel p-6 h-fit">
            <h3 className="text-base font-semibold text-slate-900 mb-5">Timeline</h3>
            <OutpassTimeline steps={data.timeline || []} />
          </aside>
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={pendingAction?.title || ''}
        description={pendingAction?.description || ''}
        confirmLabel={pendingAction?.confirmLabel || 'Confirm'}
        tone={pendingAction?.tone || 'primary'}
        loading={Boolean(submitting)}
        onConfirm={executeConfirmedAction}
        onClose={() => setPendingAction(null)}
      />
    </AppShell>
  );
}

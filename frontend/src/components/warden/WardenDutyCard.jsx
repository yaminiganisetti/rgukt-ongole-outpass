import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Clock, History, Power, Radio, X } from 'lucide-react';
import { Alert, Badge, Spinner } from '../ui/Primitives';
import { useAuth } from '../../context/AuthContext';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';

function getCurrentISTHHMM(offsetMinutes = 0) {
  const target = new Date(Date.now() + offsetMinutes * 60 * 1000);
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(target);
}

function getTodayISTDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDaysToYYYYMMDD(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function buildDutyWindowISO(startHHMM, endHHMM) {
  const today = getTodayISTDate();
  const startIso = new Date(`${today}T${startHHMM}:00+05:30`).toISOString();
  const crossesMidnight = endHHMM <= startHHMM;
  const endDateStr = crossesMidnight ? addDaysToYYYYMMDD(today, 1) : today;
  const endIso = new Date(`${endDateStr}T${endHHMM}:00+05:30`).toISOString();
  return { startIso, endIso, crossesMidnight };
}

function formatTimeOnlyIST(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

function formatRemaining(ms) {
  if (ms <= 0) return 'Ending...';
  const totalMins = Math.ceil(ms / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0) return `${hrs}h ${mins}m left`;
  return `${mins}m left`;
}

export function WardenDutyCard({ onStatusChange }) {
  const { user, sessionId } = useAuth();
  const [duty, setDuty] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [showDutyPrompt, setShowDutyPrompt] = useState(false);
  const [showStartModal, setShowStartModal] = useState(false);
  const [startTime, setStartTime] = useState(() => getCurrentISTHHMM(0));
  const [endTime, setEndTime] = useState(() => getCurrentISTHHMM(8 * 60));
  const [note, setNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const autoEndingRef = useRef(false);
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;
  const promptKey = `campuspass_duty_prompt_${user?.id || 'w'}_${sessionId || 's'}`;

  const loadDuty = useCallback(async () => {
    setError('');
    try {
      const res = await api.get('/warden/duty');
      const data = res.data?.data || null;
      setDuty(data);
      // Automatically ask On Duty or Off Duty once per login session when currently OFF DUTY
      if (data && !data.isOnDuty) {
        let alreadyAsked = false;
        try {
          alreadyAsked = sessionStorage.getItem(promptKey) === '1';
        } catch {
          alreadyAsked = false;
        }
        if (!alreadyAsked) {
          setShowDutyPrompt(true);
        }
      }
      if (typeof onStatusChangeRef.current === 'function') onStatusChangeRef.current(data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load duty status.'));
    } finally {
      setLoading(false);
    }
  }, [promptKey]);

  function dismissDutyPrompt() {
    try {
      sessionStorage.setItem(promptKey, '1');
    } catch {
      // ignore storage errors
    }
    setShowDutyPrompt(false);
  }

  useEffect(() => {
    loadDuty();
  }, [loadDuty]);

  const handleGoOffDuty = useCallback(
    async (autoNote = null) => {
      setToggling(true);
      setError('');
      setFeedback('');
      try {
        const res = await api.patch('/warden/duty', {
          isOnDuty: false,
          note: autoNote || note.trim() || undefined,
        });
        const updated = res.data?.data || null;
        setDuty(updated);
        setNote('');
        setFeedback(autoNote ? 'Shift ended - marked OFF DUTY automatically.' : 'Marked OFF DUTY');
        if (typeof onStatusChangeRef.current === 'function') onStatusChangeRef.current(updated);
      } catch (err) {
        setError(extractApiError(err, 'Unable to update duty status.'));
      } finally {
        setToggling(false);
        autoEndingRef.current = false;
      }
    },
    [note]
  );

  // Live countdown + automatic Off Duty trigger the moment dutyEndsAt is reached
  useEffect(() => {
    if (!duty?.isOnDuty || !duty?.dutyEndsAt) return undefined;
    const endMs = new Date(duty.dutyEndsAt).getTime();
    if (Number.isNaN(endMs)) return undefined;

    const checkExpiry = () => {
      const current = Date.now();
      setNowMs(current);
      if (current >= endMs && !autoEndingRef.current) {
        autoEndingRef.current = true;
        handleGoOffDuty('Auto-ended after shift end time');
      }
    };

    checkExpiry();
    const timer = setInterval(checkExpiry, 10000);
    return () => clearInterval(timer);
  }, [duty?.isOnDuty, duty?.dutyEndsAt, handleGoOffDuty]);

  function openStartModal() {
    setError('');
    setFeedback('');
    setShowDutyPrompt(false);
    try {
      sessionStorage.setItem(promptKey, '1');
    } catch {
      // ignore
    }
    setStartTime(getCurrentISTHHMM(0));
    setEndTime(getCurrentISTHHMM(8 * 60));
    setNote('');
    setShowStartModal(true);
  }

  async function handleConfirmStartDuty(e) {
    e.preventDefault();
    setError('');
    if (!startTime || !endTime) {
      setError('Enter both start time and end duty time.');
      return;
    }

    const { startIso, endIso } = buildDutyWindowISO(startTime, endTime);
    if (new Date(endIso).getTime() <= Date.now()) {
      setError('End duty time must be in the future.');
      return;
    }

    setToggling(true);
    try {
      const res = await api.patch('/warden/duty', {
        isOnDuty: true,
        dutyStartsAt: startIso,
        dutyEndsAt: endIso,
        note: note.trim() || undefined,
      });
      const updated = res.data?.data || null;
      setDuty(updated);
      setShowStartModal(false);
      setNote('');
      setNowMs(Date.now());
      setFeedback(
        updated?.unassignedWaitingCount > 0
          ? `On Duty · ${updated.unassignedWaitingCount} unassigned waiting`
          : 'Marked ON DUTY'
      );
      if (typeof onStatusChangeRef.current === 'function') onStatusChangeRef.current(updated);
    } catch (err) {
      setError(extractApiError(err, 'Unable to start duty shift.'));
    } finally {
      setToggling(false);
    }
  }

  if (loading) {
    return (
      <div className="card-panel p-5 flex items-center justify-center">
        <Spinner size="sm" />
      </div>
    );
  }

  if (!duty) return null;

  const isOn = Boolean(duty.isOnDuty);
  const endMs = duty.dutyEndsAt ? new Date(duty.dutyEndsAt).getTime() : null;
  const remainingMs = endMs && !Number.isNaN(endMs) ? endMs - nowMs : null;
  const crossesMidnight = Boolean(startTime && endTime && endTime <= startTime);

  return (
    <section
      className={`card-panel p-5 border-l-4 transition-colors ${
        isOn ? 'border-l-emerald-600' : 'border-l-slate-400'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold ring-1 ring-inset ${
                isOn
                  ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                  : 'bg-slate-100 text-slate-700 ring-slate-200'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  isOn ? 'bg-emerald-600 animate-pulse' : 'bg-slate-400'
                }`}
              />
              {isOn ? 'ON DUTY' : 'OFF DUTY'}
            </span>

            {isOn && duty.dutyStartsAt && duty.dutyEndsAt && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-brand-50 border border-brand-200 px-2.5 py-0.5 text-xs font-semibold text-brand-800 tabular-nums">
                <Clock className="h-3.5 w-3.5" />
                {formatTimeOnlyIST(duty.dutyStartsAt)} - {formatTimeOnlyIST(duty.dutyEndsAt)}
                {remainingMs !== null && (
                  <span className="text-emerald-700 ml-1">· {formatRemaining(remainingMs)}</span>
                )}
              </span>
            )}

            <span className="inline-flex items-center gap-1 text-xs text-surface-muted">
              <Radio className="h-3.5 w-3.5 text-brand-700" />
              {duty.onDutyWardensCount} on duty
            </span>

            {duty.unassignedWaitingCount > 0 && (
              <Link
                to="/warden/pending"
                className="inline-flex items-center gap-1 rounded-md bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {duty.unassignedWaitingCount} unassigned
              </Link>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {isOn ? (
            <button
              type="button"
              disabled={toggling}
              onClick={() => handleGoOffDuty(null)}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-white border border-red-300 px-4 py-2 text-xs sm:text-sm font-semibold text-red-700 hover:bg-red-50 transition-colors disabled:opacity-60"
            >
              <Power className="h-4 w-4" />
              <span>{toggling ? 'Updating...' : 'Off Duty'}</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={toggling}
              onClick={openStartModal}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-emerald-800 transition-colors disabled:opacity-60"
            >
              <Power className="h-4 w-4" />
              <span>On Duty</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="btn-secondary py-2 px-3 text-xs"
            aria-expanded={showHistory}
          >
            <History className="h-4 w-4" />
            <span className="hidden sm:inline">History</span>
          </button>
        </div>
      </div>

      {error && !showStartModal && (
        <Alert tone="error" className="mt-3">
          {error}
        </Alert>
      )}
      {feedback && (
        <Alert tone={isOn ? 'success' : 'info'} className="mt-3">
          {feedback}
        </Alert>
      )}

      {showHistory && (
        <div className="mt-4 pt-4 border-t border-surface-border">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">
            Duty History
          </h3>
          {duty.dutyLogs?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Note</th>
                    <th className="py-2 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {duty.dutyLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 pr-4 whitespace-nowrap">
                        <Badge tone={log.isOnDuty ? 'success' : 'neutral'}>
                          {log.isOnDuty ? 'ON DUTY' : 'OFF DUTY'}
                        </Badge>
                      </td>
                      <td className="py-2 pr-4 text-slate-700">{log.note || '-'}</td>
                      <td className="py-2 text-surface-muted whitespace-nowrap">
                        {formatDateTimeIST(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-surface-muted">No history yet.</p>
          )}
        </div>
      )}

      {/* Auto-prompt on login/open: On Duty or Off Duty */}
      {showDutyPrompt && !isOn && !showStartModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="duty-prompt-title"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white border border-surface-border shadow-elevated p-6 text-center space-y-5">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
              <Power className="h-6 w-6" />
            </div>
            <div>
              <h2 id="duty-prompt-title" className="text-lg font-bold text-slate-900">
                Duty Status
              </h2>
              <p className="mt-1 text-xs text-surface-muted">
                Choose your current duty status.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={dismissDutyPrompt}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <span>Off Duty</span>
              </button>
              <button
                type="button"
                onClick={openStartModal}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-800 transition-colors"
              >
                <Power className="h-4 w-4" />
                <span>On Duty</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Start Duty Shift Time Modal */}
      {showStartModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="start-duty-title"
          onClick={() => setShowStartModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-surface-border shadow-elevated p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h2 id="start-duty-title" className="text-base font-bold text-slate-900">
                Start Duty Shift
              </h2>
              <button
                type="button"
                onClick={() => setShowStartModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {error && (
              <Alert tone="error" className="mb-3 text-xs">
                {error}
              </Alert>
            )}

            <form onSubmit={handleConfirmStartDuty} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="dutyStart" className="block text-xs font-semibold text-slate-700 mb-1">
                    Start Time
                  </label>
                  <input
                    id="dutyStart"
                    type="time"
                    required
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    className="input-field py-2 text-sm"
                  />
                </div>
                <div>
                  <label htmlFor="dutyEnd" className="block text-xs font-semibold text-slate-700 mb-1">
                    End Duty Time
                  </label>
                  <input
                    id="dutyEnd"
                    type="time"
                    required
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="input-field py-2 text-sm"
                  />
                </div>
              </div>

              {crossesMidnight && (
                <p className="text-[11px] font-medium text-brand-700">
                  Ends tomorrow at {endTime}
                </p>
              )}

              <div>
                <label htmlFor="dutyShiftNote" className="block text-xs font-semibold text-slate-700 mb-1">
                  Note (optional)
                </label>
                <input
                  id="dutyShiftNote"
                  type="text"
                  maxLength={200}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Shift note"
                  className="input-field py-2 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowStartModal(false)}
                  className="btn-secondary py-2 px-4 text-xs"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={toggling}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {toggling ? <Spinner size="sm" className="border-white border-r-transparent" /> : <Power className="h-3.5 w-3.5" />}
                  <span>{toggling ? 'Starting...' : 'Go On Duty'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}

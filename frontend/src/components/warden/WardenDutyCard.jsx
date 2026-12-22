import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, History, Power, Radio } from 'lucide-react';
import { Alert, Badge, Spinner } from '../ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';

export function WardenDutyCard({ onStatusChange }) {
  const [duty, setDuty] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [note, setNote] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const loadDuty = useCallback(async () => {
    setError('');
    try {
      const res = await api.get('/warden/duty');
      const data = res.data?.data || null;
      setDuty(data);
      if (typeof onStatusChange === 'function') onStatusChange(data);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load duty status.'));
    } finally {
      setLoading(false);
    }
  }, [onStatusChange]);

  useEffect(() => {
    loadDuty();
  }, [loadDuty]);

  async function handleToggle() {
    if (!duty) return;
    setToggling(true);
    setError('');
    setFeedback('');
    try {
      const nextStatus = !duty.isOnDuty;
      const res = await api.patch('/warden/duty', {
        isOnDuty: nextStatus,
        note: note.trim() || undefined,
      });
      const updated = res.data?.data || null;
      setDuty(updated);
      setNote('');
      setFeedback(
        nextStatus
          ? updated?.unassignedWaitingCount > 0
            ? `You are now ON DUTY. ${updated.unassignedWaitingCount} unassigned request(s) are waiting in your queue.`
            : 'You are now ON DUTY. New student outpass requests for your hostels will notify you directly.'
          : 'You are now OFF DUTY. New requests will notify other on-duty wardens or escalate to Admin.'
      );
      if (typeof onStatusChange === 'function') onStatusChange(updated);
    } catch (err) {
      setError(extractApiError(err, 'Unable to update duty status.'));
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

  return (
    <section
      className={`card-panel p-5 sm:p-6 border-l-4 transition-colors ${
        isOn ? 'border-l-emerald-600' : 'border-l-slate-400'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset ${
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

            <span className="inline-flex items-center gap-1 text-xs text-surface-muted">
              <Radio className="h-3.5 w-3.5 text-brand-700" />
              {duty.onDutyWardensCount} warden{duty.onDutyWardensCount === 1 ? '' : 's'} active for your hostel(s)
            </span>

            {duty.unassignedWaitingCount > 0 && (
              <Link
                to="/warden/pending"
                className="inline-flex items-center gap-1 rounded-full bg-amber-50 border border-amber-200 px-2.5 py-0.5 text-xs font-semibold text-amber-800 hover:bg-amber-100"
              >
                <AlertTriangle className="h-3.5 w-3.5" />
                {duty.unassignedWaitingCount} unassigned waiting
              </Link>
            )}
          </div>

          <p className="text-xs text-surface-muted">
            {duty.dutyUpdatedAt
              ? `Last updated: ${formatDateTimeIST(duty.dutyUpdatedAt)}`
              : 'Status not updated yet'}
            {duty.dutyNote ? ` · "${duty.dutyNote}"` : ''}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 shrink-0">
          <input
            type="text"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional shift note..."
            className="input-field py-2 text-xs sm:w-48"
          />
          <button
            type="button"
            disabled={toggling}
            onClick={handleToggle}
            className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-semibold transition-colors disabled:opacity-60 ${
              isOn
                ? 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-50'
                : 'bg-emerald-700 text-white hover:bg-emerald-800'
            }`}
          >
            <Power className="h-4 w-4" />
            <span>
              {toggling ? 'Updating...' : isOn ? 'Go Off Duty' : 'Go On Duty'}
            </span>
          </button>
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

      {error && (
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
            Recent Duty History
          </h3>
          {duty.dutyLogs?.length ? (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Note</th>
                    <th className="py-2 font-medium">Timestamp (IST)</th>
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
                      <td className="py-2 pr-4 text-slate-700">{log.note || '—'}</td>
                      <td className="py-2 text-surface-muted whitespace-nowrap">
                        {formatDateTimeIST(log.createdAt)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-xs text-surface-muted">No duty changes logged yet.</p>
          )}
        </div>
      )}
    </section>
  );
}

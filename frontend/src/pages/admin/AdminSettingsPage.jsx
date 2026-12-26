import { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, Settings, ShieldCheck, Trash2 } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';

const WORKFLOW_ROLES = ['CARETAKER', 'WARDEN', 'ASSOCIATE_DSW', 'DSW'];
const WORKFLOW_ROLE_LABELS = {
  CARETAKER: 'Caretaker',
  WARDEN: 'Warden',
  ASSOCIATE_DSW: 'Associate DSW',
  DSW: 'DSW',
};

export function AdminSettingsPage() {
  const [settings, setSettings] = useState([]);
  const [holidays, setHolidays] = useState([]);
  const [workflowPolicy, setWorkflowPolicy] = useState(null);
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busy, setBusy] = useState(null);
  const [holidayForm, setHolidayForm] = useState({ name: '', startDate: '', endDate: '', description: '' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, h, wp] = await Promise.all([
        api.get('/admin/settings'),
        api.get('/admin/holidays'),
        api.get('/admin/workflow-policy'),
      ]);
      setSettings(s.data?.data || []);
      setHolidays(h.data?.data || []);
      setWorkflowPolicy(wp.data?.data || null);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load settings.'));
    } finally {
      setLoading(false);
    }
  }, []);

  async function saveWorkflowPolicy() {
    if (!workflowPolicy) return;
    setSavingPolicy(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.put('/admin/workflow-policy', workflowPolicy);
      setWorkflowPolicy(res.data?.data || workflowPolicy);
      setFeedback('Approval workflow policy saved.');
    } catch (err) {
      setError(extractApiError(err, 'Failed to save workflow policy.'));
    } finally {
      setSavingPolicy(false);
    }
  }

  function updateRoleFlag(role, field, value) {
    setWorkflowPolicy((prev) => ({
      ...prev,
      roles: {
        ...prev.roles,
        [role]: { ...prev.roles[role], [field]: value },
      },
    }));
  }

  function toggleEscalationTarget(role, target) {
    setWorkflowPolicy((prev) => {
      const current = prev.roles[role]?.escalationTargets || [];
      const next = current.includes(target)
        ? current.filter((t) => t !== target)
        : [...current, target];
      return {
        ...prev,
        roles: {
          ...prev.roles,
          [role]: { ...prev.roles[role], escalationTargets: next },
        },
      };
    });
  }

  useEffect(() => { loadAll(); }, [loadAll]);

  async function runJob(endpoint, label) {
    setBusy(endpoint);
    setError('');
    setFeedback('');
    try {
      const res = await api.post(endpoint);
      setFeedback(`${label}: ${res.data?.message || 'Completed'}`);
    } catch (err) {
      setError(extractApiError(err, `${label} failed.`));
    } finally {
      setBusy(null);
    }
  }

  async function saveSetting(item, rawJson) {
    setError('');
    setFeedback('');
    try {
      const parsed = JSON.parse(rawJson);
      await api.put(`/admin/settings/${item.key}`, { value: parsed, category: item.category, description: item.description });
      setFeedback(`Setting "${item.key}" saved.`);
      loadAll();
    } catch (err) {
      setError(err instanceof SyntaxError ? 'Invalid JSON value.' : extractApiError(err, 'Failed to save setting.'));
    }
  }

  async function addHoliday(e) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await api.post('/admin/holidays', holidayForm);
      setFeedback(`Holiday "${holidayForm.name}" added.`);
      setHolidayForm({ name: '', startDate: '', endDate: '', description: '' });
      loadAll();
    } catch (err) {
      setError(extractApiError(err, 'Failed to create holiday.'));
    }
  }

  async function removeHoliday(id) {
    setError('');
    setFeedback('');
    try {
      await api.delete(`/admin/holidays/${id}`);
      setFeedback('Holiday removed.');
      loadAll();
    } catch (err) {
      setError(extractApiError(err, 'Failed to remove holiday.'));
    }
  }

  return (
    <AppShell
      title="Policy & System Settings"
      subtitle="Configure institutional rules, holiday calendar, and automated sweep jobs"
      actions={
        <button type="button" disabled={Boolean(busy)} onClick={() => runJob('/admin/jobs/overdue-scan', 'Overdue scan')} className="btn-primary py-1.5 px-3 text-xs">
          <Clock className="h-3.5 w-3.5" />
          <span>Detect overdue</span>
        </button>
      }
    >
      {error && <Alert tone="error" className="mb-5">{error}</Alert>}
      {feedback && <Alert tone="success" className="mb-5">{feedback}</Alert>}

      {loading ? (
        <div className="py-16 flex justify-center"><Spinner size="lg" /></div>
      ) : (
        <div className="space-y-6">
          {/* Configurable Approval Workflow Policy */}
          {workflowPolicy && (
            <section className="card-panel p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-brand-700" />
                  <h2 className="text-base font-semibold text-slate-900">Approval Workflow Policy</h2>
                </div>
                <div className="flex items-center gap-3">
                  <label className="text-xs text-surface-muted flex items-center gap-2">
                    <span>Initial Stage</span>
                    <select
                      className="input-field py-1 px-2 text-xs w-40"
                      value={workflowPolicy.initialStage}
                      onChange={(e) => setWorkflowPolicy((p) => ({ ...p, initialStage: e.target.value }))}
                    >
                      {WORKFLOW_ROLES.map((r) => (
                        <option key={r} value={r}>{WORKFLOW_ROLE_LABELS[r]}</option>
                      ))}
                    </select>
                  </label>
                  <button type="button" disabled={savingPolicy} onClick={saveWorkflowPolicy} className="btn-primary py-1.5 px-3 text-xs">
                    {savingPolicy ? 'Saving...' : 'Save Policy'}
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Role</th>
                      <th className="py-2 pr-3 font-medium">Approve</th>
                      <th className="py-2 pr-3 font-medium">Final</th>
                      <th className="py-2 pr-3 font-medium">Reject</th>
                      <th className="py-2 pr-3 font-medium">Escalate</th>
                      <th className="py-2 font-medium">Escalation Targets</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {WORKFLOW_ROLES.map((role) => {
                      const cfg = workflowPolicy.roles?.[role] || {};
                      return (
                        <tr key={role}>
                          <td className="py-2.5 pr-3 font-semibold text-slate-900 whitespace-nowrap">
                            {WORKFLOW_ROLE_LABELS[role]}
                          </td>
                          <td className="py-2.5 pr-3">
                            <input type="checkbox" className="accent-brand-700" checked={Boolean(cfg.canApprove)} onChange={(e) => updateRoleFlag(role, 'canApprove', e.target.checked)} />
                          </td>
                          <td className="py-2.5 pr-3">
                            <input type="checkbox" className="accent-brand-700" checked={Boolean(cfg.isFinalApprover)} onChange={(e) => updateRoleFlag(role, 'isFinalApprover', e.target.checked)} />
                          </td>
                          <td className="py-2.5 pr-3">
                            <input type="checkbox" className="accent-brand-700" checked={Boolean(cfg.canReject)} onChange={(e) => updateRoleFlag(role, 'canReject', e.target.checked)} />
                          </td>
                          <td className="py-2.5 pr-3">
                            <input type="checkbox" className="accent-brand-700" checked={Boolean(cfg.canEscalate)} onChange={(e) => updateRoleFlag(role, 'canEscalate', e.target.checked)} />
                          </td>
                          <td className="py-2.5">
                            <div className="flex flex-wrap gap-2">
                              {WORKFLOW_ROLES.filter((t) => t !== role).map((target) => {
                                const active = (cfg.escalationTargets || []).includes(target);
                                return (
                                  <label key={target} className="inline-flex items-center gap-1 text-[11px] text-slate-700">
                                    <input
                                      type="checkbox"
                                      className="accent-brand-700"
                                      checked={active}
                                      onChange={() => toggleEscalationTarget(role, target)}
                                    />
                                    <span>{WORKFLOW_ROLE_LABELS[target]}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Institutional Policies */}
          <section className="card-panel p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Settings className="h-5 w-5 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">Institutional Rules</h2>
            </div>
            <div className="space-y-4">
              {settings.map((s) => (
                <SettingEditor key={s.key} item={s} onSave={saveSetting} />
              ))}
            </div>
          </section>

          {/* Holidays */}
          <section className="card-panel p-6 space-y-4 h-fit">
            <div className="flex items-center gap-2">
              <CalendarDays className="h-5 w-5 text-brand-700" />
              <h2 className="text-base font-semibold text-slate-900">Holiday Calendar</h2>
            </div>
            <form onSubmit={addHoliday} className="space-y-3">
              <input required className="input-field" placeholder="Holiday name" value={holidayForm.name} onChange={(e) => setHolidayForm({ ...holidayForm, name: e.target.value })} />
              <div className="grid grid-cols-2 gap-2">
                <input required type="date" className="input-field" value={holidayForm.startDate} onChange={(e) => setHolidayForm({ ...holidayForm, startDate: e.target.value })} />
                <input required type="date" className="input-field" value={holidayForm.endDate} onChange={(e) => setHolidayForm({ ...holidayForm, endDate: e.target.value })} />
              </div>
              <button type="submit" className="btn-primary py-2 text-sm">Add holiday</button>
            </form>

            <ul className="divide-y divide-surface-border text-sm pt-2">
              {holidays.map((h) => (
                <li key={h.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-slate-900">{h.name}</p>
                    <p className="text-xs text-surface-muted">
                      {String(h.startDate).slice(0, 10)} → {String(h.endDate).slice(0, 10)}
                    </p>
                  </div>
                  <button type="button" onClick={() => removeHoliday(h.id)} className="p-1.5 text-red-700 hover:bg-red-50 rounded-lg" aria-label="Delete holiday">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}

function SettingEditor({ item, onSave }) {
  const [text, setText] = useState(JSON.stringify(item.value, null, 2));
  return (
    <div className="rounded-lg border border-surface-border p-3.5 space-y-2">
      <div>
        <p className="font-mono text-xs font-semibold text-slate-900">{item.key}</p>
        {item.description && <p className="text-xs text-surface-muted">{item.description}</p>}
      </div>
      <textarea rows={3} className="input-field font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={() => onSave(item, text)} className="btn-secondary py-1.5 px-3 text-xs">
        Save policy
      </button>
    </div>
  );
}

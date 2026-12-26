import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Power, Radio, UserCog } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { formatDateTimeIST } from '../../lib/format';

export function AdminStaffPage() {
  const [staff, setStaff] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [gates, setGates] = useState([]);
  const [dutyRoster, setDutyRoster] = useState(null);
  const [authorities, setAuthorities] = useState({
    boysWardenStaffId: '',
    girlsWardenStaffId: '',
    associateDswStaffId: '',
    dswStaffId: '',
  });
  const [savingAuthorities, setSavingAuthorities] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyWardenId, setBusyWardenId] = useState(null);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [form, setForm] = useState({ staffId: '', targetType: 'hostel', targetId: '', roleLabel: 'PRIMARY' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, h, g, d, a] = await Promise.all([
        api.get('/admin/staff'),
        api.get('/admin/hostels'),
        api.get('/admin/gates'),
        api.get('/admin/wardens/duty'),
        api.get('/admin/responsible-authorities'),
      ]);
      setStaff(s.data?.data || []);
      setHostels(h.data?.data || []);
      setGates(g.data?.data || []);
      setDutyRoster(d.data?.data || null);
      const ra = a.data?.data || {};
      setAuthorities({
        boysWardenStaffId: ra.boysWardenStaffId || '',
        girlsWardenStaffId: ra.girlsWardenStaffId || '',
        associateDswStaffId: ra.associateDswStaffId || '',
        dswStaffId: ra.dswStaffId || '',
      });
    } catch (err) {
      setError(extractApiError(err, 'Unable to load staff assignments.'));
    } finally {
      setLoading(false);
    }
  }, []);

  async function saveAuthorities(e) {
    e.preventDefault();
    setSavingAuthorities(true);
    setError('');
    setFeedback('');
    try {
      await api.put('/admin/responsible-authorities', authorities);
      setFeedback('Responsible authority assignments saved.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to save responsible authorities.'));
    } finally {
      setSavingAuthorities(false);
    }
  }

  useEffect(() => { loadAll(); }, [loadAll]);

  async function assignStaff(e) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const payload = {
        staffId: form.staffId,
        hostelBlockId: form.targetType === 'hostel' ? form.targetId : null,
        gateId: form.targetType === 'gate' ? form.targetId : null,
        roleLabel: form.roleLabel || undefined,
      };
      await api.post('/admin/staff-assignments', payload);
      setFeedback('Staff assignment saved.');
      setForm({ ...form, targetId: '' });
      loadAll();
    } catch (err) {
      setError(extractApiError(err, 'Unable to assign staff member.'));
    }
  }

  async function revoke(id) {
    setError('');
    setFeedback('');
    try {
      await api.patch(`/admin/staff-assignments/${id}/revoke`);
      setFeedback('Assignment revoked.');
      loadAll();
    } catch (err) {
      setError(extractApiError(err, 'Unable to revoke assignment.'));
    }
  }

  async function toggleWardenDuty(warden) {
    setBusyWardenId(warden.id);
    setError('');
    setFeedback('');
    try {
      const next = !warden.isOnDuty;
      const res = await api.patch(`/admin/wardens/${warden.id}/duty`, {
        isOnDuty: next,
        note: next ? 'Activated by Administrator' : 'Set Off Duty by Administrator',
      });
      setDutyRoster(res.data?.data || null);
      setFeedback(`${warden.user?.fullName} marked ${next ? 'ON DUTY' : 'OFF DUTY'}.`);
    } catch (err) {
      setError(extractApiError(err, 'Unable to update warden duty status.'));
    } finally {
      setBusyWardenId(null);
    }
  }

  return (
    <AppShell
      title="Staff & Live Warden Duty"
      subtitle="Monitor live warden duty status, assign hostel blocks & gates, and track duty history"
    >
      {error && <Alert tone="error" className="mb-5">{error}</Alert>}
      {feedback && <Alert tone="success" className="mb-5">{feedback}</Alert>}

      {/* Live Warden Duty Roster */}
      {dutyRoster && (
        <section className="card-panel p-6 mb-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="h-5 w-5 text-brand-700" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">Live Warden Duty Status</h2>
                <p className="text-xs text-surface-muted">
                  {dutyRoster.onDutyCount} of {dutyRoster.totalWardens} warden(s) currently ON DUTY
                </p>
              </div>
            </div>
            {dutyRoster.unassignedPendingCount > 0 && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-50 border border-amber-200 px-3 py-1 text-xs font-semibold text-amber-800">
                <AlertTriangle className="h-3.5 w-3.5" />
                {dutyRoster.unassignedPendingCount} unassigned request(s) escalated
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {dutyRoster.wardens.map((w) => (
              <div
                key={w.id}
                className={`rounded-xl border p-4 flex flex-col justify-between gap-3 ${
                  w.isOnDuty ? 'border-emerald-200 bg-emerald-50/40' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 truncate">{w.user?.fullName}</p>
                    <Badge tone={w.isOnDuty ? 'success' : 'neutral'}>
                      {w.isOnDuty ? 'ON DUTY' : 'OFF DUTY'}
                    </Badge>
                  </div>
                  <p className="text-xs text-surface-muted">
                    {w.employeeCode} · {w.user?.phone || w.user?.email}
                  </p>
                  <p className="text-[11px] text-slate-600">
                    Hostels: {w.assignments?.map((a) => a.hostelBlock?.code).filter(Boolean).join(', ') || 'Unassigned'}
                  </p>
                  <p className="text-[11px] text-surface-muted">
                    {w.dutyUpdatedAt ? `Updated ${formatDateTimeIST(w.dutyUpdatedAt)}` : 'Never toggled'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busyWardenId === w.id}
                  onClick={() => toggleWardenDuty(w)}
                  className={`py-1.5 px-3 text-xs rounded-lg inline-flex items-center justify-center gap-1.5 font-semibold border transition-colors ${
                    w.isOnDuty
                      ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      : 'bg-emerald-700 border-emerald-700 text-white hover:bg-emerald-800'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>{busyWardenId === w.id ? 'Updating...' : w.isOnDuty ? 'Set Off Duty' : 'Set On Duty'}</span>
                </button>
              </div>
            ))}
          </div>

          {dutyRoster.dutyLogs?.length > 0 && (
            <div className="pt-3 border-t border-surface-border">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700 mb-2">Recent Duty History</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="text-surface-muted border-b border-surface-border">
                    <tr>
                      <th className="py-2 pr-4 font-medium">Warden</th>
                      <th className="py-2 pr-4 font-medium">Status</th>
                      <th className="py-2 pr-4 font-medium">Note</th>
                      <th className="py-2 font-medium">Timestamp (IST)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-border">
                    {dutyRoster.dutyLogs.slice(0, 10).map((log) => (
                      <tr key={log.id}>
                        <td className="py-2 pr-4 font-medium text-slate-800 whitespace-nowrap">
                          {log.staff?.user?.fullName} ({log.staff?.employeeCode})
                        </td>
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
            </div>
          )}
        </section>
      )}

      <section className="card-panel p-5 mb-6">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <UserCog className="h-5 w-5 text-brand-700" />
            <h2 className="text-base font-semibold text-slate-900">Responsible Authority Assignment</h2>
          </div>
        </div>
        <form onSubmit={saveAuthorities} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          {[
            { key: 'boysWardenStaffId', label: 'Boys Warden' },
            { key: 'girlsWardenStaffId', label: 'Girls Warden' },
            { key: 'associateDswStaffId', label: 'Associate DSW' },
            { key: 'dswStaffId', label: 'DSW' },
          ].map((item) => (
            <div key={item.key}>
              <label className="block text-xs font-medium text-slate-700 mb-1">{item.label}</label>
              <select
                className="input-field py-2 text-xs"
                value={authorities[item.key]}
                onChange={(e) => setAuthorities((p) => ({ ...p, [item.key]: e.target.value }))}
              >
                <option value="">Unassigned</option>
                {staff
                  .filter((s) => s.user?.role === 'WARDEN')
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.employeeCode} - {s.user?.fullName}
                    </option>
                  ))}
              </select>
            </div>
          ))}
          <button type="submit" disabled={savingAuthorities} className="btn-primary py-2 text-xs">
            {savingAuthorities ? 'Saving...' : 'Save Assignments'}
          </button>
        </form>
      </section>

      <section className="card-panel p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <UserCog className="h-5 w-5 text-brand-700" />
          <h2 className="text-base font-semibold text-slate-900">Assign Staff</h2>
        </div>
        <form onSubmit={assignStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select required className="input-field" value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })}>
            <option value="">Select staff member...</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.employeeCode} - {s.user?.fullName} ({s.user?.role})</option>)}
          </select>
          <select className="input-field" value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value, targetId: '' })}>
            <option value="hostel">Assign Hostel Block (Warden)</option>
            <option value="gate">Assign Campus Gate (Security)</option>
          </select>
          <select required className="input-field" value={form.targetId} onChange={(e) => setForm({ ...form, targetId: e.target.value })}>
            <option value="">Select {form.targetType === 'hostel' ? 'hostel' : 'gate'}...</option>
            {(form.targetType === 'hostel' ? hostels : gates).map((t) => (
              <option key={t.id} value={t.id}>{t.code} - {t.name}</option>
            ))}
          </select>
          <button type="submit" className="btn-primary py-2">Assign</button>
        </form>
      </section>

      <section className="card-panel p-6">
        <h2 className="text-base font-semibold text-slate-900 mb-4">Current Staff Roster</h2>
        {loading ? (
          <div className="py-12 flex justify-center"><Spinner /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Employee</th>
                  <th className="py-2.5 pr-4 font-medium">Role</th>
                  <th className="py-2.5 font-medium">Active Assignments</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-border">
                {staff.map((s) => (
                  <tr key={s.id}>
                    <td className="py-3 pr-4">
                      <p className="font-medium text-slate-900">{s.user?.fullName}</p>
                      <p className="text-xs text-surface-muted">{s.employeeCode} · {s.user?.email}</p>
                    </td>
                    <td className="py-3 pr-4 whitespace-nowrap"><Badge tone="neutral">{s.user?.role}</Badge></td>
                    <td className="py-3">
                      {s.assignments?.length === 0 ? (
                        <span className="text-xs text-surface-muted">Unassigned</span>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {s.assignments.map((a) => (
                            <span key={a.id} className="inline-flex items-center gap-1.5 rounded-full bg-brand-50 border border-brand-200 px-2.5 py-0.5 text-xs text-brand-900">
                              <span>{a.hostelBlock ? `Hostel ${a.hostelBlock.code}` : `Gate ${a.gate?.code}`}</span>
                              <button type="button" onClick={() => revoke(a.id)} className="text-red-700 hover:underline font-medium">×</button>
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AppShell>
  );
}

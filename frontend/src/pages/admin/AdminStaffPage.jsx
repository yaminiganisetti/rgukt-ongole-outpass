import { useCallback, useEffect, useState } from 'react';
import { UserCog } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';

export function AdminStaffPage() {
  const [staff, setStaff] = useState([]);
  const [hostels, setHostels] = useState([]);
  const [gates, setGates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [form, setForm] = useState({ staffId: '', targetType: 'hostel', targetId: '', roleLabel: 'PRIMARY' });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [s, h, g] = await Promise.all([
        api.get('/admin/staff'),
        api.get('/admin/hostels'),
        api.get('/admin/gates'),
      ]);
      setStaff(s.data?.data || []);
      setHostels(h.data?.data || []);
      setGates(g.data?.data || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load staff assignments.'));
    } finally {
      setLoading(false);
    }
  }, []);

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

  return (
    <AppShell
      title="Staff Assignments"
      subtitle="Assign wardens to hostel blocks and security staff to campus gates"
    >
      {error && <Alert tone="error" className="mb-5">{error}</Alert>}
      {feedback && <Alert tone="success" className="mb-5">{feedback}</Alert>}

      <section className="card-panel p-6 mb-6">
        <div className="flex items-center gap-2 mb-4">
          <UserCog className="h-5 w-5 text-brand-700" />
          <h2 className="text-base font-semibold text-slate-900">Assign Staff</h2>
        </div>
        <form onSubmit={assignStaff} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <select required className="input-field" value={form.staffId} onChange={(e) => setForm({ ...form, staffId: e.target.value })}>
            <option value="">Select staff member...</option>
            {staff.map((s) => <option key={s.id} value={s.id}>{s.employeeCode} — {s.user?.fullName} ({s.user?.role})</option>)}
          </select>
          <select className="input-field" value={form.targetType} onChange={(e) => setForm({ ...form, targetType: e.target.value, targetId: '' })}>
            <option value="hostel">Assign Hostel Block (Warden)</option>
            <option value="gate">Assign Campus Gate (Security)</option>
          </select>
          <select required className="input-field" value={form.targetId} onChange={(e) => setForm({ ...form, targetId: e.target.value })}>
            <option value="">Select {form.targetType === 'hostel' ? 'hostel' : 'gate'}...</option>
            {(form.targetType === 'hostel' ? hostels : gates).map((t) => (
              <option key={t.id} value={t.id}>{t.code} — {t.name}</option>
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

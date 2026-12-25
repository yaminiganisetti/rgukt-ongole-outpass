import { useCallback, useEffect, useState } from 'react';
import { Building2, DoorOpen, Plus } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Badge, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';

export function AdminHostelsPage() {
  const [hostels, setHostels] = useState([]);
  const [gates, setGates] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  const [hostelForm, setHostelForm] = useState({ code: '', name: '', genderCategory: 'MALE', totalFloors: 3, curfewTime: '21:00' });
  const [gateForm, setGateForm] = useState({ code: '', name: '', location: '' });
  const [deptForm, setDeptForm] = useState({ code: '', name: '' });
  const [roomForm, setRoomForm] = useState({ hostelBlockId: '', roomNumber: '', floorNumber: 1, capacity: 3 });

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [h, g, d] = await Promise.all([
        api.get('/admin/hostels'),
        api.get('/admin/gates'),
        api.get('/admin/departments'),
      ]);
      setHostels(h.data?.data || []);
      setGates(g.data?.data || []);
      setDepartments(d.data?.data || []);
    } catch (err) {
      setError(extractApiError(err, 'Unable to load infrastructure configuration.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadAll(); }, [loadAll]);

  async function submitAction(fn, msg, resetFn) {
    setError('');
    setFeedback('');
    try {
      await fn();
      setFeedback(msg);
      resetFn?.();
      loadAll();
    } catch (err) {
      setError(extractApiError(err, 'Operation failed.'));
    }
  }

  return (
    <AppShell
      title="Hostels, Gates & Departments"
      subtitle="Configure hostel blocks, rooms, curfew timings, campus gates, and departments"
    >
      {error && <Alert tone="error" className="mb-5">{error}</Alert>}
      {feedback && <Alert tone="success" className="mb-5">{feedback}</Alert>}

      {loading ? (
        <div className="py-16 flex justify-center"><Spinner size="lg" /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Add Hostel */}
            <section className="card-panel p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Building2 className="h-5 w-5 text-brand-700" />
                <h2 className="text-base font-semibold text-slate-900">Add Hostel Block</h2>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAction(
                    () => api.post('/admin/hostels', hostelForm),
                    `Hostel block ${hostelForm.code} created.`,
                    () => setHostelForm({ code: '', name: '', genderCategory: 'MALE', totalFloors: 3, curfewTime: '21:00' })
                  );
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <input required className="input-field" placeholder="Code (e.g. BH-2)" value={hostelForm.code} onChange={(e) => setHostelForm({ ...hostelForm, code: e.target.value })} />
                <input required className="input-field" placeholder="Block name" value={hostelForm.name} onChange={(e) => setHostelForm({ ...hostelForm, name: e.target.value })} />
                <select className="input-field" value={hostelForm.genderCategory} onChange={(e) => setHostelForm({ ...hostelForm, genderCategory: e.target.value })}>
                  <option value="MALE">Male Hostel</option>
                  <option value="FEMALE">Female Hostel</option>
                  <option value="COED">Co-Ed</option>
                </select>
                <input required type="time" className="input-field" value={hostelForm.curfewTime} onChange={(e) => setHostelForm({ ...hostelForm, curfewTime: e.target.value })} />
                <button type="submit" className="btn-primary py-2 sm:col-span-2"><Plus className="h-4 w-4" /><span>Create hostel block</span></button>
              </form>
            </section>

            {/* Add Room */}
            <section className="card-panel p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Add Hostel Room</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAction(
                    () => api.post(`/admin/hostels/${roomForm.hostelBlockId}/rooms`, {
                      roomNumber: roomForm.roomNumber,
                      floorNumber: Number(roomForm.floorNumber),
                      capacity: Number(roomForm.capacity),
                    }),
                    `Room ${roomForm.roomNumber} added.`,
                    () => setRoomForm({ ...roomForm, roomNumber: '' })
                  );
                }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3"
              >
                <select required className="input-field sm:col-span-2" value={roomForm.hostelBlockId} onChange={(e) => setRoomForm({ ...roomForm, hostelBlockId: e.target.value })}>
                  <option value="">Select hostel block...</option>
                  {hostels.map((h) => <option key={h.id} value={h.id}>{h.code} - {h.name}</option>)}
                </select>
                <input required className="input-field" placeholder="Room No (e.g. 305)" value={roomForm.roomNumber} onChange={(e) => setRoomForm({ ...roomForm, roomNumber: e.target.value })} />
                <input required type="number" min={1} max={20} className="input-field" placeholder="Capacity" value={roomForm.capacity} onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })} />
                <button type="submit" className="btn-primary py-2 sm:col-span-2"><Plus className="h-4 w-4" /><span>Add room</span></button>
              </form>
            </section>
          </div>

          {/* Hostels List */}
          <section className="card-panel p-6">
            <h2 className="text-base font-semibold text-slate-900 mb-4">Configured Hostel Blocks</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {hostels.map((h) => (
                <div key={h.id} className="rounded-lg border border-surface-border p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold text-slate-900">{h.code} - {h.name}</p>
                    <Badge tone="success">Curfew {h.curfewTime}</Badge>
                  </div>
                  <p className="text-xs text-surface-muted">
                    {h._count?.students ?? 0} students · {h.rooms?.length ?? 0} rooms
                  </p>
                  {h.rooms?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {h.rooms.slice(0, 12).map((r) => (
                        <span key={r.id} className="rounded bg-slate-100 px-2 py-0.5 text-[11px] text-slate-700">
                          R{r.roomNumber}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Gates */}
            <section className="card-panel p-6 space-y-4">
              <div className="flex items-center gap-2">
                <DoorOpen className="h-5 w-5 text-brand-700" />
                <h2 className="text-base font-semibold text-slate-900">Campus Gates</h2>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAction(
                    () => api.post('/admin/gates', gateForm),
                    `Gate ${gateForm.code} added.`,
                    () => setGateForm({ code: '', name: '', location: '' })
                  );
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                <input required className="input-field" placeholder="Code" value={gateForm.code} onChange={(e) => setGateForm({ ...gateForm, code: e.target.value })} />
                <input required className="input-field" placeholder="Gate name" value={gateForm.name} onChange={(e) => setGateForm({ ...gateForm, name: e.target.value })} />
                <button type="submit" className="btn-primary py-2">Add gate</button>
              </form>
              <ul className="divide-y divide-surface-border text-sm">
                {gates.map((g) => (
                  <li key={g.id} className="py-2.5 flex justify-between">
                    <span className="font-medium text-slate-900">{g.code} - {g.name}</span>
                    <Badge tone={g.isActive ? 'success' : 'neutral'}>{g.isActive ? 'Active' : 'Inactive'}</Badge>
                  </li>
                ))}
              </ul>
            </section>

            {/* Departments */}
            <section className="card-panel p-6 space-y-4">
              <h2 className="text-base font-semibold text-slate-900">Academic Departments</h2>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitAction(
                    () => api.post('/admin/departments', deptForm),
                    `Department ${deptForm.code} added.`,
                    () => setDeptForm({ code: '', name: '' })
                  );
                }}
                className="grid grid-cols-1 sm:grid-cols-3 gap-2"
              >
                <input required className="input-field" placeholder="Code" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} />
                <input required className="input-field" placeholder="Department name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} />
                <button type="submit" className="btn-primary py-2">Add dept</button>
              </form>
              <ul className="divide-y divide-surface-border text-sm">
                {departments.map((d) => (
                  <li key={d.id} className="py-2.5 flex justify-between">
                    <span className="font-medium text-slate-900">{d.code} - {d.name}</span>
                    <Badge tone="neutral">Active</Badge>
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

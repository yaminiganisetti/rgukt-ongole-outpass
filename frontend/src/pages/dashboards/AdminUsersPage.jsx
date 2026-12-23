import { useCallback, useEffect, useState } from 'react';
import { Eye, EyeOff, Search, Trash2, Upload, UserPlus, Users } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Alert, Badge, EmptyState, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { formatDateTimeIST, formatRoleLabel } from '../../lib/format';

export function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [roleFilter, setRoleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [showCreatePassword, setShowCreatePassword] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvText, setCsvText] = useState('fullName,email,rollNumber,department,academicYear,hostelCode,phone\n');
  const [createForm, setCreateForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    role: 'STUDENT',
    rollNumber: '',
    departmentName: 'CSE',
    academicYear: 'E1',
    employeeCode: '',
  });

  const loadUsers = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError('');
      try {
        const params = { page, limit: 20 };
        if (roleFilter) params.role = roleFilter;
        if (search.trim()) params.search = search.trim();
        const res = await api.get('/admin/users', { params });
        setUsers(res.data?.data || []);
        setPagination(res.data?.meta || { page: 1, totalPages: 1, total: 0 });
      } catch (err) {
        setError(extractApiError(err, 'Unable to load user accounts.'));
      } finally {
        setLoading(false);
      }
    },
    [roleFilter, search]
  );

  useEffect(() => {
    const t = setTimeout(() => loadUsers(1), 200);
    return () => clearTimeout(t);
  }, [loadUsers]);

  async function toggleStatus(target) {
    setBusyId(target.id);
    setError('');
    setFeedback('');
    try {
      const res = await api.patch(`/admin/users/${target.id}/status`, { isActive: !target.isActive });
      const updated = res.data?.data;
      setUsers((prev) => prev.map((u) => (u.id === target.id ? { ...u, isActive: updated.isActive } : u)));
      setFeedback(`${target.fullName} has been ${updated.isActive ? 'activated' : 'deactivated and signed out'}.`);
    } catch (err) {
      setError(extractApiError(err, 'Unable to update account status.'));
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    setDeleting(true);
    setError('');
    setFeedback('');
    try {
      const res = await api.delete(`/admin/users/${deleteTarget.id}`);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      setPagination((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
      setFeedback(res.data?.message || `${deleteTarget.fullName} deleted.`);
      setDeleteTarget(null);
    } catch (err) {
      setError(extractApiError(err, 'Unable to delete account.'));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      await api.post('/admin/users', {
        ...createForm,
        phone: createForm.phone || undefined,
        rollNumber: createForm.role === 'STUDENT' ? createForm.rollNumber : undefined,
        employeeCode: ['WARDEN', 'SECURITY', 'ADMIN'].includes(createForm.role) ? createForm.employeeCode : undefined,
      });
      setFeedback(`Account created for ${createForm.fullName}.`);
      setShowCreate(false);
      loadUsers(1);
    } catch (err) {
      setError(extractApiError(err, 'Unable to create user account.'));
    }
  }

  async function handleImportCsv(e) {
    e.preventDefault();
    setError('');
    setFeedback('');
    try {
      const res = await api.post('/admin/students/import', { csv: csvText });
      const r = res.data?.data;
      setFeedback(`CSV import complete: ${r.created} created, ${r.skipped} skipped out of ${r.totalRows} row(s).`);
      setShowImport(false);
      loadUsers(1);
    } catch (err) {
      setError(extractApiError(err, 'Bulk CSV import failed.'));
    }
  }

  return (
    <AppShell
      title="User Accounts"
      subtitle="Provision accounts, bulk import students via CSV, and manage account status"
      actions={
        <div className="flex gap-2">
          <button type="button" onClick={() => { setShowImport((v) => !v); setShowCreate(false); }} className="btn-secondary py-1.5 px-3 text-xs">
            <Upload className="h-4 w-4" />
            <span className="hidden sm:inline">Import CSV</span>
          </button>
          <button type="button" onClick={() => { setShowCreate((v) => !v); setShowImport(false); }} className="btn-primary py-1.5 px-3 text-xs">
            <UserPlus className="h-4 w-4" />
            <span className="hidden sm:inline">Add User</span>
          </button>
        </div>
      }
    >
      {error && <Alert tone="error" className="mb-4">{error}</Alert>}
      {feedback && <Alert tone="success" className="mb-4">{feedback}</Alert>}

      {showCreate && (
        <section className="card-panel p-6 mb-5">
          <h2 className="text-base font-semibold text-slate-900 mb-3">Provision New Account</h2>
          <form onSubmit={handleCreateUser} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input required className="input-field" placeholder="Full name" value={createForm.fullName} onChange={(e) => setCreateForm({ ...createForm, fullName: e.target.value })} />
            <input required type="email" className="input-field" placeholder="Email" value={createForm.email} onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })} />
            <div className="relative">
              <input required type={showCreatePassword ? 'text' : 'password'} className="input-field pr-10" placeholder="Strong initial password" value={createForm.password} onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })} />
              <button
                type="button"
                onClick={() => setShowCreatePassword((prev) => !prev)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                aria-label={showCreatePassword ? 'Hide password' : 'Show password'}
              >
                {showCreatePassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            <select className="input-field" value={createForm.role} onChange={(e) => setCreateForm({ ...createForm, role: e.target.value })}>
              <option value="STUDENT">Student</option>
              <option value="WARDEN">Warden</option>
              <option value="SECURITY">Security Staff</option>
              <option value="ADMIN">Administrator</option>
            </select>
            {createForm.role === 'STUDENT' && (
              <>
                <input required className="input-field" placeholder="Student ID (e.g. O220001, O230001)" value={createForm.rollNumber} onChange={(e) => setCreateForm({ ...createForm, rollNumber: e.target.value })} />
                <select className="input-field" value={createForm.academicYear} onChange={(e) => setCreateForm({ ...createForm, academicYear: e.target.value })}>
                  <option value="PUC-1">PUC-1</option>
                  <option value="PUC-2">PUC-2</option>
                  <option value="E1">E1</option>
                  <option value="E2">E2</option>
                  <option value="E3">E3</option>
                  <option value="E4">E4</option>
                </select>
              </>
            )}
            {['WARDEN', 'SECURITY', 'ADMIN'].includes(createForm.role) && (
              <input required className="input-field" placeholder="Employee code" value={createForm.employeeCode} onChange={(e) => setCreateForm({ ...createForm, employeeCode: e.target.value })} />
            )}
            <button type="submit" className="btn-primary py-2">Create account</button>
          </form>
        </section>
      )}

      {showImport && (
        <section className="card-panel p-6 mb-5 space-y-3">
          <h2 className="text-base font-semibold text-slate-900">Bulk Import Students (CSV)</h2>
          <p className="text-xs text-surface-muted">
            Paste CSV with headers: <code>fullName,email,rollNumber,department,academicYear,hostelCode,phone</code>
          </p>
          <form onSubmit={handleImportCsv} className="space-y-3">
            <textarea rows={5} className="input-field font-mono text-xs" value={csvText} onChange={(e) => setCsvText(e.target.value)} />
            <button type="submit" className="btn-primary py-2">Run CSV Import</button>
          </form>
        </section>
      )}

      <div className="card-panel p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div className="relative flex-1 max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or email..." className="input-field pl-10" />
          </div>
          <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className="input-field sm:w-48" aria-label="Filter by role">
            <option value="">All roles</option>
            <option value="STUDENT">Student</option>
            <option value="WARDEN">Warden</option>
            <option value="SECURITY">Security Staff</option>
            <option value="ADMIN">Administrator</option>
          </select>
        </div>

        {loading ? (
          <div className="py-12 flex justify-center"><Spinner /></div>
        ) : users.length === 0 ? (
          <EmptyState icon={Users} title="No matching accounts" description="Try adjusting your search query or role filter." />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="text-xs uppercase text-surface-muted border-b border-surface-border">
                  <tr>
                    <th className="py-2.5 pr-4 font-medium">User</th>
                    <th className="py-2.5 pr-4 font-medium">Role</th>
                    <th className="py-2.5 pr-4 font-medium">Status</th>
                    <th className="py-2.5 pr-4 font-medium">Last Login (IST)</th>
                    <th className="py-2.5 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-surface-border">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id}>
                        <td className="py-3 pr-4">
                          <p className="font-medium text-slate-900">{u.fullName}</p>
                          <p className="text-xs text-surface-muted">{u.email}</p>
                        </td>
                        <td className="py-3 pr-4 whitespace-nowrap"><Badge tone="neutral">{formatRoleLabel(u.role)}</Badge></td>
                        <td className="py-3 pr-4 whitespace-nowrap"><Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Deactivated'}</Badge></td>
                        <td className="py-3 pr-4 text-surface-muted whitespace-nowrap">{formatDateTimeIST(u.lastLoginAt)}</td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button type="button" disabled={isSelf || busyId === u.id} onClick={() => toggleStatus(u)} className={`py-1.5 px-3 text-xs ${u.isActive ? 'btn-secondary text-amber-800' : 'btn-primary'}`}>
                              {busyId === u.id ? 'Updating...' : u.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              disabled={isSelf || busyId === u.id}
                              onClick={() => setDeleteTarget(u)}
                              className="btn-secondary py-1.5 px-2.5 text-xs text-red-700 hover:bg-red-50"
                              aria-label={`Delete ${u.fullName}`}
                              title="Delete account"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 pt-4 border-t border-surface-border flex items-center justify-between text-xs text-surface-muted">
              <span>Showing page {pagination.page} of {pagination.totalPages} ({pagination.total} total)</span>
              <div className="flex gap-2">
                <button type="button" disabled={pagination.page <= 1} onClick={() => loadUsers(pagination.page - 1)} className="btn-secondary py-1.5 px-3 text-xs">Previous</button>
                <button type="button" disabled={pagination.page >= pagination.totalPages} onClick={() => loadUsers(pagination.page + 1)} className="btn-secondary py-1.5 px-3 text-xs">Next</button>
              </div>
            </div>
          </>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.fullName || 'account'}?`}
        description="Accounts with no history are permanently deleted. Accounts with past outpass or movement logs are deactivated and hidden while preserving records."
        confirmLabel="Delete"
        tone="danger"
        loading={deleting}
        onConfirm={confirmDeleteUser}
        onClose={() => setDeleteTarget(null)}
      />
    </AppShell>
  );
}

import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { AppShell } from '../../components/layout/AppShell';
import { Alert, Spinner } from '../../components/ui/Primitives';
import { api, extractApiError } from '../../lib/api';
import { OUTPASS_CATEGORY_OPTIONS } from '../../lib/outpassSchemas';

export function WardenReportsPage() {
  const [scope, setScope] = useState('all');
  const [category, setCategory] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function handleExport() {
    setDownloading(true);
    setError('');
    setSuccess('');
    try {
      const params = { scope };
      if (category) params.category = category;
      if (from) params.from = new Date(from).toISOString();
      if (to) params.to = new Date(`${to}T23:59:59.999Z`).toISOString();

      const res = await api.get('/warden/reports/export', {
        params,
        responseType: 'blob',
      });
      const blob = new Blob([res.data], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `campuspass-warden-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      setSuccess('Authorized CSV report downloaded successfully.');
    } catch (err) {
      setError(extractApiError(err, 'Unable to export report.'));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <AppShell
      title="Hostel Reports"
      subtitle="Export authorized outpass and movement records for your assigned hostel blocks"
    >
      <div className="card-panel p-6 max-w-2xl space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">Export CSV Report</h2>
            <p className="text-xs text-surface-muted">
              Scoped strictly to your assigned hostel blocks. Spreadsheet formulas are sanitized.
            </p>
          </div>
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {success && <Alert tone="success">{success}</Alert>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="repScope" className="block text-sm font-medium text-slate-700 mb-1">
              Status filter
            </label>
            <select id="repScope" className="input-field" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">All records</option>
              <option value="pending">Pending approval</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="active">Active outpasses</option>
              <option value="outside">Students outside</option>
              <option value="overdue">Overdue students</option>
              <option value="emergency">Emergency requests</option>
            </select>
          </div>
          <div>
            <label htmlFor="repCat" className="block text-sm font-medium text-slate-700 mb-1">
              Category
            </label>
            <select id="repCat" className="input-field" value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {OUTPASS_CATEGORY_OPTIONS.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="repFrom" className="block text-sm font-medium text-slate-700 mb-1">
              From date <span className="text-surface-muted font-normal">(optional)</span>
            </label>
            <input id="repFrom" type="date" className="input-field" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="repTo" className="block text-sm font-medium text-slate-700 mb-1">
              To date <span className="text-surface-muted font-normal">(optional)</span>
            </label>
            <input id="repTo" type="date" className="input-field" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>

        <button type="button" onClick={handleExport} disabled={downloading} className="btn-primary">
          {downloading ? (
            <Spinner size="sm" className="border-white border-r-transparent" />
          ) : (
            <Download className="h-4 w-4" />
          )}
          <span>{downloading ? 'Generating CSV...' : 'Download CSV Report'}</span>
        </button>
      </div>
    </AppShell>
  );
}

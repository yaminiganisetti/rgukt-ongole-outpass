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
      if (from) params.from = new Date(`${from}T00:00:00.000+05:30`).toISOString();
      if (to) params.to = new Date(`${to}T23:59:59.999+05:30`).toISOString();

      const res = await api.get('/warden/reports/export', {
        params,
        responseType: 'text',
      });
      const csvText = typeof res.data === 'string' ? res.data : String(res.data || '');
      const csvWithBom = csvText.startsWith('\uFEFF') ? csvText : `\uFEFF${csvText}`;
      const filename = `campuspass-warden-report-${new Date().toISOString().slice(0, 10)}.csv`;

      const nativeExport = window.Capacitor?.Plugins?.NativeFileExport;
      if (nativeExport && typeof nativeExport.saveCsv === 'function') {
        const result = await nativeExport.saveCsv({
          filename,
          content: csvWithBom,
          mimeType: 'text/csv',
        });
        setSuccess(
          result?.location === 'Share menu'
            ? `Opened share menu for ${filename}.`
            : `Saved ${filename} to your phone's Downloads folder.`
        );
        return;
      }

      const blob = new Blob([csvWithBom], { type: 'text/csv;charset=utf-8;' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => window.URL.revokeObjectURL(url), 2000);
      setSuccess(`Downloaded ${filename}.`);
    } catch (err) {
      let msg = err?.message || 'Unable to export report.';
      if (typeof err?.response?.data === 'string') {
        try {
          const parsed = JSON.parse(err.response.data);
          if (parsed?.error?.message) msg = parsed.error.message;
        } catch {
          msg = extractApiError(err, 'Unable to export report.');
        }
      } else {
        msg = extractApiError(err, 'Unable to export report.');
      }
      setError(msg);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <AppShell title="Reports">
      <div className="card-panel p-6 max-w-2xl space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
            <FileSpreadsheet className="h-5 w-5" />
          </div>
          <h2 className="text-base font-semibold text-slate-900">Export CSV</h2>
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {success && <Alert tone="success">{success}</Alert>}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="repScope" className="block text-sm font-medium text-slate-700 mb-1">
              Status
            </label>
            <select id="repScope" className="input-field" value={scope} onChange={(e) => setScope(e.target.value)}>
              <option value="all">All records</option>
              <option value="pending">Pending</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="active">Active</option>
              <option value="outside">Outside</option>
              <option value="overdue">Overdue</option>
              <option value="emergency">Emergency</option>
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
              From date
            </label>
            <input id="repFrom" type="date" className="input-field" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div>
            <label htmlFor="repTo" className="block text-sm font-medium text-slate-700 mb-1">
              To date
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
          <span>{downloading ? 'Exporting...' : 'Export CSV'}</span>
        </button>
      </div>
    </AppShell>
  );
}

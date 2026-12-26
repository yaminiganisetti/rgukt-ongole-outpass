import { Badge } from '../ui/Primitives';
import { formatDateTimeIST, getStatusMeta } from '../../lib/format';

function formatRole(role) {
  const map = {
    CARETAKER: 'Caretaker',
    WARDEN: 'Warden',
    ASSOCIATE_DSW: 'Associate DSW',
    DSW: 'DSW',
    PARENT: 'Parent',
    EMERGENCY_OVERRIDE: 'Emergency Override',
  };
  return map[role] || role || '-';
}

function formatAction(action) {
  const map = {
    APPROVED: 'Approved',
    REJECTED: 'Rejected',
    REQUEST_WARDEN_APPROVAL: 'Requested Warden Approval',
    ESCALATED: 'Escalated',
    QR_GENERATED: 'QR Generated',
    EMERGENCY_OVERRIDE: 'Emergency Override',
    PENDING: 'Pending',
  };
  return map[action] || action || '-';
}

function actionTone(action) {
  if (action === 'APPROVED' || action === 'QR_GENERATED') return 'success';
  if (action === 'REJECTED') return 'danger';
  if (action === 'ESCALATED' || action === 'REQUEST_WARDEN_APPROVAL') return 'warning';
  return 'neutral';
}

export function ApprovalHistoryTable({ history = [], title = 'Approval History' }) {
  if (!history || history.length === 0) return null;

  return (
    <section className="card-panel p-5">
      <h3 className="text-sm font-semibold text-slate-900 mb-3">{title}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-left">
          <thead className="text-[11px] uppercase tracking-wide text-surface-muted border-b border-surface-border">
            <tr>
              <th className="py-2 pr-3 font-medium">Action</th>
              <th className="py-2 pr-3 font-medium">By</th>
              <th className="py-2 pr-3 font-medium">Transition</th>
              <th className="py-2 pr-3 font-medium">Next Authority</th>
              <th className="py-2 pr-3 font-medium">Reason / Note</th>
              <th className="py-2 font-medium">Time</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-border">
            {history.map((entry) => {
              const fromLabel = entry.fromStatus ? getStatusMeta(entry.fromStatus).label : null;
              const toLabel = entry.toStatus ? getStatusMeta(entry.toStatus).label : null;
              return (
                <tr key={entry.id}>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    <Badge tone={actionTone(entry.action)}>{formatAction(entry.action)}</Badge>
                  </td>
                  <td className="py-2.5 pr-3 whitespace-nowrap">
                    <p className="font-medium text-slate-900">{entry.actorName || '-'}</p>
                    <p className="text-[11px] text-surface-muted">{formatRole(entry.actorRole)}</p>
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap">
                    {fromLabel && toLabel ? `${fromLabel} -> ${toLabel}` : '-'}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700 whitespace-nowrap">
                    {entry.assignedNextRole ? formatRole(entry.assignedNextRole) : '-'}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-700 max-w-[220px]">{entry.remarks || '-'}</td>
                  <td className="py-2.5 text-surface-muted whitespace-nowrap">
                    {formatDateTimeIST(entry.timestamp)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

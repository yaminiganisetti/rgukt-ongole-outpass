const APP_TIMEZONE = import.meta.env.VITE_APP_TIMEZONE || 'Asia/Kolkata';

export function formatDateTimeIST(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function formatDateIST(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: APP_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatRoleLabel(role) {
  const map = {
    STUDENT: 'Student',
    WARDEN: 'Warden',
    SECURITY: 'Security Staff',
    ADMIN: 'Administrator',
  };
  return map[role] || role;
}

export function getRoleHomePath(role) {
  const map = {
    STUDENT: '/student',
    WARDEN: '/warden',
    SECURITY: '/security',
    ADMIN: '/admin',
  };
  return map[role] || '/login';
}

export function formatCategoryLabel(category) {
  const map = {
    OVERNIGHT_PASS: 'Going to Home',
    DAY_PASS: 'General Outing',
    EMERGENCY_PASS: 'Emergency',
    WEEKEND_PASS: 'Going to Home',
    MEDICAL_PASS: 'Emergency (Medical)',
    OFFICIAL_COLLEGE_DUTY: 'General Outing (Official)',
  };
  return map[category] || category;
}

export const STATUS_META = {
  DRAFT: { label: 'Draft', tone: 'neutral' },
  SUBMITTED: { label: 'Submitted', tone: 'info' },
  CARETAKER_PENDING: { label: 'Caretaker Pending', tone: 'warning' },
  PARENT_PENDING: { label: 'Parent Pending', tone: 'warning' },
  PARENT_TIMEOUT: { label: 'Parent Timeout', tone: 'danger' },
  WARDEN_PENDING: { label: 'Warden Pending', tone: 'warning' },
  ASSOCIATE_DSW_PENDING: { label: 'Associate DSW Pending', tone: 'warning' },
  DSW_PENDING: { label: 'DSW Pending', tone: 'warning' },
  APPROVED: { label: 'Approved', tone: 'success' },
  QR_GENERATED: { label: 'QR Generated', tone: 'success' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
  CANCELLED: { label: 'Cancelled', tone: 'neutral' },
  OUTSIDE_CAMPUS: { label: 'Outside Campus', tone: 'info' },
  OVERDUE: { label: 'Overdue', tone: 'danger' },
  RETURNED: { label: 'Returned', tone: 'success' },
  COMPLETED: { label: 'Completed', tone: 'success' },
  EXPIRED: { label: 'Expired', tone: 'neutral' },
};

export function getStatusMeta(status) {
  return STATUS_META[status] || { label: status || 'Unknown', tone: 'neutral' };
}

// =============================================================================
// CampusPass - Centralized Outpass State Transition Machine
// All status transitions MUST pass through this service to avoid drift.
// =============================================================================

const { AppError } = require('../utils/errors');

const OUTPASS_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
  'RETURNED',
  'COMPLETED',
  'EXPIRED',
];

const ALLOWED_TRANSITIONS = Object.freeze({
  DRAFT: ['SUBMITTED', 'PARENT_PENDING', 'CANCELLED'],
  SUBMITTED: ['PARENT_PENDING', 'WARDEN_PENDING', 'CANCELLED', 'REJECTED'],
  PARENT_PENDING: ['WARDEN_PENDING', 'REJECTED', 'CANCELLED', 'PARENT_TIMEOUT'],
  PARENT_TIMEOUT: ['WARDEN_PENDING', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  WARDEN_PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['OUTSIDE_CAMPUS', 'CANCELLED', 'EXPIRED'],
  OUTSIDE_CAMPUS: ['RETURNED', 'COMPLETED', 'OVERDUE'],
  OVERDUE: ['RETURNED', 'COMPLETED'],
  RETURNED: ['COMPLETED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  EXPIRED: [],
});

const STUDENT_CANCELLABLE_STATUSES = Object.freeze([
  'DRAFT',
  'SUBMITTED',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'APPROVED',
]);

const ACTIVE_OUTPASS_STATUSES = Object.freeze([
  'APPROVED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
]);

const OPEN_REQUEST_STATUSES = Object.freeze([
  'SUBMITTED',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'APPROVED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
]);

const EXTENSION_ELIGIBLE_STATUSES = Object.freeze([
  'APPROVED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
]);

const TERMINAL_STATUSES = Object.freeze([
  'REJECTED',
  'CANCELLED',
  'COMPLETED',
  'EXPIRED',
]);

function canTransition(fromStatus, toStatus) {
  const allowed = ALLOWED_TRANSITIONS[fromStatus];
  return Array.isArray(allowed) && allowed.includes(toStatus);
}

function assertTransition(fromStatus, toStatus, contextMessage = null) {
  if (!canTransition(fromStatus, toStatus)) {
    throw new AppError(
      409,
      'INVALID_STATUS_TRANSITION',
      contextMessage || `Cannot transition outpass from ${fromStatus} to ${toStatus}`
    );
  }
}

/**
 * Builds an understandable student-facing timeline array from an outpass record.
 */
function buildTimeline(outpass) {
  const approvals = outpass.approvals || [];
  const wardenApproval = approvals.find(
    (a) => a.stage === 'WARDEN' || a.stage === 'EMERGENCY_OVERRIDE'
  );
  const pass = outpass.digitalPass || null;
  const status = outpass.status;
  const isTerminalNegative = ['REJECTED', 'CANCELLED', 'EXPIRED'].includes(status);

  let currentStageIndex = 0;
  if (status === 'DRAFT') currentStageIndex = -1;
  else if (status === 'SUBMITTED') currentStageIndex = 0;
  else if (status === 'PARENT_PENDING' || status === 'PARENT_TIMEOUT' || status === 'WARDEN_PENDING') currentStageIndex = 1;
  else if (status === 'APPROVED') currentStageIndex = 2;
  else if (status === 'OUTSIDE_CAMPUS' || status === 'OVERDUE') currentStageIndex = 3;
  else if (status === 'RETURNED') currentStageIndex = 4;
  else if (status === 'COMPLETED') currentStageIndex = 5;
  else if (status === 'REJECTED') currentStageIndex = 1;
  else if (status === 'CANCELLED' || status === 'EXPIRED') {
    if (pass?.exitedAt) currentStageIndex = 3;
    else if (wardenApproval?.decision === 'APPROVED') currentStageIndex = 2;
    else currentStageIndex = 1;
  }

  function stepState(idx) {
    if (idx < currentStageIndex) return 'DONE';
    if (idx === currentStageIndex) {
      if (isTerminalNegative) return 'FAILED';
      if (status === 'OVERDUE' && idx === 3) return 'WARNING';
      if (status === 'COMPLETED' && idx === 5) return 'DONE';
      return 'CURRENT';
    }
    return 'UPCOMING';
  }

  return [
    {
      key: 'SUBMITTED',
      label: 'Submitted',
      state: stepState(0),
      timestamp: outpass.submittedAt || outpass.createdAt,
      note: outpass.isEmergency ? 'Marked as emergency request' : 'Application received',
    },
    {
      key: 'WARDEN_PENDING',
      label: 'Warden Approval',
      state: stepState(1),
      timestamp: outpass.wardenRespondedAt || wardenApproval?.decidedAt || null,
      note:
        outpass.emergencyOverride
          ? 'Processed via emergency override'
          : wardenApproval?.decision === 'APPROVED'
          ? wardenApproval.remarks || 'Approved by hostel warden'
          : wardenApproval?.decision === 'REJECTED'
          ? wardenApproval.remarks || 'Rejected by hostel warden'
          : status === 'WARDEN_PENDING'
          ? 'In hostel warden review queue'
          : null,
    },
    {
      key: 'APPROVED',
      label: 'Approved',
      state: stepState(2),
      timestamp: pass?.createdAt || outpass.wardenRespondedAt || null,
      note: pass ? `Digital pass ${pass.passCode} issued` : null,
    },
    {
      key: 'OUTSIDE_CAMPUS',
      label: status === 'OVERDUE' ? 'Outside Campus (Overdue)' : 'Outside Campus',
      state: stepState(3),
      timestamp: pass?.exitedAt || null,
      note:
        status === 'OVERDUE'
          ? 'Expected return time has passed'
          : pass?.exitedAt
          ? 'Exit verified at campus gate'
          : null,
    },
    {
      key: 'RETURNED',
      label: 'Returned',
      state: stepState(4),
      timestamp: pass?.enteredAt || null,
      note: pass?.enteredAt ? 'Entry verified at campus gate' : null,
    },
    {
      key: 'COMPLETED',
      label: 'Completed',
      state: stepState(5),
      timestamp: outpass.completedAt || null,
      note: outpass.completedAt ? 'Outpass lifecycle closed' : null,
    },
  ];
}

module.exports = {
  OUTPASS_STATUSES,
  ALLOWED_TRANSITIONS,
  STUDENT_CANCELLABLE_STATUSES,
  ACTIVE_OUTPASS_STATUSES,
  OPEN_REQUEST_STATUSES,
  EXTENSION_ELIGIBLE_STATUSES,
  TERMINAL_STATUSES,
  canTransition,
  assertTransition,
  buildTimeline,
};

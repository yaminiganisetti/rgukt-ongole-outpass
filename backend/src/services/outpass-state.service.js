// =============================================================================
// CampusPass - Centralized Outpass State Transition Machine
// All status transitions MUST pass through this service to avoid drift.
// =============================================================================

const { AppError } = require('../utils/errors');

const OUTPASS_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CARETAKER_PENDING',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'ASSOCIATE_DSW_PENDING',
  'DSW_PENDING',
  'APPROVED',
  'QR_GENERATED',
  'REJECTED',
  'CANCELLED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
  'RETURNED',
  'COMPLETED',
  'EXPIRED',
];

const ALLOWED_TRANSITIONS = Object.freeze({
  DRAFT: ['SUBMITTED', 'CARETAKER_PENDING', 'PARENT_PENDING', 'CANCELLED'],
  SUBMITTED: ['CARETAKER_PENDING', 'PARENT_PENDING', 'WARDEN_PENDING', 'ASSOCIATE_DSW_PENDING', 'DSW_PENDING', 'CANCELLED', 'REJECTED'],
  CARETAKER_PENDING: ['WARDEN_PENDING', 'ASSOCIATE_DSW_PENDING', 'DSW_PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
  PARENT_PENDING: ['CARETAKER_PENDING', 'WARDEN_PENDING', 'REJECTED', 'CANCELLED', 'PARENT_TIMEOUT'],
  PARENT_TIMEOUT: ['CARETAKER_PENDING', 'WARDEN_PENDING', 'REJECTED', 'CANCELLED', 'EXPIRED'],
  WARDEN_PENDING: ['ASSOCIATE_DSW_PENDING', 'DSW_PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
  ASSOCIATE_DSW_PENDING: ['DSW_PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'],
  DSW_PENDING: ['APPROVED', 'REJECTED', 'CANCELLED'],
  APPROVED: ['QR_GENERATED', 'OUTSIDE_CAMPUS', 'CANCELLED', 'EXPIRED'],
  QR_GENERATED: ['OUTSIDE_CAMPUS', 'CANCELLED', 'EXPIRED'],
  OUTSIDE_CAMPUS: ['RETURNED', 'COMPLETED', 'OVERDUE'],
  OVERDUE: ['RETURNED', 'COMPLETED'],
  RETURNED: ['COMPLETED'],
  REJECTED: [],
  CANCELLED: [],
  COMPLETED: [],
  EXPIRED: [],
});

const PENDING_APPROVAL_STATUSES = Object.freeze([
  'CARETAKER_PENDING',
  'WARDEN_PENDING',
  'ASSOCIATE_DSW_PENDING',
  'DSW_PENDING',
]);

const STUDENT_CANCELLABLE_STATUSES = Object.freeze([
  'DRAFT',
  'SUBMITTED',
  'CARETAKER_PENDING',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'ASSOCIATE_DSW_PENDING',
  'DSW_PENDING',
  'APPROVED',
  'QR_GENERATED',
]);

const ACTIVE_OUTPASS_STATUSES = Object.freeze([
  'APPROVED',
  'QR_GENERATED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
]);

const OPEN_REQUEST_STATUSES = Object.freeze([
  'SUBMITTED',
  'CARETAKER_PENDING',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'ASSOCIATE_DSW_PENDING',
  'DSW_PENDING',
  'APPROVED',
  'QR_GENERATED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
]);

const EXTENSION_ELIGIBLE_STATUSES = Object.freeze([
  'APPROVED',
  'QR_GENERATED',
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
    (a) =>
      ['CARETAKER', 'WARDEN', 'ASSOCIATE_DSW', 'DSW', 'EMERGENCY_OVERRIDE'].includes(a.stage) &&
      (a.decision === 'APPROVED' || a.decision === 'REJECTED')
  );
  const pass = outpass.digitalPass || null;
  const status = outpass.status;
  const isTerminalNegative = ['REJECTED', 'CANCELLED', 'EXPIRED'].includes(status);

  let currentStageIndex = 0;
  if (status === 'DRAFT') currentStageIndex = -1;
  else if (status === 'SUBMITTED') currentStageIndex = 0;
  else if (
    ['CARETAKER_PENDING', 'PARENT_PENDING', 'PARENT_TIMEOUT', 'WARDEN_PENDING', 'ASSOCIATE_DSW_PENDING', 'DSW_PENDING'].includes(status)
  ) {
    currentStageIndex = 1;
  } else if (status === 'APPROVED' || status === 'QR_GENERATED') currentStageIndex = 2;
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
  PENDING_APPROVAL_STATUSES,
  STUDENT_CANCELLABLE_STATUSES,
  ACTIVE_OUTPASS_STATUSES,
  OPEN_REQUEST_STATUSES,
  EXTENSION_ELIGIBLE_STATUSES,
  TERMINAL_STATUSES,
  canTransition,
  assertTransition,
  buildTimeline,
};

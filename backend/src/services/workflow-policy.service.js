// =============================================================================
// CampusPass - Configurable Multi-Level Approval Workflow Policy & Assignment
// Stored in InstitutionSetting (keys: 'approval_workflow_policy', 'responsible_authorities')
// Never broadcasts to all wardens when a single authority is missing.
// =============================================================================

const AUTHORITY_ROLES = Object.freeze(['CARETAKER', 'WARDEN', 'ASSOCIATE_DSW', 'DSW']);

const ROLE_TO_STATUS = Object.freeze({
  CARETAKER: 'CARETAKER_PENDING',
  WARDEN: 'WARDEN_PENDING',
  ASSOCIATE_DSW: 'ASSOCIATE_DSW_PENDING',
  DSW: 'DSW_PENDING',
});

const STATUS_TO_ROLE = Object.freeze({
  CARETAKER_PENDING: 'CARETAKER',
  WARDEN_PENDING: 'WARDEN',
  ASSOCIATE_DSW_PENDING: 'ASSOCIATE_DSW',
  DSW_PENDING: 'DSW',
});

const DEFAULT_WORKFLOW_POLICY = Object.freeze({
  initialStage: 'CARETAKER',
  roles: {
    CARETAKER: {
      canApprove: true,
      canReject: true,
      canEscalate: true,
      escalationTargets: ['WARDEN'],
      isFinalApprover: true,
    },
    WARDEN: {
      canApprove: true,
      canReject: true,
      canEscalate: true,
      escalationTargets: ['ASSOCIATE_DSW', 'DSW'],
      isFinalApprover: true,
    },
    ASSOCIATE_DSW: {
      canApprove: true,
      canReject: true,
      canEscalate: true,
      escalationTargets: ['DSW'],
      isFinalApprover: true,
    },
    DSW: {
      canApprove: true,
      canReject: true,
      canEscalate: false,
      escalationTargets: [],
      isFinalApprover: true,
    },
  },
  categoryOverrides: {
    EMERGENCY_PASS: {
      requireAdditionalApproval: true,
      finalApproverRoles: ['WARDEN', 'ASSOCIATE_DSW', 'DSW'],
    },
    OVERNIGHT_PASS: {
      requireAdditionalApproval: false,
      finalApproverRoles: ['CARETAKER', 'WARDEN', 'ASSOCIATE_DSW', 'DSW'],
    },
  },
  allowWardenSelfDutyUpdate: true,
});

const DEFAULT_RESPONSIBLE_AUTHORITIES = Object.freeze({
  boysWardenStaffId: null,
  girlsWardenStaffId: null,
  associateDswStaffId: null,
  dswStaffId: null,
});

function mergePolicy(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const roles = {};
  for (const r of AUTHORITY_ROLES) {
    const def = DEFAULT_WORKFLOW_POLICY.roles[r];
    const override = src.roles?.[r] || {};
    roles[r] = {
      canApprove: typeof override.canApprove === 'boolean' ? override.canApprove : def.canApprove,
      canReject: typeof override.canReject === 'boolean' ? override.canReject : def.canReject,
      canEscalate: typeof override.canEscalate === 'boolean' ? override.canEscalate : def.canEscalate,
      escalationTargets: Array.isArray(override.escalationTargets)
        ? override.escalationTargets.filter((t) => AUTHORITY_ROLES.includes(t) && t !== r)
        : [...def.escalationTargets],
      isFinalApprover:
        typeof override.isFinalApprover === 'boolean' ? override.isFinalApprover : def.isFinalApprover,
    };
  }
  const initialStage = AUTHORITY_ROLES.includes(src.initialStage)
    ? src.initialStage
    : DEFAULT_WORKFLOW_POLICY.initialStage;
  const categoryOverrides = {
    ...DEFAULT_WORKFLOW_POLICY.categoryOverrides,
    ...(src.categoryOverrides && typeof src.categoryOverrides === 'object' ? src.categoryOverrides : {}),
  };
  return {
    initialStage,
    roles,
    categoryOverrides,
    allowWardenSelfDutyUpdate:
      typeof src.allowWardenSelfDutyUpdate === 'boolean'
        ? src.allowWardenSelfDutyUpdate
        : DEFAULT_WORKFLOW_POLICY.allowWardenSelfDutyUpdate,
  };
}

function mergeAuthorities(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    boysWardenStaffId: src.boysWardenStaffId || null,
    girlsWardenStaffId: src.girlsWardenStaffId || null,
    associateDswStaffId: src.associateDswStaffId || null,
    dswStaffId: src.dswStaffId || null,
  };
}

async function loadWorkflowPolicy(prisma) {
  if (!prisma?.institutionSetting?.findUnique) return mergePolicy(null);
  try {
    const rec = await prisma.institutionSetting.findUnique({
      where: { key: 'approval_workflow_policy' },
    });
    return mergePolicy(rec?.value);
  } catch {
    return mergePolicy(null);
  }
}

async function loadResponsibleAuthorities(prisma) {
  if (!prisma?.institutionSetting?.findUnique) return mergeAuthorities(null);
  try {
    const rec = await prisma.institutionSetting.findUnique({
      where: { key: 'responsible_authorities' },
    });
    return mergeAuthorities(rec?.value);
  } catch {
    return mergeAuthorities(null);
  }
}

/**
 * Evaluates what actions an authority role can perform on a specific request.
 */
function getRolePermissionsForRequest(policy, authorityRole, category) {
  const roleCfg = policy?.roles?.[authorityRole] || DEFAULT_WORKFLOW_POLICY.roles.WARDEN;
  const catOverride = category ? policy?.categoryOverrides?.[category] : null;
  const allowedFinalRoles = Array.isArray(catOverride?.finalApproverRoles)
    ? catOverride.finalApproverRoles
    : null;
  const canGiveFinalApproval =
    roleCfg.canApprove &&
    roleCfg.isFinalApprover &&
    (!allowedFinalRoles || allowedFinalRoles.includes(authorityRole));

  return {
    canApprove: Boolean(canGiveFinalApproval),
    canReject: Boolean(roleCfg.canReject),
    canEscalate: Boolean(roleCfg.canEscalate && roleCfg.escalationTargets?.length > 0),
    escalationTargets: roleCfg.escalationTargets || [],
    requiresHigherApproval: Boolean(
      catOverride?.requireAdditionalApproval &&
        allowedFinalRoles &&
        !allowedFinalRoles.includes(authorityRole)
    ),
  };
}

/**
 * Resolves the SINGLE explicitly assigned responsible staff member for a target authority role.
 * NEVER broadcasts to all wardens as a fallback. Returns null when unassigned.
 */
async function resolveResponsibleStaff(prisma, targetRole, student = null) {
  if (!prisma?.staff) return null;
  const authorities = await loadResponsibleAuthorities(prisma);
  const gender = String(student?.gender || '').toUpperCase();

  let explicitStaffId = null;
  let fallbackCode = null;
  if (targetRole === 'WARDEN') {
    if (gender === 'FEMALE') {
      explicitStaffId = authorities.girlsWardenStaffId;
      fallbackCode = 'WRD-GIRLS';
    } else if (gender === 'MALE') {
      explicitStaffId = authorities.boysWardenStaffId;
      fallbackCode = 'WRD-BOYS';
    } else {
      explicitStaffId = authorities.boysWardenStaffId || authorities.girlsWardenStaffId;
    }
  } else if (targetRole === 'ASSOCIATE_DSW') {
    explicitStaffId = authorities.associateDswStaffId;
    fallbackCode = 'ADSW-01';
  } else if (targetRole === 'DSW') {
    explicitStaffId = authorities.dswStaffId;
    fallbackCode = 'DSW-01';
  }

  try {
    if (explicitStaffId && prisma.staff.findFirst) {
      const explicit = await prisma.staff.findFirst({
        where: {
          id: explicitStaffId,
          deletedAt: null,
          user: { isActive: true, deletedAt: null },
        },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      });
      if (explicit) return explicit;
    }
    if (fallbackCode && prisma.staff.findFirst) {
      const official = await prisma.staff.findFirst({
        where: {
          employeeCode: fallbackCode,
          deletedAt: null,
          user: { role: 'WARDEN', isActive: true, deletedAt: null },
        },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      });
      if (official) return official;
    }
  } catch {
    return null;
  }
  return null;
}

/**
 * Formats a permanent approval history entry list cleanly for API responses.
 */
function formatApprovalHistory(approvals = []) {
  return (approvals || []).map((a) => ({
    id: a.id,
    stage: a.stage,
    decision: a.decision,
    action: a.action || a.decision,
    actorRole: a.actorRole || a.stage,
    actorName: a.actor?.fullName || null,
    fromStatus: a.fromStatus || null,
    toStatus: a.toStatus || null,
    remarks: a.remarks || null,
    assignedNextStaffId: a.assignedNextStaffId || null,
    assignedNextRole: a.assignedNextRole || null,
    timestamp: a.decidedAt || a.createdAt,
  }));
}

/**
 * Summarizes approval decisions for the Google Sheets OUT/IN QR scan mirror columns (N:S).
 */
function summarizeApprovalsForSheet(approvals = [], outpassStatus = '') {
  const pickLast = (stage) => {
    const matches = (approvals || []).filter((a) => a.stage === stage);
    if (!matches.length) return '';
    const last = matches[matches.length - 1];
    const who = last.actor?.fullName ? ` (${last.actor.fullName})` : '';
    const reason = last.remarks ? ` - ${last.remarks}` : '';
    return `${last.action || last.decision}${who}${reason}`.slice(0, 240);
  };

  const escalations = (approvals || [])
    .filter((a) => a.action === 'ESCALATED' || a.action === 'REQUEST_WARDEN_APPROVAL' || a.assignedNextRole)
    .map((a) => {
      const to = a.assignedNextRole || 'NEXT_AUTHORITY';
      const note = a.remarks ? `: ${a.remarks}` : '';
      return `${a.actorRole || a.stage} -> ${to}${note}`;
    })
    .join(' | ')
    .slice(0, 400);

  return {
    caretakerDecision: pickLast('CARETAKER'),
    wardenDecision: pickLast('WARDEN'),
    associateDswDecision: pickLast('ASSOCIATE_DSW'),
    dswDecision: pickLast('DSW'),
    escalationDetails: escalations,
    finalApprovalStatus: outpassStatus || '',
  };
}

module.exports = {
  AUTHORITY_ROLES,
  ROLE_TO_STATUS,
  STATUS_TO_ROLE,
  DEFAULT_WORKFLOW_POLICY,
  DEFAULT_RESPONSIBLE_AUTHORITIES,
  mergePolicy,
  mergeAuthorities,
  loadWorkflowPolicy,
  loadResponsibleAuthorities,
  getRolePermissionsForRequest,
  resolveResponsibleStaff,
  formatApprovalHistory,
  summarizeApprovalsForSheet,
};

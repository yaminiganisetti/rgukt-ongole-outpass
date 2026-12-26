const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  mergePolicy,
  getRolePermissionsForRequest,
  resolveResponsibleStaff,
  formatApprovalHistory,
  summarizeApprovalsForSheet,
} = require('../src/services/workflow-policy.service');
const {
  canTransition,
  PENDING_APPROVAL_STATUSES,
  ACTIVE_OUTPASS_STATUSES,
} = require('../src/services/outpass-state.service');
const { getStaffAuthorityRole } = require('../src/config/authorizedWardens');
const { buildRow } = require('../src/services/googleSheets');

describe('Multi-Level Approval Workflow Policy & Transitions', () => {
  it('maps staff employee codes to distinct authority roles', () => {
    assert.equal(getStaffAuthorityRole({ employeeCode: 'CT-123456' }), 'CARETAKER');
    assert.equal(getStaffAuthorityRole({ employeeCode: 'WRD-BOYS' }), 'WARDEN');
    assert.equal(getStaffAuthorityRole({ employeeCode: 'WRD-GIRLS' }), 'WARDEN');
    assert.equal(getStaffAuthorityRole({ employeeCode: 'ADSW-01' }), 'ASSOCIATE_DSW');
    assert.equal(getStaffAuthorityRole({ employeeCode: 'DSW-01' }), 'DSW');
  });

  it('supports configurable approve/reject/escalate permissions and category overrides', () => {
    const policy = mergePolicy(null);
    const ctDay = getRolePermissionsForRequest(policy, 'CARETAKER', 'DAY_PASS');
    assert.equal(ctDay.canApprove, true);
    assert.equal(ctDay.canReject, true);
    assert.equal(ctDay.canEscalate, true);
    assert.deepEqual(ctDay.escalationTargets, ['WARDEN']);

    // Emergency pass requires higher approval under default policy
    const ctEmergency = getRolePermissionsForRequest(policy, 'CARETAKER', 'EMERGENCY_PASS');
    assert.equal(ctEmergency.canApprove, false);
    assert.equal(ctEmergency.requiresHigherApproval, true);
    assert.equal(ctEmergency.canEscalate, true);

    const wEmergency = getRolePermissionsForRequest(policy, 'WARDEN', 'EMERGENCY_PASS');
    assert.equal(wEmergency.canApprove, true);
    assert.deepEqual(wEmergency.escalationTargets, ['ASSOCIATE_DSW', 'DSW']);

    const dsw = getRolePermissionsForRequest(policy, 'DSW', 'EMERGENCY_PASS');
    assert.equal(dsw.canApprove, true);
    assert.equal(dsw.canEscalate, false);
  });

  it('allows valid multi-level transitions and blocks skipping/invalid terminal transitions', () => {
    assert.ok(PENDING_APPROVAL_STATUSES.includes('CARETAKER_PENDING'));
    assert.ok(PENDING_APPROVAL_STATUSES.includes('ASSOCIATE_DSW_PENDING'));
    assert.ok(PENDING_APPROVAL_STATUSES.includes('DSW_PENDING'));
    assert.ok(ACTIVE_OUTPASS_STATUSES.includes('QR_GENERATED'));

    assert.equal(canTransition('SUBMITTED', 'CARETAKER_PENDING'), true);
    assert.equal(canTransition('CARETAKER_PENDING', 'WARDEN_PENDING'), true);
    assert.equal(canTransition('CARETAKER_PENDING', 'REJECTED'), true);
    assert.equal(canTransition('WARDEN_PENDING', 'ASSOCIATE_DSW_PENDING'), true);
    assert.equal(canTransition('WARDEN_PENDING', 'DSW_PENDING'), true);
    assert.equal(canTransition('ASSOCIATE_DSW_PENDING', 'DSW_PENDING'), true);
    assert.equal(canTransition('DSW_PENDING', 'APPROVED'), true);
    assert.equal(canTransition('APPROVED', 'QR_GENERATED'), true);
    assert.equal(canTransition('QR_GENERATED', 'OUTSIDE_CAMPUS'), true);

    // Invalid transitions blocked
    assert.equal(canTransition('REJECTED', 'APPROVED'), false);
    assert.equal(canTransition('REJECTED', 'QR_GENERATED'), false);
    assert.equal(canTransition('CARETAKER_PENDING', 'QR_GENERATED'), false);
    assert.equal(canTransition('CARETAKER_PENDING', 'OUTSIDE_CAMPUS'), false);
  });

  it('routes strictly to the single explicitly assigned responsible authority and never broadcasts', async () => {
    const fakePrisma = {
      institutionSetting: {
        findUnique: async () => ({
          key: 'responsible_authorities',
          value: {
            boysWardenStaffId: 'staff-boys-1',
            girlsWardenStaffId: null,
            associateDswStaffId: 'staff-adsw-1',
            dswStaffId: null,
          },
        }),
      },
      staff: {
        findFirst: async ({ where }) => {
          if (where.id === 'staff-boys-1') return { id: 'staff-boys-1', userId: 'u-boys', user: { fullName: 'Boys Warden' } };
          if (where.id === 'staff-adsw-1') return { id: 'staff-adsw-1', userId: 'u-adsw', user: { fullName: 'Associate DSW' } };
          return null;
        },
      },
    };

    const boys = await resolveResponsibleStaff(fakePrisma, 'WARDEN', { gender: 'MALE' });
    assert.equal(boys?.id, 'staff-boys-1');

    // No girls warden configured and no fallback -> returns null (so Admin is notified instead of broadcasting!)
    const girls = await resolveResponsibleStaff(fakePrisma, 'WARDEN', { gender: 'FEMALE' });
    assert.equal(girls, null);

    const adsw = await resolveResponsibleStaff(fakePrisma, 'ASSOCIATE_DSW', { gender: 'MALE' });
    assert.equal(adsw?.id, 'staff-adsw-1');

    const dsw = await resolveResponsibleStaff(fakePrisma, 'DSW', { gender: 'MALE' });
    assert.equal(dsw, null);
  });

  it('formats permanent approval history and Google Sheets columns N:S accurately', () => {
    const now = new Date('2026-12-26T10:00:00.000Z');
    const approvals = [
      {
        id: 'a1',
        stage: 'CARETAKER',
        decision: 'PENDING',
        action: 'REQUEST_WARDEN_APPROVAL',
        actorRole: 'CARETAKER',
        actor: { fullName: 'Ramesh CT' },
        fromStatus: 'CARETAKER_PENDING',
        toStatus: 'WARDEN_PENDING',
        remarks: 'Needs warden check',
        assignedNextRole: 'WARDEN',
        decidedAt: now,
      },
      {
        id: 'a2',
        stage: 'WARDEN',
        decision: 'APPROVED',
        action: 'APPROVED',
        actorRole: 'WARDEN',
        actor: { fullName: 'Boys Hostel Warden' },
        fromStatus: 'WARDEN_PENDING',
        toStatus: 'APPROVED',
        remarks: 'Parent confirmed',
        decidedAt: now,
      },
    ];

    const history = formatApprovalHistory(approvals);
    assert.equal(history.length, 2);
    assert.equal(history[0].action, 'REQUEST_WARDEN_APPROVAL');
    assert.equal(history[0].assignedNextRole, 'WARDEN');

    const summary = summarizeApprovalsForSheet(approvals, 'APPROVED');
    assert.match(summary.caretakerDecision, /REQUEST_WARDEN_APPROVAL/);
    assert.match(summary.wardenDecision, /APPROVED/);
    assert.match(summary.escalationDetails, /CARETAKER -> WARDEN/);
    assert.equal(summary.finalApprovalStatus, 'APPROVED');

    const row = buildRow({
      outpassId: 'CP-2026-001',
      studentId: 'stu-1',
      studentName: 'Aarav',
      registerNumber: 'O220001',
      department: 'CSE',
      reason: 'Home visit',
      fromDate: now,
      toDate: now,
      status: 'OUT STUDENT',
      appliedAt: now,
      approvedBy: 'Boys Hostel Warden',
      outTime: now,
      ...summary,
    });
    assert.equal(row.length, 19); // Columns A..S
    assert.equal(row[13], summary.caretakerDecision); // N
    assert.equal(row[14], summary.wardenDecision); // O
    assert.equal(row[18], 'APPROVED'); // S
  });
});

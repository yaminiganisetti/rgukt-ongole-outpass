process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');
const {
  canTransition,
  assertTransition,
  buildTimeline,
} = require('../src/services/outpass-state.service');

function createMockPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    students: new Map(),
    parents: new Map(),
    staff: new Map(),
    staffAssignments: [],
    outpassRequests: new Map(),
    digitalPasses: new Map(),
    outpassExtensions: new Map(),
    notifications: new Map(),
    auditLogs: [],
    institutionSettings: [
      {
        key: 'parent_approval_policy',
        value: { timeoutHours: 12, autoApproveOnTimeout: false },
      },
      {
        key: 'curfew_policy',
        value: { defaultCurfew: '21:00', dayPassMaxHours: 10, requireParentForAll: true },
      },
    ],
    holidays: [
      {
        id: 'hol-1',
        name: 'Republic Day',
        startDate: new Date('2027-01-26T00:00:00.000Z'),
        endDate: new Date('2027-01-26T00:00:00.000Z'),
        isActive: true,
      },
    ],
  };

  function hydrateStudent(s) {
    if (!s) return null;
    const u = state.users.get(s.userId);
    const guardianLinks = (s.guardianLinks || []).map((gl) => {
      const parent = state.parents.get(gl.parentUserId);
      const pu = parent ? state.users.get(parent.userId) : null;
      return {
        ...gl,
        parent: parent ? { ...parent, user: pu ? { ...pu } : null } : null,
      };
    });
    return { ...s, user: u ? { ...u } : null, guardianLinks };
  }

  function hydrateOutpass(o) {
    if (!o) return null;
    const student = [...state.students.values()].find((s) => s.id === o.studentId);
    const pass = [...state.digitalPasses.values()].find((p) => p.requestId === o.id) || null;
    const extensions = [...state.outpassExtensions.values()].filter((e) => e.requestId === o.id);
    return {
      ...o,
      student: hydrateStudent(student),
      hostelBlock: student?.hostelBlock || null,
      approvals: [],
      digitalPass: pass ? { ...pass } : null,
      extensions: extensions.map((e) => ({ ...e, decidedBy: null })),
      movementLogs: [],
    };
  }

  function matchOutpass(o, where = {}) {
    if (where.studentId && o.studentId !== where.studentId) return false;
    if (where.deletedAt === null && o.deletedAt !== null) return false;
    if (where.status) {
      if (typeof where.status === 'string' && o.status !== where.status) return false;
      if (where.status.in && !where.status.in.includes(o.status)) return false;
    }
    if (where.category && o.category !== where.category) return false;
    if (where.isUnassigned !== undefined && o.isUnassigned !== where.isUnassigned) return false;
    if (where.OR) {
      const ok = where.OR.some((c) => {
        if (c.requestCode?.contains) return o.requestCode.toLowerCase().includes(c.requestCode.contains.toLowerCase());
        if (c.destination?.contains) return o.destination.toLowerCase().includes(c.destination.contains.toLowerCase());
        if (c.reason?.contains) return o.reason.toLowerCase().includes(c.reason.contains.toLowerCase());
        if (c.hostelBlockId?.in) return c.hostelBlockId.in.includes(o.hostelBlockId);
        if (Object.prototype.hasOwnProperty.call(c, 'hostelBlockId') && c.hostelBlockId === null) {
          return o.hostelBlockId == null;
        }
        return false;
      });
      if (!ok) return false;
    }
    if (where.AND) {
      for (const cond of where.AND) {
        if (cond.departureAt?.lt && !(o.departureAt < cond.departureAt.lt)) return false;
        if (cond.expectedReturnAt?.gt && !(o.expectedReturnAt > cond.expectedReturnAt.gt)) return false;
      }
    }
    return true;
  }

  const prisma = {
    _state: state,
    $queryRaw: async () => [{ ok: 1 }],
    $transaction: async (fn) => fn(prisma),
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return state.users.get(where.id) || null;
        if (where.email) return [...state.users.values()].find((u) => u.email === where.email) || null;
        return null;
      },
      findMany: async ({ where = {} }) =>
        [...state.users.values()].filter(
          (u) => (!where.role || u.role === where.role) && (where.isActive === undefined || u.isActive === where.isActive) && !u.deletedAt
        ),
      update: async ({ where, data }) => {
        const u = state.users.get(where.id);
        Object.assign(u, data, { updatedAt: new Date() });
        return { ...u };
      },
    },
    session: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), revokedAt: null, createdAt: new Date(), ...data };
        state.sessions.set(rec.id, rec);
        return { ...rec };
      },
      findUnique: async ({ where, include }) => {
        const s = where.id
          ? state.sessions.get(where.id)
          : [...state.sessions.values()].find((x) => x.refreshTokenHash === where.refreshTokenHash);
        if (!s) return null;
        return { ...s, ...(include?.user ? { user: state.users.get(s.userId) || null } : {}) };
      },
    },
    student: {
      findUnique: async ({ where }) => {
        let s = null;
        if (where.userId) s = [...state.students.values()].find((x) => x.userId === where.userId) || null;
        else if (where.rollNumber) s = [...state.students.values()].find((x) => x.rollNumber === where.rollNumber) || null;
        else if (where.id) s = state.students.get(where.id) || null;
        return hydrateStudent(s);
      },
      update: async ({ where, data }) => {
        const s = [...state.students.values()].find((x) => x.id === where.id);
        Object.assign(s, data, { updatedAt: new Date() });
        return { ...s };
      },
    },
    parent: {
      findUnique: async ({ where }) => state.parents.get(where.userId) || null,
    },
    staff: {
      findUnique: async ({ where }) => {
        const sf = state.staff.get(where.userId) || [...state.staff.values()].find((x) => x.id === where.id) || null;
        if (!sf) return null;
        const assigns = state.staffAssignments
          .filter((a) => a.isActive && (a.staffId === sf.id || a.staff?.userId === sf.userId))
          .map((a) => ({ ...a, hostelBlock: { id: a.hostelBlockId, code: 'BH-1', name: 'Block 1', curfewTime: '21:00' } }));
        return { ...sf, user: state.users.get(sf.userId) || null, assignments: assigns };
      },
      update: async ({ where, data }) => {
        const sf = [...state.staff.values()].find((x) => x.id === where.id);
        Object.assign(sf, data);
        return { ...sf };
      },
      count: async ({ where = {} }) =>
        [...state.staff.values()].filter((sf) => !sf.deletedAt && (where.isOnDuty === undefined || sf.isOnDuty === where.isOnDuty)).length,
    },
    wardenDutyLog: {
      create: async ({ data }) => {
        if (!state.wardenDutyLogs) state.wardenDutyLogs = [];
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.wardenDutyLogs.push(rec);
        return rec;
      },
      findMany: async ({ where = {} }) =>
        (state.wardenDutyLogs || []).filter((l) => !where.staffId || l.staffId === where.staffId).reverse(),
    },
    staffAssignment: {
      findMany: async ({ where }) =>
        state.staffAssignments
          .filter((a) => a.hostelBlockId === where.hostelBlockId && a.isActive === where.isActive)
          .map((a) => {
            const sf = state.staff.get(a.staff?.userId);
            return { ...a, staff: sf ? { ...sf, user: state.users.get(sf.userId) } : a.staff };
          }),
    },
    institutionSetting: {
      findMany: async ({ where }) =>
        state.institutionSettings.filter((s) => !where?.key?.in || where.key.in.includes(s.key)),
    },
    holiday: {
      findMany: async ({ where }) =>
        state.holidays.filter(
          (h) => h.isActive && h.startDate <= where.startDate.lte && h.endDate >= where.endDate.gte
        ),
    },
    outpassRequest: {
      create: async ({ data }) => {
        const rec = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          parentRespondedAt: null,
          wardenRespondedAt: null,
          cancelledAt: null,
          cancellationReason: null,
          completedAt: null,
          emergencyOverride: false,
          ...data,
        };
        state.outpassRequests.set(rec.id, rec);
        return hydrateOutpass(rec);
      },
      findFirst: async ({ where }) => {
        const found = [...state.outpassRequests.values()].find((o) => matchOutpass(o, where));
        return found ? hydrateOutpass(found) : null;
      },
      findUnique: async ({ where }) => {
        const o = state.outpassRequests.get(where.id);
        return o ? hydrateOutpass(o) : null;
      },
      count: async ({ where }) =>
        [...state.outpassRequests.values()].filter((o) => matchOutpass(o, where)).length,
      findMany: async ({ where, skip = 0, take = 15 }) =>
        [...state.outpassRequests.values()]
          .filter((o) => matchOutpass(o, where))
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(skip, skip + take)
          .map(hydrateOutpass),
      update: async ({ where, data }) => {
        const o = state.outpassRequests.get(where.id);
        Object.assign(o, data, { updatedAt: new Date() });
        return hydrateOutpass(o);
      },
    },
    digitalPass: {
      update: async ({ where, data }) => {
        const p = [...state.digitalPasses.values()].find((x) => x.id === where.id);
        Object.assign(p, data, { updatedAt: new Date() });
        return { ...p };
      },
    },
    outpassExtension: {
      create: async ({ data }) => {
        const rec = {
          id: crypto.randomUUID(),
          createdAt: new Date(),
          updatedAt: new Date(),
          approvedReturnAt: null,
          decidedByUserId: null,
          decisionRemarks: null,
          decidedAt: null,
          ...data,
        };
        state.outpassExtensions.set(rec.id, rec);
        return { ...rec };
      },
    },
    notification: {
      create: async ({ data }) => {
        const rec = {
          id: crypto.randomUUID(),
          isRead: false,
          readAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.notifications.set(rec.id, rec);
        return { ...rec };
      },
      count: async ({ where }) =>
        [...state.notifications.values()].filter(
          (n) => n.userId === where.userId && (where.isRead === undefined || n.isRead === where.isRead)
        ).length,
      findMany: async ({ where, skip = 0, take = 20 }) =>
        [...state.notifications.values()]
          .filter(
            (n) => n.userId === where.userId && (where.isRead === undefined || n.isRead === where.isRead)
          )
          .sort((a, b) => b.createdAt - a.createdAt)
          .slice(skip, skip + take),
      findUnique: async ({ where }) => state.notifications.get(where.id) || null,
      update: async ({ where, data }) => {
        const n = state.notifications.get(where.id);
        Object.assign(n, data);
        return { ...n };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const n of state.notifications.values()) {
          if (n.userId === where.userId && (where.isRead === undefined || n.isRead === where.isRead)) {
            Object.assign(n, data);
            count += 1;
          }
        }
        return { count };
      },
    },
    auditLog: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.auditLogs.push(rec);
        return rec;
      },
    },
  };

  return prisma;
}

describe('CampusPass Phase 2 - State Machine', () => {
  it('enforces valid and invalid outpass status transitions', () => {
    assert.equal(canTransition('SUBMITTED', 'PARENT_PENDING'), true);
    assert.equal(canTransition('PARENT_PENDING', 'WARDEN_PENDING'), true);
    assert.equal(canTransition('WARDEN_PENDING', 'APPROVED'), true);
    assert.equal(canTransition('APPROVED', 'OUTSIDE_CAMPUS'), true);
    assert.equal(canTransition('OUTSIDE_CAMPUS', 'RETURNED'), true);
    assert.equal(canTransition('RETURNED', 'COMPLETED'), true);

    assert.equal(canTransition('PARENT_PENDING', 'APPROVED'), false);
    assert.equal(canTransition('COMPLETED', 'CANCELLED'), false);
    assert.equal(canTransition('REJECTED', 'APPROVED'), false);
    assert.throws(() => assertTransition('REJECTED', 'APPROVED'));
  });

  it('builds a 6-stage student timeline with terminal error handling', () => {
    const timeline = buildTimeline({
      status: 'WARDEN_PENDING',
      createdAt: new Date(),
      submittedAt: new Date(),
    });
    assert.equal(timeline.length, 6);
    assert.equal(timeline[0].state, 'DONE');
    assert.equal(timeline[1].state, 'CURRENT');
    assert.equal(timeline[2].state, 'UPCOMING');
  });
});

describe('CampusPass Phase 2 - Student Outpass APIs', () => {
  let prisma;
  let app;
  let pwdHash;
  let s1UserId;
  let s2UserId;
  let parentUserId;
  let wardenUserId;

  before(async () => {
    pwdHash = await hashPassword('Pass@2026!');
  });

  beforeEach(() => {
    prisma = createMockPrisma();
    s1UserId = crypto.randomUUID();
    s2UserId = crypto.randomUUID();
    parentUserId = crypto.randomUUID();
    wardenUserId = crypto.randomUUID();

    for (const u of [
      { id: s1UserId, email: 's1@example.edu', fullName: 'Student One', role: 'STUDENT' },
      { id: s2UserId, email: 's2@example.edu', fullName: 'Student Two', role: 'STUDENT' },
      { id: parentUserId, email: 'p1@example.edu', fullName: 'Parent One', role: 'PARENT' },
      { id: wardenUserId, email: 'w1@example.edu', fullName: 'Warden One', role: 'WARDEN' },
    ]) {
      prisma._state.users.set(u.id, {
        ...u,
        phone: '9000000000',
        passwordHash: pwdHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        deletedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    prisma._state.parents.set(parentUserId, { id: 'par-1', userId: parentUserId, deletedAt: null });
    prisma._state.staff.set(wardenUserId, { id: 'stf-1', userId: wardenUserId, employeeCode: 'WRD-1', isOnDuty: true, deletedAt: null });
    prisma._state.staffAssignments.push({
      id: 'sa-1',
      staffId: 'stf-1',
      hostelBlockId: 'blk-1',
      isActive: true,
      staff: { userId: wardenUserId },
    });

    const block = { id: 'blk-1', code: 'BH-1', name: 'Block 1', curfewTime: '21:00' };
    prisma._state.students.set('stu-1', {
      id: 'stu-1',
      userId: s1UserId,
      rollNumber: 'O220001',
      departmentName: 'CSE',
      academicYear: 'E3',
      hostelBlockId: 'blk-1',
      hostelBlock: block,
      hostelRoom: { id: 'rm-1', roomNumber: '204', floorNumber: 2 },
      emergencyContact: '9000000004',
      homeAddress: '12 Sample Road',
      isOutsideCampus: false,
      deletedAt: null,
      guardianLinks: [{ id: 'gl-1', relation: 'FATHER', isPrimary: true, isVerified: true, isActive: true, parentUserId }],
    });
    // Student 2 has NO verified guardian link
    prisma._state.students.set('stu-2', {
      id: 'stu-2',
      userId: s2UserId,
      rollNumber: 'S220002',
      departmentName: 'ECE',
      academicYear: 'E2',
      hostelBlockId: 'blk-1',
      hostelBlock: block,
      hostelRoom: { id: 'rm-2', roomNumber: '205', floorNumber: 2 },
      emergencyContact: '9000000099',
      homeAddress: '34 Demo Street',
      isOutsideCampus: false,
      deletedAt: null,
      guardianLinks: [],
    });

    app = createApp({ prisma });
  });

  async function login(email) {
    const res = await request(app).post('/api/auth/login').send({ email, password: 'Pass@2026!' });
    assert.equal(res.status, 200);
    return res.body.data.accessToken;
  }

  function futureISO(hoursFromNow) {
    return new Date(Date.now() + hoursFromNow * 60 * 60 * 1000).toISOString();
  }

  it('submits a valid outpass directly to WARDEN_PENDING, notifies student & warden, and writes audit log', async () => {
    const token = await login('s1@example.edu');
    const res = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        category: 'WEEKEND_PASS',
        reason: 'Visiting parents for a family gathering',
        destination: 'Vijayawada',
        departureAt: futureISO(24),
        expectedReturnAt: futureISO(72),
        emergencyContact: '9876543210',
        idCardFrontUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        idCardBackUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        remarks: 'Leaving by afternoon bus',
      });

    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, 'WARDEN_PENDING');
    assert.equal(res.body.data.hasIdCard, true);
    assert.equal(res.body.data.idCardFrontUrl, undefined); // stripped from create/list summary
    assert.equal(res.body.data.timeline.length, 6);
    assert.match(res.body.data.requestCode, /^CP-\d{4}-/);

    // Detail endpoint includes ID card photos for owning student
    const detailRes = await request(app)
      .get(`/api/outpasses/${res.body.data.id}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.idCardFrontUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    assert.equal(detailRes.body.data.idCardBackUrl, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');

    // Invalid ID card data URL rejected
    const badImg = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${token}`)
      .send({
        category: 'OVERNIGHT_PASS',
        reason: 'Testing invalid ID card payload rejection',
        destination: 'Ongole Town',
        departureAt: futureISO(96),
        expectedReturnAt: futureISO(120),
        emergencyContact: '9876543210',
        idCardFrontUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      });
    assert.equal(badImg.status, 400);

    // Check audit log never stores raw base64 ID card payload
    const submitAudit = prisma._state.auditLogs.find((a) => a.action === 'OUTPASS_SUBMITTED');
    assert.equal(submitAudit.newValues.hasIdCardFront, true);
    assert.equal(submitAudit.newValues.idCardFrontUrl, undefined);

    // Check notifications created for student & warden
    const studentNotifs = [...prisma._state.notifications.values()].filter((n) => n.userId === s1UserId);
    const wardenNotifs = [...prisma._state.notifications.values()].filter((n) => n.userId === wardenUserId);
    assert.equal(studentNotifs.length, 1);
    assert.equal(wardenNotifs.length, 1);
    assert.equal(prisma._state.auditLogs.some((a) => a.action === 'OUTPASS_SUBMITTED'), true);
  });

  it('escalates unassigned requests to Admin when no warden is on duty, then alerts warden on Duty ON', async () => {
    const adminUserId = crypto.randomUUID();
    prisma._state.users.set(adminUserId, {
      id: adminUserId,
      email: 'admin@example.edu',
      fullName: 'Chief Admin',
      role: 'ADMIN',
      passwordHash: pwdHash,
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      deletedAt: null,
    });
    // Mark warden OFF DUTY
    prisma._state.staff.get(wardenUserId).isOnDuty = false;

    const s1Token = await login('s1@example.edu');
    const applyRes = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'OVERNIGHT_PASS',
        reason: 'Going home while warden is off duty',
        destination: 'Vijayawada',
        departureAt: futureISO(24),
        expectedReturnAt: futureISO(72),
        emergencyContact: '9876543210',
      });
    assert.equal(applyRes.status, 201);
    assert.equal(applyRes.body.data.isUnassigned, true);

    // Off-duty warden must NOT receive direct request notification; Admin MUST receive escalation alert
    const allNotifs = [...prisma._state.notifications.values()];
    assert.equal(allNotifs.some((n) => n.userId === wardenUserId && n.eventType === 'WARDEN_APPROVAL_REQUESTED'), false);
    assert.equal(allNotifs.some((n) => n.userId === adminUserId && n.eventType === 'WARDEN_UNAVAILABLE_ESCALATION'), true);

    // Warden toggles ON DUTY -> receives waiting unassigned requests alert + duty log recorded
    const wToken = await login('w1@example.edu');
    const dutyOnRes = await request(app)
      .patch('/api/warden/duty')
      .set('Authorization', `Bearer ${wToken}`)
      .send({ isOnDuty: true, note: 'Evening shift started' });
    assert.equal(dutyOnRes.status, 200);
    assert.equal(dutyOnRes.body.data.isOnDuty, true);
    assert.equal(dutyOnRes.body.data.dutyLogs.length, 1);
    assert.equal(
      [...prisma._state.notifications.values()].some(
        (n) => n.userId === wardenUserId && n.eventType === 'UNASSIGNED_REQUESTS_WAITING'
      ),
      true
    );
  });

  it('enforces date, duration, curfew, guardian, and overlap rules', async () => {
    const s1Token = await login('s1@example.edu');
    const s2Token = await login('s2@example.edu');

    // Return before departure -> 400
    const badRange = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'OVERNIGHT_PASS',
        reason: 'Return before departure test case',
        destination: 'Guntur',
        departureAt: futureISO(48),
        expectedReturnAt: futureISO(24),
        emergencyContact: '9876543210',
      });
    assert.equal(badRange.status, 400);

    // Day pass past curfew (15:00 IST -> 22:30 IST = 7.5h, past 21:00 curfew) -> 400
    const depAfternoon = new Date('2027-02-10T09:30:00.000Z'); // 15:00 IST
    const retLate = new Date('2027-02-10T17:00:00.000Z'); // 22:30 IST
    const curfewFail = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'DAY_PASS',
        reason: 'Checking late curfew validation rule',
        destination: 'Ongole Town',
        departureAt: depAfternoon.toISOString(),
        expectedReturnAt: retLate.toISOString(),
        emergencyContact: '9876543210',
      });
    assert.equal(curfewFail.status, 400);
    assert.equal(curfewFail.body.error.code, 'CURFEW_VIOLATION');

    // Day pass exceeding max duration (08:00 IST -> 20:00 IST = 12h > 10h limit) -> 400
    const depMorning = new Date('2027-02-10T02:30:00.000Z'); // 08:00 IST
    const retEvening = new Date('2027-02-10T14:30:00.000Z'); // 20:00 IST
    const durFail = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'DAY_PASS',
        reason: 'Checking max day pass duration limit',
        destination: 'Ongole Market',
        departureAt: depMorning.toISOString(),
        expectedReturnAt: retEvening.toISOString(),
        emergencyContact: '9876543210',
      });
    assert.equal(durFail.status, 400);
    assert.equal(durFail.body.error.code, 'DAY_PASS_DURATION_EXCEEDED');

    // Student without guardian CAN submit normal or emergency outpass directly to WARDEN_PENDING
    const emergencyOk = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s2Token}`)
      .send({
        category: 'EMERGENCY_PASS',
        reason: 'Urgent hospital emergency consultation required',
        destination: 'City General Hospital',
        departureAt: futureISO(1),
        expectedReturnAt: futureISO(12),
        emergencyContact: '9876543210',
      });
    assert.equal(emergencyOk.status, 201);
    assert.equal(emergencyOk.body.data.status, 'WARDEN_PENDING');
    assert.equal(emergencyOk.body.data.isEmergency, true);
    assert.ok([...prisma._state.notifications.values()].some((n) => n.userId === wardenUserId));

    // Overlapping outpass rejected -> 409
    const overlap = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s2Token}`)
      .send({
        category: 'EMERGENCY_PASS',
        reason: 'Duplicate overlapping emergency request',
        destination: 'City Clinic',
        departureAt: futureISO(2),
        expectedReturnAt: futureISO(8),
        emergencyContact: '9876543210',
      });
    assert.equal(overlap.status, 409);
    assert.equal(overlap.body.error.code, 'OVERLAPPING_OUTPASS');
  });

  it('enforces ownership on /api/outpasses/:id and cancellation revokes active pass', async () => {
    const s1Token = await login('s1@example.edu');
    const s2Token = await login('s2@example.edu');

    const created = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'WEEKEND_PASS',
        reason: 'Visiting home for weekend rest',
        destination: 'Vijayawada',
        departureAt: futureISO(24),
        expectedReturnAt: futureISO(72),
        emergencyContact: '9876543210',
      });
    const outpassId = created.body.data.id;

    // Another student gets 403
    const otherView = await request(app)
      .get(`/api/outpasses/${outpassId}`)
      .set('Authorization', `Bearer ${s2Token}`);
    assert.equal(otherView.status, 403);

    const otherCancel = await request(app)
      .post(`/api/outpasses/${outpassId}/cancel`)
      .set('Authorization', `Bearer ${s2Token}`)
      .send({ reason: 'Unauthorized attempt' });
    assert.equal(otherCancel.status, 403);

    // Simulate approved pass issued before exit
    prisma._state.outpassRequests.get(outpassId).status = 'APPROVED';
    prisma._state.digitalPasses.set('pass-1', {
      id: 'pass-1',
      passCode: 'PASS-0001',
      requestId: outpassId,
      studentId: 'stu-1',
      qrTokenHash: 'secret-sha256-hash-must-not-leak',
      status: 'ACTIVE',
      validFrom: new Date(),
      validUntil: new Date(Date.now() + 72 * 3600 * 1000),
      createdAt: new Date(),
    });

    // Detail response must NEVER leak qrTokenHash
    const detailRes = await request(app)
      .get(`/api/outpasses/${outpassId}`)
      .set('Authorization', `Bearer ${s1Token}`);
    assert.equal(detailRes.status, 200);
    assert.equal(detailRes.body.data.digitalPass.qrTokenHash, undefined);

    // Cancel revokes the active digital pass
    const cancelRes = await request(app)
      .post(`/api/outpasses/${outpassId}/cancel`)
      .set('Authorization', `Bearer ${s1Token}`)
      .send({ reason: 'Plans changed at home' });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.data.status, 'CANCELLED');
    assert.equal(prisma._state.digitalPasses.get('pass-1').status, 'REVOKED');
  });

  it('handles extension requests, profile contact updates, and notifications ownership', async () => {
    const s1Token = await login('s1@example.edu');
    const s2Token = await login('s2@example.edu');

    const created = await request(app)
      .post('/api/outpasses')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        category: 'WEEKEND_PASS',
        reason: 'Weekend home trip with family',
        destination: 'Vijayawada',
        departureAt: futureISO(24),
        expectedReturnAt: futureISO(48),
        emergencyContact: '9876543210',
      });
    const outpassId = created.body.data.id;

    // Cannot request extension while PARENT_PENDING
    const tooEarly = await request(app)
      .post(`/api/outpasses/${outpassId}/extension`)
      .set('Authorization', `Bearer ${s1Token}`)
      .send({ requestedReturnAt: futureISO(96), reason: 'Train delayed by two hours' });
    assert.equal(tooEarly.status, 409);

    // Move to OUTSIDE_CAMPUS and request extension
    prisma._state.outpassRequests.get(outpassId).status = 'OUTSIDE_CAMPUS';
    const extOk = await request(app)
      .post(`/api/outpasses/${outpassId}/extension`)
      .set('Authorization', `Bearer ${s1Token}`)
      .send({ requestedReturnAt: futureISO(96), reason: 'Return train delayed significantly' });
    assert.equal(extOk.status, 201);
    assert.equal(extOk.body.data.status, 'PENDING');

    // Duplicate pending extension blocked
    const extDup = await request(app)
      .post(`/api/outpasses/${outpassId}/extension`)
      .set('Authorization', `Bearer ${s1Token}`)
      .send({ requestedReturnAt: futureISO(120), reason: 'Second extension attempt here' });
    assert.equal(extDup.status, 409);
    assert.equal(extDup.body.error.code, 'EXTENSION_ALREADY_PENDING');

    // Student contact update ignores protected fields
    const patchRes = await request(app)
      .patch('/api/students/me')
      .set('Authorization', `Bearer ${s1Token}`)
      .send({
        emergencyContact: '9123456789',
        homeAddress: '99 New Updated Street, Vijayawada',
        rollNumber: 'HACKED-999',
        role: 'ADMIN',
      });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.emergencyContact, '9123456789');
    assert.equal(patchRes.body.data.rollNumber, 'O220001');

    // Notifications list + cross-user mark-read protection
    const notifRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${s1Token}`);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.data.unreadCount >= 1);
    const notifId = notifRes.body.data.items[0].id;

    const otherMark = await request(app)
      .patch(`/api/notifications/${notifId}/read`)
      .set('Authorization', `Bearer ${s2Token}`);
    assert.equal(otherMark.status, 404);

    const readAll = await request(app)
      .patch('/api/notifications/read-all')
      .set('Authorization', `Bearer ${s1Token}`);
    assert.equal(readAll.status, 200);
    assert.ok(readAll.body.data.updatedCount >= 1);
  });
});

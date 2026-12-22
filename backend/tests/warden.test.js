process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');
const { escapeCsvCell } = require('../src/services/warden.service');

function createMockPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    students: new Map(),
    parents: new Map(),
    guardianLinks: [],
    staff: new Map(),
    staffAssignments: [],
    outpassRequests: new Map(),
    approvals: [],
    digitalPasses: new Map(),
    extensions: new Map(),
    notifications: [],
    auditLogs: [],
    emergencyPolicy: { allowWardenOverride: true, requireAuditReason: true, notifyParentsImmediately: true },
  };

  function hydrateStudent(s) {
    if (!s) return null;
    const u = state.users.get(s.userId);
    const gls = state.guardianLinks
      .filter((gl) => gl.studentId === s.id && gl.isActive && gl.isVerified)
      .map((gl) => {
        const p = state.parents.get(gl.parentId);
        const pu = p ? state.users.get(p.userId) : null;
        return { ...gl, parent: p ? { ...p, user: pu ? { ...pu } : null } : null };
      });
    return {
      ...s,
      user: u ? { ...u } : null,
      hostelBlock: { id: s.hostelBlockId, code: s.hostelBlockId === 'blk-1' ? 'BH-1' : 'GH-1', name: 'Block', curfewTime: '21:00' },
      hostelRoom: { roomNumber: '204', floorNumber: 2 },
      guardianLinks: gls,
    };
  }

  function hydrateOutpass(o) {
    if (!o) return null;
    const student = hydrateStudent(state.students.get(o.studentId));
    const pass = [...state.digitalPasses.values()].find((p) => p.requestId === o.id) || null;
    const approvals = state.approvals
      .filter((a) => a.requestId === o.id)
      .map((a) => {
        const actor = state.users.get(a.actorUserId);
        return { ...a, actor: actor ? { id: actor.id, fullName: actor.fullName, role: actor.role } : null };
      });
    const extensions = [...state.extensions.values()].filter((e) => e.requestId === o.id);
    return {
      ...o,
      student,
      hostelBlock: student?.hostelBlock || null,
      approvals,
      digitalPass: pass ? { ...pass } : null,
      extensions: extensions.map((e) => ({ ...e, decidedBy: null })),
      movementLogs: [],
    };
  }

  function matchOutpass(o, where = {}) {
    if (where.deletedAt === null && o.deletedAt !== null) return false;
    if (where.id?.not && o.id === where.id.not) return false;
    if (where.studentId && o.studentId !== where.studentId) return false;
    if (where.hostelBlockId) {
      if (typeof where.hostelBlockId === 'string' && o.hostelBlockId !== where.hostelBlockId) return false;
      if (where.hostelBlockId.in && !where.hostelBlockId.in.includes(o.hostelBlockId)) return false;
    }
    if (where.status) {
      if (typeof where.status === 'string' && o.status !== where.status) return false;
      if (where.status.in && !where.status.in.includes(o.status)) return false;
    }
    if (where.isEmergency !== undefined && o.isEmergency !== where.isEmergency) return false;
    if (where.category && o.category !== where.category) return false;
    if (where.OR) {
      const ok = where.OR.some((c) => matchOutpass(o, c));
      if (!ok) return false;
    }
    if (where.AND) {
      const ok = where.AND.every((c) => matchOutpass(o, c));
      if (!ok) return false;
    }
    if (Object.prototype.hasOwnProperty.call(where, 'hostelBlockId') && where.hostelBlockId === null) {
      if (o.hostelBlockId != null) return false;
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
        return s ? hydrateStudent(s) : null;
      },
    },
    staff: {
      findUnique: async ({ where }) => {
        const sf = [...state.staff.values()].find((x) => x.userId === where.userId);
        if (!sf) return null;
        const assigns = state.staffAssignments
          .filter((a) => a.staffId === sf.id && a.isActive)
          .map((a) => ({
            ...a,
            hostelBlock: { id: a.hostelBlockId, code: 'BH-1', name: 'Block 1', curfewTime: '21:00' },
          }));
        return { ...sf, user: state.users.get(sf.userId), assignments: assigns };
      },
    },
    institutionSetting: {
      findUnique: async ({ where }) =>
        where.key === 'emergency_policy' ? { key: 'emergency_policy', value: state.emergencyPolicy } : null,
    },
    guardianLink: {
      findMany: async ({ where }) =>
        state.guardianLinks
          .filter((gl) => gl.studentId === where.studentId && gl.isActive && gl.isVerified)
          .map((gl) => ({ ...gl, parent: state.parents.get(gl.parentId) })),
    },
    outpassRequest: {
      count: async ({ where }) => [...state.outpassRequests.values()].filter((o) => matchOutpass(o, where)).length,
      findMany: async ({ where, skip = 0, take = 15 }) =>
        [...state.outpassRequests.values()]
          .filter((o) => matchOutpass(o, where))
          .slice(skip, skip + take)
          .map(hydrateOutpass),
      findUnique: async ({ where }) => {
        const o = state.outpassRequests.get(where.id);
        return o ? hydrateOutpass(o) : null;
      },
      update: async ({ where, data }) => {
        const o = state.outpassRequests.get(where.id);
        Object.assign(o, data, { updatedAt: new Date() });
        return hydrateOutpass(o);
      },
    },
    approval: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...data };
        state.approvals.push(rec);
        return rec;
      },
    },
    digitalPass: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), exitedAt: null, enteredAt: null, revokedAt: null, revokeReason: null, ...data };
        state.digitalPasses.set(rec.id, rec);
        return { ...rec };
      },
      update: async ({ where, data }) => {
        const p = state.digitalPasses.get(where.id);
        Object.assign(p, data, { updatedAt: new Date() });
        return { ...p };
      },
    },
    outpassExtension: {
      findUnique: async ({ where }) => {
        const e = state.extensions.get(where.id);
        if (!e) return null;
        return { ...e, request: hydrateOutpass(state.outpassRequests.get(e.requestId)) };
      },
      update: async ({ where, data }) => {
        const e = state.extensions.get(where.id);
        Object.assign(e, data, { updatedAt: new Date() });
        return { ...e };
      },
    },
    notification: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isRead: false, createdAt: new Date(), ...data };
        state.notifications.push(rec);
        return rec;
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

describe('CampusPass Phase 4 - Warden Approval Engine & Overrides', () => {
  let prisma;
  let app;
  let pwdHash;
  let ids;

  before(async () => {
    pwdHash = await hashPassword('Pass@2026!');
  });

  beforeEach(() => {
    prisma = createMockPrisma();
    ids = {
      wardenUser: crypto.randomUUID(),
      studentUser1: crypto.randomUUID(),
      studentUser2: crypto.randomUUID(),
      parentUser: crypto.randomUUID(),
      student1: 'stu-1',
      student2: 'stu-2',
      parent1: 'par-1',
      reqWardenPending: crypto.randomUUID(),
      reqParentPending: crypto.randomUUID(),
      reqEmergency: crypto.randomUUID(),
      reqOtherHostel: crypto.randomUUID(),
    };

    for (const u of [
      { id: ids.wardenUser, email: 'warden@example.edu', fullName: 'Warden BH1', role: 'WARDEN' },
      { id: ids.studentUser1, email: 's1@example.edu', fullName: 'Aarav', role: 'STUDENT' },
      { id: ids.studentUser2, email: 's2@example.edu', fullName: 'Meera', role: 'STUDENT' },
      { id: ids.parentUser, email: 'p1@example.edu', fullName: 'Parent One', role: 'PARENT' },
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

    prisma._state.staff.set('stf-1', { id: 'stf-1', userId: ids.wardenUser, employeeCode: 'WRD-1', deletedAt: null });
    prisma._state.staffAssignments.push({ id: 'sa-1', staffId: 'stf-1', hostelBlockId: 'blk-1', isActive: true });

    prisma._state.students.set(ids.student1, {
      id: ids.student1,
      userId: ids.studentUser1,
      rollNumber: 'O220001',
      departmentName: 'CSE',
      academicYear: 'E3',
      hostelBlockId: 'blk-1',
      deletedAt: null,
    });
    prisma._state.students.set(ids.student2, {
      id: ids.student2,
      userId: ids.studentUser2,
      rollNumber: 'R220002',
      departmentName: 'ECE',
      academicYear: 'E2',
      hostelBlockId: 'blk-2',
      deletedAt: null,
    });
    prisma._state.parents.set(ids.parent1, { id: ids.parent1, userId: ids.parentUser, deletedAt: null });
    prisma._state.guardianLinks.push({
      id: 'gl-1',
      studentId: ids.student1,
      parentId: ids.parent1,
      relation: 'FATHER',
      isActive: true,
      isVerified: true,
    });

    const base = {
      studentId: ids.student1,
      hostelBlockId: 'blk-1',
      category: 'WEEKEND_PASS',
      reason: 'Visiting family over weekend',
      destination: 'Vijayawada',
      departureAt: new Date(Date.now() + 24 * 3600 * 1000),
      expectedReturnAt: new Date(Date.now() + 72 * 3600 * 1000),
      emergencyContact: '9000000004',
      isEmergency: false,
      emergencyOverride: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
    };

    prisma._state.outpassRequests.set(ids.reqWardenPending, { ...base, id: ids.reqWardenPending, requestCode: 'CP-W-001', status: 'WARDEN_PENDING' });
    prisma._state.outpassRequests.set(ids.reqParentPending, { ...base, id: ids.reqParentPending, requestCode: 'CP-P-001', status: 'PARENT_PENDING' });
    prisma._state.outpassRequests.set(ids.reqEmergency, {
      ...base,
      id: ids.reqEmergency,
      requestCode: 'CP-E-001',
      category: 'EMERGENCY_PASS',
      isEmergency: true,
      status: 'PARENT_PENDING',
      destination: '=HYPERLINK("http://evil")',
    });
    prisma._state.outpassRequests.set(ids.reqOtherHostel, {
      ...base,
      id: ids.reqOtherHostel,
      requestCode: 'CP-O-001',
      studentId: ids.student2,
      hostelBlockId: 'blk-2',
      status: 'WARDEN_PENDING',
    });

    app = createApp({ prisma });
  });

  async function loginWarden() {
    const res = await request(app).post('/api/auth/login').send({ email: 'warden@example.edu', password: 'Pass@2026!' });
    return res.body.data.accessToken;
  }

  it('scopes list and detail strictly to assigned hostel blocks', async () => {
    const token = await loginWarden();

    const listRes = await request(app).get('/api/warden/requests?scope=all').set('Authorization', `Bearer ${token}`);
    assert.equal(listRes.status, 200);
    assert.equal(listRes.body.data.every((r) => r.hostelBlockId === 'blk-1'), true);

    const forbidden = await request(app)
      .get(`/api/warden/requests/${ids.reqOtherHostel}`)
      .set('Authorization', `Bearer ${token}`);
    assert.equal(forbidden.status, 403);
    assert.equal(forbidden.body.error.code, 'HOSTEL_SCOPE_FORBIDDEN');
  });

  it('blocks normal approval before parent approval and issues hashed QR pass on valid approval', async () => {
    const token = await loginWarden();

    // Cannot approve standard PARENT_PENDING request
    const bypass = await request(app)
      .post(`/api/warden/requests/${ids.reqParentPending}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED', remarks: 'Trying to skip parent' });
    assert.equal(bypass.status, 409);

    // Approve valid WARDEN_PENDING request
    const ok = await request(app)
      .post(`/api/warden/requests/${ids.reqWardenPending}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED', remarks: 'Safe journey' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, 'APPROVED');
    assert.ok(ok.body.data.digitalPass.passCode);
    // qrTokenHash MUST be stored in DB but NEVER returned in API response
    assert.equal(ok.body.data.digitalPass.qrTokenHash, undefined);
    const storedPass = [...prisma._state.digitalPasses.values()][0];
    assert.match(storedPass.qrTokenHash, /^[a-f0-9]{64}$/);
    assert.ok(prisma._state.notifications.some((n) => n.userId === ids.studentUser1 && n.eventType === 'WARDEN_APPROVED'));
    assert.ok(prisma._state.notifications.some((n) => n.userId === ids.parentUser && n.eventType === 'WARDEN_APPROVED'));
    assert.ok(prisma._state.auditLogs.some((a) => a.action === 'OUTPASS_WARDEN_APPROVED'));
  });

  it('executes emergency override with mandatory justification and notifies parents', async () => {
    const token = await loginWarden();

    // Cannot override non-emergency PARENT_PENDING
    const badTarget = await request(app)
      .post(`/api/warden/requests/${ids.reqParentPending}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED', isEmergencyOverride: true, remarks: 'Attempt override on standard request' });
    assert.equal(badTarget.status, 403);

    // Short justification rejected
    const shortJust = await request(app)
      .post(`/api/warden/requests/${ids.reqEmergency}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED', isEmergencyOverride: true, remarks: 'Urgent' });
    assert.equal(shortJust.status, 400);

    // Valid emergency override succeeds
    const overrideOk = await request(app)
      .post(`/api/warden/requests/${ids.reqEmergency}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        decision: 'APPROVED',
        isEmergencyOverride: true,
        remarks: 'Verified medical emergency directly with campus doctor and father by phone',
      });
    assert.equal(overrideOk.status, 200);
    assert.equal(overrideOk.body.data.status, 'APPROVED');
    assert.equal(overrideOk.body.data.emergencyOverride, true);
    assert.ok(prisma._state.auditLogs.some((a) => a.action === 'OUTPASS_EMERGENCY_OVERRIDE'));
    assert.ok(prisma._state.notifications.some((n) => n.userId === ids.parentUser && n.eventType === 'EMERGENCY_OVERRIDE'));
  });

  it('approves extension updating expectedReturnAt and pass validUntil, and exports sanitized CSV', async () => {
    const token = await loginWarden();

    // Issue pass first
    await request(app)
      .post(`/api/warden/requests/${ids.reqWardenPending}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED' });

    const passId = [...prisma._state.digitalPasses.keys()][0];
    const reqRec = prisma._state.outpassRequests.get(ids.reqWardenPending);
    const extendedTime = new Date(reqRec.expectedReturnAt.getTime() + 24 * 3600 * 1000);
    const extId = crypto.randomUUID();
    prisma._state.extensions.set(extId, {
      id: extId,
      requestId: ids.reqWardenPending,
      previousExpectedReturn: reqRec.expectedReturnAt,
      requestedReturnAt: extendedTime,
      reason: 'Train rescheduled to next day',
      status: 'PENDING',
    });

    const extRes = await request(app)
      .post(`/api/warden/extensions/${extId}/decision`)
      .set('Authorization', `Bearer ${token}`)
      .send({ decision: 'APPROVED', remarks: 'Approved due to train delay' });
    assert.equal(extRes.status, 200);
    assert.equal(extRes.body.data.status, 'APPROVED');
    assert.equal(prisma._state.digitalPasses.get(passId).validUntil.toISOString(), extendedTime.toISOString());

    // CSV export neutralizes formula injection and excludes other hostel block
    assert.equal(escapeCsvCell('=CMD()'), "'=CMD()");
    const csvRes = await request(app).get('/api/warden/reports/export').set('Authorization', `Bearer ${token}`);
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers['content-type'], /text\/csv/);
    assert.equal(csvRes.text.includes('CP-O-001'), false);
    assert.equal(csvRes.text.includes("'=HYPERLINK"), true);
  });
});

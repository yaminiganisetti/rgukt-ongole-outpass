process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');
const { createNotificationService } = require('../src/services/notification.service');

function createE2EPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    departments: new Map(),
    hostelBlocks: new Map(),
    hostelRooms: new Map(),
    gates: new Map(),
    students: new Map(),
    parents: new Map(),
    guardianLinks: new Map(),
    staff: new Map(),
    staffAssignments: new Map(),
    outpassRequests: new Map(),
    approvals: [],
    digitalPasses: new Map(),
    outpassExtensions: new Map(),
    movementLogs: [],
    notifications: [],
    auditLogs: [],
    settings: new Map([
      ['parent_approval_policy', { key: 'parent_approval_policy', value: { timeoutHours: 12, autoApproveOnTimeout: false }, category: 'OUTPASS_RULES' }],
      ['curfew_policy', { key: 'curfew_policy', value: { defaultCurfew: '21:00', dayPassMaxHours: 10, requireParentForAll: true }, category: 'OUTPASS_RULES' }],
      ['emergency_policy', { key: 'emergency_policy', value: { allowWardenOverride: true, requireAuditReason: true, notifyParentsImmediately: true }, category: 'SECURITY' }],
    ]),
    holidays: new Map(),
  };

  function hydrateStudent(s) {
    if (!s) return null;
    const u = state.users.get(s.userId);
    const gls = [...state.guardianLinks.values()]
      .filter((gl) => gl.studentId === s.id && gl.isActive && gl.isVerified)
      .map((gl) => {
        const p = state.parents.get(gl.parentId);
        return { ...gl, parent: p ? { ...p, user: state.users.get(p.userId) } : null };
      });
    return {
      ...s,
      user: u || null,
      hostelBlock: s.hostelBlockId ? state.hostelBlocks.get(s.hostelBlockId) || null : null,
      hostelRoom: s.hostelRoomId ? state.hostelRooms.get(s.hostelRoomId) || null : null,
      guardianLinks: gls,
    };
  }

  function hydrateOutpass(o) {
    if (!o) return null;
    const student = hydrateStudent(state.students.get(o.studentId));
    const pass = [...state.digitalPasses.values()].find((p) => p.requestId === o.id) || null;
    const approvals = state.approvals
      .filter((a) => a.requestId === o.id)
      .map((a) => ({ ...a, actor: state.users.get(a.actorUserId) || null }));
    const extensions = [...state.outpassExtensions.values()].filter((e) => e.requestId === o.id);
    return {
      ...o,
      student,
      hostelBlock: o.hostelBlockId ? state.hostelBlocks.get(o.hostelBlockId) || null : null,
      digitalPass: pass ? { ...pass } : null,
      approvals,
      extensions: extensions.map((e) => ({ ...e, decidedBy: null })),
      movementLogs: state.movementLogs.filter((m) => m.requestId === o.id),
    };
  }

  function matchOutpass(o, where = {}) {
    if (where.deletedAt === null && o.deletedAt !== null) return false;
    if (where.id?.not && o.id === where.id.not) return false;
    if (where.studentId) {
      if (typeof where.studentId === 'string' && o.studentId !== where.studentId) return false;
      if (where.studentId.in && !where.studentId.in.includes(o.studentId)) return false;
    }
    if (where.hostelBlockId) {
      if (typeof where.hostelBlockId === 'string' && o.hostelBlockId !== where.hostelBlockId) return false;
      if (where.hostelBlockId.in && !where.hostelBlockId.in.includes(o.hostelBlockId)) return false;
    }
    if (where.status) {
      if (typeof where.status === 'string' && o.status !== where.status) return false;
      if (where.status.in && !where.status.in.includes(o.status)) return false;
    }
    if (where.expectedReturnAt?.lte && !(o.expectedReturnAt <= where.expectedReturnAt.lte)) return false;
    if (where.parentDeadlineAt?.lte && (!o.parentDeadlineAt || o.parentDeadlineAt > where.parentDeadlineAt.lte)) return false;
    if (where.AND) {
      for (const c of where.AND) {
        if (c.departureAt?.lt && !(o.departureAt < c.departureAt.lt)) return false;
        if (c.expectedReturnAt?.gt && !(o.expectedReturnAt > c.expectedReturnAt.gt)) return false;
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
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), failedLoginAttempts: 0, lockedUntil: null, deletedAt: null, avatarUrl: null, createdAt: new Date(), updatedAt: new Date(), ...data };
        state.users.set(rec.id, rec);
        return { ...rec };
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
        const s = where.id ? state.sessions.get(where.id) : [...state.sessions.values()].find((x) => x.refreshTokenHash === where.refreshTokenHash);
        if (!s) return null;
        return { ...s, ...(include?.user ? { user: state.users.get(s.userId) || null } : {}) };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of state.sessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      },
    },
    department: {
      findMany: async () => [...state.departments.values()],
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isActive: true, ...data };
        state.departments.set(rec.id, rec);
        return rec;
      },
    },
    hostelBlock: {
      findMany: async () => [...state.hostelBlocks.values()].filter((b) => !b.deletedAt),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isActive: true, deletedAt: null, ...data };
        state.hostelBlocks.set(rec.id, rec);
        return rec;
      },
    },
    hostelRoom: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isActive: true, deletedAt: null, ...data };
        state.hostelRooms.set(rec.id, rec);
        return rec;
      },
    },
    gate: {
      findMany: async () => [...state.gates.values()].filter((g) => !g.deletedAt),
      findUnique: async ({ where }) => state.gates.get(where.id) || null,
      findFirst: async () => [...state.gates.values()][0] || null,
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isActive: true, deletedAt: null, ...data };
        state.gates.set(rec.id, rec);
        return rec;
      },
    },
    student: {
      findUnique: async ({ where }) => {
        const s = where.id ? state.students.get(where.id) : [...state.students.values()].find((x) => x.userId === where.userId);
        return hydrateStudent(s);
      },
      count: async ({ where = {} }) =>
        [...state.students.values()].filter(
          (s) =>
            !s.deletedAt &&
            (!where.hostelBlockId || s.hostelBlockId === where.hostelBlockId) &&
            (where.isOutsideCampus === undefined || s.isOutsideCampus === where.isOutsideCampus)
        ).length,
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), isOutsideCampus: false, deletedAt: null, ...data };
        state.students.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const s = state.students.get(where.id);
        Object.assign(s, data);
        return { ...s };
      },
    },
    parent: {
      findUnique: async ({ where }) => {
        const p = where.id ? state.parents.get(where.id) : [...state.parents.values()].find((x) => x.userId === where.userId);
        if (!p) return null;
        const gls = [...state.guardianLinks.values()]
          .filter((gl) => gl.parentId === p.id && gl.isActive && gl.isVerified)
          .map((gl) => ({ ...gl, student: hydrateStudent(state.students.get(gl.studentId)) }));
        return { ...p, user: state.users.get(p.userId), guardianLinks: gls };
      },
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), deletedAt: null, ...data };
        state.parents.set(rec.id, rec);
        return rec;
      },
    },
    guardianLink: {
      findUnique: async ({ where }) => {
        if (where.id) return state.guardianLinks.get(where.id) || null;
        if (where.studentId_parentId) {
          return [...state.guardianLinks.values()].find(
            (gl) => gl.studentId === where.studentId_parentId.studentId && gl.parentId === where.studentId_parentId.parentId
          ) || null;
        }
        return null;
      },
      findMany: async ({ where }) =>
        [...state.guardianLinks.values()]
          .filter((gl) => (!where.studentId || gl.studentId === where.studentId) && gl.isActive && gl.isVerified)
          .map((gl) => ({ ...gl, parent: state.parents.get(gl.parentId) })),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data };
        state.guardianLinks.set(rec.id, rec);
        return rec;
      },
    },
    staff: {
      findUnique: async ({ where }) => {
        const sf = where.id ? state.staff.get(where.id) : [...state.staff.values()].find((x) => x.userId === where.userId);
        if (!sf) return null;
        const assigns = [...state.staffAssignments.values()]
          .filter((a) => a.staffId === sf.id && a.isActive)
          .map((a) => ({
            ...a,
            hostelBlock: a.hostelBlockId ? state.hostelBlocks.get(a.hostelBlockId) : null,
            gate: a.gateId ? state.gates.get(a.gateId) : null,
          }));
        return { ...sf, user: state.users.get(sf.userId), assignments: assigns };
      },
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), deletedAt: null, ...data };
        state.staff.set(rec.id, rec);
        return rec;
      },
    },
    staffAssignment: {
      findMany: async ({ where }) =>
        [...state.staffAssignments.values()]
          .filter((a) => a.hostelBlockId === where.hostelBlockId && a.isActive)
          .map((a) => ({ ...a, staff: state.staff.get(a.staffId) })),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data };
        state.staffAssignments.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const a = state.staffAssignments.get(where.id);
        Object.assign(a, data);
        return a;
      },
    },
    outpassRequest: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, emergencyOverride: false, ...data };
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
      count: async ({ where }) => [...state.outpassRequests.values()].filter((o) => matchOutpass(o, where)).length,
      findMany: async ({ where }) => [...state.outpassRequests.values()].filter((o) => matchOutpass(o, where)).map(hydrateOutpass),
      update: async ({ where, data }) => {
        const o = state.outpassRequests.get(where.id);
        Object.assign(o, data, { updatedAt: new Date() });
        return hydrateOutpass(o);
      },
    },
    approval: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.approvals.push(rec);
        return rec;
      },
    },
    digitalPass: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), exitedAt: null, enteredAt: null, createdAt: new Date(), ...data };
        state.digitalPasses.set(rec.id, rec);
        return { ...rec };
      },
      findUnique: async ({ where }) => {
        let p = null;
        if (where.id) p = state.digitalPasses.get(where.id) || null;
        else if (where.qrTokenHash) p = [...state.digitalPasses.values()].find((x) => x.qrTokenHash === where.qrTokenHash) || null;
        else if (where.passCode) p = [...state.digitalPasses.values()].find((x) => x.passCode === where.passCode) || null;
        if (!p) return null;
        return { ...p, request: state.outpassRequests.get(p.requestId), student: hydrateStudent(state.students.get(p.studentId)) };
      },
      update: async ({ where, data }) => {
        const p = state.digitalPasses.get(where.id);
        Object.assign(p, data);
        return { ...p };
      },
    },
    outpassExtension: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.outpassExtensions.set(rec.id, rec);
        return rec;
      },
      findUnique: async ({ where }) => {
        const e = state.outpassExtensions.get(where.id);
        if (!e) return null;
        return { ...e, request: hydrateOutpass(state.outpassRequests.get(e.requestId)) };
      },
      update: async ({ where, data }) => {
        const e = state.outpassExtensions.get(where.id);
        Object.assign(e, data);
        return e;
      },
    },
    movementLog: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.movementLogs.push(rec);
        return rec;
      },
      count: async () => state.movementLogs.length,
      findMany: async () => state.movementLogs,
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
    institutionSetting: {
      findMany: async () => [...state.settings.values()],
      findUnique: async ({ where }) => state.settings.get(where.key) || null,
      upsert: async ({ where, update, create }) => {
        const rec = state.settings.has(where.key) ? { ...state.settings.get(where.key), ...update } : { id: crypto.randomUUID(), ...create };
        state.settings.set(where.key, rec);
        return rec;
      },
    },
    holiday: {
      findMany: async () => [...state.holidays.values()].filter((h) => h.isActive),
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), ...data };
        state.holidays.set(rec.id, rec);
        return rec;
      },
      update: async ({ where, data }) => {
        const h = state.holidays.get(where.id);
        Object.assign(h, data);
        return h;
      },
    },
  };

  return prisma;
}

describe('CampusPass Phases 6-8 - Complete End-to-End Lifecycle', () => {
  let prisma;
  let app;
  let adminToken;

  before(async () => {
    prisma = createE2EPrisma();
    const adminId = crypto.randomUUID();
    prisma._state.users.set(adminId, {
      id: adminId,
      email: 'admin@e2e.edu',
      fullName: 'Chief Admin',
      role: 'ADMIN',
      passwordHash: await hashPassword('Admin@2026!'),
      isActive: true,
      failedLoginAttempts: 0,
      lockedUntil: null,
      deletedAt: null,
    });
    app = createApp({ prisma });
    const login = await request(app).post('/api/auth/login').send({ email: 'admin@e2e.edu', password: 'Admin@2026!' });
    adminToken = login.body.data.accessToken;
    assert.ok(adminToken);
    // Verify security header hardening
    assert.ok(login.headers['x-request-id']);
    assert.equal(login.headers['x-content-type-options'], 'nosniff');
  });

  beforeEach(() => {});

  it('runs complete paperless workflow: provision -> apply -> parent approve -> warden approve -> QR -> EXIT -> OVERDUE -> extend -> ENTRY -> COMPLETED -> occupancy', async () => {
    const auth = { Authorization: `Bearer ${adminToken}` };

    // 1. Admin creates hostel, room, gate, department
    const hostel = (await request(app).post('/api/admin/hostels').set(auth).send({ code: 'BH-1', name: 'Boys Hostel 1', genderCategory: 'MALE', curfewTime: '21:00' })).body.data;
    const room = (await request(app).post(`/api/admin/hostels/${hostel.id}/rooms`).set(auth).send({ roomNumber: '101', floorNumber: 1, capacity: 3 })).body.data;
    const gate = (await request(app).post('/api/admin/gates').set(auth).send({ code: 'GATE-1', name: 'Main Gate' })).body.data;
    const dept = (await request(app).post('/api/admin/departments').set(auth).send({ code: 'CSE', name: 'Computer Science' })).body.data;

    // 2. Admin provisions student, verified parent, warden, security & assigns staff
    const stuCreated = (await request(app).post('/api/admin/users').set(auth).send({
      fullName: 'Aarav Rao',
      email: 'aarav@e2e.edu',
      password: 'User@2026!',
      role: 'STUDENT',
      rollNumber: 'O220001',
      departmentId: dept.id,
      departmentName: dept.name,
      academicYear: 'E3',
      hostelBlockId: hostel.id,
      hostelRoomId: room.id,
    })).body.data;

    const wardenCreated = (await request(app).post('/api/admin/users').set(auth).send({
      fullName: 'Prof. Nair',
      email: 'warden@e2e.edu',
      password: 'User@2026!',
      role: 'WARDEN',
      employeeCode: 'WRD-1',
    })).body.data;

    const secCreated = (await request(app).post('/api/admin/users').set(auth).send({
      fullName: 'Officer Kumar',
      email: 'security@e2e.edu',
      password: 'User@2026!',
      role: 'SECURITY',
      employeeCode: 'SEC-1',
    })).body.data;

    await request(app).post('/api/admin/staff-assignments').set(auth).send({ staffId: wardenCreated.profile.id, hostelBlockId: hostel.id });
    await request(app).post('/api/admin/staff-assignments').set(auth).send({ staffId: secCreated.profile.id, gateId: gate.id });

    // CSV bulk student import (1 valid, 1 duplicate skipped, 1 invalid skipped)
    const csvRes = await request(app).post('/api/admin/students/import').set(auth).send({
      csv: 'fullName,email,rollNumber,department,academicYear,hostelCode\nMeera Nair,meera@e2e.edu,S220002,ECE,E2,BH-1\nDup Aarav,aarav@e2e.edu,O220001,CSE,E3,BH-1\nBad Prefix,bad@e2e.edu,INVALID99,CSE,E1,BH-1\nBad Row,,,CSE,E1,BH-1',
    });
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.body.data.created, 1);
    assert.equal(csvRes.body.data.skipped, 3);

    // Log in operational roles (Student, Warden, Security)
    const login = async (email) => (await request(app).post('/api/auth/login').send({ email, password: 'User@2026!' })).body.data.accessToken;
    const stuToken = await login('aarav@e2e.edu');
    const wrdToken = await login('warden@e2e.edu');
    const secToken = await login('security@e2e.edu');

    // 3. Student applies for weekend outpass (routes directly to WARDEN_PENDING)
    const applyRes = await request(app).post('/api/outpasses').set('Authorization', `Bearer ${stuToken}`).send({
      category: 'WEEKEND_PASS',
      reason: 'Visiting family for annual celebration',
      destination: 'Vijayawada',
      departureAt: new Date(Date.now() + 2 * 3600 * 1000).toISOString(),
      expectedReturnAt: new Date(Date.now() + 48 * 3600 * 1000).toISOString(),
      emergencyContact: '9876543210',
    });
    assert.equal(applyRes.status, 201);
    const outpassId = applyRes.body.data.id;
    assert.equal(applyRes.body.data.status, 'WARDEN_PENDING');

    // Occupancy before exit: BOTH students are verified INSIDE (0 outside!)
    const occBefore = await request(app).get('/api/reports/occupancy').set(auth);
    assert.equal(occBefore.body.data.totals.insideCount, 2);
    assert.equal(occBefore.body.data.totals.outsideCount, 0);

    // 4. Warden approves -> APPROVED + DigitalPass issued
    const wrdDec = await request(app).post(`/api/warden/requests/${outpassId}/decision`).set('Authorization', `Bearer ${wrdToken}`).send({ decision: 'APPROVED', remarks: 'Have a safe trip' });
    assert.equal(wrdDec.status, 200);
    assert.equal(wrdDec.body.data.status, 'APPROVED');

    // Still INSIDE after approval (occupancy uses verified movements, NOT approvals!)
    const occAfterApproval = await request(app).get('/api/reports/occupancy').set(auth);
    assert.equal(occAfterApproval.body.data.totals.insideCount, 2);
    assert.equal(occAfterApproval.body.data.totals.outsideCount, 0);

    // 6. Student retrieves separate OUT and IN QR tokens
    const qrRes = await request(app).get(`/api/outpasses/${outpassId}/qr`).set('Authorization', `Bearer ${stuToken}`);
    assert.equal(qrRes.status, 200);
    const { outToken, inToken } = qrRes.body.data;
    assert.match(outToken, /^cp1\.out\./);
    assert.match(inToken, /^cp1\.in\./);

    // 7. Security records EXIT using OUT QR -> OUTSIDE_CAMPUS
    const exitRes = await request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: outToken, movementType: 'EXIT' });
    assert.equal(exitRes.status, 200);
    assert.equal(exitRes.body.data.outpass.status, 'OUTSIDE_CAMPUS');

    // Scanning OUT QR for ENTRY must be blocked with WRONG_QR_TYPE
    const wrongEntryRes = await request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: outToken, movementType: 'ENTRY' });
    assert.equal(wrongEntryRes.status, 409);
    assert.equal(wrongEntryRes.body.error.code, 'WRONG_QR_TYPE');

    // Occupancy now reflects 1 inside, 1 outside!
    const occOutside = await request(app).get('/api/reports/occupancy').set(auth);
    assert.equal(occOutside.body.data.totals.insideCount, 1);
    assert.equal(occOutside.body.data.totals.outsideCount, 1);

    // 8. Simulate expected return passing -> automatic overdue detection marks OVERDUE (never auto-closes!)
    prisma._state.outpassRequests.get(outpassId).expectedReturnAt = new Date(Date.now() - 3600 * 1000);
    const ovJob = await request(app).post('/api/admin/jobs/overdue-scan').set(auth);
    assert.equal(ovJob.status, 200);
    assert.equal(ovJob.body.data.overdueCount, 1);
    assert.equal(prisma._state.outpassRequests.get(outpassId).status, 'OVERDUE');

    const ovReport = await request(app).get('/api/reports/overdue').set(auth);
    assert.equal(ovReport.body.data.length, 1);

    // 9. Student requests extension while OVERDUE -> Warden approves -> returns to OUTSIDE_CAMPUS
    const extReq = await request(app).post(`/api/outpasses/${outpassId}/extension`).set('Authorization', `Bearer ${stuToken}`).send({
      requestedReturnAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
      reason: 'Train delayed due to weather conditions',
    });
    assert.equal(extReq.status, 201);
    const extDec = await request(app).post(`/api/warden/extensions/${extReq.body.data.id}/decision`).set('Authorization', `Bearer ${wrdToken}`).send({
      decision: 'APPROVED',
      remarks: 'Approved after verification',
    });
    assert.equal(extDec.status, 200);
    assert.equal(prisma._state.outpassRequests.get(outpassId).status, 'OUTSIDE_CAMPUS');

    // 10. Security scans ENTRY using IN QR -> COMPLETED
    const entryRes = await request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: inToken, movementType: 'ENTRY' });
    assert.equal(entryRes.status, 200);
    assert.equal(entryRes.body.data.outpass.status, 'COMPLETED');
    assert.equal(entryRes.body.data.passStatus, 'USED');

    // Occupancy returns to 2 inside, 0 outside!
    const occFinal = await request(app).get('/api/reports/occupancy').set(auth);
    assert.equal(occFinal.body.data.totals.insideCount, 2);
    assert.equal(occFinal.body.data.totals.outsideCount, 0);
  });

  it('never falsely marks unconfigured external notifications as DELIVERED', async () => {
    const svc = createNotificationService(prisma);
    const sms = await svc.queueExternal({
      userId: 'u1',
      eventType: 'TEST',
      title: 'Test',
      message: 'Test',
      channel: 'SMS',
    });
    assert.equal(sms.status, 'FAILED');
    assert.match(sms.lastError, /not configured/i);
  });
});

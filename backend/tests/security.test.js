process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');
const { createPassQrArtifacts } = require('../src/utils/qr');

function createMockPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    students: new Map(),
    parents: new Map(),
    guardianLinks: [],
    staff: new Map(),
    staffAssignments: [],
    gates: new Map(),
    outpassRequests: new Map(),
    digitalPasses: new Map(),
    movementLogs: [],
    notifications: [],
    auditLogs: [],
  };

  function hydrateStudent(s) {
    if (!s) return null;
    return {
      ...s,
      user: state.users.get(s.userId) || null,
      hostelBlock: { code: 'BH-1', name: 'Block 1' },
      hostelRoom: { roomNumber: '204' },
    };
  }

  function hydratePass(p) {
    if (!p) return null;
    return {
      ...p,
      request: state.outpassRequests.get(p.requestId) || null,
      student: hydrateStudent(state.students.get(p.studentId)),
    };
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
        Object.assign(u, data);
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
    staff: {
      findUnique: async ({ where }) => {
        const sf = [...state.staff.values()].find((x) => x.userId === where.userId);
        if (!sf) return null;
        const assigns = state.staffAssignments
          .filter((a) => a.staffId === sf.id && a.isActive)
          .map((a) => ({ ...a, gate: state.gates.get(a.gateId) }));
        return { ...sf, user: state.users.get(sf.userId), assignments: assigns };
      },
    },
    gate: {
      findUnique: async ({ where }) => state.gates.get(where.id) || null,
      findFirst: async () => [...state.gates.values()][0] || null,
    },
    student: {
      findUnique: async ({ where }) => {
        let s = null;
        if (where.userId) s = [...state.students.values()].find((x) => x.userId === where.userId) || null;
        else if (where.rollNumber) s = [...state.students.values()].find((x) => x.rollNumber === where.rollNumber) || null;
        else if (where.id) s = state.students.get(where.id) || null;
        return s ? hydrateStudent(s) : null;
      },
      update: async ({ where, data }) => {
        const s = state.students.get(where.id);
        Object.assign(s, data);
        return { ...s };
      },
    },
    guardianLink: {
      findMany: async ({ where }) =>
        state.guardianLinks
          .filter((gl) => gl.studentId === where.studentId && gl.isActive && gl.isVerified)
          .map((gl) => ({ ...gl, parent: state.parents.get(gl.parentId) })),
    },
    outpassRequest: {
      findUnique: async ({ where }) => {
        const o = state.outpassRequests.get(where.id);
        if (!o) return null;
        const pass = [...state.digitalPasses.values()].find((p) => p.requestId === o.id) || null;
        return {
          ...o,
          student: state.students.get(o.studentId),
          digitalPass: pass ? { ...pass } : null,
        };
      },
      update: async ({ where, data }) => {
        const o = state.outpassRequests.get(where.id);
        Object.assign(o, data);
        return { ...o };
      },
    },
    digitalPass: {
      findUnique: async ({ where }) => {
        let p = null;
        if (where.id) p = state.digitalPasses.get(where.id) || null;
        else if (where.qrTokenHash) p = [...state.digitalPasses.values()].find((x) => x.qrTokenHash === where.qrTokenHash) || null;
        else if (where.passCode) p = [...state.digitalPasses.values()].find((x) => x.passCode === where.passCode) || null;
        return p ? hydratePass(p) : null;
      },
      update: async ({ where, data }) => {
        const p = state.digitalPasses.get(where.id);
        Object.assign(p, data);
        return hydratePass(p);
      },
    },
    movementLog: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), ...data };
        state.movementLogs.push(rec);
        return rec;
      },
      count: async () => state.movementLogs.length,
      findMany: async () =>
        state.movementLogs.map((m) => ({
          ...m,
          gate: state.gates.get(m.gateId) || null,
          student: m.studentId ? hydrateStudent(state.students.get(m.studentId)) : null,
          request: m.requestId ? state.outpassRequests.get(m.requestId) : null,
          scannedBy: { employeeCode: 'SEC-1', user: { fullName: 'Officer' } },
        })),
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

describe('CampusPass Phase 5 - Secure QR, Gate Scans & Concurrency', () => {
  let prisma;
  let app;
  let pwdHash;
  let ids;
  let outToken;
  let inToken;

  before(async () => {
    pwdHash = await hashPassword('Pass@2026!');
  });

  beforeEach(() => {
    prisma = createMockPrisma();
    ids = {
      studentUser1: crypto.randomUUID(),
      studentUser2: crypto.randomUUID(),
      parentUser: crypto.randomUUID(),
      securityUser: crypto.randomUUID(),
      student1: 'stu-1',
      student2: 'stu-2',
      parent1: 'par-1',
      gate1: crypto.randomUUID(),
      reqId: crypto.randomUUID(),
      passId: crypto.randomUUID(),
    };

    for (const u of [
      { id: ids.studentUser1, email: 's1@example.edu', fullName: 'Aarav Sharma', role: 'STUDENT' },
      { id: ids.studentUser2, email: 's2@example.edu', fullName: 'Other Student', role: 'STUDENT' },
      { id: ids.parentUser, email: 'p1@example.edu', fullName: 'Parent One', role: 'PARENT' },
      { id: ids.securityUser, email: 'sec@example.edu', fullName: 'Gate Officer', role: 'SECURITY' },
    ]) {
      prisma._state.users.set(u.id, {
        ...u,
        phone: '9000000000',
        passwordHash: pwdHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        deletedAt: null,
        avatarUrl: null,
      });
    }

    prisma._state.gates.set(ids.gate1, { id: ids.gate1, code: 'GATE-1', name: 'Main Gate', isActive: true });
    prisma._state.staff.set('stf-sec', { id: 'stf-sec', userId: ids.securityUser, employeeCode: 'SEC-1', deletedAt: null });
    prisma._state.staffAssignments.push({ id: 'sa-1', staffId: 'stf-sec', gateId: ids.gate1, isPrimary: true, isActive: true });

    prisma._state.students.set(ids.student1, {
      id: ids.student1,
      userId: ids.studentUser1,
      rollNumber: 'O220001',
      departmentName: 'CSE',
      academicYear: 'E3',
      photoUrl: null,
      isOutsideCampus: false,
      deletedAt: null,
    });
    prisma._state.students.set(ids.student2, {
      id: ids.student2,
      userId: ids.studentUser2,
      rollNumber: 'N220002',
      departmentName: 'ECE',
      academicYear: 'E2',
      isOutsideCampus: false,
      deletedAt: null,
    });
    prisma._state.parents.set(ids.parent1, { id: ids.parent1, userId: ids.parentUser, deletedAt: null });
    prisma._state.guardianLinks.push({ id: 'gl-1', studentId: ids.student1, parentId: ids.parent1, isActive: true, isVerified: true });

    const passCode = 'PASS-2026-123456-AB12';
    const artifacts = createPassQrArtifacts({ passCode, requestId: ids.reqId });
    outToken = artifacts.rawToken;
    inToken = artifacts.inToken;

    prisma._state.outpassRequests.set(ids.reqId, {
      id: ids.reqId,
      requestCode: 'CP-2026-0001',
      studentId: ids.student1,
      category: 'WEEKEND_PASS',
      destination: 'Vijayawada',
      departureAt: new Date(Date.now() - 3600 * 1000),
      expectedReturnAt: new Date(Date.now() + 48 * 3600 * 1000),
      status: 'APPROVED',
      isEmergency: false,
      deletedAt: null,
    });

    prisma._state.digitalPasses.set(ids.passId, {
      id: ids.passId,
      passCode,
      requestId: ids.reqId,
      studentId: ids.student1,
      qrTokenHash: artifacts.qrTokenHash,
      status: 'ACTIVE',
      validFrom: new Date(Date.now() - 3600 * 1000),
      validUntil: new Date(Date.now() + 48 * 3600 * 1000),
      exitedAt: null,
      enteredAt: null,
    });

    app = createApp({ prisma });
  });

  async function login(email) {
    const res = await request(app).post('/api/auth/login').send({ email, password: 'Pass@2026!' });
    return res.body.data.accessToken;
  }

  it('generates separate opaque OUT and IN QR codes for owning student only and never exposes PII', async () => {
    const s1Token = await login('s1@example.edu');
    const s2Token = await login('s2@example.edu');

    const ok = await request(app).get(`/api/outpasses/${ids.reqId}/qr`).set('Authorization', `Bearer ${s1Token}`);
    assert.equal(ok.status, 200);
    assert.match(ok.body.data.outQrDataUrl, /^data:image\/png;base64,/);
    assert.match(ok.body.data.inQrDataUrl, /^data:image\/png;base64,/);
    assert.match(ok.body.data.outToken, /^cp1\.out\./);
    assert.match(ok.body.data.inToken, /^cp1\.in\./);
    assert.notEqual(ok.body.data.outToken, ok.body.data.inToken);
    assert.equal(ok.body.data.outToken.includes('Aarav'), false);
    assert.equal(ok.body.data.outToken.includes('O220001'), false);
    assert.equal(ok.body.data.inToken.includes('Aarav'), false);
    assert.equal(ok.body.data.inToken.includes('O220001'), false);

    const forbidden = await request(app).get(`/api/outpasses/${ids.reqId}/qr`).set('Authorization', `Bearer ${s2Token}`);
    assert.equal(forbidden.status, 403);
  });

  it('rejects invalid QR, wrong QR type, entry-without-exit, revoked, and expired passes and logs every attempt', async () => {
    const secToken = await login('sec@example.edu');

    // Invalid QR
    const bad = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: 'cp1.completely-invalid-token-12345', movementType: 'EXIT' });
    assert.equal(bad.status, 404);
    assert.equal(bad.body.error.code, 'INVALID_QR');

    // Wrong QR type: IN QR used for EXIT
    const wrongExit = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: inToken, movementType: 'EXIT' });
    assert.equal(wrongExit.status, 409);
    assert.equal(wrongExit.body.error.code, 'WRONG_QR_TYPE');

    // Wrong QR type: OUT QR used for ENTRY
    const wrongEntry = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: outToken, movementType: 'ENTRY' });
    assert.equal(wrongEntry.status, 409);
    assert.equal(wrongEntry.body.error.code, 'WRONG_QR_TYPE');

    // Entry without previous exit using valid IN QR
    const noExit = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: inToken, movementType: 'ENTRY' });
    assert.equal(noExit.status, 409);
    assert.equal(noExit.body.error.code, 'ENTRY_WITHOUT_EXIT');

    // Revoked pass
    prisma._state.digitalPasses.get(ids.passId).status = 'REVOKED';
    const revoked = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: outToken, movementType: 'EXIT' });
    assert.equal(revoked.status, 409);
    assert.equal(revoked.body.error.code, 'PASS_REVOKED');

    // Expired pass
    const pass = prisma._state.digitalPasses.get(ids.passId);
    pass.status = 'ACTIVE';
    pass.validUntil = new Date(Date.now() - 60000);
    const expired = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: outToken, movementType: 'EXIT' });
    assert.equal(expired.status, 409);
    assert.equal(expired.body.error.code, 'PASS_EXPIRED');
    assert.equal(pass.status, 'EXPIRED');

    assert.equal(prisma._state.movementLogs.length, 6);
    assert.equal(prisma._state.movementLogs.every((m) => m.isSuccess === false), true);
  });

  it('prevents concurrent duplicate EXIT scans and completes full OUT QR EXIT -> IN QR ENTRY lifecycle', async () => {
    const secToken = await login('sec@example.edu');

    // Verify endpoint succeeds read-only for OUT QR
    const verify = await request(app)
      .post('/api/security/verify')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: outToken });
    assert.equal(verify.status, 200);
    assert.equal(verify.body.data.qrType, 'OUT');
    assert.equal(verify.body.data.nextSuggestedAction, 'EXIT');
    assert.equal(verify.body.data.student.rollNumber, 'O220001');

    // Fire 3 concurrent EXIT requests simultaneously with OUT QR -> strictly 1 succeeds, 2 rejected
    const [r1, r2, r3] = await Promise.all([
      request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: outToken, movementType: 'EXIT' }),
      request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: outToken, movementType: 'EXIT' }),
      request(app).post('/api/security/scan').set('Authorization', `Bearer ${secToken}`).send({ qrToken: outToken, movementType: 'EXIT' }),
    ]);
    const statuses = [r1.status, r2.status, r3.status].sort();
    assert.deepEqual(statuses, [200, 409, 409]);
    assert.equal(prisma._state.outpassRequests.get(ids.reqId).status, 'OUTSIDE_CAMPUS');
    assert.equal(prisma._state.students.get(ids.student1).isOutsideCampus, true);

    // Verify IN QR resolves cleanly
    const verifyIn = await request(app)
      .post('/api/security/verify')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: inToken });
    assert.equal(verifyIn.status, 200);
    assert.equal(verifyIn.body.data.qrType, 'IN');
    assert.equal(verifyIn.body.data.nextSuggestedAction, 'ENTRY');

    // Simulate late return (validUntil passed) — ENTRY with IN QR must STILL be permitted and completes pass
    prisma._state.digitalPasses.get(ids.passId).validUntil = new Date(Date.now() - 3600 * 1000);
    const entry = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: inToken, movementType: 'ENTRY' });
    assert.equal(entry.status, 200);
    assert.equal(entry.body.data.wasLate, true);
    assert.equal(prisma._state.outpassRequests.get(ids.reqId).status, 'COMPLETED');
    assert.equal(prisma._state.digitalPasses.get(ids.passId).status, 'USED');
    assert.equal(prisma._state.students.get(ids.student1).isOutsideCampus, false);

    // Subsequent ENTRY rejected (PASS_ALREADY_USED)
    const dupEntry = await request(app)
      .post('/api/security/scan')
      .set('Authorization', `Bearer ${secToken}`)
      .send({ qrToken: inToken, movementType: 'ENTRY' });
    assert.equal(dupEntry.status, 409);
    assert.equal(dupEntry.body.error.code, 'PASS_ALREADY_USED');

    // Student received departure & return alerts
    assert.ok(prisma._state.notifications.some((n) => n.userId === ids.studentUser1 && n.eventType === 'DEPARTURE_RECORDED'));
    assert.ok(prisma._state.notifications.some((n) => n.userId === ids.studentUser1 && n.eventType === 'RETURN_RECORDED'));

    // Movement ledger lists all events
    const ledger = await request(app).get('/api/security/movements').set('Authorization', `Bearer ${secToken}`);
    assert.equal(ledger.status, 200);
    assert.equal(ledger.body.data.length, 5);
  });
});

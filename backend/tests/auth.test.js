process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';
process.env.MAX_FAILED_LOGIN_ATTEMPTS = '3';
process.env.ACCOUNT_LOCK_MINUTES = '15';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');

// ---------------------------------------------------------------------------
// Stateful in-memory Prisma double for deterministic Auth + RBAC tests
// ---------------------------------------------------------------------------
function createMockPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    passwordResetTokens: new Map(),
    auditLogs: [],
    students: new Map(),
    parents: new Map(),
    staff: new Map(),
  };

  function matchUser(u, where = {}) {
    if (where.id && u.id !== where.id) return false;
    if (where.email && u.email !== where.email) return false;
    if (where.role && u.role !== where.role) return false;
    if (where.isActive !== undefined && u.isActive !== where.isActive) return false;
    if (where.deletedAt === null && u.deletedAt !== null) return false;
    if (where.OR) {
      const ok = where.OR.some((clause) => {
        if (clause.fullName?.contains) {
          return u.fullName.toLowerCase().includes(clause.fullName.contains.toLowerCase());
        }
        if (clause.email?.contains) {
          return u.email.toLowerCase().includes(clause.email.contains.toLowerCase());
        }
        return false;
      });
      if (!ok) return false;
    }
    return true;
  }

  function pickUser(u, select) {
    if (!u) return null;
    if (!select) return { ...u };
    const out = {};
    for (const [k, v] of Object.entries(select)) {
      if (!v) continue;
      if (k === 'studentProfile') {
        const s = [...state.students.values()].find((st) => st.userId === u.id) || null;
        out[k] = s ? { ...s } : null;
      } else if (k === 'parentProfile') {
        const p = [...state.parents.values()].find((pt) => pt.userId === u.id) || null;
        out[k] = p ? { ...p, guardianLinks: [] } : null;
      } else if (k === 'staffProfile') {
        const sf = [...state.staff.values()].find((stf) => stf.userId === u.id) || null;
        out[k] = sf ? { ...sf, assignments: [] } : null;
      } else {
        out[k] = u[k];
      }
    }
    return out;
  }

  const prisma = {
    _state: state,
    $queryRaw: async () => [{ ok: 1 }],
    $transaction: async (fn) => fn(prisma),
    user: {
      create: async ({ data, select }) => {
        const { studentProfile, sessions, ...userData } = data;
        const rec = {
          id: crypto.randomUUID(),
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: null,
          passwordChangedAt: null,
          avatarUrl: null,
          createdAt: new Date(),
          updatedAt: new Date(),
          deletedAt: null,
          ...userData,
        };
        state.users.set(rec.id, rec);

        let createdStudent = null;
        if (studentProfile?.create) {
          createdStudent = {
            id: crypto.randomUUID(),
            userId: rec.id,
            batch: null,
            hostelBlock: null,
            hostelRoom: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            deletedAt: null,
            ...studentProfile.create,
          };
          state.students.set(rec.id, createdStudent);
        }

        let createdSession = null;
        if (sessions?.create) {
          createdSession = {
            id: crypto.randomUUID(),
            userId: rec.id,
            revokedAt: null,
            revokeReason: null,
            createdAt: new Date(),
            ...sessions.create,
          };
          state.sessions.set(createdSession.id, createdSession);
        }

        const out = pickUser(rec, select);
        if (select?.sessions) out.sessions = createdSession ? [{ id: createdSession.id }] : [];
        return out;
      },
      findUnique: async ({ where, select }) => {
        let found = null;
        if (where.id) found = state.users.get(where.id) || null;
        if (!found && where.email) {
          found = [...state.users.values()].find((u) => u.email === where.email) || null;
        }
        if (!found && where.phone) {
          found = [...state.users.values()].find((u) => u.phone === where.phone) || null;
        }
        return found ? pickUser(found, select) : null;
      },
      update: async ({ where, data, select }) => {
        const u = state.users.get(where.id);
        if (!u) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(u, data, { updatedAt: new Date() });
        return pickUser(u, select);
      },
      count: async ({ where }) => [...state.users.values()].filter((u) => matchUser(u, where)).length,
      findMany: async ({ where, skip = 0, take = 20, select }) =>
        [...state.users.values()]
          .filter((u) => matchUser(u, where))
          .slice(skip, skip + take)
          .map((u) => pickUser(u, select)),
    },
    session: {
      create: async ({ data }) => {
        const rec = {
          id: crypto.randomUUID(),
          revokedAt: null,
          revokeReason: null,
          lastUsedAt: null,
          createdAt: new Date(),
          ...data,
        };
        state.sessions.set(rec.id, rec);
        return { ...rec };
      },
      findUnique: async ({ where, include }) => {
        let found = null;
        if (where.id) found = state.sessions.get(where.id) || null;
        if (!found && where.refreshTokenHash) {
          found =
            [...state.sessions.values()].find((s) => s.refreshTokenHash === where.refreshTokenHash) ||
            null;
        }
        if (!found) return null;
        const copy = { ...found };
        if (include?.user) {
          const u = state.users.get(found.userId) || null;
          copy.user = u ? pickUser(u, include.user.select) : null;
        }
        return copy;
      },
      findMany: async ({ where }) =>
        [...state.sessions.values()]
          .filter((s) => {
            if (where.userId && s.userId !== where.userId) return false;
            if (where.revokedAt === null && s.revokedAt !== null) return false;
            if (where.expiresAt?.gt && s.expiresAt <= where.expiresAt.gt) return false;
            return true;
          })
          .map((s) => ({ ...s })),
      update: async ({ where, data }) => {
        const s = state.sessions.get(where.id);
        if (!s) throw Object.assign(new Error('Not found'), { code: 'P2025' });
        Object.assign(s, data);
        return { ...s };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const s of state.sessions.values()) {
          if (where.userId && s.userId !== where.userId) continue;
          if (where.id && typeof where.id === 'string' && s.id !== where.id) continue;
          if (where.id?.not && s.id === where.id.not) continue;
          if (where.tokenFamily && s.tokenFamily !== where.tokenFamily) continue;
          if (where.revokedAt === null && s.revokedAt !== null) continue;
          Object.assign(s, data);
          count += 1;
        }
        return { count };
      },
    },
    passwordResetToken: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), usedAt: null, createdAt: new Date(), ...data };
        state.passwordResetTokens.set(rec.id, rec);
        return { ...rec };
      },
      findUnique: async ({ where, include }) => {
        const found =
          [...state.passwordResetTokens.values()].find((t) => t.tokenHash === where.tokenHash) ||
          null;
        if (!found) return null;
        const copy = { ...found };
        if (include?.user) {
          copy.user = state.users.get(found.userId) || null;
        }
        return copy;
      },
      update: async ({ where, data }) => {
        const t = state.passwordResetTokens.get(where.id);
        Object.assign(t, data);
        return { ...t };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const t of state.passwordResetTokens.values()) {
          if (where.userId && t.userId !== where.userId) continue;
          if (where.usedAt === null && t.usedAt !== null) continue;
          Object.assign(t, data);
          count += 1;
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
      findMany: async ({ take = 10 }) =>
        state.auditLogs
          .slice(-take)
          .reverse()
          .map((l) => {
            const u = l.actorUserId ? state.users.get(l.actorUserId) : null;
            return { ...l, actor: u ? { fullName: u.fullName, email: u.email } : null };
          }),
    },
    student: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), deletedAt: null, ...data };
        state.students.set(rec.userId, rec);
        return { ...rec };
      },
      findUnique: async ({ where, include }) => {
        let s = null;
        if (where.userId) s = [...state.students.values()].find((st) => st.userId === where.userId) || null;
        else if (where.rollNumber) s = [...state.students.values()].find((st) => st.rollNumber === where.rollNumber) || null;
        else if (where.id) s = [...state.students.values()].find((st) => st.id === where.id) || null;
        if (!s) return null;
        const u = state.users.get(s.userId);
        return { ...s, ...(include?.user ? { user: u ? pickUser(u) : null } : { user: pickUser(u) }), guardianLinks: [] };
      },
      count: async () => state.students.size,
    },
    parent: {
      findUnique: async ({ where }) => {
        const p = [...state.parents.values()].find((pt) => pt.userId === where.userId) || null;
        if (!p) return null;
        const u = state.users.get(p.userId);
        return { ...p, user: pickUser(u), guardianLinks: [] };
      },
    },
    staff: {
      findUnique: async ({ where }) => {
        const sf = [...state.staff.values()].find((stf) => stf.userId === where.userId) || null;
        if (!sf) return null;
        const u = state.users.get(sf.userId);
        return { ...sf, user: pickUser(u), assignments: [] };
      },
    },
    outpassRequest: { count: async () => 0, findMany: async () => [] },
    notification: { count: async () => 0 },
    digitalPass: { count: async () => 0 },
    movementLog: { count: async () => 0, findMany: async () => [] },
    hostelBlock: {
      count: async () => 2,
      findMany: async () => [
        { id: '11111111-1111-4111-8111-111111111111', code: 'BH-1', name: 'Block BH-1', curfewTime: '21:00', isActive: true, deletedAt: null },
      ],
      findUnique: async ({ where }) =>
        where.id === '11111111-1111-4111-8111-111111111111'
          ? { id: where.id, code: 'BH-1', name: 'Block BH-1', curfewTime: '21:00', isActive: true, deletedAt: null }
          : null,
    },
    hostelRoom: {
      upsert: async ({ create }) => ({ id: 'room-created-1', ...create }),
    },
    gate: { count: async () => 2 },
  };

  return prisma;
}

describe('CampusPass Phase 1 - Authentication & RBAC API', () => {
  let prisma;
  let app;
  let passwordHashes = {};

  before(async () => {
    passwordHashes.student = await hashPassword('Student@2026!');
    passwordHashes.parent = await hashPassword('Parent@2026!');
    passwordHashes.warden = await hashPassword('Warden@2026!');
    passwordHashes.security = await hashPassword('Security@2026!');
    passwordHashes.admin = await hashPassword('Admin@2026!');
  });

  beforeEach(() => {
    prisma = createMockPrisma();
    const roles = [
      { key: 'student', role: 'STUDENT', email: 'o220001@rguktong.ac.in', phone: null, name: 'Test Student' },
      { key: 'parent', role: 'PARENT', email: 'parent@example.edu', phone: null, name: 'Test Parent' },
      { key: 'warden', role: 'WARDEN', email: 'warden@example.edu', phone: '9000000002', name: 'Test Warden' },
      { key: 'security', role: 'SECURITY', email: 'security@example.edu', phone: '9000000003', name: 'Test Security' },
      { key: 'admin', role: 'ADMIN', email: 'admin@example.edu', phone: '9000000001', name: 'Test Admin' },
    ];

    for (const r of roles) {
      const id = crypto.randomUUID();
      prisma._state.users.set(id, {
        id,
        email: r.email,
        phone: r.phone,
        passwordHash: passwordHashes[r.key],
        fullName: r.name,
        role: r.role,
        avatarUrl: null,
        isActive: true,
        emailVerifiedAt: new Date(),
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: null,
        passwordChangedAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        deletedAt: null,
      });

      if (r.role === 'STUDENT') {
        prisma._state.students.set(id, {
          id: crypto.randomUUID(),
          userId: id,
          rollNumber: 'O220001',
          departmentName: 'CSE',
          academicYear: 'E3',
          batch: '2024-2028',
          emergencyContact: '9000000000',
          isOutsideCampus: false,
          hostelBlock: { id: 'b1', code: 'BH-1', name: 'Block 1', curfewTime: '21:00' },
          hostelRoom: { id: 'r1', roomNumber: '204', floorNumber: 2 },
          deletedAt: null,
        });
      } else if (r.role === 'PARENT') {
        prisma._state.parents.set(id, {
          id: crypto.randomUUID(),
          userId: id,
          occupation: 'Engineer',
          deletedAt: null,
        });
      } else {
        prisma._state.staff.set(id, {
          id: crypto.randomUUID(),
          userId: id,
          employeeCode: `${r.role}-001`,
          designation: r.role,
          shiftInfo: 'General',
          deletedAt: null,
        });
      }
    }

    app = createApp({ prisma });
  });

  async function loginAs(email, password) {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ email, password });
    return { agent, res, token: res.body?.data?.accessToken };
  }

  it('health liveness and readiness endpoints return healthy status', async () => {
    const live = await request(app).get('/api/health');
    assert.equal(live.status, 200);
    assert.equal(live.body.data.status, 'UP');

    const ready = await request(app).get('/api/health/ready');
    assert.equal(ready.status, 200);
    assert.equal(ready.body.data.database, 'CONNECTED');
  });

  it('rejects invalid login input with 400 validation error', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'not-an-email', password: '' });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  });

  it('authenticates students across all RGUKT batches with studentid@rguktong.ac.in and staff with phone or email', async () => {
    // Bare Student ID (lowercase) succeeds
    const byId = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'o220001', password: 'Student@2026!', portalRole: 'STUDENT' });
    assert.equal(byId.status, 200);
    assert.equal(byId.body.data.user.role, 'STUDENT');

    // Non-RGUKT student email rejected
    const badDomain = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'o220001@gmail.com', password: 'Student@2026!', portalRole: 'STUDENT' });
    assert.equal(badDomain.status, 403);
    assert.equal(badDomain.body.error.code, 'INVALID_COLLEGE_ID');

    const badEmailPrefix = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'cp2026001@rguktong.ac.in', password: 'Student@2026!', portalRole: 'STUDENT' });
    assert.equal(badEmailPrefix.status, 403);
    assert.equal(badEmailPrefix.body.error.code, 'INVALID_COLLEGE_ID');

    // Student phone login rejected
    const studentPhone = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '9000000002', password: 'Warden@2026!', portalRole: 'STUDENT' });
    assert.equal(studentPhone.status, 400);
    assert.equal(studentPhone.body.error.code, 'INVALID_COLLEGE_ID');

    // All batches across O/S/R/N work via ID or studentid@rguktong.ac.in
    for (const studentId of ['O210100', 'S230101', 'R240102', 'N200103']) {
      const uid = crypto.randomUUID();
      prisma._state.users.set(uid, {
        id: uid,
        email: `${studentId.toLowerCase()}@rguktong.ac.in`,
        phone: null,
        passwordHash: passwordHashes.student,
        fullName: `Student ${studentId}`,
        role: 'STUDENT',
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        deletedAt: null,
      });
      prisma._state.students.set(uid, {
        id: crypto.randomUUID(),
        userId: uid,
        rollNumber: studentId,
        departmentName: 'CSE',
        academicYear: 'E2',
        isOutsideCampus: false,
        deletedAt: null,
      });
      const okById = await request(app)
        .post('/api/auth/login')
        .send({ identifier: studentId.toLowerCase(), password: 'Student@2026!', portalRole: 'STUDENT' });
      assert.equal(okById.status, 200, `${studentId} should be allowed by ID`);

      const okByEmail = await request(app)
        .post('/api/auth/login')
        .send({ identifier: `${studentId.toLowerCase()}@rguktong.ac.in`, password: 'Student@2026!', portalRole: 'STUDENT' });
      assert.equal(okByEmail.status, 200, `${studentId} should be allowed by email`);
    }

    // Warden & Security login with phone number (plain & +91)
    const wardenByPhone = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '9000000002', password: 'Warden@2026!', portalRole: 'WARDEN' });
    assert.equal(wardenByPhone.status, 200);
    assert.equal(wardenByPhone.body.data.user.role, 'WARDEN');

    const securityByPhone = await request(app)
      .post('/api/auth/login')
      .send({ identifier: '+91 9000000003', password: 'Security@2026!', portalRole: 'SECURITY' });
    assert.equal(securityByPhone.status, 200);
    assert.equal(securityByPhone.body.data.user.role, 'SECURITY');

    // Role mismatch on Student tab rejected
    const wrongTab = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'warden@example.edu', password: 'Warden@2026!', portalRole: 'STUDENT' });
    assert.equal(wrongTab.status, 403);
    assert.equal(wrongTab.body.error.code, 'INVALID_COLLEGE_ID');

    const wrongTabValidPrefix = await request(app)
      .post('/api/auth/login')
      .send({ identifier: 'o220001@rguktong.ac.in', password: 'Student@2026!', portalRole: 'WARDEN' });
    assert.equal(wrongTabValidPrefix.status, 403);
    assert.equal(wrongTabValidPrefix.body.error.code, 'ROLE_MISMATCH');
  });

  it('authenticates user, issues HTTP-only refresh cookie, and loads /me', async () => {
    const { agent, res, token } = await loginAs('o220001@rguktong.ac.in', 'Student@2026!');
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.role, 'STUDENT');
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.ok(token);

    const setCookie = res.headers['set-cookie']?.join(';') || '';
    assert.match(setCookie, /campuspass_rt=/);
    assert.match(setCookie, /HttpOnly/i);

    const meRes = await agent.get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.email, 'o220001@rguktong.ac.in');
  });

  it('locks account after configured failed attempts', async () => {
    for (let i = 0; i < 2; i += 1) {
      const fail = await request(app)
        .post('/api/auth/login')
        .send({ email: 'o220001@rguktong.ac.in', password: 'WrongPassword!' });
      assert.equal(fail.status, 401);
    }
    const third = await request(app)
      .post('/api/auth/login')
      .send({ email: 'o220001@rguktong.ac.in', password: 'WrongPassword!' });
    assert.equal(third.status, 423);
    assert.equal(third.body.error.code, 'ACCOUNT_LOCKED');

    const blocked = await request(app)
      .post('/api/auth/login')
      .send({ email: 'o220001@rguktong.ac.in', password: 'Student@2026!' });
    assert.equal(blocked.status, 423);
  });

  it('rotates refresh tokens and detects token reuse attacks', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'o220001@rguktong.ac.in', password: 'Student@2026!' });
    const firstCookie = loginRes.headers['set-cookie'][0].split(';')[0];

    const refreshRes = await request(app).post('/api/auth/refresh').set('Cookie', firstCookie);
    assert.equal(refreshRes.status, 200);
    const secondCookie = refreshRes.headers['set-cookie'][0].split(';')[0];
    assert.notEqual(firstCookie, secondCookie);

    // Replay old rotated token -> should revoke entire family
    const reuseRes = await request(app).post('/api/auth/refresh').set('Cookie', firstCookie);
    assert.equal(reuseRes.status, 401);
    assert.equal(reuseRes.body.error.code, 'SESSION_COMPROMISED');

    // Second token in same family must now also be rejected
    const afterReuse = await request(app).post('/api/auth/refresh').set('Cookie', secondCookie);
    assert.equal(afterReuse.status, 401);
  });

  it('revokes session on logout so old access token stops working immediately', async () => {
    const { agent, token } = await loginAs('warden@example.edu', 'Warden@2026!');
    const logoutRes = await agent.post('/api/auth/logout');
    assert.equal(logoutRes.status, 200);

    const afterLogout = await agent.get('/api/auth/me').set('Authorization', `Bearer ${token}`);
    assert.equal(afterLogout.status, 401);
    assert.equal(afterLogout.body.error.code, 'SESSION_REVOKED');
  });

  it('completes forgot-password OTP flow, rejects unregistered emails, and revokes prior sessions', async () => {
    // Unregistered email must return 404 asking the user to register
    const unknownRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'notregistered@rguktong.ac.in' });
    assert.equal(unknownRes.status, 404);
    assert.equal(unknownRes.body.error.code, 'ACCOUNT_NOT_FOUND');
    assert.match(unknownRes.body.error.message, /don't have an account/i);

    const { token: oldToken } = await loginAs('parent@example.edu', 'Parent@2026!');

    const forgotRes = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'parent@example.edu' });
    assert.equal(forgotRes.status, 200);
    const otp = forgotRes.body.data._testOtp;
    assert.match(otp, /^\d{6}$/);

    // Wrong OTP rejected
    const badOtp = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'parent@example.edu', otp: '000000', newPassword: 'NewParent@2026!' });
    assert.equal(badOtp.status, 400);

    // Valid OTP resets password
    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ email: 'parent@example.edu', otp, newPassword: 'NewParent@2026!' });
    assert.equal(resetRes.status, 200);

    // Old access token must be revoked
    const oldCheck = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${oldToken}`);
    assert.equal(oldCheck.status, 401);

    // Old password fails, new password succeeds
    const oldPwdLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'parent@example.edu', password: 'Parent@2026!' });
    assert.equal(oldPwdLogin.status, 401);

    const newPwdLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'parent@example.edu', password: 'NewParent@2026!' });
    assert.equal(newPwdLogin.status, 200);
  });

  it('enforces strict role-based access control across all 5 dashboards', async () => {
    const student = await loginAs('o220001@rguktong.ac.in', 'Student@2026!');
    const parent = await loginAs('parent@example.edu', 'Parent@2026!');
    const warden = await loginAs('warden@example.edu', 'Warden@2026!');
    const security = await loginAs('security@example.edu', 'Security@2026!');
    const admin = await loginAs('admin@example.edu', 'Admin@2026!');

    // Unauthenticated rejected
    assert.equal((await request(app).get('/api/students/dashboard')).status, 401);
    assert.equal((await request(app).get('/api/admin/dashboard')).status, 401);

    const endpoints = [
      { path: '/api/students/dashboard', allow: student.token, deny: [parent.token, warden.token, security.token, admin.token] },
      { path: '/api/warden/dashboard', allow: warden.token, deny: [student.token, parent.token, security.token, admin.token] },
      { path: '/api/security/dashboard', allow: security.token, deny: [student.token, parent.token, warden.token, admin.token] },
      { path: '/api/admin/dashboard', allow: admin.token, deny: [student.token, parent.token, warden.token, security.token] },
      { path: '/api/admin/users', allow: admin.token, deny: [student.token, parent.token, warden.token, security.token] },
    ];

    for (const ep of endpoints) {
      const ok = await request(app).get(ep.path).set('Authorization', `Bearer ${ep.allow}`);
      assert.equal(ok.status, 200, `${ep.path} should allow authorized role`);

      for (const deniedToken of ep.deny) {
        const denied = await request(app).get(ep.path).set('Authorization', `Bearer ${deniedToken}`);
        assert.equal(denied.status, 403, `${ep.path} should forbid unauthorized role`);
      }
    }
  });

  it('allows admin to deactivate a user and revokes their active session', async () => {
    const admin = await loginAs('admin@example.edu', 'Admin@2026!');
    const student = await loginAs('o220001@rguktong.ac.in', 'Student@2026!');
    const studentId = student.res.body.data.user.id;

    const patchRes = await request(app)
      .patch(`/api/admin/users/${studentId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false, reason: 'Graduated' });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.body.data.isActive, false);

    // Existing session revoked
    const meRes = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${student.token}`);
    assert.equal(meRes.status, 401);

    // Subsequent login blocked
    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'o220001@rguktong.ac.in', password: 'Student@2026!' });
    assert.equal(relogin.status, 403);
    assert.equal(relogin.body.error.code, 'ACCOUNT_INACTIVE');
  });

  it('allows students across all RGUKT batches to create accounts and forces STUDENT role', async () => {
    const hostelsRes = await request(app).get('/api/auth/hostels');
    assert.equal(hostelsRes.status, 200);
    assert.equal(hostelsRes.body.data.hostels.length, 1);
    const hostelId = hostelsRes.body.data.hostels[0].id;

    // Invalid campus prefix rejected
    const bad = await request(app).post('/api/auth/register').send({
      fullName: 'Bad Prefix Student',
      rollNumber: 'X210099',
      password: 'NewStudent@2026!',
    });
    assert.equal(bad.status, 400);

    // Non-rguktong email rejected
    const badEmail = await request(app).post('/api/auth/register').send({
      fullName: 'Bad Email Student',
      rollNumber: 'O230099',
      email: 'o230099@gmail.com',
      password: 'NewStudent@2026!',
    });
    assert.equal(badEmail.status, 400);

    // Missing email rejected (college email is required)
    const missingEmail = await request(app).post('/api/auth/register').send({
      fullName: 'No Email Student',
      rollNumber: 'O230098',
      password: 'NewStudent@2026!',
    });
    assert.equal(missingEmail.status, 400);

    // Valid registration succeeds, ignores attempted role escalation
    const ok = await request(app).post('/api/auth/register').send({
      fullName: 'New Ongole Student',
      rollNumber: 'r220555',
      email: 'r220555@rguktong.ac.in',
      hostelBlockId: hostelId,
      emergencyContact: '9876543210',
      password: 'NewStudent@2026!',
      role: 'ADMIN',
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.user.role, 'STUDENT');
    assert.equal(ok.body.data.user.email, 'r220555@rguktong.ac.in');
    assert.ok(ok.body.data.accessToken);
    assert.match(ok.headers['set-cookie']?.join(';') || '', /campuspass_rt=/);

    // Female registration without undertaking letter rejected
    const femaleMissingDoc = await request(app).post('/api/auth/register').send({
      fullName: 'Female Student',
      rollNumber: 'o220888',
      email: 'o220888@rguktong.ac.in',
      gender: 'FEMALE',
      hostelBlockId: hostelId,
      roomNumber: '204',
      idCardFrontUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      idCardBackUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      password: 'NewStudent@2026!',
    });
    assert.equal(femaleMissingDoc.status, 400);

    // Female registration WITH undertaking letter succeeds
    const femaleOk = await request(app).post('/api/auth/register').send({
      fullName: 'Female Student',
      rollNumber: 'o220888',
      email: 'o220888@rguktong.ac.in',
      gender: 'FEMALE',
      hostelBlockId: hostelId,
      roomNumber: '204',
      idCardFrontUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      idCardBackUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      undertakingLetterUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      password: 'NewStudent@2026!',
    });
    assert.equal(femaleOk.status, 201);
    assert.equal(femaleOk.body.data.user.studentProfile.gender, 'FEMALE');

    // Duplicate College ID rejected
    const dup = await request(app).post('/api/auth/register').send({
      fullName: 'Dup Student',
      rollNumber: 'R220555',
      email: 'r220555@rguktong.ac.in',
      password: 'NewStudent@2026!',
    });
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, 'COLLEGE_ID_EXISTS');
  });

  it('prevents admin from deactivating their own account', async () => {
    const admin = await loginAs('admin@example.edu', 'Admin@2026!');
    const adminId = admin.res.body.data.user.id;
    const res = await request(app)
      .patch(`/api/admin/users/${adminId}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'SELF_DEACTIVATION_FORBIDDEN');
  });
});

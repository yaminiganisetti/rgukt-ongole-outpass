process.env.NODE_ENV = 'test';
process.env.JWT_ACCESS_SECRET = 'test-only-campuspass-secret-key-at-least-32-chars';

const { describe, it, before, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const request = require('supertest');
const { createApp } = require('../src/app');
const { hashPassword } = require('../src/utils/crypto');

function createOtpTestPrisma() {
  const state = {
    users: new Map(),
    sessions: new Map(),
    resetTokens: new Map(),
    auditLogs: [],
  };

  return {
    _state: state,
    $queryRaw: async () => [{ ok: 1 }],
    $transaction: async (fn) => fn({
      passwordResetToken: {
        update: async ({ where, data }) => {
          const rec = state.resetTokens.get(where.id);
          Object.assign(rec, data);
          return { ...rec };
        },
        create: async ({ data }) => {
          const rec = { id: crypto.randomUUID(), usedAt: null, createdAt: new Date(), ...data };
          state.resetTokens.set(rec.id, rec);
          return { ...rec };
        },
      },
      user: {
        update: async ({ where, data }) => {
          const u = state.users.get(where.id);
          Object.assign(u, data);
          return { ...u };
        },
      },
      session: {
        updateMany: async ({ where, data }) => {
          for (const s of state.sessions.values()) {
            if (s.userId === where.userId && s.revokedAt === null) Object.assign(s, data);
          }
          return { count: 1 };
        },
      },
    }),
    user: {
      findUnique: async ({ where }) => {
        if (where.id) return state.users.get(where.id) || null;
        if (where.email) return [...state.users.values()].find((u) => u.email === where.email) || null;
        if (where.phone) return [...state.users.values()].find((u) => u.phone === where.phone) || null;
        return null;
      },
      update: async ({ where, data }) => {
        const u = state.users.get(where.id);
        Object.assign(u, data);
        return { ...u };
      },
    },
    staff: { findUnique: async () => null },
    student: { findUnique: async () => null },
    parent: { findUnique: async () => null },
    session: {
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), revokedAt: null, createdAt: new Date(), ...data };
        state.sessions.set(rec.id, rec);
        return { ...rec };
      },
      findUnique: async ({ where }) => state.sessions.get(where.id) || null,
      updateMany: async () => ({ count: 0 }),
    },
    passwordResetToken: {
      findFirst: async ({ where }) => {
        const matches = [...state.resetTokens.values()]
          .filter((r) => r.userId === where.userId)
          .sort((a, b) => b.createdAt - a.createdAt);
        return matches[0] || null;
      },
      findUnique: async ({ where, include }) => {
        const rec = [...state.resetTokens.values()].find((r) => r.tokenHash === where.tokenHash);
        if (!rec) return null;
        return { ...rec, ...(include?.user ? { user: state.users.get(rec.userId) || null } : {}) };
      },
      create: async ({ data }) => {
        const rec = { id: crypto.randomUUID(), usedAt: null, createdAt: new Date(), ...data };
        state.resetTokens.set(rec.id, rec);
        return { ...rec };
      },
      updateMany: async ({ where, data }) => {
        let count = 0;
        for (const r of state.resetTokens.values()) {
          if (r.userId === where.userId && r.usedAt === null) {
            Object.assign(r, data);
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
}

describe('Forgot Password Email OTP Security Flow', () => {
  let prisma;
  let app;
  let pwdHash;

  before(async () => {
    pwdHash = await hashPassword('OldPass@2026!');
  });

  beforeEach(() => {
    prisma = createOtpTestPrisma();
    const accounts = [
      { id: crypto.randomUUID(), email: 'o220001@rguktong.ac.in', phone: null, fullName: 'Student', role: 'STUDENT' },
      { id: crypto.randomUUID(), email: 'caretaker@gmail.com', phone: '9000000011', fullName: 'Caretaker', role: 'WARDEN' },
      { id: crypto.randomUUID(), email: 'boyswarden@rguktong.ac.in', phone: null, fullName: 'Boys Warden', role: 'WARDEN' },
      { id: crypto.randomUUID(), email: 'associatedsw@rguktong.ac.in', phone: null, fullName: 'Associate DSW', role: 'WARDEN' },
      { id: crypto.randomUUID(), email: 'dsw@rguktong.ac.in', phone: null, fullName: 'DSW', role: 'WARDEN' },
      { id: crypto.randomUUID(), email: 'security@rguktong.ac.in', phone: '9000000012', fullName: 'Security', role: 'SECURITY' },
    ];
    for (const a of accounts) {
      prisma._state.users.set(a.id, {
        ...a,
        passwordHash: pwdHash,
        isActive: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
        deletedAt: null,
      });
    }
    app = createApp({ prisma });
  });

  it('issues OTP, enforces resend cooldown, verifies OTP, and resets password with single-use token', async () => {
    const forgot1 = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'o220001@rguktong.ac.in' });
    assert.equal(forgot1.status, 200);
    assert.equal(forgot1.body.data.resendCooldownSeconds, 60);
    assert.equal(forgot1.body.data.maxAttempts, 5);
    const otp = forgot1.body.data._testOtp;

    // Immediate resend must be blocked with 429 OTP_COOLDOWN
    const forgot2 = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'o220001@rguktong.ac.in' });
    assert.equal(forgot2.status, 429);
    assert.equal(forgot2.body.error.code, 'OTP_COOLDOWN');

    // Step 2: verify OTP returns single-use reset token
    const verifyRes = await request(app)
      .post('/api/auth/verify-reset-otp')
      .send({ identifier: 'o220001@rguktong.ac.in', otp });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.verified, true);
    const resetToken = verifyRes.body.data.resetToken;
    assert.ok(resetToken && resetToken.length > 20);

    // Replaying the consumed OTP must fail
    const replayOtp = await request(app)
      .post('/api/auth/verify-reset-otp')
      .send({ identifier: 'o220001@rguktong.ac.in', otp });
    assert.equal(replayOtp.status, 400);

    // Step 3: reset password with verified token
    const resetRes = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetToken, newPassword: 'NewStrong@2026!' });
    assert.equal(resetRes.status, 200);

    // Replaying the consumed reset token must fail
    const replayToken = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetToken, newPassword: 'AnotherStrong@2026!' });
    assert.equal(replayToken.status, 400);
  });

  it('invalidates OTP after 5 failed verification attempts', async () => {
    const forgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ identifier: 'dsw@rguktong.ac.in' });
    assert.equal(forgot.status, 200);
    const realOtp = forgot.body.data._testOtp;
    const wrongOtp = realOtp === '111111' ? '222222' : '111111';

    for (let i = 1; i <= 4; i += 1) {
      const bad = await request(app)
        .post('/api/auth/verify-reset-otp')
        .send({ identifier: 'dsw@rguktong.ac.in', otp: wrongOtp });
      assert.equal(bad.status, 400);
      assert.match(bad.body.error.message, new RegExp(`${5 - i} attempt`));
    }

    // 5th wrong attempt locks & invalidates the OTP
    const locked = await request(app)
      .post('/api/auth/verify-reset-otp')
      .send({ identifier: 'dsw@rguktong.ac.in', otp: wrongOtp });
    assert.equal(locked.status, 429);
    assert.equal(locked.body.error.code, 'OTP_MAX_ATTEMPTS');

    // Even the real OTP must now be rejected
    const afterLock = await request(app)
      .post('/api/auth/verify-reset-otp')
      .send({ identifier: 'dsw@rguktong.ac.in', otp: realOtp });
    assert.equal(afterLock.status, 429);
  });
});

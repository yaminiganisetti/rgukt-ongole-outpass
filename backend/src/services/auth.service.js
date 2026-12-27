const crypto = require('crypto');
const { env } = require('../config/env');
const logger = require('../config/logger');
const { AppError } = require('../utils/errors');
const { sendPasswordResetOtpEmail } = require('../utils/email');
const { sendPasswordResetOtpSms } = require('../utils/sms');
const {
  hashPassword,
  verifyPassword,
  generateSecureToken,
  hashToken,
  generateUuid,
} = require('../utils/crypto');
const { signAccessToken } = require('../utils/jwt');
const {
  STUDENT_ID_PREFIX_REGEX,
  STUDENT_ID_FULL_REGEX,
  STUDENT_EMAIL_REGEX,
  PHONE_REGEX,
} = require('../validators/auth.validators');
const { google } = require('googleapis');
const {
  findAuthorizedWardenByEmail,
  findAuthorizedWardenByName,
  isCaretakerStaff,
  isAuthorizedWardenUser,
} = require('../config/authorizedWardens');

// In-memory single-use handoff codes for Google redirect login (60s TTL, never stored in DB)
const googleHandoffStore = new Map();
const GOOGLE_HANDOFF_TTL_MS = 60 * 1000;

function pruneGoogleHandoffs() {
  const now = Date.now();
  for (const [k, entry] of googleHandoffStore.entries()) {
    if (!entry || entry.expiresAt <= now) googleHandoffStore.delete(k);
  }
  if (googleHandoffStore.size > 500) {
    const oldestKey = googleHandoffStore.keys().next().value;
    if (oldestKey) googleHandoffStore.delete(oldestKey);
  }
}

function resolveSafeFrontendBase() {
  const configured = (env.FRONTEND_URL || '').trim().replace(/\/+$/, '');
  if (configured && configured !== 'http://localhost:5173') return configured;
  const prodOrigin = (env.corsOrigins || []).find((o) => o.startsWith('https://'));
  return (prodOrigin || configured || 'http://localhost:5173').replace(/\/+$/, '');
}

const DUMMY_PASSWORD_HASH_PROMISE = hashPassword('TimingEqualizer@2026!');

// In-memory tracking for per-user OTP attempts and resend cooldown (supplemented by DB createdAt check)
const otpAttemptState = new Map();
const otpCooldownState = new Map();

function resetOtpTrackingForUser(userId) {
  otpAttemptState.delete(userId);
}

function recordFailedOtpAttempt(userId, maxAttempts) {
  const prev = otpAttemptState.get(userId) || { count: 0 };
  const count = prev.count + 1;
  otpAttemptState.set(userId, { count, updatedAt: Date.now() });
  return { count, remaining: Math.max(0, maxAttempts - count), locked: count >= maxAttempts };
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    fullName: user.fullName,
    role: user.role,
    avatarUrl: user.avatarUrl,
    isActive: user.isActive,
    emailVerifiedAt: user.emailVerifiedAt,
    lastLoginAt: user.lastLoginAt,
    passwordChangedAt: user.passwordChangedAt,
    createdAt: user.createdAt,
  };
}

function normalizePhoneArray(list) {
  const seen = new Set();
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const digits = String(item || '').replace(/\D/g, '');
    const normalized =
      digits.length > 10 && digits.startsWith('91')
        ? digits.slice(-10)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : digits;
    if (/^\d{10,15}$/.test(normalized) && !seen.has(normalized)) {
      seen.add(normalized);
      out.push(normalized);
      if (out.length >= 20) break;
    }
  }
  return out;
}

function createAuthService(prisma, auditService, options = {}) {
  const googleTokenVerifier = options?.googleTokenVerifier || null;
  async function loadUserProfile(userId) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
        deletedAt: true,
        studentProfile: {
          select: {
            id: true,
            rollNumber: true,
            departmentName: true,
            academicYear: true,
            batch: true,
            emergencyContact: true,
            extractedIdPhones: true,
            extractedUndertakingPhones: true,
            isOutsideCampus: true,
            hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
            hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
          },
        },
        parentProfile: {
          select: {
            id: true,
            occupation: true,
            alternatePhone: true,
            guardianLinks: {
              where: { isActive: true, isVerified: true },
              select: {
                id: true,
                relation: true,
                isPrimary: true,
                student: {
                  select: {
                    id: true,
                    rollNumber: true,
                    departmentName: true,
                    academicYear: true,
                    isOutsideCampus: true,
                    user: { select: { fullName: true, email: true } },
                    hostelBlock: { select: { code: true, name: true } },
                    hostelRoom: { select: { roomNumber: true } },
                  },
                },
              },
            },
          },
        },
        staffProfile: {
          select: {
            id: true,
            employeeCode: true,
            designation: true,
            department: true,
            shiftInfo: true,
            assignments: {
              where: { isActive: true },
              select: {
                id: true,
                roleLabel: true,
                isPrimary: true,
                hostelBlock: { select: { id: true, code: true, name: true } },
                gate: { select: { id: true, code: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!user || user.deletedAt) return null;
    const { deletedAt: _deleted, ...safe } = user;
    return safe;
  }

  async function issueSessionAndTokens(user, req, existingFamily = null) {
    const refreshToken = generateSecureToken(48);
    const refreshTokenHash = hashToken(refreshToken);
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
    const tokenFamily = existingFamily || generateUuid();

    const session = await prisma.session.create({
      data: {
        userId: user.id,
        refreshTokenHash,
        tokenFamily,
        userAgent: req?.get?.('user-agent')?.slice(0, 500) || null,
        ipAddress: req?.ip || req?.socket?.remoteAddress || null,
        expiresAt,
        lastUsedAt: new Date(),
      },
    });

    const accessToken = signAccessToken({
      userId: user.id,
      role: user.role,
      email: user.email,
      sessionId: session.id,
    });

    return { accessToken, refreshToken, session };
  }

  async function login({ email, identifier, password, portalRole, req }) {
    const rawIdentifier = String(identifier || email || '').trim();
    const isEmailInput = rawIdentifier.includes('@');
    const compactPhone = rawIdentifier.replace(/[\s\-()]/g, '');
    const isPhoneInput = !isEmailInput && PHONE_REGEX.test(compactPhone);
    let user = null;
    let studentRecord = null;

    if (!rawIdentifier) {
      throw new AppError(400, 'VALIDATION_ERROR', 'College ID, email, or phone number is required');
    }

    if (isEmailInput) {
      const normalizedEmail = rawIdentifier.toLowerCase();
      if (portalRole === 'STUDENT' && !STUDENT_EMAIL_REGEX.test(normalizedEmail)) {
        throw new AppError(
          403,
          'INVALID_COLLEGE_ID',
          'Only college email (@rguktong.ac.in) can login.'
        );
      }
      user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    } else if (isPhoneInput) {
      if (portalRole === 'STUDENT') {
        throw new AppError(
          400,
          'INVALID_COLLEGE_ID',
          'Students must sign in with their College ID or studentid@rguktong.ac.in email.'
        );
      }
      const digitsOnly = compactPhone.replace(/^\+/, '');
      const candidates = [compactPhone];
      if (digitsOnly !== compactPhone) candidates.push(digitsOnly);
      if (digitsOnly.length > 10) candidates.push(digitsOnly.slice(-10));

      for (const phoneCandidate of candidates) {
        user = await prisma.user.findUnique({ where: { phone: phoneCandidate } });
        if (user) break;
      }
    } else {
      if (!STUDENT_ID_FULL_REGEX.test(rawIdentifier)) {
        throw new AppError(
          400,
          'INVALID_COLLEGE_ID',
          'Enter a valid RGUKT Student ID (e.g. O220001, O230001, S210001) or studentid@rguktong.ac.in email.'
        );
      }
      const normalizedRoll = rawIdentifier.toUpperCase();
      studentRecord = await prisma.student.findUnique({
        where: { rollNumber: normalizedRoll },
        include: { user: true },
      });
      user = studentRecord?.user || null;
      // Fallback: also allow logging in with bare student ID matching <id>@rguktong.ac.in
      if (!user) {
        user = await prisma.user.findUnique({
          where: { email: `${rawIdentifier.toLowerCase()}@rguktong.ac.in` },
        });
      }
    }

    if (!user || user.deletedAt) {
      await verifyPassword(await DUMMY_PASSWORD_HASH_PROMISE, password);
      await auditService.log({
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'USER',
        newValues: { reason: isEmailInput ? 'UNKNOWN_EMAIL' : isPhoneInput ? 'UNKNOWN_PHONE' : 'UNKNOWN_COLLEGE_ID' },
        req,
      });
      throw new AppError(
        401,
        'INVALID_CREDENTIALS',
        isPhoneInput
          ? 'Invalid phone number or password'
          : isEmailInput
            ? 'Invalid email or password'
            : 'Invalid Student ID or password'
      );
    }

    if (portalRole && user.role !== portalRole) {
      throw new AppError(
        403,
        'ROLE_MISMATCH',
        `This account belongs to the ${user.role} portal. Please select the matching role tab.`
      );
    }

    if (user.role === 'STUDENT') {
      if (isPhoneInput) {
        throw new AppError(
          403,
          'INVALID_COLLEGE_ID',
          'Students must sign in with their College ID or studentid@rguktong.ac.in email.'
        );
      }
      if (!studentRecord && prisma.student?.findUnique) {
        studentRecord = await prisma.student.findUnique({ where: { userId: user.id } });
      }
      const roll = studentRecord?.rollNumber || '';
      const hasValidRoll = STUDENT_ID_PREFIX_REGEX.test(roll);
      const hasValidEmail = STUDENT_EMAIL_REGEX.test(user.email || '');
      if (!hasValidRoll && !hasValidEmail) {
        await auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_COLLEGE_ID_BLOCKED',
          entityType: 'USER',
          entityId: user.id,
          req,
        });
        throw new AppError(
          403,
          'INVALID_COLLEGE_ID',
          'Student accounts must use a valid RGUKT ID and @rguktong.ac.in email.'
        );
      }
    }

    if (user.role === 'WARDEN' && env.NODE_ENV !== 'test') {
      const staffProfile = prisma.staff?.findUnique
        ? await prisma.staff.findUnique({ where: { userId: user.id }, select: { employeeCode: true } })
        : null;
      const isCaretaker = isCaretakerStaff(staffProfile);
      if (!isCaretaker && !isAuthorizedWardenUser(user)) {
        await auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_UNAUTHORIZED_WARDEN',
          entityType: 'USER',
          entityId: user.id,
          newValues: { fullName: user.fullName, email: user.email },
          req,
        });
        throw new AppError(
          403,
          'UNAUTHORIZED_WARDEN',
          'Access denied. Only registered caretakers and official RGUKT Ongole wardens/DSW can sign in.'
        );
      }
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const remainingMinutes = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      await auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_LOCKED',
        entityType: 'USER',
        entityId: user.id,
        req,
      });
      throw new AppError(
        423,
        'ACCOUNT_LOCKED',
        `Account temporarily locked due to failed login attempts. Try again in ${remainingMinutes} minute(s).`
      );
    }

    const passwordValid = await verifyPassword(user.passwordHash, password);
    if (!passwordValid) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= env.MAX_FAILED_LOGIN_ATTEMPTS;
      const lockedUntil = shouldLock
        ? new Date(Date.now() + env.ACCOUNT_LOCK_MINUTES * 60 * 1000)
        : null;

      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: shouldLock ? 0 : nextAttempts, lockedUntil },
      });

      await auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: shouldLock ? 'AUTH_ACCOUNT_LOCKED' : 'AUTH_LOGIN_FAILED',
        entityType: 'USER',
        entityId: user.id,
        newValues: { failedAttempts: nextAttempts, locked: shouldLock },
        req,
      });

      if (shouldLock) {
        throw new AppError(
          423,
          'ACCOUNT_LOCKED',
          `Too many failed attempts. Account locked for ${env.ACCOUNT_LOCK_MINUTES} minutes.`
        );
      }
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (!user.isActive) {
      await auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_DEACTIVATED',
        entityType: 'USER',
        entityId: user.id,
        req,
      });
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        'Your account is deactivated. Contact the administrator.'
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const { accessToken, refreshToken, session } = await issueSessionAndTokens(user, req);
    const profile = await loadUserProfile(user.id);

    await auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_SUCCESS',
      entityType: 'SESSION',
      entityId: session.id,
      req,
    });

    return { accessToken, refreshToken, sessionId: session.id, user: profile || sanitizeUser(user) };
  }

  async function refresh({ refreshToken, req }) {
    if (!refreshToken) throw new AppError(401, 'REFRESH_REQUIRED', 'Refresh session is required');

    const tokenHash = hashToken(refreshToken);
    const existing = await prisma.session.findUnique({
      where: { refreshTokenHash: tokenHash },
      include: { user: true },
    });
    if (!existing) throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh session');

    if (existing.revokedAt) {
      await prisma.session.updateMany({
        where: { tokenFamily: existing.tokenFamily, revokedAt: null },
        data: { revokedAt: new Date(), revokeReason: 'TOKEN_REUSE_DETECTED' },
      });
      await auditService.log({
        actorUserId: existing.userId,
        actorRole: existing.user?.role || null,
        action: 'AUTH_REFRESH_REUSE_DETECTED',
        entityType: 'SESSION',
        entityId: existing.id,
        req,
      });
      throw new AppError(401, 'SESSION_COMPROMISED', 'Session revoked due to suspicious activity');
    }

    if (existing.expiresAt <= new Date()) {
      await prisma.session.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), revokeReason: 'EXPIRED' },
      });
      throw new AppError(401, 'SESSION_EXPIRED', 'Session has expired. Please sign in again.');
    }

    if (!existing.user || existing.user.deletedAt || !existing.user.isActive) {
      await prisma.session.update({
        where: { id: existing.id },
        data: { revokedAt: new Date(), revokeReason: 'ACCOUNT_INACTIVE' },
      });
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated or unavailable');
    }

    await prisma.session.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), revokeReason: 'ROTATED', lastUsedAt: new Date() },
    });

    const { accessToken, refreshToken: nextRefreshToken, session } = await issueSessionAndTokens(
      existing.user,
      req,
      existing.tokenFamily
    );
    const profile = await loadUserProfile(existing.userId);
    return {
      accessToken,
      refreshToken: nextRefreshToken,
      sessionId: session.id,
      user: profile || sanitizeUser(existing.user),
    };
  }

  async function logout({ refreshToken, auth, req }) {
    const now = new Date();
    if (refreshToken) {
      const session = await prisma.session.findUnique({ where: { refreshTokenHash: hashToken(refreshToken) } });
      if (session && !session.revokedAt) {
        await prisma.session.update({
          where: { id: session.id },
          data: { revokedAt: now, revokeReason: 'USER_LOGOUT' },
        });
      }
    } else if (auth?.sessionId) {
      await prisma.session.updateMany({
        where: { id: auth.sessionId, userId: auth.userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'USER_LOGOUT' },
      });
    }
    await auditService.log({
      actorUserId: auth?.userId || null,
      actorRole: auth?.role || null,
      action: 'AUTH_LOGOUT',
      entityType: 'SESSION',
      entityId: auth?.sessionId || null,
      req,
    });
  }

  async function findUserByEmailOrPhone(rawInput) {
    const raw = String(rawInput || '').trim();
    if (!raw) return { user: null, isPhone: false };
    if (raw.includes('@')) {
      const normalizedEmail = raw.toLowerCase();
      const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      return { user, isPhone: false, normalized: normalizedEmail };
    }
    const compactPhone = raw.replace(/[\s\-()]/g, '');
    const digitsOnly = compactPhone.replace(/^\+/, '');
    const candidates = [compactPhone];
    if (digitsOnly !== compactPhone) candidates.push(digitsOnly);
    if (digitsOnly.length > 10) candidates.push(digitsOnly.slice(-10));
    let user = null;
    for (const phoneCandidate of candidates) {
      user = await prisma.user.findUnique({ where: { phone: phoneCandidate } });
      if (user) break;
    }
    return { user, isPhone: true, normalized: digitsOnly.slice(-10) };
  }

  function maskDestination(value, isPhone) {
    const s = String(value || '');
    if (isPhone) {
      const d = s.replace(/\D/g, '');
      return d.length >= 4 ? `${'*'.repeat(Math.max(4, d.length - 4))}${d.slice(-4)}` : '****';
    }
    const [local, domain] = s.split('@');
    if (!domain) return s;
    const head = local.slice(0, 2);
    return `${head}${'*'.repeat(Math.max(2, local.length - 2))}@${domain}`;
  }

  async function forgotPassword({ email, identifier, req }) {
    const rawInput = (identifier || email || '').trim();
    const { user, isPhone, normalized } = await findUserByEmailOrPhone(rawInput);

    if (!user || user.deletedAt) {
      await auditService.log({
        action: isPhone ? 'AUTH_PASSWORD_RESET_UNKNOWN_PHONE' : 'AUTH_PASSWORD_RESET_UNKNOWN_EMAIL',
        entityType: 'USER',
        newValues: isPhone ? { phone: normalized } : { email: normalized },
        req,
      });
      throw new AppError(
        404,
        'ACCOUNT_NOT_FOUND',
        isPhone
          ? "You don't have an account with this phone number. Please register first."
          : "You don't have an account with this email. Please register first."
      );
    }

    if (!user.isActive) {
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        'Your account is deactivated. Contact the administrator.'
      );
    }

    const cooldownSeconds = env.OTP_RESEND_COOLDOWN_SECONDS || 60;
    const maxAttempts = env.OTP_MAX_ATTEMPTS || 5;
    const nowMs = Date.now();

    // Enforce per-user resend cooldown (checks both DB latest token and in-memory timestamp)
    let lastRequestedAtMs = otpCooldownState.get(user.id) || 0;
    if (typeof prisma.passwordResetToken?.findFirst === 'function') {
      try {
        const latest = await prisma.passwordResetToken.findFirst({
          where: { userId: user.id },
          orderBy: { createdAt: 'desc' },
          select: { createdAt: true },
        });
        if (latest?.createdAt) {
          const dbMs = new Date(latest.createdAt).getTime();
          if (dbMs > lastRequestedAtMs) lastRequestedAtMs = dbMs;
        }
      } catch {
        // Ignore if minimal mock
      }
    }
    if (lastRequestedAtMs > 0) {
      const elapsedSec = Math.floor((nowMs - lastRequestedAtMs) / 1000);
      if (elapsedSec < cooldownSeconds) {
        const retryAfterSeconds = cooldownSeconds - elapsedSec;
        throw new AppError(
          429,
          'OTP_COOLDOWN',
          `Please wait ${retryAfterSeconds} seconds before requesting another OTP.`,
          { retryAfterSeconds }
        );
      }
    }

    // Invalidate any previous unused OTP/reset records for this user and reset failed attempts
    await prisma.passwordResetToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: new Date() },
    });
    resetOtpTrackingForUser(user.id);
    otpCooldownState.set(user.id, nowMs);

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = hashToken(`otp:${user.id}:${otp}`);
    const expiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

    await prisma.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: otpHash,
        expiresAt,
        ipAddress: req?.ip || req?.socket?.remoteAddress || null,
      },
    });

    let resetTokenForTest = null;
    if (env.NODE_ENV === 'test') {
      const rawToken = generateSecureToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawToken),
          expiresAt,
          ipAddress: req?.ip || req?.socket?.remoteAddress || null,
        },
      });
      resetTokenForTest = rawToken;
    }

    await auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_PASSWORD_RESET_OTP_REQUESTED',
      entityType: 'USER',
      entityId: user.id,
      newValues: { channel: isPhone ? 'SMS' : 'EMAIL' },
      req,
    });

    let mailResult = { delivered: false, emailConfigured: false };
    let smsResult = { delivered: false, smsConfigured: false };
    let deliveryChannel = isPhone ? 'SMS' : 'EMAIL';

    if (isPhone) {
      smsResult = await sendPasswordResetOtpSms({
        to: user.phone,
        otp,
        expiresMinutes: env.PASSWORD_RESET_TTL_MINUTES,
      });
      // Fallback to registered email if SMS is unavailable and email exists
      if (!smsResult.delivered && user.email) {
        mailResult = await sendPasswordResetOtpEmail({
          to: user.email,
          fullName: user.fullName,
          otp,
          expiresMinutes: env.PASSWORD_RESET_TTL_MINUTES,
        });
        if (mailResult.delivered) deliveryChannel = 'EMAIL';
      }
    } else {
      mailResult = await sendPasswordResetOtpEmail({
        to: user.email,
        fullName: user.fullName,
        otp,
        expiresMinutes: env.PASSWORD_RESET_TTL_MINUTES,
      });
      // Fallback to registered phone if email is unavailable and phone exists
      if (!mailResult.delivered && user.phone) {
        smsResult = await sendPasswordResetOtpSms({
          to: user.phone,
          otp,
          expiresMinutes: env.PASSWORD_RESET_TTL_MINUTES,
        });
        if (smsResult.delivered) deliveryChannel = 'SMS';
      }
    }

    const delivered = Boolean(mailResult.delivered || smsResult.delivered);
    const configured = Boolean(mailResult.emailConfigured || smsResult.smsConfigured);
    const destinationMasked =
      deliveryChannel === 'SMS'
        ? maskDestination(user.phone, true)
        : maskDestination(user.email, false);

    const message = delivered
      ? `A 6-digit OTP has been sent to ${destinationMasked}. It expires in ${env.PASSWORD_RESET_TTL_MINUTES} minutes.`
      : configured
        ? 'Could not deliver the OTP right now. Please try again shortly.'
        : isPhone
          ? 'SMS delivery is not configured yet (set SMS_PROVIDER=fast2sms and FAST2SMS_API_KEY, or SMS_PROVIDER=twilio in Render).'
          : 'Email delivery is not configured yet (set EMAIL_PROVIDER=smtp with SMTP_USER and SMTP_PASS in Render).';

    return {
      message,
      email: user.email,
      deliveryChannel,
      destinationMasked,
      delivered,
      providerConfigured: configured,
      emailDelivered: mailResult.delivered,
      emailConfigured: mailResult.emailConfigured,
      smsDelivered: smsResult.delivered,
      smsConfigured: smsResult.smsConfigured,
      expiresInMinutes: env.PASSWORD_RESET_TTL_MINUTES,
      resendCooldownSeconds: cooldownSeconds,
      maxAttempts,
      ...(env.NODE_ENV === 'test' ? { _testOtp: otp, _testResetToken: resetTokenForTest } : {}),
    };
  }

  async function verifyResetOtp({ email, identifier, otp, req }) {
    const rawLookup = identifier || email;
    const { user, isPhone } = await findUserByEmailOrPhone(rawLookup);
    if (!user || user.deletedAt) {
      throw new AppError(
        404,
        'ACCOUNT_NOT_FOUND',
        isPhone
          ? "You don't have an account with this phone number. Please register first."
          : "You don't have an account with this email. Please register first."
      );
    }
    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Your account is deactivated. Contact the administrator.');
    }

    const maxAttempts = env.OTP_MAX_ATTEMPTS || 5;
    const currentAttempts = otpAttemptState.get(user.id)?.count || 0;
    if (currentAttempts >= maxAttempts) {
      throw new AppError(
        429,
        'OTP_MAX_ATTEMPTS',
        'Too many invalid OTP attempts. Please request a new OTP.'
      );
    }

    const otpHash = hashToken(`otp:${user.id}:${String(otp || '').trim()}`);
    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: otpHash },
    });

    if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt <= new Date()) {
      const attempt = recordFailedOtpAttempt(user.id, maxAttempts);
      if (attempt.locked) {
        await prisma.passwordResetToken.updateMany({
          where: { userId: user.id, usedAt: null },
          data: { usedAt: new Date() },
        });
        await auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'AUTH_PASSWORD_RESET_OTP_LOCKED',
          entityType: 'USER',
          entityId: user.id,
          req,
        });
        throw new AppError(
          429,
          'OTP_MAX_ATTEMPTS',
          'Too many invalid OTP attempts. Your OTP has been invalidated. Please request a new OTP.'
        );
      }
      throw new AppError(
        400,
        'INVALID_RESET_OTP',
        `Invalid or expired OTP. ${attempt.remaining} attempt(s) remaining.`,
        { remainingAttempts: attempt.remaining }
      );
    }

    const now = new Date();
    const verifiedToken = generateSecureToken(32);
    const verifiedExpiresAt = new Date(Date.now() + env.PASSWORD_RESET_TTL_MINUTES * 60 * 1000);

    await prisma.$transaction(async (tx) => {
      // Consume OTP immediately so it cannot be replayed
      await tx.passwordResetToken.update({ where: { id: resetRecord.id }, data: { usedAt: now } });
      // Issue short-lived single-use reset token for the Set New Password step
      await tx.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(verifiedToken),
          expiresAt: verifiedExpiresAt,
          ipAddress: req?.ip || req?.socket?.remoteAddress || null,
        },
      });
    });

    resetOtpTrackingForUser(user.id);
    await auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_PASSWORD_RESET_OTP_VERIFIED',
      entityType: 'USER',
      entityId: user.id,
      req,
    });

    return {
      verified: true,
      resetToken: verifiedToken,
      expiresInMinutes: env.PASSWORD_RESET_TTL_MINUTES,
      message: 'OTP verified. Enter your new password.',
    };
  }

  async function resetPassword({ token, email, identifier, otp, newPassword, req }) {
    let tokenHashToFind = null;
    let lookedUpUser = null;
    const rawLookup = identifier || email;
    if (token) {
      tokenHashToFind = hashToken(token);
    } else if (rawLookup && otp) {
      const { user, isPhone } = await findUserByEmailOrPhone(rawLookup);
      if (!user || user.deletedAt) {
        throw new AppError(
          404,
          'ACCOUNT_NOT_FOUND',
          isPhone
            ? "You don't have an account with this phone number. Please register first."
            : "You don't have an account with this email. Please register first."
        );
      }
      lookedUpUser = user;
      const maxAttempts = env.OTP_MAX_ATTEMPTS || 5;
      if ((otpAttemptState.get(user.id)?.count || 0) >= maxAttempts) {
        throw new AppError(
          429,
          'OTP_MAX_ATTEMPTS',
          'Too many invalid OTP attempts. Please request a new OTP.'
        );
      }
      tokenHashToFind = hashToken(`otp:${user.id}:${otp.trim()}`);
    } else {
      throw new AppError(400, 'INVALID_RESET_TOKEN', 'Provide a valid verified reset token or 6-digit OTP');
    }

    const resetRecord = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: tokenHashToFind },
      include: { user: true },
    });
    if (!resetRecord || resetRecord.usedAt || resetRecord.expiresAt <= new Date()) {
      if (lookedUpUser) {
        const maxAttempts = env.OTP_MAX_ATTEMPTS || 5;
        const attempt = recordFailedOtpAttempt(lookedUpUser.id, maxAttempts);
        if (attempt.locked) {
          await prisma.passwordResetToken.updateMany({
            where: { userId: lookedUpUser.id, usedAt: null },
            data: { usedAt: new Date() },
          });
          await auditService.log({
            actorUserId: lookedUpUser.id,
            actorRole: lookedUpUser.role,
            action: 'AUTH_PASSWORD_RESET_OTP_LOCKED',
            entityType: 'USER',
            entityId: lookedUpUser.id,
            req,
          });
          throw new AppError(
            429,
            'OTP_MAX_ATTEMPTS',
            'Too many invalid OTP attempts. Your OTP has been invalidated. Please request a new OTP.'
          );
        }
        throw new AppError(
          400,
          'INVALID_RESET_OTP',
          `Invalid or expired OTP. ${attempt.remaining} attempt(s) remaining.`
        );
      }
      throw new AppError(400, 'INVALID_RESET_OTP', 'The OTP or reset token is invalid or has expired');
    }
    if (!resetRecord.user || resetRecord.user.deletedAt || !resetRecord.user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated or unavailable');
    }

    resetOtpTrackingForUser(resetRecord.userId);
    otpCooldownState.delete(resetRecord.userId);

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.passwordResetToken.update({ where: { id: resetRecord.id }, data: { usedAt: now } });
      await tx.user.update({
        where: { id: resetRecord.userId },
        data: { passwordHash, passwordChangedAt: now, failedLoginAttempts: 0, lockedUntil: null },
      });
      await tx.session.updateMany({
        where: { userId: resetRecord.userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'PASSWORD_RESET' },
      });
    });

    await auditService.log({
      actorUserId: resetRecord.userId,
      actorRole: resetRecord.user.role,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'USER',
      entityId: resetRecord.userId,
      req,
    });
    return { message: 'Password has been reset successfully. Please sign in with your new password.' };
  }

  async function changePassword({ userId, currentSessionId, currentPassword, newPassword, req }) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || !user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated or unavailable');
    }
    if (!(await verifyPassword(user.passwordHash, currentPassword))) {
      throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
    }
    if (currentPassword === newPassword) {
      throw new AppError(400, 'PASSWORD_UNCHANGED', 'New password must be different from current password');
    }

    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash, passwordChangedAt: now } });
      await tx.session.updateMany({
        where: { userId: user.id, revokedAt: null, id: { not: currentSessionId } },
        data: { revokedAt: now, revokeReason: 'PASSWORD_CHANGED' },
      });
    });
    await auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: user.id,
      req,
    });
    return { message: 'Password updated successfully. Other active sessions were signed out.' };
  }

  async function listSessions(userId, currentSessionId) {
    const sessions = await prisma.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, userAgent: true, ipAddress: true, createdAt: true, lastUsedAt: true, expiresAt: true },
    });
    return sessions.map((s) => ({ ...s, isCurrent: s.id === currentSessionId }));
  }

  async function revokeSession({ userId, role, sessionId, req }) {
    const session = await prisma.session.findUnique({ where: { id: sessionId } });
    if (!session || session.userId !== userId) {
      throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');
    }
    if (!session.revokedAt) {
      await prisma.session.update({
        where: { id: sessionId },
        data: { revokedAt: new Date(), revokeReason: 'USER_REVOKED' },
      });
    }
    await auditService.log({
      actorUserId: userId,
      actorRole: role,
      action: 'AUTH_SESSION_REVOKED',
      entityType: 'SESSION',
      entityId: sessionId,
      req,
    });
    return { message: 'Session revoked successfully' };
  }

  async function setUserActiveStatus({ targetUserId, isActive, reason, actor, req }) {
    const target = await prisma.user.findUnique({ where: { id: targetUserId } });
    if (!target || target.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    if (target.id === actor.userId && !isActive) {
      throw new AppError(400, 'SELF_DEACTIVATION_FORBIDDEN', 'You cannot deactivate your own account');
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id: targetUserId },
        data: { isActive, ...(isActive ? { failedLoginAttempts: 0, lockedUntil: null } : {}) },
        select: { id: true, email: true, fullName: true, role: true, isActive: true, updatedAt: true },
      });
      if (!isActive) {
        await tx.session.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: 'ADMIN_DEACTIVATED' },
        });
      }
      return u;
    });

    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: isActive ? 'ADMIN_USER_ACTIVATED' : 'ADMIN_USER_DEACTIVATED',
      entityType: 'USER',
      entityId: targetUserId,
      oldValues: { isActive: target.isActive },
      newValues: { isActive, reason: reason || null },
      req,
    });
    return updated;
  }

  async function listPublicHostels() {
    if (!prisma.hostelBlock?.findMany) return [];
    return prisma.hostelBlock.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, curfewTime: true },
    });
  }

  async function listPublicGates() {
    if (!prisma.gate?.findMany) return [];
    return prisma.gate.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true },
    });
  }

  async function registerStaff({ payload, req }) {
    const role = payload.role;
    if (role !== 'WARDEN' && role !== 'SECURITY') {
      throw new AppError(400, 'INVALID_ROLE', 'Self-registration is only allowed for Warden or Security roles.');
    }

    const email = payload.email.trim().toLowerCase();
    const phone = payload.phone.replace(/[\s\-()]/g, '');

    // Official wardens & DSW use the 3 shared emails (WRD-BOYS, WRD-GIRLS, DSW-01).
    // Caretakers do not have official emails: they register with any email and phone number (CT-*).
    const authorizedWarden =
      role === 'WARDEN' ? findAuthorizedWardenByEmail(email) : null;
    const isCaretakerSignup = role === 'WARDEN' && !authorizedWarden;

    const autoPrefix = role === 'WARDEN' ? (isCaretakerSignup ? 'CT' : 'WRD') : 'SEC';
    const employeeCode = (
      authorizedWarden?.employeeCode ||
      (isCaretakerSignup
        ? `CT-${crypto.randomInt(100000, 999999)}`
        : payload.employeeCode?.trim() || `${autoPrefix}-${crypto.randomInt(100000, 999999)}`)
    ).toUpperCase();
    const designation =
      authorizedWarden?.designation ||
      payload.designation?.trim() ||
      (role === 'WARDEN'
        ? isCaretakerSignup
          ? 'Hostel Caretaker'
          : 'Hostel Warden'
        : 'Gate Security Officer');

    const [existingEmail, existingPhone, existingCode, hostel, gate, passwordHash] = await Promise.all([
      prisma.user.findUnique({ where: { email }, select: { id: true } }),
      prisma.user.findUnique({ where: { phone }, select: { id: true } }),
      prisma.staff.findUnique({ where: { employeeCode }, select: { id: true } }),
      role === 'WARDEN' && payload.hostelBlockId
        ? prisma.hostelBlock.findUnique({
            where: { id: payload.hostelBlockId },
            select: { id: true, code: true, isActive: true, deletedAt: true },
          })
        : Promise.resolve(null),
      role === 'SECURITY' && payload.gateId
        ? prisma.gate.findUnique({
            where: { id: payload.gateId },
            select: { id: true, code: true, isActive: true, deletedAt: true },
          })
        : Promise.resolve(null),
      hashPassword(payload.password),
    ]);

    if (existingEmail) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }
    if (existingPhone) {
      throw new AppError(409, 'PHONE_EXISTS', 'An account with this phone number already exists.');
    }
    if (existingCode) {
      throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', 'An account with this Employee ID already exists.');
    }
    if (role === 'WARDEN' && payload.hostelBlockId && (!hostel || !hostel.isActive || hostel.deletedAt)) {
      throw new AppError(400, 'INVALID_HOSTEL', 'Selected hostel block is not available.');
    }
    if (role === 'SECURITY' && payload.gateId && (!gate || !gate.isActive || gate.deletedAt)) {
      throw new AppError(400, 'INVALID_GATE', 'Selected gate is not available.');
    }

    const assignmentCreate =
      role === 'WARDEN' && hostel
        ? [{ hostelBlockId: hostel.id, roleLabel: 'Hostel Warden', isPrimary: true, isActive: true }]
        : role === 'SECURITY' && gate
          ? [{ gateId: gate.id, roleLabel: 'Gate Officer', isPrimary: true, isActive: true }]
          : [];

    const created = await prisma.user.create({
      data: {
        fullName: payload.fullName.trim(),
        email,
        phone,
        passwordHash,
        role,
        isActive: true, // All self-registered accounts can sign in immediately without Admin verification
        emailVerifiedAt: new Date(),
        staffProfile: {
          create: {
            employeeCode,
            designation,
            isOnDuty: false,
            ...(assignmentCreate.length ? { assignments: { create: assignmentCreate } } : {}),
          },
        },
      },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        isActive: true,
        staffProfile: { select: { employeeCode: true, designation: true } },
      },
    });

    Promise.resolve(
      auditService.log({
        actorUserId: created.id,
        actorRole: role,
        action: isCaretakerSignup ? 'AUTH_CARETAKER_SIGNUP' : 'AUTH_STAFF_SIGNUP',
        entityType: 'USER',
        entityId: created.id,
        newValues: { role, email, phone, employeeCode, isActive: true },
        req,
      })
    ).catch(() => {});

    return {
      pendingApproval: false,
      user: created,
      message: isCaretakerSignup
        ? 'Caretaker account created. You can now sign in with your email or phone number.'
        : `${role === 'WARDEN' ? 'Warden' : 'Security'} account created. You can now sign in with your email or phone number.`,
    };
  }

  async function registerStudent({ payload, req }) {
    const rollNumber = payload.rollNumber.trim().toUpperCase();
    if (!STUDENT_ID_FULL_REGEX.test(rollNumber)) {
      throw new AppError(
        400,
        'INVALID_COLLEGE_ID',
        'Enter a valid RGUKT Student ID (e.g. O220001, O230001, S210001).'
      );
    }

    const email = (payload.email && payload.email.trim())
      ? payload.email.trim().toLowerCase()
      : `${rollNumber.toLowerCase()}@rguktong.ac.in`;

    if (!STUDENT_EMAIL_REGEX.test(email)) {
      throw new AppError(
        400,
        'INVALID_STUDENT_EMAIL',
        'Student email must follow the official format: studentid@rguktong.ac.in'
      );
    }

    // Run duplicate checks, hostel lookup, and Argon2 hashing in parallel to minimize Neon latency
    const [existingRoll, existingEmail, hostel, passwordHash] = await Promise.all([
      prisma.student.findUnique({ where: { rollNumber }, select: { id: true } }),
      prisma.user.findUnique({ where: { email }, select: { id: true } }),
      payload.hostelBlockId
        ? prisma.hostelBlock.findUnique({
            where: { id: payload.hostelBlockId },
            select: { id: true, code: true, name: true, curfewTime: true, isActive: true, deletedAt: true },
          })
        : Promise.resolve(null),
      hashPassword(payload.password),
    ]);

    if (existingRoll) {
      throw new AppError(409, 'COLLEGE_ID_EXISTS', 'An account with this College ID already exists.');
    }
    if (existingEmail) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists.');
    }

    let hostelBlockId = null;
    if (payload.hostelBlockId) {
      if (!hostel || !hostel.isActive || hostel.deletedAt) {
        throw new AppError(400, 'INVALID_HOSTEL', 'Selected hostel block is not available.');
      }
      hostelBlockId = hostel.id;
    }

    // Optional hostel room: find or create room inside the selected hostel block
    let hostelRoomId = null;
    const cleanRoomNumber = payload.roomNumber?.trim().toUpperCase() || '';
    if (hostelBlockId && cleanRoomNumber && prisma.hostelRoom?.upsert) {
      const floorGuess = Number.parseInt(cleanRoomNumber[0], 10);
      const floorNumber = Number.isInteger(floorGuess) && floorGuess >= 0 && floorGuess <= 20 ? floorGuess : 1;
      const room = await prisma.hostelRoom.upsert({
        where: { hostelBlockId_roomNumber: { hostelBlockId, roomNumber: cleanRoomNumber } },
        update: { isActive: true, deletedAt: null },
        create: { hostelBlockId, roomNumber: cleanRoomNumber, floorNumber, capacity: 4, isActive: true },
        select: { id: true },
      });
      hostelRoomId = room.id;
    }

    const now = new Date();
    const extractedIdPhones = normalizePhoneArray(payload.extractedIdPhones);
    const extractedUndertakingPhones = normalizePhoneArray(payload.extractedUndertakingPhones);
    const emergencyContact =
      payload.emergencyContact?.trim() ||
      extractedIdPhones[0] ||
      extractedUndertakingPhones[0] ||
      null;
    const gender = payload.gender || null;
    const idCardFrontUrl = payload.idCardFrontUrl || null;
    const idCardBackUrl = payload.idCardBackUrl || null;
    const undertakingLetterUrl = payload.undertakingLetterUrl || null;

    if (gender === 'FEMALE' && !undertakingLetterUrl) {
      throw new AppError(
        400,
        'UNDERTAKING_REQUIRED',
        'Female students must upload the undertaking letter to create an account.'
      );
    }

    const refreshToken = generateSecureToken(48);
    const refreshTokenHash = hashToken(refreshToken);
    const tokenFamily = generateUuid();
    const expiresAt = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    // Single atomic nested write creates User + Student + Session in one DB roundtrip
    // (avoids interactive transaction overhead and eliminates extra profile/session queries)
    const createdUser = await prisma.user.create({
      data: {
        fullName: payload.fullName.trim(),
        email,
        phone: null,
        passwordHash,
        role: 'STUDENT',
        isActive: true,
        emailVerifiedAt: now,
        lastLoginAt: now,
        studentProfile: {
          create: {
            rollNumber,
            departmentName: 'Engineering',
            academicYear: payload.academicYear || 'E1',
            gender,
            hostelBlockId,
            hostelRoomId,
            emergencyContact,
            idCardFrontUrl,
            idCardBackUrl,
            undertakingLetterUrl,
            extractedIdPhones,
            extractedUndertakingPhones,
            isOutsideCampus: false,
          },
        },
        sessions: {
          create: {
            refreshTokenHash,
            tokenFamily,
            userAgent: req?.get?.('user-agent')?.slice(0, 500) || null,
            ipAddress: req?.ip || req?.socket?.remoteAddress || null,
            expiresAt,
            lastUsedAt: now,
          },
        },
      },
      select: {
        id: true,
        email: true,
        phone: true,
        fullName: true,
        role: true,
        avatarUrl: true,
        isActive: true,
        emailVerifiedAt: true,
        lastLoginAt: true,
        passwordChangedAt: true,
        createdAt: true,
        studentProfile: {
          select: {
            id: true,
            rollNumber: true,
            departmentName: true,
            academicYear: true,
            batch: true,
            gender: true,
            emergencyContact: true,
            extractedIdPhones: true,
            extractedUndertakingPhones: true,
            isOutsideCampus: true,
            hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
            hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
          },
        },
        sessions: {
          select: { id: true },
          take: 1,
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    const sessionId = createdUser.sessions?.[0]?.id || generateUuid();
    const { sessions: _sessions, ...profile } = createdUser;
    const accessToken = signAccessToken({
      userId: profile.id,
      role: profile.role,
      email: profile.email,
      sessionId,
    });

    // Write audit log asynchronously so registration returns immediately (never store raw base64 docs)
    Promise.resolve(
      auditService.log({
        actorUserId: profile.id,
        actorRole: 'STUDENT',
        action: 'AUTH_STUDENT_REGISTERED',
        entityType: 'USER',
        entityId: profile.id,
        newValues: {
          rollNumber,
          email,
          gender,
          hostelBlockId,
          roomNumber: cleanRoomNumber || null,
          hasIdCardFront: Boolean(idCardFrontUrl),
          hasIdCardBack: Boolean(idCardBackUrl),
          hasUndertakingLetter: Boolean(undertakingLetterUrl),
          extractedIdPhonesCount: extractedIdPhones.length,
          extractedUndertakingPhonesCount: extractedUndertakingPhones.length,
        },
        req,
      })
    ).catch(() => {});

    return { accessToken, refreshToken, sessionId, user: profile };
  }

  async function updateMyProfile({ userId, role, payload, req }) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.deletedAt || !user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated or unavailable');
    }

    const userUpdate = {};
    if (payload.fullName !== undefined) {
      const nextName = payload.fullName.trim();
      if (role === 'WARDEN' && env.NODE_ENV !== 'test') {
        const staffProfile = prisma.staff?.findUnique
          ? await prisma.staff.findUnique({ where: { userId }, select: { employeeCode: true } })
          : null;
        if (
          !isCaretakerStaff(staffProfile) &&
          !findAuthorizedWardenByName(nextName) &&
          !findAuthorizedWardenByEmail(user.email)
        ) {
          throw new AppError(
            403,
            'UNAUTHORIZED_WARDEN',
            'Warden account name must match the official RGUKT Ongole warden account.'
          );
        }
      }
      userUpdate.fullName = nextName;
    }
    if (payload.phone !== undefined) {
      const cleanPhone = payload.phone.replace(/[\s\-()]/g, '');
      const nextPhone = cleanPhone === '' ? null : cleanPhone;
      if (nextPhone && nextPhone !== user.phone) {
        const existingPhone = await prisma.user.findUnique({
          where: { phone: nextPhone },
          select: { id: true },
        });
        if (existingPhone && existingPhone.id !== userId) {
          throw new AppError(409, 'PHONE_EXISTS', 'This phone number is already linked to another account.');
        }
      }
      userUpdate.phone = nextPhone;
    }

    const staffUpdate = {};
    if (role === 'WARDEN' || role === 'SECURITY') {
      if (payload.designation !== undefined) staffUpdate.designation = payload.designation.trim();
      if (payload.department !== undefined) staffUpdate.department = payload.department.trim() || null;
      if (payload.shiftInfo !== undefined) staffUpdate.shiftInfo = payload.shiftInfo.trim() || null;
    }

    if (Object.keys(userUpdate).length === 0 && Object.keys(staffUpdate).length === 0) {
      throw new AppError(400, 'NO_CHANGES', 'No profile changes were provided.');
    }

    await prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdate).length > 0) {
        await tx.user.update({ where: { id: userId }, data: userUpdate });
      }
      if (Object.keys(staffUpdate).length > 0 && tx.staff?.updateMany) {
        await tx.staff.updateMany({ where: { userId }, data: staffUpdate });
      }
    });

    await auditService.log({
      actorUserId: userId,
      actorRole: role,
      action: 'AUTH_PROFILE_UPDATED',
      entityType: 'USER',
      entityId: userId,
      oldValues: { fullName: user.fullName, phone: user.phone },
      newValues: { ...userUpdate, ...staffUpdate },
      req,
    });

    return loadUserProfile(userId);
  }

  function getGoogleConfig() {
    const clientId = (env.GOOGLE_CLIENT_ID || process.env.GOOGLE_CLIENT_ID || '').trim();
    return {
      enabled: Boolean(clientId),
      clientId: clientId || null,
    };
  }

  async function verifyGoogleCredential(credential) {
    const { clientId } = getGoogleConfig();
    if (!clientId) {
      throw new AppError(
        503,
        'GOOGLE_AUTH_NOT_CONFIGURED',
        'Google sign-in is not configured on the server yet.'
      );
    }
    if (typeof googleTokenVerifier === 'function') {
      return googleTokenVerifier(credential, clientId);
    }
    const client = new google.auth.OAuth2(clientId);
    const ticket = await client.verifyIdToken({
      idToken: credential,
      audience: clientId,
    });
    return ticket.getPayload();
  }

  async function completeGoogleUserLogin({ email, emailVerified, portalRole, req }) {
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || emailVerified !== true) {
      throw new AppError(401, 'GOOGLE_EMAIL_UNVERIFIED', 'Your Google account email must be verified to sign in.');
    }

    if (portalRole === 'STUDENT' && !STUDENT_EMAIL_REGEX.test(normalizedEmail)) {
      await auditService.log({
        action: 'AUTH_LOGIN_GOOGLE_NON_COLLEGE_EMAIL',
        entityType: 'USER',
        newValues: { email: normalizedEmail, portalRole },
        req,
      });
      throw new AppError(
        403,
        'INVALID_COLLEGE_ID',
        'Only college email (@rguktong.ac.in) can login.'
      );
    }

    const user = await prisma.user.findUnique({ where: { email: normalizedEmail } });
    if (!user || user.deletedAt) {
      await auditService.log({
        action: 'AUTH_LOGIN_GOOGLE_UNKNOWN',
        entityType: 'USER',
        newValues: { email: normalizedEmail },
        req,
      });
      throw new AppError(
        404,
        'ACCOUNT_NOT_FOUND',
        'No CampusPass account found for this Google email. Please create an account first.'
      );
    }

    if (portalRole && user.role !== portalRole) {
      throw new AppError(
        403,
        'ROLE_MISMATCH',
        `This account belongs to the ${user.role} portal. Please select the matching role tab.`
      );
    }

    if (user.role === 'WARDEN' && env.NODE_ENV !== 'test') {
      const staffProfile = prisma.staff?.findUnique
        ? await prisma.staff.findUnique({ where: { userId: user.id }, select: { employeeCode: true } })
        : null;
      const isCaretaker = isCaretakerStaff(staffProfile);
      if (!isCaretaker && !isAuthorizedWardenUser(user)) {
        await auditService.log({
          actorUserId: user.id,
          actorRole: user.role,
          action: 'AUTH_LOGIN_UNAUTHORIZED_WARDEN',
          entityType: 'USER',
          entityId: user.id,
          newValues: { fullName: user.fullName, email: user.email },
          req,
        });
        throw new AppError(
          403,
          'UNAUTHORIZED_WARDEN',
          'Access denied. Only registered caretakers and official RGUKT Ongole wardens/DSW can sign in.'
        );
      }
    }

    if (!user.isActive) {
      await auditService.log({
        actorUserId: user.id,
        actorRole: user.role,
        action: 'AUTH_LOGIN_DEACTIVATED',
        entityType: 'USER',
        entityId: user.id,
        req,
      });
      throw new AppError(
        403,
        'ACCOUNT_INACTIVE',
        'Your account is deactivated. Contact the administrator.'
      );
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
    });

    const { accessToken, refreshToken, session } = await issueSessionAndTokens(user, req);
    const profile = await loadUserProfile(user.id);

    await auditService.log({
      actorUserId: user.id,
      actorRole: user.role,
      action: 'AUTH_LOGIN_GOOGLE_SUCCESS',
      entityType: 'SESSION',
      entityId: session.id,
      req,
    });

    return { accessToken, refreshToken, sessionId: session.id, user: profile || sanitizeUser(user) };
  }

  async function loginWithGoogle({ credential, portalRole, req }) {
    let payload;
    try {
      payload = await verifyGoogleCredential(credential);
    } catch (err) {
      if (err instanceof AppError) throw err;
      logger.warn('Google ID token verification failed', { message: err?.message });
      throw new AppError(401, 'INVALID_GOOGLE_TOKEN', 'Unable to verify your Google sign-in. Please try again.');
    }

    return completeGoogleUserLogin({
      email: payload?.email,
      emailVerified: payload?.email_verified,
      portalRole,
      req,
    });
  }

  async function handleGoogleRedirect({ credential, source, req }) {
    const frontendBase = resolveSafeFrontendBase();
    const targetBase =
      source === 'android'
        ? 'in.ac.rguktong.campuspass://login'
        : `${frontendBase}/login`;

    try {
      if (!credential) {
        throw new AppError(400, 'MISSING_CREDENTIAL', 'Google sign-in response was empty.');
      }
      const payload = await verifyGoogleCredential(credential);
      const email = String(payload?.email || '').trim().toLowerCase();
      if (!email || payload?.email_verified !== true) {
        throw new AppError(401, 'GOOGLE_EMAIL_UNVERIFIED', 'Your Google account email must be verified.');
      }

      pruneGoogleHandoffs();
      const code = crypto.randomBytes(32).toString('base64url');
      googleHandoffStore.set(code, {
        email,
        emailVerified: true,
        expiresAt: Date.now() + GOOGLE_HANDOFF_TTL_MS,
      });

      return `${targetBase}?google_code=${encodeURIComponent(code)}`;
    } catch (err) {
      logger.warn('Google redirect sign-in failed', { message: err?.message });
      const msg = err instanceof AppError ? err.message : 'Unable to complete Google sign-in. Please try again.';
      return `${targetBase}?google_error=${encodeURIComponent(msg)}`;
    }
  }

  async function exchangeGoogleCode({ code, portalRole, req }) {
    pruneGoogleHandoffs();
    const key = String(code || '').trim();
    const entry = googleHandoffStore.get(key);
    googleHandoffStore.delete(key);

    if (!entry || entry.expiresAt <= Date.now()) {
      throw new AppError(401, 'INVALID_GOOGLE_CODE', 'Google sign-in link expired. Please try again.');
    }

    return completeGoogleUserLogin({
      email: entry.email,
      emailVerified: entry.emailVerified,
      portalRole,
      req,
    });
  }

  return {
    loadUserProfile,
    updateMyProfile,
    listPublicHostels,
    listPublicGates,
    registerStudent,
    registerStaff,
    login,
    getGoogleConfig,
    loginWithGoogle,
    handleGoogleRedirect,
    exchangeGoogleCode,
    refresh,
    logout,
    forgotPassword,
    verifyResetOtp,
    resetPassword,
    changePassword,
    listSessions,
    revokeSession,
    setUserActiveStatus,
  };
}

module.exports = { createAuthService, sanitizeUser };

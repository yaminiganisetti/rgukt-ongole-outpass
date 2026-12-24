const rateLimit = require('express-rate-limit');
const { sendError } = require('../utils/errors');

function createLimiter({ windowMs, max, code, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (_req, res) => sendError(res, 429, code, message),
  });
}

function createRateLimiters() {
  const isTest = process.env.NODE_ENV === 'test';
  return {
    apiLimiter: createLimiter({
      windowMs: 15 * 60 * 1000,
      max: isTest ? 10000 : 300,
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again later.',
    }),
    loginLimiter: createLimiter({
      windowMs: 15 * 60 * 1000,
      max: isTest ? 1000 : 20,
      code: 'TOO_MANY_LOGIN_ATTEMPTS',
      message: 'Too many login attempts. Please wait 15 minutes and try again.',
    }),
    passwordResetLimiter: createLimiter({
      windowMs: 15 * 60 * 1000,
      max: isTest ? 1000 : 10,
      code: 'TOO_MANY_RESET_REQUESTS',
      message: 'Too many password reset requests. Please try again later.',
    }),
    scanLimiter: createLimiter({
      windowMs: 15 * 60 * 1000,
      max: isTest ? 1000 : 30,
      code: 'TOO_MANY_SCAN_REQUESTS',
      message: 'Too many document scan requests. Please wait a few minutes and try again.',
    }),
  };
}

module.exports = { createRateLimiters };

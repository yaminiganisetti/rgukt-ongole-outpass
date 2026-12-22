const crypto = require('crypto');
const { env } = require('../config/env');
const { hashToken } = require('./crypto');

function getQrSigningSecret() {
  if (process.env.QR_SIGNING_SECRET && process.env.QR_SIGNING_SECRET.length >= 32) {
    return process.env.QR_SIGNING_SECRET;
  }
  return crypto
    .createHmac('sha256', env.JWT_ACCESS_SECRET)
    .update('campuspass:qr-signing-key:v2')
    .digest();
}

function computeMac(type, passCode, requestId) {
  return crypto
    .createHmac('sha256', getQrSigningSecret())
    .update(`campuspass-qr:v2:${type}:${requestId}:${passCode}`)
    .digest('base64url');
}

function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

/**
 * Generates two separate, opaque, unforgeable QR bearer tokens per DigitalPass:
 * - OUT token: `cp1.out.<mac>` (its SHA-256 hash is stored in digital_passes.qr_token_hash)
 * - IN  token: `cp1.in.<passCode>.<mac>` (contains ZERO PII; verified via HMAC + passCode lookup)
 */
function derivePassQrToken({ passCode, requestId, type = 'OUT' }) {
  const mac = computeMac(type, passCode, requestId);
  if (type === 'IN') {
    return `cp1.in.${passCode}.${mac}`;
  }
  return `cp1.out.${mac}`;
}

function createPassQrArtifacts({ passCode, requestId }) {
  const rawToken = derivePassQrToken({ passCode, requestId, type: 'OUT' });
  const inToken = derivePassQrToken({ passCode, requestId, type: 'IN' });
  const qrTokenHash = hashToken(rawToken);
  return { rawToken, inToken, qrTokenHash };
}

/**
 * Parses a scanned token string to determine whether it is an OUT or IN QR token.
 * Supports legacy `cp1.<mac>` tokens as OUT tokens for backward compatibility.
 */
function parseQrToken(raw) {
  const token = String(raw || '').trim();
  if (token.startsWith('cp1.in.')) {
    const rest = token.slice('cp1.in.'.length);
    const dotIdx = rest.lastIndexOf('.');
    if (dotIdx <= 0) return { validFormat: false };
    const passCode = rest.slice(0, dotIdx);
    const mac = rest.slice(dotIdx + 1);
    if (!passCode || !mac) return { validFormat: false };
    return { validFormat: true, tokenType: 'IN', passCode, mac, token };
  }
  if (token.startsWith('cp1.out.') || token.startsWith('cp1.')) {
    return { validFormat: true, tokenType: 'OUT', token, tokenHash: hashToken(token) };
  }
  return { validFormat: false };
}

function verifyInToken({ passCode, requestId, mac }) {
  const expected = computeMac('IN', passCode, requestId);
  return safeEqual(mac, expected);
}

module.exports = {
  derivePassQrToken,
  createPassQrArtifacts,
  parseQrToken,
  verifyInToken,
};

const crypto = require('crypto');
const argon2 = require('argon2');

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

async function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

async function verifyPassword(hash, password) {
  if (!hash || !password) return false;
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

function generateSecureToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function generateUuid() {
  return crypto.randomUUID();
}

module.exports = {
  ARGON2_OPTIONS,
  hashPassword,
  verifyPassword,
  generateSecureToken,
  hashToken,
  generateUuid,
};

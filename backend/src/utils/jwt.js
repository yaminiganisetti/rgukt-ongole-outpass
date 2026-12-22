const jwt = require('jsonwebtoken');
const { env } = require('../config/env');

function signAccessToken({ userId, role, email, sessionId }) {
  return jwt.sign(
    { sub: userId, role, email, sid: sessionId, typ: 'access' },
    env.JWT_ACCESS_SECRET,
    {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN,
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      algorithm: 'HS256',
    }
  );
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET, {
    issuer: env.JWT_ISSUER,
    audience: env.JWT_AUDIENCE,
    algorithms: ['HS256'],
  });
  if (payload.typ !== 'access' || !payload.sub || !payload.sid || !payload.role) {
    throw new Error('Invalid token payload');
  }
  return payload;
}

module.exports = { signAccessToken, verifyAccessToken };

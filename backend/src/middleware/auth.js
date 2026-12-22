const { verifyAccessToken } = require('../utils/jwt');
const { AppError } = require('../utils/errors');

function createAuthMiddleware(prisma) {
  async function authenticate(req, _res, next) {
    try {
      const authHeader = req.headers.authorization || '';
      if (!authHeader.startsWith('Bearer ')) {
        throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required');
      }
      const token = authHeader.slice(7).trim();
      if (!token) throw new AppError(401, 'AUTH_REQUIRED', 'Authentication required');

      let payload;
      try {
        payload = verifyAccessToken(token);
      } catch (err) {
        if (err && err.name === 'TokenExpiredError') {
          throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
        }
        throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token');
      }

      const session = await prisma.session.findUnique({
        where: { id: payload.sid },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              phone: true,
              fullName: true,
              role: true,
              avatarUrl: true,
              isActive: true,
              deletedAt: true,
            },
          },
        },
      });

      if (!session || session.userId !== payload.sub) {
        throw new AppError(401, 'SESSION_INVALID', 'Session is no longer valid');
      }
      if (session.revokedAt) {
        throw new AppError(401, 'SESSION_REVOKED', 'Session has been revoked');
      }
      if (session.expiresAt <= new Date()) {
        throw new AppError(401, 'SESSION_EXPIRED', 'Session has expired');
      }
      if (!session.user || session.user.deletedAt || !session.user.isActive) {
        throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account is deactivated or unavailable');
      }

      req.auth = {
        userId: session.user.id,
        email: session.user.email,
        role: session.user.role,
        sessionId: session.id,
        user: session.user,
      };
      next();
    } catch (err) {
      next(err);
    }
  }

  function requireRoles(...allowedRoles) {
    return (req, _res, next) => {
      if (!req.auth) return next(new AppError(401, 'AUTH_REQUIRED', 'Authentication required'));
      if (!allowedRoles.includes(req.auth.role)) {
        return next(new AppError(403, 'FORBIDDEN', 'You do not have permission to access this resource'));
      }
      return next();
    };
  }

  return { authenticate, requireRoles };
}

module.exports = { createAuthMiddleware };

const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');

const { env } = require('./config/env');
const { createAuthMiddleware } = require('./middleware/auth');
const { createRateLimiters } = require('./middleware/rateLimit');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { createAuditService } = require('./services/audit.service');
const { createAuthService } = require('./services/auth.service');
const { createDashboardService } = require('./services/dashboard.service');
const { createNotificationService } = require('./services/notification.service');
const { createOutpassService } = require('./services/outpass.service');
const { createWardenService } = require('./services/warden.service');
const { createSecurityService } = require('./services/security.service');
const { createAdminService } = require('./services/admin.service');
const { createReportsService } = require('./services/reports.service');
const { createSchedulerService } = require('./services/scheduler.service');
const { createAuthController } = require('./controllers/auth.controller');
const { createDashboardController } = require('./controllers/dashboard.controller');
const { createHealthController } = require('./controllers/health.controller');
const { createOutpassController } = require('./controllers/outpass.controller');
const { createNotificationController } = require('./controllers/notification.controller');
const { createWardenController } = require('./controllers/warden.controller');
const { createSecurityController } = require('./controllers/security.controller');
const { createAdminController, createReportsController } = require('./controllers/admin.controller');
const { createAuthRouter } = require('./routes/auth.routes');
const { createHealthRouter } = require('./routes/health.routes');
const { createStudentRouter } = require('./routes/student.routes');
const { createWardenRouter } = require('./routes/warden.routes');
const { createSecurityRouter } = require('./routes/security.routes');
const { createAdminRouter } = require('./routes/admin.routes');
const { createOutpassRouter } = require('./routes/outpass.routes');
const { createNotificationRouter } = require('./routes/notification.routes');
const { createReportsRouter } = require('./routes/reports.routes');
const { AppError, sendSuccess } = require('./utils/errors');

function createApp({ prisma }) {
  const app = express();
  if (env.TRUST_PROXY > 0) app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  // Security headers hardening
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'same-site' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      hsts: env.isProduction ? { maxAge: 31536000, includeSubDomains: true } : false,
      referrerPolicy: { policy: 'no-referrer' },
    })
  );

  // Request correlation ID for tracing and audit diagnostics
  app.use((req, res, next) => {
    const reqId = req.headers['x-request-id'] || crypto.randomUUID();
    req.requestId = reqId;
    res.setHeader('X-Request-Id', reqId);
    next();
  });

  const corsMiddleware = cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (env.corsOrigins.includes(origin)) return callback(null, true);
      return callback(new AppError(403, 'CORS_DENIED', 'Origin is not permitted by CORS policy'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
  });
  app.use((req, res, next) => {
    // Google Identity Services ux_mode='redirect' submits a cross-site HTML form POST
    // from Origin: https://accounts.google.com (no CORS headers needed; token is verified server-side).
    if (req.method === 'POST' && req.path === '/api/auth/google-redirect') {
      const origin = req.headers.origin;
      if (!origin || origin === 'https://accounts.google.com' || origin === 'null' || env.corsOrigins.includes(origin)) {
        return next();
      }
    }
    return corsMiddleware(req, res, next);
  });
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));
  app.use(cookieParser());

  const limiters = createRateLimiters();
  app.use('/api', limiters.apiLimiter);

  const { authenticate, requireRoles } = createAuthMiddleware(prisma);
  const auditService = createAuditService(prisma);
  const authService = createAuthService(prisma, auditService);
  const dashboardService = createDashboardService(prisma);
  const notificationService = createNotificationService(prisma);
  const outpassService = createOutpassService(prisma, auditService, notificationService);
  const wardenService = createWardenService(prisma, auditService, notificationService);
  const securityService = createSecurityService(prisma, auditService, notificationService);
  const adminService = createAdminService(prisma, auditService);
  const reportsService = createReportsService(prisma);
  const schedulerService = createSchedulerService(prisma, auditService, notificationService, null);

  const authController = createAuthController(authService);
  const dashboardController = createDashboardController(dashboardService, authService);
  const healthController = createHealthController(prisma);
  const outpassController = createOutpassController(outpassService);
  const notificationController = createNotificationController(notificationService);
  const wardenController = createWardenController(wardenService);
  const securityController = createSecurityController(securityService);
  const adminController = createAdminController(adminService);
  const reportsController = createReportsController(reportsService);
  const schedulerController = {
    runOverdueScan: async (req, res, next) => {
      try {
        const result = await schedulerService.detectOverdueOutpasses({
          actorUserId: req.auth.userId,
          actorRole: req.auth.role,
          req,
        });
        return sendSuccess(res, result, `Marked ${result.overdueCount} outpass(es) OVERDUE`);
      } catch (err) {
        return next(err);
      }
    },
  };

  app.use('/api/health', createHealthRouter({ controller: healthController }));
  app.use('/api/auth', createAuthRouter({ controller: authController, authenticate, limiters }));
  app.use('/api/students', createStudentRouter({ controller: dashboardController, outpassController, authenticate, requireRoles }));
  app.use('/api/outpasses', createOutpassRouter({ controller: outpassController, securityController, authenticate, requireRoles }));
  app.use('/api/notifications', createNotificationRouter({ controller: notificationController, authenticate }));
  app.use('/api/warden', createWardenRouter({ controller: dashboardController, wardenController, authenticate, requireRoles }));
  app.use('/api/security', createSecurityRouter({ controller: dashboardController, securityController, authenticate, requireRoles }));
  app.use(
    '/api/admin',
    createAdminRouter({
      controller: dashboardController,
      adminController,
      schedulerController,
      authenticate,
      requireRoles,
    })
  );
  app.use('/api/reports', createReportsRouter({ controller: reportsController, authenticate, requireRoles }));

  app.locals.schedulerService = schedulerService;

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };

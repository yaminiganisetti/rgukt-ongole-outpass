const { sendSuccess } = require('../utils/errors');

function createDashboardController(dashboardService, authService) {
  return {
    async studentMe(req, res, next) {
      try {
        const data = await dashboardService.getStudentDashboard(req.auth.userId);
        return sendSuccess(res, data.student, 'Student profile loaded');
      } catch (err) {
        return next(err);
      }
    },
    async studentDashboard(req, res, next) {
      try {
        return sendSuccess(res, await dashboardService.getStudentDashboard(req.auth.userId), 'Student dashboard loaded');
      } catch (err) {
        return next(err);
      }
    },
    async parentDashboard(req, res, next) {
      try {
        return sendSuccess(res, await dashboardService.getParentDashboard(req.auth.userId), 'Parent dashboard loaded');
      } catch (err) {
        return next(err);
      }
    },
    async wardenDashboard(req, res, next) {
      try {
        return sendSuccess(res, await dashboardService.getWardenDashboard(req.auth.userId), 'Warden dashboard loaded');
      } catch (err) {
        return next(err);
      }
    },
    async securityDashboard(req, res, next) {
      try {
        return sendSuccess(res, await dashboardService.getSecurityDashboard(req.auth.userId), 'Security dashboard loaded');
      } catch (err) {
        return next(err);
      }
    },
    async adminDashboard(_req, res, next) {
      try {
        return sendSuccess(res, await dashboardService.getAdminDashboard(), 'Admin dashboard loaded');
      } catch (err) {
        return next(err);
      }
    },
    async adminListUsers(req, res, next) {
      try {
        const result = await dashboardService.listUsers(req.query);
        return sendSuccess(res, result.items, 'Users loaded', 200, result.pagination);
      } catch (err) {
        return next(err);
      }
    },
    async adminUpdateUserStatus(req, res, next) {
      try {
        const updated = await authService.setUserActiveStatus({
          targetUserId: req.params.id,
          isActive: req.body.isActive,
          reason: req.body.reason,
          actor: req.auth,
          req,
        });
        return sendSuccess(res, updated, updated.isActive ? 'Account activated' : 'Account deactivated');
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createDashboardController };

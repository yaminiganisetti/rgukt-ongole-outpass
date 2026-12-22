const { sendSuccess } = require('../utils/errors');

function createNotificationController(notificationService) {
  return {
    async list(req, res, next) {
      try {
        const result = await notificationService.listForUser(req.auth.userId, req.query);
        return sendSuccess(
          res,
          { items: result.items, unreadCount: result.unreadCount },
          'Notifications loaded',
          200,
          result.pagination
        );
      } catch (err) {
        return next(err);
      }
    },

    async markRead(req, res, next) {
      try {
        const item = await notificationService.markRead(req.auth.userId, req.params.id);
        return sendSuccess(res, item, 'Notification marked as read');
      } catch (err) {
        return next(err);
      }
    },

    async markAllRead(req, res, next) {
      try {
        const result = await notificationService.markAllRead(req.auth.userId);
        return sendSuccess(res, result, 'All notifications marked as read');
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createNotificationController };

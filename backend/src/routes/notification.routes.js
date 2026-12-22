const express = require('express');
const { validate } = require('../middleware/validate');
const { uuidParamSchema } = require('../validators/auth.validators');
const { listNotificationsQuerySchema } = require('../validators/outpass.validators');

function createNotificationRouter({ controller, authenticate }) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/', validate(listNotificationsQuerySchema, 'query'), controller.list);
  router.patch('/read-all', controller.markAllRead);
  router.patch('/:id/read', validate(uuidParamSchema, 'params'), controller.markRead);

  return router;
}

module.exports = { createNotificationRouter };

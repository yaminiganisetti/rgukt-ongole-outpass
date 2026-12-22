const express = require('express');
const { validate } = require('../middleware/validate');
const {
  verifyTokenSchema,
  scanActionSchema,
  movementHistoryQuerySchema,
} = require('../validators/security.validators');

function createSecurityRouter({ controller, securityController, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate, requireRoles('SECURITY'));
  router.get('/dashboard', controller.securityDashboard);
  if (securityController) {
    router.post('/verify', validate(verifyTokenSchema), securityController.verify);
    router.post('/scan', validate(scanActionSchema), securityController.scan);
    router.get('/movements', validate(movementHistoryQuerySchema, 'query'), securityController.movements);
  }
  return router;
}
module.exports = { createSecurityRouter };

const express = require('express');
const { validate } = require('../middleware/validate');
const { reportsQuerySchema } = require('../validators/admin.validators');

function createReportsRouter({ controller, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate);

  router.get('/occupancy', requireRoles('ADMIN', 'WARDEN'), controller.occupancy);
  router.get('/movements', requireRoles('ADMIN', 'WARDEN', 'SECURITY'), validate(reportsQuerySchema, 'query'), controller.movements);
  router.get('/outpasses', requireRoles('ADMIN', 'WARDEN'), validate(reportsQuerySchema, 'query'), controller.outpasses);
  router.get('/overdue', requireRoles('ADMIN', 'WARDEN'), validate(reportsQuerySchema, 'query'), controller.overdue);

  return router;
}

module.exports = { createReportsRouter };

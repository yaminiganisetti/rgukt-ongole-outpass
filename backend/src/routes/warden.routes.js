const express = require('express');
const { validate } = require('../middleware/validate');
const { uuidParamSchema } = require('../validators/auth.validators');
const {
  wardenRequestsQuerySchema,
  wardenDecisionSchema,
  wardenExtensionDecisionSchema,
  wardenReportQuerySchema,
  wardenDutyUpdateSchema,
  wardenEscalateSchema,
  wardenSavePhonesSchema,
} = require('../validators/warden.validators');

function createWardenRouter({ controller, wardenController, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate, requireRoles('WARDEN'));
  router.get('/dashboard', controller.wardenDashboard);
  if (wardenController) {
    router.get('/duty', wardenController.getDutyStatus);
    router.patch('/duty', validate(wardenDutyUpdateSchema), wardenController.updateDutyStatus);
    router.get('/requests', validate(wardenRequestsQuerySchema, 'query'), wardenController.listRequests);
    router.get('/requests/:id', validate(uuidParamSchema, 'params'), wardenController.getRequestById);
    router.post(
      '/requests/:id/extracted-phones',
      validate(uuidParamSchema, 'params'),
      validate(wardenSavePhonesSchema),
      wardenController.saveExtractedPhones
    );
    router.post(
      '/requests/:id/decision',
      validate(uuidParamSchema, 'params'),
      validate(wardenDecisionSchema),
      wardenController.decideRequest
    );
    router.post(
      '/requests/:id/escalate',
      validate(uuidParamSchema, 'params'),
      validate(wardenEscalateSchema),
      wardenController.escalateRequest
    );
    router.post(
      '/extensions/:id/decision',
      validate(uuidParamSchema, 'params'),
      validate(wardenExtensionDecisionSchema),
      wardenController.decideExtension
    );
    router.get('/reports/export', validate(wardenReportQuerySchema, 'query'), wardenController.exportReport);
  }
  return router;
}
module.exports = { createWardenRouter };

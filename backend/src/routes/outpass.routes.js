const express = require('express');
const { validate } = require('../middleware/validate');
const { uuidParamSchema } = require('../validators/auth.validators');
const {
  createOutpassSchema,
  listMyOutpassesQuerySchema,
  cancelOutpassSchema,
  requestExtensionSchema,
} = require('../validators/outpass.validators');

function createOutpassRouter({ controller, securityController, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate);

  // Student-only actions
  router.post('/', requireRoles('STUDENT'), validate(createOutpassSchema), controller.create);
  router.get('/my', requireRoles('STUDENT'), validate(listMyOutpassesQuerySchema, 'query'), controller.listMy);
  if (securityController) {
    router.get(
      '/:id/qr',
      requireRoles('STUDENT'),
      validate(uuidParamSchema, 'params'),
      securityController.studentQr
    );
  }
  router.post(
    '/:id/cancel',
    requireRoles('STUDENT'),
    validate(uuidParamSchema, 'params'),
    validate(cancelOutpassSchema),
    controller.cancel
  );
  router.post(
    '/:id/extension',
    requireRoles('STUDENT'),
    validate(uuidParamSchema, 'params'),
    validate(requestExtensionSchema),
    controller.requestExtension
  );

  // Shared detail endpoint (strict ownership/role checks inside service)
  router.get(
    '/:id',
    requireRoles('STUDENT', 'PARENT', 'WARDEN', 'ADMIN'),
    validate(uuidParamSchema, 'params'),
    controller.getById
  );

  return router;
}

module.exports = { createOutpassRouter };

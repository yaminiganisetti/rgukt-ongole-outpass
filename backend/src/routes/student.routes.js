const express = require('express');
const { validate } = require('../middleware/validate');
const { updateStudentProfileSchema } = require('../validators/outpass.validators');

function createStudentRouter({ controller, outpassController, authenticate, requireRoles }) {
  const router = express.Router();
  router.use(authenticate, requireRoles('STUDENT'));
  router.get('/me', controller.studentMe);
  if (outpassController) {
    router.patch('/me', validate(updateStudentProfileSchema), outpassController.updateMyProfile);
  }
  router.get('/dashboard', controller.studentDashboard);
  return router;
}
module.exports = { createStudentRouter };

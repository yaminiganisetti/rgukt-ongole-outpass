const express = require('express');
function createHealthRouter({ controller }) {
  const router = express.Router();
  router.get('/', controller.liveness);
  router.get('/ready', controller.readiness);
  return router;
}
module.exports = { createHealthRouter };

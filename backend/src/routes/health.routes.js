const express = require('express');
function createHealthRouter({ controller }) {
  const router = express.Router();
  router.get('/', controller.liveness);
  router.get('/ready', controller.readiness);
  router.get('/sheets', controller.sheetsStatus);
  return router;
}
module.exports = { createHealthRouter };

const { sendSuccess, sendError } = require('../utils/errors');
const { isGoogleSheetsConfigured } = require('../services/googleSheets');

function createHealthController(prisma) {
  return {
    liveness(_req, res) {
      return sendSuccess(res, { service: 'campuspass-api', status: 'UP', timestamp: new Date().toISOString() }, 'Service is running');
    },
    async readiness(_req, res) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return sendSuccess(
          res,
          {
            service: 'campuspass-api',
            status: 'READY',
            database: 'CONNECTED',
            googleSheetsConfigured: isGoogleSheetsConfigured(),
            timestamp: new Date().toISOString(),
          },
          'Database connection healthy'
        );
      } catch {
        return sendError(res, 503, 'DATABASE_UNAVAILABLE', 'Database connection is unavailable');
      }
    },
  };
}

module.exports = { createHealthController };

const { sendSuccess } = require('../utils/errors');

function createSecurityController(securityService) {
  return {
    async studentQr(req, res, next) {
      try {
        const data = await securityService.getStudentPassQr({
          userId: req.auth.userId,
          outpassId: req.params.id,
        });
        return sendSuccess(res, data, 'Digital QR pass generated');
      } catch (err) {
        return next(err);
      }
    },

    async verify(req, res, next) {
      try {
        const data = await securityService.verifyQr({ qrToken: req.body.qrToken });
        return sendSuccess(res, data, 'Digital pass verified');
      } catch (err) {
        return next(err);
      }
    },

    async scan(req, res, next) {
      try {
        const data = await securityService.processScan({
          userId: req.auth.userId,
          qrToken: req.body.qrToken,
          movementType: req.body.movementType,
          gateId: req.body.gateId,
          remarks: req.body.remarks,
          req,
        });
        const msg =
          req.body.movementType === 'EXIT'
            ? 'Student exit verified and recorded'
            : 'Student entry verified and pass completed';
        return sendSuccess(res, data, msg);
      } catch (err) {
        return next(err);
      }
    },

    async movements(req, res, next) {
      try {
        const result = await securityService.listMovements(req.query);
        return sendSuccess(res, result.items, 'Movement logs loaded', 200, result.pagination);
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createSecurityController };

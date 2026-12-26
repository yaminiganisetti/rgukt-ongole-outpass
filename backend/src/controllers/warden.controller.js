const { sendSuccess } = require('../utils/errors');

function createWardenController(wardenService) {
  return {
    async getDutyStatus(req, res, next) {
      try {
        const data = await wardenService.getDutyStatus({ userId: req.auth.userId });
        return sendSuccess(res, data, 'Duty status loaded');
      } catch (err) {
        return next(err);
      }
    },

    async updateDutyStatus(req, res, next) {
      try {
        const data = await wardenService.updateDutyStatus({
          userId: req.auth.userId,
          isOnDuty: req.body.isOnDuty,
          note: req.body.note,
          dutyStartsAt: req.body.dutyStartsAt,
          dutyEndsAt: req.body.dutyEndsAt,
          changedByUserId: req.auth.userId,
          actorRole: 'WARDEN',
          req,
        });
        return sendSuccess(
          res,
          data,
          req.body.isOnDuty ? 'You are now ON DUTY' : 'You are now OFF DUTY'
        );
      } catch (err) {
        return next(err);
      }
    },

    async listRequests(req, res, next) {
      try {
        const result = await wardenService.listRequests({
          userId: req.auth.userId,
          query: req.query,
        });
        return sendSuccess(res, result.items, 'Warden outpass queue loaded', 200, result.pagination);
      } catch (err) {
        return next(err);
      }
    },

    async getRequestById(req, res, next) {
      try {
        const data = await wardenService.getRequestById({
          userId: req.auth.userId,
          outpassId: req.params.id,
        });
        return sendSuccess(res, data, 'Outpass details loaded');
      } catch (err) {
        return next(err);
      }
    },

    async saveExtractedPhones(req, res, next) {
      try {
        const data = await wardenService.saveExtractedPhones({
          userId: req.auth.userId,
          outpassId: req.params.id,
          extractedIdPhones: req.body.extractedIdPhones,
          extractedUndertakingPhones: req.body.extractedUndertakingPhones,
          req,
        });
        return sendSuccess(res, data, 'Phone numbers saved');
      } catch (err) {
        return next(err);
      }
    },

    async decideRequest(req, res, next) {
      try {
        const data = await wardenService.decideRequest({
          userId: req.auth.userId,
          outpassId: req.params.id,
          decision: req.body.decision,
          remarks: req.body.remarks,
          isEmergencyOverride: Boolean(req.body.isEmergencyOverride),
          req,
        });
        const msg = data?.escalatedToWarden
          ? 'Forwarded to Warden / DSW with your rejection reason'
          : req.body.decision === 'APPROVED'
            ? 'Outpass approved and digital pass issued'
            : 'Outpass rejected';
        return sendSuccess(res, data, msg);
      } catch (err) {
        return next(err);
      }
    },

    async escalateRequest(req, res, next) {
      try {
        const data = await wardenService.escalateToWarden({
          userId: req.auth.userId,
          outpassId: req.params.id,
          targetAuthority: req.body.targetAuthority,
          remarks: req.body.remarks,
          req,
        });
        return sendSuccess(
          res,
          data,
          data?.isUnassigned
            ? 'Pending assignment: Admin notified because no responsible authority is configured'
            : `Request forwarded to ${data?.assignedNextRole || 'next authority'}`
        );
      } catch (err) {
        return next(err);
      }
    },

    async decideExtension(req, res, next) {
      try {
        const data = await wardenService.decideExtension({
          userId: req.auth.userId,
          extensionId: req.params.id,
          decision: req.body.decision,
          remarks: req.body.remarks,
          req,
        });
        return sendSuccess(res, data, `Extension ${req.body.decision.toLowerCase()}`);
      } catch (err) {
        return next(err);
      }
    },

    async exportReport(req, res, next) {
      try {
        const { csv } = await wardenService.exportReportCsv({
          userId: req.auth.userId,
          query: req.query,
        });
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="campuspass-warden-report-${new Date().toISOString().slice(0, 10)}.csv"`
        );
        return res.status(200).send(csv);
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createWardenController };

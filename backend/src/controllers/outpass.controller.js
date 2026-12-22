const { sendSuccess } = require('../utils/errors');

function createOutpassController(outpassService) {
  return {
    async create(req, res, next) {
      try {
        const result = await outpassService.createOutpass({
          userId: req.auth.userId,
          payload: req.body,
          req,
        });
        return sendSuccess(res, result, 'Outpass application submitted successfully', 201);
      } catch (err) {
        return next(err);
      }
    },

    async listMy(req, res, next) {
      try {
        const result = await outpassService.listMyOutpasses({
          userId: req.auth.userId,
          query: req.query,
        });
        return sendSuccess(res, result.items, 'Outpass applications loaded', 200, result.pagination);
      } catch (err) {
        return next(err);
      }
    },

    async getById(req, res, next) {
      try {
        const result = await outpassService.getOutpassById({
          outpassId: req.params.id,
          auth: req.auth,
        });
        return sendSuccess(res, result, 'Outpass details loaded');
      } catch (err) {
        return next(err);
      }
    },

    async cancel(req, res, next) {
      try {
        const result = await outpassService.cancelOutpass({
          outpassId: req.params.id,
          userId: req.auth.userId,
          reason: req.body.reason,
          req,
        });
        return sendSuccess(res, result, 'Outpass application cancelled');
      } catch (err) {
        return next(err);
      }
    },

    async requestExtension(req, res, next) {
      try {
        const result = await outpassService.requestExtension({
          outpassId: req.params.id,
          userId: req.auth.userId,
          requestedReturnAt: req.body.requestedReturnAt,
          reason: req.body.reason,
          req,
        });
        return sendSuccess(res, result, 'Extension request submitted for approval', 201);
      } catch (err) {
        return next(err);
      }
    },

    async updateMyProfile(req, res, next) {
      try {
        const result = await outpassService.updateStudentProfile({
          userId: req.auth.userId,
          payload: req.body,
          req,
        });
        return sendSuccess(res, result, 'Contact details updated successfully');
      } catch (err) {
        return next(err);
      }
    },
  };
}

module.exports = { createOutpassController };

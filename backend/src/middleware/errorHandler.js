const logger = require('../config/logger');
const { AppError, sendError } = require('../utils/errors');

function notFoundHandler(req, res) {
  return sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.originalUrl}`);
}

// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, _next) {
  if (err instanceof AppError) {
    return sendError(res, err.statusCode, err.code, err.message, err.details);
  }
  if (err && err.type === 'entity.parse.failed') {
    return sendError(res, 400, 'INVALID_JSON', 'Malformed JSON request body');
  }
  if (err && err.code === 'P2002') {
    return sendError(res, 409, 'CONFLICT', 'A record with this unique value already exists');
  }
  if (err && err.code === 'P2025') {
    return sendError(res, 404, 'NOT_FOUND', 'Requested record was not found');
  }
  if (err && err.code === 'P2003') {
    return sendError(res, 400, 'INVALID_REFERENCE', 'Referenced record does not exist');
  }

  logger.error('Unhandled server error', {
    method: req.method,
    path: req.originalUrl,
    name: err?.name,
    message: err?.message,
    code: err?.code,
  });
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'An unexpected server error occurred');
}

module.exports = { notFoundHandler, errorHandler };

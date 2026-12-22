const logger = require('../config/logger');

function createAuditService(prisma) {
  async function log({
    actorUserId = null,
    actorRole = null,
    action,
    entityType,
    entityId = null,
    oldValues = null,
    newValues = null,
    req = null,
    tx = null,
  }) {
    const client = tx || prisma;
    try {
      await client.auditLog.create({
        data: {
          actorUserId,
          actorRole,
          action,
          entityType,
          entityId: entityId ? String(entityId) : null,
          oldValues: oldValues ?? undefined,
          newValues: newValues ?? undefined,
          ipAddress: req?.ip || req?.socket?.remoteAddress || null,
          userAgent: req?.get?.('user-agent')?.slice(0, 500) || null,
        },
      });
    } catch (err) {
      logger.error('Failed to write audit log', { action, entityType, err: err.message });
    }
  }
  return { log };
}

module.exports = { createAuditService };

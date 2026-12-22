const { AppError } = require('../utils/errors');
const logger = require('../config/logger');

/**
 * Centralized Notification Service.
 * - IN_APP notifications are stored directly and marked DELIVERED.
 * - External channels (EMAIL, SMS, PUSH) NEVER falsely claim delivery unless a
 *   configured provider returns confirmation; otherwise they remain PENDING or FAILED.
 */
function createNotificationService(prisma) {
  async function createInApp({ userId, eventType, title, message, metadata = null, tx = null }) {
    const client = tx || prisma;
    return client.notification.create({
      data: {
        userId,
        eventType,
        title,
        message,
        channel: 'IN_APP',
        status: 'DELIVERED',
        sentAt: new Date(),
        metadata: metadata ?? undefined,
      },
    });
  }

  async function queueExternal({ userId, eventType, title, message, channel, metadata = null, tx = null }) {
    const client = tx || prisma;
    const isConfigured =
      (channel === 'EMAIL' && process.env.EMAIL_PROVIDER && process.env.EMAIL_PROVIDER !== 'console') ||
      (channel === 'SMS' && process.env.SMS_PROVIDER && process.env.SMS_PROVIDER !== 'console') ||
      (channel === 'PUSH' && Boolean(process.env.FIREBASE_PROJECT_ID));

    const record = await client.notification.create({
      data: {
        userId,
        eventType,
        title,
        message,
        channel,
        status: isConfigured ? 'PENDING' : 'FAILED',
        lastError: isConfigured ? null : `${channel} provider is not configured in this environment`,
        retryCount: 0,
        metadata: metadata ?? undefined,
      },
    });

    if (!isConfigured) {
      logger.warn('External notification skipped (provider unconfigured)', { channel, eventType });
    }
    return record;
  }

  async function listForUser(userId, { page = 1, limit = 20, unreadOnly } = {}) {
    const where = {
      userId,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [total, unreadCount, items] = await Promise.all([
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId, isRead: false } }),
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          id: true,
          eventType: true,
          title: true,
          message: true,
          channel: true,
          status: true,
          isRead: true,
          readAt: true,
          metadata: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      items,
      unreadCount,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async function markRead(userId, notificationId) {
    const existing = await prisma.notification.findUnique({ where: { id: notificationId } });
    if (!existing || existing.userId !== userId) {
      throw new AppError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    if (existing.isRead) return existing;
    return prisma.notification.update({
      where: { id: notificationId },
      data: { isRead: true, readAt: new Date() },
    });
  }

  async function markAllRead(userId) {
    const result = await prisma.notification.updateMany({
      where: { userId, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    return { updatedCount: result.count };
  }

  return { createInApp, queueExternal, listForUser, markRead, markAllRead };
}

module.exports = { createNotificationService };

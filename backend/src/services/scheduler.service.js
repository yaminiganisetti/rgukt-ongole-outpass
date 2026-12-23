// =============================================================================
// CampusPass - Automatic Overdue Detection & Scheduled Maintenance Service
// - Never auto-closes overdue passes.
// - Transitions OUTSIDE_CAMPUS -> OVERDUE when expectedReturnAt <= now.
// - Notifies student, assigned hostel warden(s), and verified parent(s).
// =============================================================================

const logger = require('../config/logger');
const { assertTransition } = require('./outpass-state.service');
const { autoExpireWardenDuties } = require('./warden-duty.helper');

function createSchedulerService(prisma, auditService, notificationService, parentService) {
  async function detectOverdueOutpasses({ actorUserId = null, actorRole = null, req = null } = {}) {
    const now = new Date();
    const candidates = await prisma.outpassRequest.findMany({
      where: {
        deletedAt: null,
        status: 'OUTSIDE_CAMPUS',
        expectedReturnAt: { lte: now },
      },
      include: {
        student: {
          select: {
            id: true,
            userId: true,
            rollNumber: true,
            hostelBlockId: true,
            user: { select: { fullName: true } },
          },
        },
      },
    });

    let overdueCount = 0;
    const affectedIds = [];

    for (const item of candidates) {
      assertTransition(item.status, 'OVERDUE');
      await prisma.$transaction(async (tx) => {
        await tx.outpassRequest.update({
          where: { id: item.id },
          data: { status: 'OVERDUE', overdueDetectedAt: now },
        });

        await notificationService.createInApp({
          userId: item.student.userId,
          eventType: 'LATE_RETURN_WARNING',
          title: `Overdue Return Alert (${item.requestCode})`,
          message:
            'Your expected return time has passed and no campus entry has been recorded. Please return immediately and report at the gate.',
          metadata: { outpassId: item.id, requestCode: item.requestCode },
          tx,
        });

        // Notify assigned hostel warden(s)
        const blockId = item.hostelBlockId || item.student.hostelBlockId;
        if (blockId) {
          const assignments = await tx.staffAssignment.findMany({
            where: { hostelBlockId: blockId, isActive: true },
            include: { staff: { select: { userId: true } } },
          });
          for (const a of assignments) {
            if (a.staff?.userId) {
              await notificationService.createInApp({
                userId: a.staff.userId,
                eventType: 'LATE_RETURN_WARNING',
                title: `Overdue Student: ${item.student.rollNumber}`,
                message: `${item.student.user.fullName} has not returned by expected time for outpass ${item.requestCode}.`,
                metadata: { outpassId: item.id, requestCode: item.requestCode },
                tx,
              });
            }
          }
        }

        // Notify verified parent(s)
        const links = await tx.guardianLink.findMany({
          where: { studentId: item.studentId, isActive: true, isVerified: true },
          include: { parent: { select: { userId: true } } },
        });
        for (const l of links) {
          if (l.parent?.userId) {
            await notificationService.createInApp({
              userId: l.parent.userId,
              eventType: 'LATE_RETURN_WARNING',
              title: `Late Return Alert: ${item.student.user.fullName}`,
              message: `${item.student.user.fullName} (${item.student.rollNumber}) is past expected return time for outpass ${item.requestCode}.`,
              metadata: { outpassId: item.id, requestCode: item.requestCode },
              tx,
            });
          }
        }

        await auditService.log({
          actorUserId,
          actorRole,
          action: 'OUTPASS_MARKED_OVERDUE',
          entityType: 'OUTPASS_REQUEST',
          entityId: item.id,
          oldValues: { status: 'OUTSIDE_CAMPUS' },
          newValues: { status: 'OVERDUE', overdueDetectedAt: now.toISOString() },
          req,
          tx,
        });
      });

      overdueCount += 1;
      affectedIds.push(item.id);
    }

    return { overdueCount, affectedIds, checkedAt: now.toISOString() };
  }

  function startBackgroundJobs(intervalMs = 5 * 60 * 1000) {
    if (process.env.NODE_ENV === 'test' || process.env.ENABLE_SCHEDULER === 'false') {
      return null;
    }

    const runCycle = async () => {
      try {
        const [overdueRes, timeoutRes, expiredDutyCount] = await Promise.all([
          detectOverdueOutpasses(),
          parentService ? parentService.processParentTimeouts() : { timedOutCount: 0 },
          autoExpireWardenDuties(prisma),
        ]);
        if (overdueRes.overdueCount || timeoutRes.timedOutCount || expiredDutyCount) {
          logger.info('Scheduler cycle processed events', {
            overdueCount: overdueRes.overdueCount,
            parentTimeoutCount: timeoutRes.timedOutCount,
            expiredDutyCount,
          });
        }
      } catch (err) {
        logger.error('Scheduler cycle failed', { err: err.message });
      }
    };

    const timer = setInterval(runCycle, intervalMs);
    timer.unref?.();
    logger.info('CampusPass background scheduler started', { intervalMs });
    return () => clearInterval(timer);
  }

  return {
    detectOverdueOutpasses,
    startBackgroundJobs,
  };
}

module.exports = { createSchedulerService };

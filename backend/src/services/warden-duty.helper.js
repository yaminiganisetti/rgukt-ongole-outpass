/**
 * Automatically flips any ON-DUTY warden whose scheduled dutyEndsAt has passed
 * back to OFF DUTY, recording a WardenDutyLog entry.
 * Safe to call frequently and harmless on minimal unit-test Prisma mocks.
 */
async function autoExpireWardenDuties(prisma) {
  if (!prisma?.staff?.findMany || !prisma?.staff?.update) return 0;
  const now = new Date();

  let expired = [];
  try {
    expired = await prisma.staff.findMany({
      where: {
        deletedAt: null,
        isOnDuty: true,
        dutyEndsAt: { lte: now },
      },
      select: { id: true, dutyEndsAt: true },
    });
  } catch {
    return 0;
  }

  if (!expired.length) return 0;

  for (const sf of expired) {
    await prisma.staff.update({
      where: { id: sf.id },
      data: {
        isOnDuty: false,
        dutyUpdatedAt: now,
        dutyStartsAt: null,
        dutyEndsAt: null,
        dutyNote: 'Auto-ended after shift end time',
      },
    });
    if (prisma.wardenDutyLog?.create) {
      await prisma.wardenDutyLog.create({
        data: {
          staffId: sf.id,
          isOnDuty: false,
          note: 'Auto-ended after shift end time',
          changedByUserId: null,
          createdAt: now,
        },
      });
    }
  }

  return expired.length;
}

module.exports = { autoExpireWardenDuties };

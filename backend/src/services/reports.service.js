// =============================================================================
// CampusPass - Live Occupancy & Institutional Reports Service
// Occupancy is strictly derived from verified student movement state
// (`isOutsideCampus`), NEVER from merely approved outpasses.
// =============================================================================

function createReportsService(prisma) {
  async function getLiveOccupancy({ hostelBlockId } = {}) {
    const blockWhere = {
      deletedAt: null,
      isActive: true,
      ...(hostelBlockId ? { id: hostelBlockId } : {}),
    };
    const blocks = await prisma.hostelBlock.findMany({
      where: blockWhere,
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true, curfewTime: true },
    });

    const endOfToday = new Date();
    endOfToday.setUTCHours(23, 59, 59, 999);

    const perBlock = await Promise.all(
      blocks.map(async (b) => {
        const [totalStudents, outsideCount, overdueCount, pendingCount, expectedReturnsToday] =
          await Promise.all([
            prisma.student.count({ where: { hostelBlockId: b.id, deletedAt: null } }),
            prisma.student.count({ where: { hostelBlockId: b.id, deletedAt: null, isOutsideCampus: true } }),
            prisma.outpassRequest.count({ where: { hostelBlockId: b.id, deletedAt: null, status: 'OVERDUE' } }),
            prisma.outpassRequest.count({
              where: {
                hostelBlockId: b.id,
                deletedAt: null,
                status: { in: ['SUBMITTED', 'PARENT_PENDING', 'WARDEN_PENDING'] },
              },
            }),
            prisma.outpassRequest.count({
              where: {
                hostelBlockId: b.id,
                deletedAt: null,
                status: { in: ['OUTSIDE_CAMPUS', 'OVERDUE'] },
                expectedReturnAt: { lte: endOfToday },
              },
            }),
          ]);

        return {
          hostelBlockId: b.id,
          code: b.code,
          name: b.name,
          curfewTime: b.curfewTime,
          totalStudents,
          insideCount: Math.max(0, totalStudents - outsideCount),
          outsideCount,
          overdueCount,
          pendingRequests: pendingCount,
          expectedReturnsToday,
        };
      })
    );

    const totals = perBlock.reduce(
      (acc, b) => ({
        totalStudents: acc.totalStudents + b.totalStudents,
        insideCount: acc.insideCount + b.insideCount,
        outsideCount: acc.outsideCount + b.outsideCount,
        overdueCount: acc.overdueCount + b.overdueCount,
        pendingRequests: acc.pendingRequests + b.pendingRequests,
        expectedReturnsToday: acc.expectedReturnsToday + b.expectedReturnsToday,
      }),
      { totalStudents: 0, insideCount: 0, outsideCount: 0, overdueCount: 0, pendingRequests: 0, expectedReturnsToday: 0 }
    );

    return { totals, blocks: perBlock, computedAt: new Date().toISOString() };
  }

  async function listMovementsReport(query) {
    const { page = 1, limit = 25, movementType, isSuccess } = query;
    const where = {
      ...(movementType ? { movementType } : {}),
      ...(isSuccess !== undefined ? { isSuccess } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.movementLog.count({ where }),
      prisma.movementLog.findMany({
        where,
        orderBy: { scannedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          gate: { select: { code: true, name: true } },
          student: { select: { rollNumber: true, user: { select: { fullName: true } }, hostelBlock: { select: { code: true } } } },
          request: { select: { requestCode: true, destination: true } },
          scannedBy: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        },
      }),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  async function listOutpassesReport(query) {
    const { page = 1, limit = 25, status, category, hostelBlockId } = query;
    const where = {
      deletedAt: null,
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
      ...(hostelBlockId ? { hostelBlockId } : {}),
    };
    const [total, items] = await Promise.all([
      prisma.outpassRequest.count({ where }),
      prisma.outpassRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          student: { select: { rollNumber: true, user: { select: { fullName: true } } } },
          hostelBlock: { select: { code: true } },
          digitalPass: { select: { passCode: true, status: true, exitedAt: true, enteredAt: true } },
        },
      }),
    ]);
    return { items, pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) } };
  }

  async function listOverdueReport(query) {
    return listOutpassesReport({ ...query, status: 'OVERDUE' });
  }

  return {
    getLiveOccupancy,
    listMovementsReport,
    listOutpassesReport,
    listOverdueReport,
  };
}

module.exports = { createReportsService };

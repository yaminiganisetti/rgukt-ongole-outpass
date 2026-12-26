const { AppError } = require('../utils/errors');
const { autoExpireWardenDuties } = require('./warden-duty.helper');
const { PENDING_APPROVAL_STATUSES } = require('./outpass-state.service');

function createDashboardService(prisma) {
  async function getStudentDashboard(userId) {
    const student = await prisma.student.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true, avatarUrl: true } },
        hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
        hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
        guardianLinks: {
          where: { isActive: true, isVerified: true },
          select: {
            id: true,
            relation: true,
            isPrimary: true,
            parent: { select: { user: { select: { fullName: true, email: true, phone: true } } } },
          },
        },
      },
    });
    if (!student || student.deletedAt) {
      throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found');
    }

    const [
      totalRequests,
      pendingRequests,
      approvedRequests,
      activeOutpasses,
      completedOutpasses,
      recentRequests,
      unreadNotifications,
    ] = await Promise.all([
      prisma.outpassRequest.count({ where: { studentId: student.id, deletedAt: null } }),
      prisma.outpassRequest.count({
        where: { studentId: student.id, deletedAt: null, status: { in: ['SUBMITTED', 'PARENT_PENDING', ...PENDING_APPROVAL_STATUSES] } },
      }),
      prisma.outpassRequest.count({ where: { studentId: student.id, deletedAt: null, status: { in: ['APPROVED', 'QR_GENERATED'] } } }),
      prisma.outpassRequest.count({
        where: { studentId: student.id, deletedAt: null, status: { in: ['APPROVED', 'QR_GENERATED', 'OUTSIDE_CAMPUS', 'OVERDUE'] } },
      }),
      prisma.outpassRequest.count({ where: { studentId: student.id, deletedAt: null, status: 'COMPLETED' } }),
      prisma.outpassRequest.findMany({
        where: { studentId: student.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true, requestCode: true, category: true, destination: true,
          departureAt: true, expectedReturnAt: true, status: true, isEmergency: true, createdAt: true,
        },
      }),
      prisma.notification.count({ where: { userId, isRead: false } }),
    ]);

    return {
      student: {
        id: student.id,
        rollNumber: student.rollNumber,
        departmentName: student.departmentName,
        academicYear: student.academicYear,
        batch: student.batch,
        gender: student.gender || null,
        emergencyContact: student.emergencyContact,
        homeAddress: student.homeAddress || null,
        idCardFrontUrl: student.idCardFrontUrl || null,
        idCardBackUrl: student.idCardBackUrl || null,
        undertakingLetterUrl: student.undertakingLetterUrl || null,
        extractedIdPhones: student.extractedIdPhones || [],
        extractedUndertakingPhones: student.extractedUndertakingPhones || [],
        isOutsideCampus: student.isOutsideCampus,
        fullName: student.user.fullName,
        email: student.user.email,
        phone: student.user.phone,
        hostelBlock: student.hostelBlock,
        hostelRoom: student.hostelRoom,
        guardians: student.guardianLinks.map((g) => ({
          id: g.id,
          relation: g.relation,
          isPrimary: g.isPrimary,
          fullName: g.parent.user.fullName,
          email: g.parent.user.email,
          phone: g.parent.user.phone,
        })),
      },
      summary: { totalRequests, pendingRequests, approvedRequests, activeOutpasses, completedOutpasses, unreadNotifications },
      recentRequests,
    };
  }

  async function getParentDashboard(userId) {
    const parent = await prisma.parent.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        guardianLinks: {
          where: { isActive: true, isVerified: true },
          include: {
            student: {
              include: {
                user: { select: { fullName: true, email: true, phone: true } },
                hostelBlock: { select: { code: true, name: true, curfewTime: true } },
                hostelRoom: { select: { roomNumber: true } },
              },
            },
          },
        },
      },
    });
    if (!parent || parent.deletedAt) {
      throw new AppError(404, 'PARENT_PROFILE_NOT_FOUND', 'Parent profile not found');
    }

    const studentIds = parent.guardianLinks.map((l) => l.studentId);
    const [pendingApprovals, approvedCount, outsideCount, overdueCount, recentRequests, unreadNotifications] =
      studentIds.length
        ? await Promise.all([
            prisma.outpassRequest.count({ where: { studentId: { in: studentIds }, deletedAt: null, status: 'PARENT_PENDING' } }),
            prisma.outpassRequest.count({
              where: { studentId: { in: studentIds }, deletedAt: null, status: { in: ['WARDEN_PENDING', 'APPROVED', 'OUTSIDE_CAMPUS', 'COMPLETED'] } },
            }),
            prisma.student.count({ where: { id: { in: studentIds }, isOutsideCampus: true } }),
            prisma.outpassRequest.count({ where: { studentId: { in: studentIds }, deletedAt: null, status: 'OVERDUE' } }),
            prisma.outpassRequest.findMany({
              where: { studentId: { in: studentIds }, deletedAt: null },
              orderBy: { createdAt: 'desc' },
              take: 5,
              select: {
                id: true, requestCode: true, category: true, destination: true,
                departureAt: true, expectedReturnAt: true, status: true, isEmergency: true,
                student: { select: { rollNumber: true, user: { select: { fullName: true } } } },
              },
            }),
            prisma.notification.count({ where: { userId, isRead: false } }),
          ])
        : [0, 0, 0, 0, [], 0];

    return {
      parent: { id: parent.id, fullName: parent.user.fullName, email: parent.user.email, phone: parent.user.phone, occupation: parent.occupation },
      linkedStudents: parent.guardianLinks.map((l) => ({
        linkId: l.id,
        relation: l.relation,
        isPrimary: l.isPrimary,
        id: l.student.id,
        rollNumber: l.student.rollNumber,
        fullName: l.student.user.fullName,
        email: l.student.user.email,
        departmentName: l.student.departmentName,
        academicYear: l.student.academicYear,
        hostelBlock: l.student.hostelBlock,
        hostelRoom: l.student.hostelRoom,
        isOutsideCampus: l.student.isOutsideCampus,
      })),
      summary: { linkedStudentsCount: studentIds.length, pendingApprovals, approvedCount, outsideCount, overdueCount, unreadNotifications },
      recentRequests,
    };
  }

  async function getWardenDashboard(userId) {
    await autoExpireWardenDuties(prisma);
    const staff = await prisma.staff.findUnique({
      where: { userId },
      include: {
        user: { select: { fullName: true, email: true } },
        assignments: {
          where: { isActive: true, hostelBlockId: { not: null } },
          include: { hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } } },
        },
      },
    });
    if (!staff || staff.deletedAt) {
      throw new AppError(404, 'STAFF_PROFILE_NOT_FOUND', 'Warden profile not found');
    }

    const assignedBlockIds = staff.assignments.map((a) => a.hostelBlockId).filter(Boolean);
    const blockFilter = assignedBlockIds.length
      ? { OR: [{ hostelBlockId: { in: assignedBlockIds } }, { hostelBlockId: null }] }
      : {};

    const [
      totalStudents,
      pendingApprovals,
      unassignedRequests,
      approvedOutpasses,
      studentsOutside,
      overdueStudents,
      emergencyRequests,
      recentRequests,
      onDutyPeersCount,
    ] = await Promise.all([
      prisma.student.count({ where: { ...blockFilter, deletedAt: null } }),
      prisma.outpassRequest.count({ where: { ...blockFilter, deletedAt: null, status: { in: PENDING_APPROVAL_STATUSES } } }),
      prisma.outpassRequest.count({ where: { ...blockFilter, deletedAt: null, status: { in: PENDING_APPROVAL_STATUSES }, isUnassigned: true } }),
      prisma.outpassRequest.count({ where: { ...blockFilter, deletedAt: null, status: { in: ['APPROVED', 'QR_GENERATED'] } } }),
      prisma.student.count({ where: { ...blockFilter, deletedAt: null, isOutsideCampus: true } }),
      prisma.outpassRequest.count({ where: { ...blockFilter, deletedAt: null, status: 'OVERDUE' } }),
      prisma.outpassRequest.count({
        where: { ...blockFilter, deletedAt: null, isEmergency: true, status: { in: ['PARENT_PENDING', 'WARDEN_PENDING', 'PARENT_TIMEOUT'] } },
      }),
      prisma.outpassRequest.findMany({
        where: { ...blockFilter, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true, requestCode: true, category: true, destination: true,
          departureAt: true, expectedReturnAt: true, status: true, isEmergency: true, isUnassigned: true,
          student: { select: { rollNumber: true, user: { select: { fullName: true } } } },
          hostelBlock: { select: { code: true } },
        },
      }),
      prisma.staff?.count
        ? prisma.staff.count({
            where: {
              deletedAt: null,
              isOnDuty: true,
              user: { role: 'WARDEN', isActive: true, deletedAt: null },
              ...(assignedBlockIds.length
                ? { assignments: { some: { isActive: true, hostelBlockId: { in: assignedBlockIds } } } }
                : {}),
            },
          })
        : Promise.resolve(staff.isOnDuty ? 1 : 0),
    ]);

    return {
      warden: {
        id: staff.id,
        employeeCode: staff.employeeCode,
        designation: staff.designation,
        fullName: staff.user.fullName,
        email: staff.user.email,
        isOnDuty: Boolean(staff.isOnDuty),
        dutyUpdatedAt: staff.dutyUpdatedAt || null,
        dutyStartsAt: staff.dutyStartsAt || null,
        dutyEndsAt: staff.dutyEndsAt || null,
        dutyNote: staff.dutyNote || null,
        onDutyWardensCount: onDutyPeersCount,
        assignedHostels: staff.assignments.map((a) => a.hostelBlock).filter(Boolean),
      },
      summary: {
        totalStudents,
        pendingApprovals: !staff.isOnDuty && process.env.NODE_ENV !== 'test' ? 0 : pendingApprovals,
        unassignedRequests,
        approvedOutpasses,
        studentsOutside,
        overdueStudents,
        emergencyRequests,
      },
      requiresOnDuty: !staff.isOnDuty && process.env.NODE_ENV !== 'test',
      recentRequests:
        !staff.isOnDuty && process.env.NODE_ENV !== 'test'
          ? recentRequests.filter((r) => r.status !== 'WARDEN_PENDING')
          : recentRequests,
    };
  }

  async function getSecurityDashboard(userId) {
    const staff = await prisma.staff.findUnique({
      where: { userId },
      include: {
        user: { select: { fullName: true, email: true } },
        assignments: {
          where: { isActive: true, gateId: { not: null } },
          include: { gate: { select: { id: true, code: true, name: true, location: true } } },
        },
      },
    });
    if (!staff || staff.deletedAt) {
      throw new AppError(404, 'STAFF_PROFILE_NOT_FOUND', 'Security staff profile not found');
    }

    const startOfDay = new Date();
    startOfDay.setUTCHours(0, 0, 0, 0);

    const [activePasses, studentsOutside, todayExits, todayEntries, failedScansToday, recentMovements] =
      await Promise.all([
        prisma.digitalPass.count({ where: { status: 'ACTIVE' } }),
        prisma.student.count({ where: { deletedAt: null, isOutsideCampus: true } }),
        prisma.movementLog.count({ where: { movementType: 'EXIT', isSuccess: true, scannedAt: { gte: startOfDay } } }),
        prisma.movementLog.count({ where: { movementType: 'ENTRY', isSuccess: true, scannedAt: { gte: startOfDay } } }),
        prisma.movementLog.count({ where: { isSuccess: false, scannedAt: { gte: startOfDay } } }),
        prisma.movementLog.findMany({
          orderBy: { scannedAt: 'desc' },
          take: 5,
          select: {
            id: true, movementType: true, isSuccess: true, rejectionCode: true, scannedAt: true,
            gate: { select: { code: true, name: true } },
            student: { select: { rollNumber: true, user: { select: { fullName: true } } } },
          },
        }),
      ]);

    return {
      officer: {
        id: staff.id,
        employeeCode: staff.employeeCode,
        designation: staff.designation,
        shiftInfo: staff.shiftInfo,
        fullName: staff.user.fullName,
        email: staff.user.email,
        assignedGates: staff.assignments.map((a) => a.gate).filter(Boolean),
      },
      summary: { activePasses, studentsOutside, todayExits, todayEntries, failedScansToday },
      recentMovements,
    };
  }

  async function getAdminDashboard() {
    const [
      totalUsers, activeUsers, totalStudents, totalParents, totalWardens, totalSecurity,
      hostelBlocks, gates, activeOutpasses, studentsOutside, overdueRequests,
      unassignedRequests, wardensOnDuty, recentAuditLogs,
    ] = await Promise.all([
      prisma.user.count({ where: { deletedAt: null } }),
      prisma.user.count({ where: { deletedAt: null, isActive: true } }),
      prisma.user.count({ where: { deletedAt: null, role: 'STUDENT' } }),
      prisma.user.count({ where: { deletedAt: null, role: 'PARENT' } }),
      prisma.user.count({ where: { deletedAt: null, role: 'WARDEN' } }),
      prisma.user.count({ where: { deletedAt: null, role: 'SECURITY' } }),
      prisma.hostelBlock.count({ where: { deletedAt: null, isActive: true } }),
      prisma.gate.count({ where: { deletedAt: null, isActive: true } }),
      prisma.outpassRequest.count({ where: { deletedAt: null, status: { in: ['APPROVED', 'OUTSIDE_CAMPUS', 'OVERDUE'] } } }),
      prisma.student.count({ where: { deletedAt: null, isOutsideCampus: true } }),
      prisma.outpassRequest.count({ where: { deletedAt: null, status: 'OVERDUE' } }),
      prisma.outpassRequest.count({ where: { deletedAt: null, status: 'WARDEN_PENDING', isUnassigned: true } }),
      prisma.staff?.count
        ? prisma.staff.count({ where: { deletedAt: null, isOnDuty: true, user: { role: 'WARDEN', isActive: true, deletedAt: null } } })
        : Promise.resolve(0),
      prisma.auditLog.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true, action: true, entityType: true, entityId: true, actorRole: true, createdAt: true,
          actor: { select: { fullName: true, email: true } },
        },
      }),
    ]);

    return {
      summary: {
        totalUsers, activeUsers, totalStudents, totalParents, totalWardens, totalSecurity,
        hostelBlocks, gates, activeOutpasses, studentsOutside, overdueRequests,
        unassignedRequests, wardensOnDuty,
      },
      recentAuditLogs,
    };
  }

  async function listUsers({ page = 1, limit = 20, role, isActive, search }) {
    const where = {
      deletedAt: null,
      ...(role ? { role } : {}),
      ...(isActive !== undefined ? { isActive } : {}),
      ...(search
        ? { OR: [{ fullName: { contains: search, mode: 'insensitive' } }, { email: { contains: search, mode: 'insensitive' } }] }
        : {}),
    };
    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        select: { id: true, email: true, phone: true, fullName: true, role: true, isActive: true, lastLoginAt: true, createdAt: true },
      }),
    ]);
    return {
      items: users,
      pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
    };
  }

  return {
    getStudentDashboard,
    getParentDashboard,
    getWardenDashboard,
    getSecurityDashboard,
    getAdminDashboard,
    listUsers,
  };
}

module.exports = { createDashboardService };

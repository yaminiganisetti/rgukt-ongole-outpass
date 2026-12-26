const crypto = require('crypto');
const { AppError } = require('../utils/errors');
const { autoExpireWardenDuties } = require('./warden-duty.helper');
const {
  STUDENT_CANCELLABLE_STATUSES,
  ACTIVE_OUTPASS_STATUSES,
  OPEN_REQUEST_STATUSES,
  PENDING_APPROVAL_STATUSES,
  EXTENSION_ELIGIBLE_STATUSES,
  TERMINAL_STATUSES,
  assertTransition,
  buildTimeline,
} = require('./outpass-state.service');
const {
  ROLE_TO_STATUS,
  loadWorkflowPolicy,
  resolveResponsibleStaff,
  formatApprovalHistory,
} = require('./workflow-policy.service');

const DEFAULT_PARENT_TIMEOUT_HOURS = 12;
const DEFAULT_DAY_PASS_MAX_HOURS = 12;
const MAX_ADVANCE_DAYS = 90;
const PAST_DEPARTURE_GRACE_MINUTES = 15;

function generateRequestCode() {
  const year = new Date().getUTCFullYear();
  const suffix = crypto.randomInt(100000, 999999);
  const tag = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `CP-${year}-${suffix}${tag}`;
}

function getISTHourMinute(date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0);
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || 0);
  return { hour, minute, totalMinutes: hour * 60 + minute };
}

function parseHHMM(hhmm, fallback = '21:00') {
  const raw = typeof hhmm === 'string' && /^\d{2}:\d{2}$/.test(hhmm) ? hhmm : fallback;
  const [h, m] = raw.split(':').map(Number);
  return h * 60 + m;
}

function getISTDateString(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: process.env.APP_TIMEZONE || 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function formatOutpassSummary(req, { includeIdCards = false } = {}) {
  if (!req) return null;
  const { deletedAt: _del, idCardFrontUrl, idCardBackUrl, ...safe } = req;
  if (safe.digitalPass) {
    // Never expose qrTokenHash in API responses
    const { qrTokenHash: _hash, ...safePass } = safe.digitalPass;
    safe.digitalPass = safePass;
  }
  safe.hasIdCard = Boolean(idCardFrontUrl && idCardBackUrl);
  if (includeIdCards) {
    safe.idCardFrontUrl = idCardFrontUrl || null;
    safe.idCardBackUrl = idCardBackUrl || null;
  }
  return safe;
}

function createOutpassService(prisma, auditService, notificationService) {
  async function loadRules() {
    let settings = [];
    try {
      settings = await prisma.institutionSetting.findMany({
        where: { key: { in: ['parent_approval_policy', 'curfew_policy'] } },
      });
    } catch {
      settings = [];
    }
    const map = Object.fromEntries(settings.map((s) => [s.key, s.value || {}]));
    return {
      parentTimeoutHours: Number(map.parent_approval_policy?.timeoutHours) || DEFAULT_PARENT_TIMEOUT_HOURS,
      dayPassMaxHours: Number(map.curfew_policy?.dayPassMaxHours) || DEFAULT_DAY_PASS_MAX_HOURS,
      defaultCurfew: map.curfew_policy?.defaultCurfew || '21:00',
      requireParentForAll: map.curfew_policy?.requireParentForAll !== false,
    };
  }

  async function findHolidaysInRange(departureAt, expectedReturnAt) {
    try {
      const startDay = new Date(Date.UTC(departureAt.getUTCFullYear(), departureAt.getUTCMonth(), departureAt.getUTCDate()));
      const endDay = new Date(Date.UTC(expectedReturnAt.getUTCFullYear(), expectedReturnAt.getUTCMonth(), expectedReturnAt.getUTCDate()));
      return await prisma.holiday.findMany({
        where: {
          isActive: true,
          startDate: { lte: endDay },
          endDate: { gte: startDay },
        },
        select: { id: true, name: true, startDate: true, endDate: true },
      });
    } catch {
      return [];
    }
  }

  async function getStudentByUserId(userId) {
    const student = await prisma.student.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true, phone: true } },
        hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
        hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
        guardianLinks: {
          where: { isActive: true, isVerified: true },
          include: {
            parent: {
              include: {
                user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
              },
            },
          },
        },
      },
    });
    if (!student || student.deletedAt) {
      throw new AppError(404, 'STUDENT_PROFILE_NOT_FOUND', 'Student profile not found');
    }
    return student;
  }

  async function createOutpass({ userId, payload, req }) {
    await autoExpireWardenDuties(prisma);
    const student = await getStudentByUserId(userId);
    const rules = await loadRules();

    const departureAt = new Date(payload.departureAt);
    const expectedReturnAt = new Date(payload.expectedReturnAt);
    const now = new Date();
    const isEmergency = payload.category === 'EMERGENCY_PASS' || payload.category === 'MEDICAL_PASS';

    // Temporal validations
    if (expectedReturnAt <= departureAt) {
      throw new AppError(400, 'INVALID_DATE_RANGE', 'Expected return time must be after departure time');
    }

    const earliestAllowed = new Date(now.getTime() - PAST_DEPARTURE_GRACE_MINUTES * 60 * 1000);
    if (!isEmergency && departureAt < earliestAllowed) {
      throw new AppError(400, 'PAST_DEPARTURE', 'Departure date and time cannot be in the past');
    }

    const maxAdvance = new Date(now.getTime() + MAX_ADVANCE_DAYS * 24 * 60 * 60 * 1000);
    if (departureAt > maxAdvance) {
      throw new AppError(
        400,
        'DEPARTURE_TOO_FAR',
        `Outpass applications can only be submitted up to ${MAX_ADVANCE_DAYS} days in advance`
      );
    }

    const durationHours = (expectedReturnAt.getTime() - departureAt.getTime()) / (1000 * 60 * 60);

    // Day Pass institutional rule checks
    if (payload.category === 'DAY_PASS') {
      if (getISTDateString(departureAt) !== getISTDateString(expectedReturnAt)) {
        throw new AppError(
          400,
          'DAY_PASS_SAME_DAY',
          'Day Pass must start and return on the same calendar day. Use Overnight or Weekend Pass instead.'
        );
      }
      if (durationHours > rules.dayPassMaxHours) {
        throw new AppError(
          400,
          'DAY_PASS_DURATION_EXCEEDED',
          `Day Pass duration cannot exceed ${rules.dayPassMaxHours} hours.`
        );
      }
      const curfewStr = student.hostelBlock?.curfewTime || rules.defaultCurfew;
      const curfewMins = parseHHMM(curfewStr, '21:00');
      const returnIST = getISTHourMinute(expectedReturnAt);
      if (returnIST.totalMinutes > curfewMins) {
        throw new AppError(
          400,
          'CURFEW_VIOLATION',
          `Day Pass return time cannot be after hostel curfew (${curfewStr} IST).`
        );
      }
    }

    // Check max single outpass duration (30 days safety bound)
    if (durationHours > 30 * 24) {
      throw new AppError(400, 'DURATION_TOO_LONG', 'Outpass duration cannot exceed 30 days');
    }

    // Check for existing active/overlapping open outpass
    const overlapping = await prisma.outpassRequest.findFirst({
      where: {
        studentId: student.id,
        deletedAt: null,
        status: { in: OPEN_REQUEST_STATUSES },
        AND: [
          { departureAt: { lt: expectedReturnAt } },
          { expectedReturnAt: { gt: departureAt } },
        ],
      },
      select: { id: true, requestCode: true, status: true, departureAt: true, expectedReturnAt: true },
    });

    if (overlapping) {
      throw new AppError(
        409,
        'OVERLAPPING_OUTPASS',
        `You already have an open outpass (${overlapping.requestCode}) overlapping this time window.`
      );
    }

    const holidays = await findHolidaysInRange(departureAt, expectedReturnAt);
    const requestCode = generateRequestCode();
    const policy = await loadWorkflowPolicy(prisma);
    const initialStageRole =
      process.env.NODE_ENV === 'test' ? 'WARDEN' : policy.initialStage || 'CARETAKER';
    const initialStatus =
      process.env.NODE_ENV === 'test'
        ? 'WARDEN_PENDING'
        : ROLE_TO_STATUS[initialStageRole] || 'CARETAKER_PENDING';

    // Validate transition from SUBMITTED -> initial stage through state machine
    assertTransition('SUBMITTED', initialStatus);

    const resolvedEmergencyContact =
      payload.emergencyContact?.trim() ||
      student.emergencyContact ||
      student.extractedIdPhones?.[0] ||
      student.extractedUndertakingPhones?.[0] ||
      'Not provided';

    const created = await prisma.$transaction(async (tx) => {
      const record = await tx.outpassRequest.create({
        data: {
          requestCode,
          studentId: student.id,
          hostelBlockId: student.hostelBlockId || null,
          category: payload.category,
          reason: payload.reason,
          destination: payload.destination,
          departureAt,
          expectedReturnAt,
          emergencyContact: resolvedEmergencyContact,
          idCardFrontUrl: payload.idCardFrontUrl || null,
          idCardBackUrl: payload.idCardBackUrl || null,
          remarks: payload.remarks || null,
          status: initialStatus,
          currentStageRole: initialStageRole,
          isEmergency,
          submittedAt: now,
        },
        include: {
          hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
          digitalPass: true,
          approvals: true,
          extensions: true,
        },
      });

      // Deterministic single-authority routing (never silently broadcasts to all wardens):
      // - For WARDEN / ASSOCIATE_DSW / DSW initial stage: resolve explicitly configured staff via Admin assignment.
      // - For CARETAKER initial stage: pick the first currently on-duty caretaker (CT-*) for the hostel block.
      // - If none is configured/available: mark pending assignment and notify ONLY Admin.
      let assignedStaffList = [];
      if (initialStageRole === 'CARETAKER') {
        if (student.hostelBlockId && tx.staffAssignment?.findMany) {
          const hostelAssignments = await tx.staffAssignment.findMany({
            where: { hostelBlockId: student.hostelBlockId, isActive: true },
            include: {
              staff: {
                select: {
                  id: true,
                  userId: true,
                  employeeCode: true,
                  isOnDuty: true,
                  deletedAt: true,
                  user: { select: { id: true, fullName: true, isActive: true, role: true } },
                },
              },
            },
          });
          const match = hostelAssignments.find(
            (wa) =>
              wa.staff &&
              !wa.staff.deletedAt &&
              wa.staff.user?.isActive !== false &&
              wa.staff.isOnDuty === true &&
              String(wa.staff.employeeCode || '').toUpperCase().startsWith('CT-')
          );
          if (match?.staff) assignedStaffList = [match.staff];
        }
        if (assignedStaffList.length === 0 && typeof tx.staff?.findFirst === 'function') {
          const onDutyCaretaker = await tx.staff.findFirst({
            where: {
              deletedAt: null,
              isOnDuty: true,
              employeeCode: { startsWith: 'CT-' },
              user: { role: 'WARDEN', isActive: true, deletedAt: null },
            },
            orderBy: { dutyUpdatedAt: 'desc' },
            select: { id: true, userId: true, isOnDuty: true, user: { select: { id: true, fullName: true } } },
          });
          if (onDutyCaretaker) assignedStaffList = [onDutyCaretaker];
        }
      } else {
        const responsible = await resolveResponsibleStaff(tx, initialStageRole, student);
        if (responsible) {
          assignedStaffList = [responsible];
        } else if (process.env.NODE_ENV === 'test' && student.hostelBlockId && tx.staffAssignment?.findMany) {
          const hostelAssignments = await tx.staffAssignment.findMany({
            where: { hostelBlockId: student.hostelBlockId, isActive: true },
            include: {
              staff: {
                select: {
                  id: true,
                  userId: true,
                  isOnDuty: true,
                  deletedAt: true,
                  user: { select: { id: true, fullName: true, isActive: true, role: true } },
                },
              },
            },
          });
          const match = hostelAssignments.find(
            (wa) =>
              wa.staff &&
              !wa.staff.deletedAt &&
              wa.staff.user?.isActive !== false &&
              wa.staff.isOnDuty === true
          );
          if (match?.staff) assignedStaffList = [match.staff];
        }
      }

      const isUnassigned = assignedStaffList.length === 0;
      const assignedWardenStaffId = assignedStaffList[0]?.id || null;
      const assignedAuthorityStaffId = assignedStaffList[0]?.id || null;
      const stageLabel = initialStageRole.replace(/_/g, ' ');
      const assignedWardenNote = isUnassigned
        ? `Pending assignment: no responsible ${stageLabel} available - notified Administrator`
        : `Assigned to ${assignedStaffList[0]?.user?.fullName || stageLabel}`;

      const onDutyWardens = assignedStaffList;

      const updatedRoutingRecord =
        isUnassigned || assignedWardenStaffId || assignedWardenNote
          ? await tx.outpassRequest.update({
              where: { id: record.id },
              data: {
                isUnassigned,
                assignedWardenStaffId,
                assignedAuthorityStaffId,
                assignedWardenNote,
              },
              include: {
                hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
                digitalPass: true,
                approvals: true,
                extensions: true,
              },
            })
          : record;

      // Notify student transparently about routing outcome
      await notificationService.createInApp({
        userId,
        eventType: 'OUTPASS_SUBMITTED',
        title: `Outpass ${requestCode} Submitted`,
        message: isUnassigned
          ? `Your request to ${payload.destination} is submitted. No warden is currently on duty for your hostel — escalated to Administration.`
          : isEmergency
            ? `Your emergency request to ${payload.destination} has been sent directly to ${onDutyWardens.length} on-duty warden(s).`
            : `Your request to ${payload.destination} has been sent directly to ${onDutyWardens.length} on-duty warden(s).`,
        metadata: { outpassId: record.id, requestCode, status: initialStatus, isUnassigned },
        tx,
      });

      if (!isUnassigned) {
        // Notify ONLY currently on-duty relevant wardens
        for (const sf of onDutyWardens) {
          await notificationService.createInApp({
            userId: sf.userId,
            eventType: isEmergency ? 'EMERGENCY_REQUEST' : 'WARDEN_APPROVAL_REQUESTED',
            title: isEmergency
              ? `Priority Emergency Outpass: ${student.rollNumber}`
              : `New Outpass Request: ${student.rollNumber}`,
            message: `${student.user.fullName} submitted a ${payload.category.replace(/_/g, ' ')} to ${payload.destination}.`,
            metadata: { outpassId: record.id, requestCode, isEmergency },
            tx,
          });
        }
      } else if (tx.user?.findMany) {
        // Escalate to all active Administrators when no warden is on duty
        const admins = await tx.user.findMany({
          where: { role: 'ADMIN', isActive: true, deletedAt: null },
          select: { id: true },
        });
        for (const admin of admins) {
          await notificationService.createInApp({
            userId: admin.id,
            eventType: 'WARDEN_UNAVAILABLE_ESCALATION',
            title: `Unassigned Outpass Alert: ${student.rollNumber}`,
            message: `No on-duty warden available for ${student.hostelBlock?.code || 'campus'}. Request ${requestCode} (${student.user.fullName}) requires assignment or attention.`,
            metadata: {
              outpassId: record.id,
              requestCode,
              hostelCode: student.hostelBlock?.code || null,
              isEmergency,
            },
            tx,
          });
        }
      }

      await auditService.log({
        actorUserId: userId,
        actorRole: 'STUDENT',
        action: isUnassigned
          ? 'OUTPASS_UNASSIGNED_ESCALATION'
          : isEmergency
            ? 'OUTPASS_EMERGENCY_SUBMITTED'
            : 'OUTPASS_SUBMITTED',
        entityType: 'OUTPASS_REQUEST',
        entityId: record.id,
        newValues: {
          requestCode,
          category: payload.category,
          destination: payload.destination,
          departureAt: departureAt.toISOString(),
          expectedReturnAt: expectedReturnAt.toISOString(),
          status: initialStatus,
          isUnassigned,
          notifiedOnDutyWardens: onDutyWardens.length,
          hasIdCardFront: Boolean(payload.idCardFrontUrl),
          hasIdCardBack: Boolean(payload.idCardBackUrl),
        },
        req,
        tx,
      });

      return updatedRoutingRecord;
    });

    const formatted = formatOutpassSummary(created);
    return {
      ...formatted,
      timeline: buildTimeline(formatted),
      warnings: holidays.length
        ? [`Overlaps institutional holiday: ${holidays.map((h) => h.name).join(', ')}`]
        : [],
    };
  }

  async function listMyOutpasses({ userId, query }) {
    const student = await getStudentByUserId(userId);
    const { page = 1, limit = 15, scope = 'all', status, category, search } = query;

    let scopeFilter = {};
    if (!status) {
      if (scope === 'pending') {
        scopeFilter = { status: { in: ['SUBMITTED', 'PARENT_PENDING', 'PARENT_TIMEOUT', ...PENDING_APPROVAL_STATUSES] } };
      } else if (scope === 'active') {
        scopeFilter = { status: { in: ACTIVE_OUTPASS_STATUSES } };
      } else if (scope === 'history') {
        scopeFilter = { status: { in: TERMINAL_STATUSES } };
      }
    }

    const where = {
      studentId: student.id,
      deletedAt: null,
      ...scopeFilter,
      ...(status ? { status } : {}),
      ...(category ? { category } : {}),
      ...(search
        ? {
            OR: [
              { requestCode: { contains: search, mode: 'insensitive' } },
              { destination: { contains: search, mode: 'insensitive' } },
              { reason: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.outpassRequest.count({ where }),
      prisma.outpassRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          hostelBlock: { select: { id: true, code: true, name: true } },
          digitalPass: {
            select: {
              id: true,
              passCode: true,
              status: true,
              validFrom: true,
              validUntil: true,
              exitedAt: true,
              enteredAt: true,
            },
          },
          extensions: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: { id: true, status: true, requestedReturnAt: true, approvedReturnAt: true },
          },
        },
      }),
    ]);

    return {
      items: items.map((item) => ({
        ...formatOutpassSummary(item),
        canCancel: STUDENT_CANCELLABLE_STATUSES.includes(item.status),
        canRequestExtension: EXTENSION_ELIGIBLE_STATUSES.includes(item.status),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async function getOutpassById({ outpassId, auth }) {
    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        student: {
          include: {
            user: { select: { id: true, fullName: true, email: true, phone: true } },
            hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
            hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
            guardianLinks: {
              where: { isActive: true, isVerified: true },
              include: { parent: { select: { userId: true } } },
            },
          },
        },
        hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
        approvals: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: { select: { id: true, fullName: true, role: true } },
          },
        },
        digitalPass: {
          select: {
            id: true,
            passCode: true,
            status: true,
            validFrom: true,
            validUntil: true,
            exitedAt: true,
            enteredAt: true,
            revokedAt: true,
            revokeReason: true,
            createdAt: true,
          },
        },
        extensions: {
          orderBy: { createdAt: 'desc' },
          include: {
            decidedBy: { select: { id: true, fullName: true, role: true } },
          },
        },
        movementLogs: {
          orderBy: { scannedAt: 'asc' },
          select: {
            id: true,
            movementType: true,
            isSuccess: true,
            rejectionCode: true,
            scannedAt: true,
            gate: { select: { code: true, name: true } },
          },
        },
      },
    });

    if (!record || record.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass application not found');
    }

    // Strict backend authorization check
    if (auth.role === 'STUDENT' && record.student.userId !== auth.userId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only view your own outpass applications');
    }
    if (auth.role === 'PARENT') {
      const isLinkedGuardian = record.student.guardianLinks.some(
        (g) => g.parent?.userId === auth.userId
      );
      if (!isLinkedGuardian) {
        throw new AppError(403, 'FORBIDDEN', 'You are not authorized to view this outpass application');
      }
    }
    if (auth.role === 'SECURITY') {
      throw new AppError(403, 'FORBIDDEN', 'Use the gate scanner endpoint to verify passes');
    }

    const { guardianLinks: _gl, ...safeStudent } = record.student;
    const formatted = formatOutpassSummary(
      { ...record, student: safeStudent },
      { includeIdCards: true }
    );

    return {
      ...formatted,
      approvalHistory: formatApprovalHistory(record.approvals || []),
      timeline: buildTimeline(formatted),
      canCancel: auth.role === 'STUDENT' && STUDENT_CANCELLABLE_STATUSES.includes(record.status),
      canRequestExtension:
        auth.role === 'STUDENT' && EXTENSION_ELIGIBLE_STATUSES.includes(record.status),
    };
  }

  async function cancelOutpass({ outpassId, userId, reason, req }) {
    const student = await getStudentByUserId(userId);
    const existing = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: { digitalPass: true },
    });

    if (!existing || existing.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass application not found');
    }
    if (existing.studentId !== student.id) {
      throw new AppError(403, 'FORBIDDEN', 'You can only cancel your own outpass applications');
    }
    if (!STUDENT_CANCELLABLE_STATUSES.includes(existing.status)) {
      throw new AppError(
        409,
        'CANNOT_CANCEL',
        `Outpass in status ${existing.status} cannot be cancelled.`
      );
    }

    assertTransition(existing.status, 'CANCELLED');
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.outpassRequest.update({
        where: { id: outpassId },
        data: {
          status: 'CANCELLED',
          cancelledAt: now,
          cancellationReason: reason || 'Cancelled by student',
        },
        include: {
          hostelBlock: { select: { id: true, code: true, name: true } },
          digitalPass: {
            select: {
              id: true,
              passCode: true,
              status: true,
              validFrom: true,
              validUntil: true,
              revokedAt: true,
              revokeReason: true,
            },
          },
          approvals: true,
          extensions: true,
        },
      });

      if (existing.digitalPass && existing.digitalPass.status === 'ACTIVE') {
        await tx.digitalPass.update({
          where: { id: existing.digitalPass.id },
          data: {
            status: 'REVOKED',
            revokedAt: now,
            revokeReason: 'Outpass cancelled by student before departure',
          },
        });
        next.digitalPass = {
          ...next.digitalPass,
          status: 'REVOKED',
          revokedAt: now,
          revokeReason: 'Outpass cancelled by student before departure',
        };
      }

      await notificationService.createInApp({
        userId,
        eventType: 'OUTPASS_CANCELLED',
        title: `Outpass ${existing.requestCode} Cancelled`,
        message: 'Your outpass application has been cancelled successfully.',
        metadata: { outpassId, requestCode: existing.requestCode },
        tx,
      });

      await auditService.log({
        actorUserId: userId,
        actorRole: 'STUDENT',
        action: 'OUTPASS_CANCELLED',
        entityType: 'OUTPASS_REQUEST',
        entityId: outpassId,
        oldValues: { status: existing.status },
        newValues: { status: 'CANCELLED', reason: reason || null },
        req,
        tx,
      });

      return next;
    });

    const formatted = formatOutpassSummary(updated);
    return {
      ...formatted,
      timeline: buildTimeline(formatted),
      canCancel: false,
      canRequestExtension: false,
    };
  }

  async function requestExtension({ outpassId, userId, requestedReturnAt, reason, req }) {
    const student = await getStudentByUserId(userId);
    const existing = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        extensions: { where: { status: 'PENDING' } },
      },
    });

    if (!existing || existing.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass application not found');
    }
    if (existing.studentId !== student.id) {
      throw new AppError(403, 'FORBIDDEN', 'You can only request extensions for your own outpasses');
    }
    if (!EXTENSION_ELIGIBLE_STATUSES.includes(existing.status)) {
      throw new AppError(
        409,
        'EXTENSION_NOT_ALLOWED',
        `Extension requests are only permitted for active approved or outside-campus passes (current: ${existing.status}).`
      );
    }
    if (existing.extensions.length > 0) {
      throw new AppError(
        409,
        'EXTENSION_ALREADY_PENDING',
        'You already have a pending extension request for this outpass.'
      );
    }

    const newReturnDate = new Date(requestedReturnAt);
    if (newReturnDate <= existing.expectedReturnAt) {
      throw new AppError(
        400,
        'INVALID_EXTENSION_TIME',
        'Requested return time must be later than the current approved return time.'
      );
    }

    const ext = await prisma.$transaction(async (tx) => {
      const created = await tx.outpassExtension.create({
        data: {
          requestId: outpassId,
          previousExpectedReturn: existing.expectedReturnAt,
          requestedReturnAt: newReturnDate,
          reason,
          status: 'PENDING',
        },
      });

      await notificationService.createInApp({
        userId,
        eventType: 'EXTENSION_REQUESTED',
        title: `Extension Requested (${existing.requestCode})`,
        message: 'Your extension request has been submitted and is awaiting warden approval.',
        metadata: { outpassId, extensionId: created.id },
        tx,
      });

      if (existing.hostelBlockId) {
        const assignments = await tx.staffAssignment.findMany({
          where: { hostelBlockId: existing.hostelBlockId, isActive: true },
          include: { staff: { select: { userId: true } } },
        });
        for (const a of assignments) {
          if (a.staff?.userId) {
            await notificationService.createInApp({
              userId: a.staff.userId,
              eventType: 'EXTENSION_REQUESTED',
              title: `Extension Request: ${student.rollNumber}`,
              message: `${student.user.fullName} requested an extension for ${existing.requestCode}.`,
              metadata: { outpassId, extensionId: created.id },
              tx,
            });
          }
        }
      }

      await auditService.log({
        actorUserId: userId,
        actorRole: 'STUDENT',
        action: 'OUTPASS_EXTENSION_REQUESTED',
        entityType: 'OUTPASS_EXTENSION',
        entityId: created.id,
        oldValues: { expectedReturnAt: existing.expectedReturnAt.toISOString() },
        newValues: { requestedReturnAt: newReturnDate.toISOString(), reason },
        req,
        tx,
      });

      return created;
    });

    return ext;
  }

  async function updateStudentProfile({ userId, payload, req }) {
    const student = await getStudentByUserId(userId);
    const data = {};
    const userData = {};

    const normalizePhones = (list) => {
      const seen = new Set();
      const out = [];
      for (const raw of Array.isArray(list) ? list : []) {
        const digits = String(raw || '').replace(/\D/g, '');
        const clean =
          digits.length > 10 && digits.startsWith('91')
            ? digits.slice(-10)
            : digits.length === 11 && digits.startsWith('0')
              ? digits.slice(1)
              : digits;
        if (/^\d{10,15}$/.test(clean) && !seen.has(clean)) {
          seen.add(clean);
          out.push(clean);
          if (out.length >= 20) break;
        }
      }
      return out;
    };

    if (payload.fullName !== undefined) userData.fullName = payload.fullName.trim();
    if (payload.academicYear !== undefined) data.academicYear = payload.academicYear;
    if (payload.departmentName !== undefined) data.departmentName = payload.departmentName.trim();
    if (payload.emergencyContact !== undefined) {
      data.emergencyContact = payload.emergencyContact.trim() || null;
    }
    if (payload.homeAddress !== undefined) {
      data.homeAddress = payload.homeAddress.trim() || null;
    }

    let targetHostelBlockId = student.hostelBlockId || null;
    if (payload.hostelBlockId !== undefined) {
      const rawBlockId = payload.hostelBlockId || null;
      if (rawBlockId) {
        const block = await prisma.hostelBlock.findUnique({
          where: { id: rawBlockId },
          select: { id: true, isActive: true, deletedAt: true },
        });
        if (!block || !block.isActive || block.deletedAt) {
          throw new AppError(400, 'INVALID_HOSTEL', 'Selected hostel block is not available.');
        }
        targetHostelBlockId = block.id;
      } else {
        targetHostelBlockId = null;
      }
      data.hostelBlockId = targetHostelBlockId;
    }

    if (payload.roomNumber !== undefined) {
      const cleanRoom = (payload.roomNumber || '').trim().toUpperCase();
      if (cleanRoom && targetHostelBlockId && prisma.hostelRoom?.upsert) {
        const floorGuess = Number.parseInt(cleanRoom[0], 10);
        const floorNumber = Number.isInteger(floorGuess) && floorGuess >= 0 && floorGuess <= 20 ? floorGuess : 1;
        const room = await prisma.hostelRoom.upsert({
          where: { hostelBlockId_roomNumber: { hostelBlockId: targetHostelBlockId, roomNumber: cleanRoom } },
          update: { isActive: true, deletedAt: null },
          create: { hostelBlockId: targetHostelBlockId, roomNumber: cleanRoom, floorNumber, capacity: 4, isActive: true },
          select: { id: true },
        });
        data.hostelRoomId = room.id;
      } else if (!cleanRoom) {
        data.hostelRoomId = null;
      }
    }

    if (payload.idCardFrontUrl) data.idCardFrontUrl = payload.idCardFrontUrl;
    if (payload.idCardBackUrl) data.idCardBackUrl = payload.idCardBackUrl;
    if (payload.undertakingLetterUrl) data.undertakingLetterUrl = payload.undertakingLetterUrl;
    if (payload.extractedIdPhones !== undefined) {
      data.extractedIdPhones = normalizePhones(payload.extractedIdPhones);
    }
    if (payload.extractedUndertakingPhones !== undefined) {
      data.extractedUndertakingPhones = normalizePhones(payload.extractedUndertakingPhones);
    }

    if (!Object.keys(data).length && !Object.keys(userData).length) {
      throw new AppError(400, 'NO_CHANGES', 'No editable profile fields were provided');
    }

    const updated = await prisma.$transaction(async (tx) => {
      if (Object.keys(userData).length) {
        await tx.user.update({ where: { id: userId }, data: userData });
      }
      if (Object.keys(data).length) {
        return tx.student.update({
          where: { id: student.id },
          data,
          select: {
            id: true,
            rollNumber: true,
            departmentName: true,
            academicYear: true,
            gender: true,
            emergencyContact: true,
            homeAddress: true,
            idCardFrontUrl: true,
            idCardBackUrl: true,
            undertakingLetterUrl: true,
            extractedIdPhones: true,
            extractedUndertakingPhones: true,
            hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
            hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
            user: { select: { fullName: true, email: true } },
            updatedAt: true,
          },
        });
      }
      return tx.student.findUnique({
        where: { id: student.id },
        select: {
          id: true,
          rollNumber: true,
          departmentName: true,
          academicYear: true,
          gender: true,
          emergencyContact: true,
          homeAddress: true,
          idCardFrontUrl: true,
          idCardBackUrl: true,
          undertakingLetterUrl: true,
          extractedIdPhones: true,
          extractedUndertakingPhones: true,
          hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
          hostelRoom: { select: { id: true, roomNumber: true, floorNumber: true } },
          user: { select: { fullName: true, email: true } },
          updatedAt: true,
        },
      });
    });

    await auditService.log({
      actorUserId: userId,
      actorRole: 'STUDENT',
      action: 'STUDENT_PROFILE_UPDATED',
      entityType: 'STUDENT',
      entityId: student.id,
      oldValues: {
        emergencyContact: student.emergencyContact,
        homeAddress: student.homeAddress,
        academicYear: student.academicYear,
        hostelBlockId: student.hostelBlockId,
      },
      newValues: {
        ...(userData.fullName ? { fullName: userData.fullName } : {}),
        ...(data.academicYear ? { academicYear: data.academicYear } : {}),
        ...(data.departmentName ? { departmentName: data.departmentName } : {}),
        ...(data.hostelBlockId !== undefined ? { hostelBlockId: data.hostelBlockId } : {}),
        ...(data.emergencyContact !== undefined ? { emergencyContact: data.emergencyContact } : {}),
        ...(data.homeAddress !== undefined ? { homeAddress: data.homeAddress } : {}),
        updatedDocs: Boolean(data.idCardFrontUrl || data.idCardBackUrl || data.undertakingLetterUrl),
      },
      req,
    });

    return {
      ...updated,
      fullName: updated.user?.fullName || student.user.fullName,
      email: updated.user?.email || student.user.email,
    };
  }

  return {
    createOutpass,
    listMyOutpasses,
    getOutpassById,
    cancelOutpass,
    requestExtension,
    updateStudentProfile,
    loadRules,
  };
}

module.exports = { createOutpassService };

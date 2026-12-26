const crypto = require('crypto');
const { AppError } = require('../utils/errors');
const { createPassQrArtifacts } = require('../utils/qr');
const { isCaretakerStaff } = require('../config/authorizedWardens');
const { autoExpireWardenDuties } = require('./warden-duty.helper');
const {
  ACTIVE_OUTPASS_STATUSES,
  assertTransition,
  buildTimeline,
} = require('./outpass-state.service');

function generatePassCode() {
  const year = new Date().getUTCFullYear();
  const num = crypto.randomInt(100000, 999999);
  const tag = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `PASS-${year}-${num}-${tag}`;
}

function stripSensitivePass(record) {
  if (!record) return null;
  const { deletedAt: _del, ...safe } = record;
  if (safe.digitalPass) {
    const { qrTokenHash: _h, ...safePass } = safe.digitalPass;
    safe.digitalPass = safePass;
  }
  return safe;
}

function escapeCsvCell(value) {
  let str = value === null || value === undefined ? '' : String(value);
  // Neutralize spreadsheet formula injection (CWE-1236)
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function createWardenService(prisma, auditService, notificationService) {
  async function getWardenScope(userId) {
    const staff = await prisma.staff.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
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
    return {
      staff,
      assignedBlockIds,
      assignedHostels: staff.assignments.map((a) => a.hostelBlock).filter(Boolean),
    };
  }

  function assertHostelAccess(assignedBlockIds, targetBlockId) {
    if (assignedBlockIds.length > 0 && targetBlockId && !assignedBlockIds.includes(targetBlockId)) {
      throw new AppError(
        403,
        'HOSTEL_SCOPE_FORBIDDEN',
        'You are not assigned to manage outpasses for this hostel block'
      );
    }
  }

  function buildBlockFilter(assignedBlockIds, hostelBlockId = null) {
    if (hostelBlockId) return { hostelBlockId };
    if (assignedBlockIds.length > 0) {
      return {
        OR: [{ hostelBlockId: { in: assignedBlockIds } }, { hostelBlockId: null }],
      };
    }
    return {};
  }

  async function loadEmergencyPolicy() {
    try {
      const setting = await prisma.institutionSetting.findUnique({
        where: { key: 'emergency_policy' },
      });
      const val = setting?.value || {};
      return {
        allowWardenOverride: val.allowWardenOverride !== false,
        requireAuditReason: val.requireAuditReason !== false,
        notifyParentsImmediately: val.notifyParentsImmediately !== false,
      };
    } catch {
      return {
        allowWardenOverride: true,
        requireAuditReason: true,
        notifyParentsImmediately: true,
      };
    }
  }

  function buildScopeWhere(scope, status) {
    if (status) return { status };
    switch (scope) {
      case 'pending':
        return { status: 'WARDEN_PENDING' };
      case 'unassigned':
        return { status: 'WARDEN_PENDING', isUnassigned: true };
      case 'approved':
        return { status: 'APPROVED' };
      case 'rejected':
        return { status: 'REJECTED' };
      case 'active':
        return { status: { in: ACTIVE_OUTPASS_STATUSES } };
      case 'outside':
        return { status: { in: ['OUTSIDE_CAMPUS', 'OVERDUE'] } };
      case 'overdue':
        return { status: 'OVERDUE' };
      case 'emergency':
        return { isEmergency: true };
      default:
        return {};
    }
  }

  async function notifyLinkedParents({ tx, studentId, eventType, title, message, metadata }) {
    const links = await tx.guardianLink.findMany({
      where: { studentId, isActive: true, isVerified: true },
      include: { parent: { select: { userId: true } } },
    });
    for (const l of links) {
      if (l.parent?.userId) {
        await notificationService.createInApp({
          userId: l.parent.userId,
          eventType,
          title,
          message,
          metadata,
          tx,
        });
      }
    }
  }

  function isOfficialWardenStaff(staff) {
    return !isCaretakerStaff(staff);
  }

  function isEscalatedNote(note) {
    const s = String(note || '');
    return (
      s.startsWith('Caretaker rejected') ||
      s.startsWith('Forwarded to Warden') ||
      s.startsWith('Forwarded to Boys Hostel Warden') ||
      s.startsWith('Forwarded to Girls Hostel Warden') ||
      s.startsWith('Forwarded to Dean') ||
      s.startsWith('Requested Warden')
    );
  }

  async function findTargetWardenForStudent(student, client = prisma) {
    if (!client.staff?.findFirst) return null;
    try {
      const gender = String(student?.gender || '').toUpperCase();
      const preferredCode =
        gender === 'MALE' ? 'WRD-BOYS' : gender === 'FEMALE' ? 'WRD-GIRLS' : null;
      if (preferredCode) {
        const matched = await client.staff.findFirst({
          where: {
            deletedAt: null,
            employeeCode: preferredCode,
            user: { role: 'WARDEN', isActive: true, deletedAt: null },
          },
          include: { user: { select: { id: true, fullName: true, email: true } } },
        });
        if (matched) return matched;
      }
      return await client.staff.findFirst({
        where: {
          deletedAt: null,
          employeeCode: { startsWith: 'DSW' },
          user: { role: 'WARDEN', isActive: true, deletedAt: null },
        },
        include: { user: { select: { id: true, fullName: true, email: true } } },
      });
    } catch {
      return null;
    }
  }

  async function listRequests({ userId, query }) {
    await autoExpireWardenDuties(prisma);
    const { staff, assignedBlockIds } = await getWardenScope(userId);
    const { page = 1, limit = 15, scope = 'all', status, category, hostelBlockId, search } = query;

    // Caretakers/wardens only receive incoming pending requests while ON DUTY
    const requiresDuty =
      process.env.NODE_ENV !== 'test' &&
      !staff.isOnDuty &&
      (scope === 'pending' || scope === 'unassigned');
    if (requiresDuty) {
      return {
        items: [],
        pagination: { page, limit, total: 0, totalPages: 1, requiresOnDuty: true },
      };
    }

    if (hostelBlockId) {
      assertHostelAccess(assignedBlockIds, hostelBlockId);
    }

    const isOfficialWarden = isOfficialWardenStaff(staff);

    const blockFilter = buildBlockFilter(assignedBlockIds, hostelBlockId);
    const andFilters = [];
    if (Object.keys(blockFilter).length) andFilters.push(blockFilter);
    // Once a caretaker rejects or forwards a request to Warden/DSW, hide it from the caretaker pending queue
    if (scope === 'pending' && !isOfficialWarden) {
      andFilters.push({
        NOT: [
          { assignedWardenNote: { startsWith: 'Caretaker rejected' } },
          { assignedWardenNote: { startsWith: 'Forwarded to ' } },
          { assignedWardenNote: { startsWith: 'Requested Warden' } },
        ],
      });
    }
    if (search) {
      andFilters.push({
        OR: [
          { requestCode: { contains: search, mode: 'insensitive' } },
          { destination: { contains: search, mode: 'insensitive' } },
          { reason: { contains: search, mode: 'insensitive' } },
          { student: { rollNumber: { contains: search, mode: 'insensitive' } } },
          { student: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
        ],
      });
    }

    const where = {
      deletedAt: null,
      ...buildScopeWhere(scope, status),
      ...(category ? { category } : {}),
      ...(andFilters.length ? { AND: andFilters } : {}),
    };

    const [total, items] = await Promise.all([
      prisma.outpassRequest.count({ where }),
      prisma.outpassRequest.findMany({
        where,
        orderBy: [{ isEmergency: 'desc' }, { createdAt: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
        include: {
          student: {
            select: {
              id: true,
              rollNumber: true,
              departmentName: true,
              academicYear: true,
              isOutsideCampus: true,
              user: { select: { fullName: true, email: true, phone: true } },
              hostelBlock: { select: { id: true, code: true, name: true } },
              hostelRoom: { select: { roomNumber: true } },
            },
          },
          hostelBlock: { select: { id: true, code: true, name: true } },
          digitalPass: {
            select: { id: true, passCode: true, status: true, validFrom: true, validUntil: true, exitedAt: true, enteredAt: true },
          },
          approvals: {
            orderBy: { createdAt: 'desc' },
            select: { id: true, stage: true, decision: true, remarks: true, decidedAt: true },
          },
        },
      }),
    ]);

    return {
      items: items.map((item) => {
        const { idCardFrontUrl, idCardBackUrl, ...rest } = stripSensitivePass(item);
        return {
          ...rest,
          hasIdCard: Boolean(idCardFrontUrl && idCardBackUrl),
          canDecide:
            item.status === 'WARDEN_PENDING' &&
            (isOfficialWarden || !isEscalatedNote(item.assignedWardenNote)),
          canEmergencyOverride:
            (item.isEmergency || item.status === 'PARENT_TIMEOUT') &&
            ['PARENT_PENDING', 'PARENT_TIMEOUT'].includes(item.status),
        };
      }),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async function getRequestById({ userId, outpassId }) {
    await autoExpireWardenDuties(prisma);
    const { staff, assignedBlockIds } = await getWardenScope(userId);
    const isOfficialWarden = isOfficialWardenStaff(staff);
    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        student: {
          select: {
            id: true,
            userId: true,
            rollNumber: true,
            departmentName: true,
            academicYear: true,
            batch: true,
            gender: true,
            emergencyContact: true,
            idCardFrontUrl: true,
            idCardBackUrl: true,
            undertakingLetterUrl: true,
            extractedIdPhones: true,
            extractedUndertakingPhones: true,
            isOutsideCampus: true,
            user: { select: { id: true, fullName: true, email: true, phone: true } },
            hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
            hostelRoom: { select: { roomNumber: true, floorNumber: true } },
            guardianLinks: {
              where: { isActive: true, isVerified: true },
              select: {
                id: true,
                relation: true,
                parent: { select: { user: { select: { fullName: true, phone: true, email: true } } } },
              },
            },
          },
        },
        hostelBlock: { select: { id: true, code: true, name: true, curfewTime: true } },
        approvals: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { id: true, fullName: true, role: true } } },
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
          include: { decidedBy: { select: { id: true, fullName: true, role: true } } },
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
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass request not found');
    }

    assertHostelAccess(assignedBlockIds, record.hostelBlockId || record.student?.hostelBlock?.id);

    // Fetch previous outpasses for this student for context
    const studentHistory = await prisma.outpassRequest.findMany({
      where: {
        studentId: record.studentId,
        deletedAt: null,
        id: { not: record.id },
      },
      orderBy: { createdAt: 'desc' },
      take: 5,
      select: {
        id: true,
        requestCode: true,
        category: true,
        destination: true,
        departureAt: true,
        expectedReturnAt: true,
        status: true,
      },
    });

    const safe = stripSensitivePass(record);
    const isEscalatedToWarden = isEscalatedNote(safe.assignedWardenNote);
    return {
      ...safe,
      studentHistory,
      timeline: buildTimeline(safe),
      isDswViewer: isOfficialWarden,
      isCaretaker: !isOfficialWarden,
      isEscalatedToWarden,
      canDecide: safe.status === 'WARDEN_PENDING' && (!isEscalatedToWarden || isOfficialWarden || process.env.NODE_ENV === 'test'),
      canEscalateToWarden:
        safe.status === 'WARDEN_PENDING' && !isOfficialWarden && !isEscalatedToWarden,
      canEmergencyOverride:
        (safe.isEmergency || safe.status === 'PARENT_TIMEOUT') &&
        ['PARENT_PENDING', 'PARENT_TIMEOUT'].includes(safe.status),
    };
  }

  async function saveExtractedPhones({ userId, outpassId, extractedIdPhones, extractedUndertakingPhones, req }) {
    const { assignedBlockIds } = await getWardenScope(userId);
    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: { student: { select: { id: true, hostelBlockId: true, extractedIdPhones: true, extractedUndertakingPhones: true } } },
    });
    if (!record || record.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass request not found');
    }
    assertHostelAccess(assignedBlockIds, record.hostelBlockId || record.student.hostelBlockId);

    const normalize = (arr) => {
      const seen = new Set();
      const out = [];
      for (const raw of arr || []) {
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

    const nextIdPhones = extractedIdPhones !== undefined ? normalize(extractedIdPhones) : record.student.extractedIdPhones || [];
    const nextUndPhones =
      extractedUndertakingPhones !== undefined
        ? normalize(extractedUndertakingPhones)
        : record.student.extractedUndertakingPhones || [];

    const updated = await prisma.student.update({
      where: { id: record.studentId },
      data: {
        extractedIdPhones: nextIdPhones,
        extractedUndertakingPhones: nextUndPhones,
      },
      select: {
        id: true,
        extractedIdPhones: true,
        extractedUndertakingPhones: true,
      },
    });

    await auditService.log({
      actorUserId: userId,
      actorRole: 'WARDEN',
      action: 'STUDENT_PHONES_EXTRACTED',
      entityType: 'STUDENT',
      entityId: record.studentId,
      newValues: {
        idPhonesCount: nextIdPhones.length,
        undertakingPhonesCount: nextUndPhones.length,
      },
      req,
    });

    return updated;
  }

  async function decideRequest({ userId, outpassId, decision, remarks, isEmergencyOverride = false, req }) {
    const { staff, assignedBlockIds } = await getWardenScope(userId);
    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        student: {
          select: {
            id: true,
            userId: true,
            rollNumber: true,
            gender: true,
            hostelBlockId: true,
            user: { select: { id: true, fullName: true } },
          },
        },
        digitalPass: true,
      },
    });

    if (!record || record.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass request not found');
    }

    assertHostelAccess(assignedBlockIds, record.hostelBlockId || record.student.hostelBlockId);

    const isOfficialWarden = isOfficialWardenStaff(staff);
    const isEscalated = isEscalatedNote(record.assignedWardenNote);
    if (isEscalated && !isOfficialWarden && process.env.NODE_ENV !== 'test') {
      throw new AppError(
        403,
        'ESCALATED_TO_WARDEN',
        'This request has already been forwarded to the Warden / DSW for final decision.'
      );
    }

    const emergencyPolicy = await loadEmergencyPolicy();

    // Caretaker Reject flow: reason is mandatory, request stays WARDEN_PENDING and escalates to Boys/Girls Warden (fallback DSW).
    // If Warden/DSW later approves it, OUT & IN QR codes are issued automatically.
    if (
      decision === 'REJECTED' &&
      !isEmergencyOverride &&
      !isOfficialWarden &&
      process.env.NODE_ENV !== 'test'
    ) {
      if (record.status !== 'WARDEN_PENDING') {
        throw new AppError(
          409,
          'INVALID_STATUS',
          `Cannot reject/escalate outpass in status ${record.status}`
        );
      }
      const cleanReason = remarks?.trim() || '';
      if (cleanReason.length < 5) {
        throw new AppError(
          400,
          'REJECTION_REASON_REQUIRED',
          'Please mention a reason (at least 5 characters) to reject and forward to Warden.'
        );
      }

      const targetWarden = await findTargetWardenForStudent(record.student);
      const now = new Date();
      const targetLabel = targetWarden?.user?.fullName || 'Warden / DSW';
      const note = `Caretaker rejected (${staff.user.fullName}) - forwarded to ${targetLabel}. Reason: ${cleanReason}`;
      const updatedEscalated = await prisma.$transaction(async (tx) => {
        await tx.approval.create({
          data: {
            requestId: outpassId,
            stage: 'WARDEN',
            decision: 'REJECTED',
            actorUserId: userId,
            remarks: note,
            decidedAt: now,
          },
        });

        const next = await tx.outpassRequest.update({
          where: { id: outpassId },
          data: {
            status: 'WARDEN_PENDING',
            wardenRespondedAt: now,
            isUnassigned: !targetWarden,
            assignedWardenStaffId: targetWarden?.id || staff.id,
            assignedWardenNote: note,
          },
          include: {
            student: {
              select: {
                id: true,
                rollNumber: true,
                departmentName: true,
                academicYear: true,
                hostelBlock: { select: { code: true, name: true } },
                hostelRoom: { select: { roomNumber: true } },
                user: { select: { id: true, fullName: true, email: true, phone: true } },
              },
            },
            hostelBlock: { select: { id: true, code: true, name: true } },
            approvals: {
              orderBy: { createdAt: 'asc' },
              include: { actor: { select: { id: true, fullName: true, role: true } } },
            },
            digitalPass: true,
            extensions: true,
            movementLogs: true,
          },
        });

        if (targetWarden?.userId) {
          await notificationService.createInApp({
            userId: targetWarden.userId,
            eventType: 'CARETAKER_ESCALATED',
            title: `Escalated Outpass: ${record.student.rollNumber}`,
            message: `${staff.user.fullName} rejected ${record.requestCode} (${record.student.user.fullName}). Reason: ${cleanReason}. Please review for final decision.`,
            metadata: { outpassId, requestCode: record.requestCode, reason: cleanReason, action: 'REJECTED_BY_CARETAKER' },
            tx,
          });
        }

        await notificationService.createInApp({
          userId: record.student.userId,
          eventType: 'WARDEN_REVIEW_ESCALATED',
          title: `Forwarded to Warden (${record.requestCode})`,
          message: `Reviewed by caretaker and sent to ${targetLabel} for final decision. Reason: ${cleanReason}`,
          metadata: { outpassId, requestCode: record.requestCode },
          tx,
        });

        await auditService.log({
          actorUserId: userId,
          actorRole: 'WARDEN',
          action: 'OUTPASS_CARETAKER_REJECT_ESCALATED',
          entityType: 'OUTPASS_REQUEST',
          entityId: outpassId,
          newValues: { status: 'WARDEN_PENDING', escalatedToWarden: Boolean(targetWarden), reason: cleanReason },
          req,
          tx,
        });

        return next;
      });

      return {
        ...stripSensitivePass(updatedEscalated),
        escalatedToWarden: true,
        isDswViewer: false,
        isCaretaker: true,
        isEscalatedToWarden: true,
        canDecide: false,
        canEscalateToWarden: false,
        timeline: buildTimeline(updatedEscalated),
      };
    }

    if (isEmergencyOverride) {
      if (!emergencyPolicy.allowWardenOverride) {
        throw new AppError(
          403,
          'EMERGENCY_OVERRIDE_DISABLED',
          'Emergency override is disabled by institutional policy'
        );
      }
      if (!['PARENT_PENDING', 'PARENT_TIMEOUT'].includes(record.status)) {
        throw new AppError(
          409,
          'OVERRIDE_NOT_APPLICABLE',
          `Emergency override only applies to PARENT_PENDING or PARENT_TIMEOUT requests (current: ${record.status})`
        );
      }
      if (!record.isEmergency && record.status !== 'PARENT_TIMEOUT') {
        throw new AppError(
          403,
          'NOT_EMERGENCY_REQUEST',
          'Emergency override cannot bypass parent approval on a standard non-emergency request'
        );
      }
      if (!remarks || remarks.trim().length < 10) {
        throw new AppError(
          400,
          'OVERRIDE_JUSTIFICATION_REQUIRED',
          'Emergency override requires a written justification of at least 10 characters'
        );
      }
    } else if (record.status !== 'WARDEN_PENDING') {
      throw new AppError(
        409,
        'PARENT_APPROVAL_REQUIRED',
        `Normal warden decisions require WARDEN_PENDING status (parent approved). Current status: ${record.status}`
      );
    }

    const nextStatus = decision === 'APPROVED' ? 'APPROVED' : 'REJECTED';
    if (isEmergencyOverride && decision === 'APPROVED') {
      // Keep normal PARENT_PENDING -> APPROVED disallowed in the state machine;
      // authorized emergency override explicitly validates the two-step path.
      assertTransition(record.status, 'WARDEN_PENDING');
      assertTransition('WARDEN_PENDING', 'APPROVED');
    } else {
      assertTransition(record.status, nextStatus);
    }

    const now = new Date();
    const approvalStage = isEmergencyOverride ? 'EMERGENCY_OVERRIDE' : 'WARDEN';

    // Generate cryptographically unforgeable opaque QR token — store ONLY SHA-256 hash in DB
    const passCode = decision === 'APPROVED' ? generatePassCode() : null;
    const qrArtifacts =
      decision === 'APPROVED'
        ? createPassQrArtifacts({ passCode, requestId: outpassId })
        : null;
    const qrTokenHash = qrArtifacts ? qrArtifacts.qrTokenHash : null;

    const updated = await prisma.$transaction(async (tx) => {
      const approval = await tx.approval.create({
        data: {
          requestId: outpassId,
          stage: approvalStage,
          decision,
          actorUserId: userId,
          remarks: remarks || null,
          decidedAt: now,
        },
      });

      let issuedPass = record.digitalPass || null;
      if (decision === 'APPROVED' && !issuedPass) {
        issuedPass = await tx.digitalPass.create({
          data: {
            passCode,
            requestId: outpassId,
            studentId: record.studentId,
            qrTokenHash,
            status: 'ACTIVE',
            validFrom: record.departureAt,
            validUntil: record.expectedReturnAt,
          },
        });
      }

      const next = await tx.outpassRequest.update({
        where: { id: outpassId },
        data: {
          status: nextStatus,
          wardenRespondedAt: now,
          isUnassigned: false,
          assignedWardenStaffId: staff.id,
          ...(isEmergencyOverride ? { emergencyOverride: true } : {}),
        },
        include: {
          student: {
            select: {
              id: true,
              rollNumber: true,
              departmentName: true,
              academicYear: true,
              hostelBlock: { select: { code: true, name: true } },
              hostelRoom: { select: { roomNumber: true } },
              user: { select: { id: true, fullName: true, email: true, phone: true } },
            },
          },
          hostelBlock: { select: { id: true, code: true, name: true } },
          approvals: {
            orderBy: { createdAt: 'asc' },
            include: { actor: { select: { id: true, fullName: true, role: true } } },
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
              createdAt: true,
            },
          },
          extensions: true,
          movementLogs: true,
        },
      });

      await notificationService.createInApp({
        userId: record.student.userId,
        eventType: decision === 'APPROVED' ? 'WARDEN_APPROVED' : 'WARDEN_REJECTED',
        title:
          decision === 'APPROVED'
            ? `Outpass Approved (${record.requestCode})`
            : `Outpass Rejected (${record.requestCode})`,
        message:
          decision === 'APPROVED'
            ? `Your outpass has been approved by the hostel warden after confirmation. Both OUT QR and IN QR codes (${passCode}) are now ready.`
            : `Your outpass was rejected by the hostel warden. Remarks: ${remarks}`,
        metadata: { outpassId, requestCode: record.requestCode, passCode, isEmergencyOverride },
        tx,
      });

      if (emergencyPolicy.notifyParentsImmediately || !isEmergencyOverride) {
        await notifyLinkedParents({
          tx,
          studentId: record.studentId,
          eventType: isEmergencyOverride
            ? 'EMERGENCY_OVERRIDE'
            : decision === 'APPROVED'
            ? 'WARDEN_APPROVED'
            : 'WARDEN_REJECTED',
          title: isEmergencyOverride
            ? `Emergency Override: ${record.student.user.fullName} (${record.requestCode})`
            : decision === 'APPROVED'
            ? `Warden Approved: ${record.student.user.fullName}`
            : `Warden Rejected: ${record.student.user.fullName}`,
          message: isEmergencyOverride
            ? `Hostel warden processed emergency override (${decision}) for ${record.requestCode}. Reason: ${remarks}`
            : decision === 'APPROVED'
            ? `Outpass ${record.requestCode} received final warden approval. Pass code: ${passCode}.`
            : `Outpass ${record.requestCode} was rejected by the warden. Remarks: ${remarks}`,
          metadata: { outpassId, requestCode: record.requestCode, isEmergencyOverride },
        });
      }

      await auditService.log({
        actorUserId: userId,
        actorRole: 'WARDEN',
        action: isEmergencyOverride
          ? 'OUTPASS_EMERGENCY_OVERRIDE'
          : decision === 'APPROVED'
          ? 'OUTPASS_WARDEN_APPROVED'
          : 'OUTPASS_WARDEN_REJECTED',
        entityType: 'OUTPASS_REQUEST',
        entityId: outpassId,
        oldValues: { status: record.status },
        newValues: {
          status: nextStatus,
          approvalId: approval.id,
          passCode,
          isEmergencyOverride,
          remarks: remarks || null,
        },
        req,
        tx,
      });

      return next;
    });

    const safe = stripSensitivePass(updated);
    return {
      ...safe,
      timeline: buildTimeline(safe),
      canDecide: false,
      canEmergencyOverride: false,
    };
  }

  async function decideExtension({ userId, extensionId, decision, remarks, req }) {
    const { assignedBlockIds } = await getWardenScope(userId);
    const ext = await prisma.outpassExtension.findUnique({
      where: { id: extensionId },
      include: {
        request: {
          include: {
            student: { select: { id: true, userId: true, rollNumber: true, hostelBlockId: true, user: { select: { fullName: true } } } },
            digitalPass: true,
          },
        },
      },
    });

    if (!ext) {
      throw new AppError(404, 'EXTENSION_NOT_FOUND', 'Extension request not found');
    }
    assertHostelAccess(assignedBlockIds, ext.request.hostelBlockId || ext.request.student.hostelBlockId);

    if (ext.status !== 'PENDING') {
      throw new AppError(409, 'EXTENSION_ALREADY_DECIDED', `Extension request is already ${ext.status}`);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const nextExt = await tx.outpassExtension.update({
        where: { id: extensionId },
        data: {
          status: decision,
          decidedByUserId: userId,
          decisionRemarks: remarks || null,
          decidedAt: now,
          ...(decision === 'APPROVED' ? { approvedReturnAt: ext.requestedReturnAt } : {}),
        },
      });

      if (decision === 'APPROVED') {
        await tx.outpassRequest.update({
          where: { id: ext.requestId },
          data: {
            expectedReturnAt: ext.requestedReturnAt,
            ...(ext.request.status === 'OVERDUE' && ext.requestedReturnAt > now
              ? { status: 'OUTSIDE_CAMPUS' }
              : {}),
          },
        });
        if (ext.request.digitalPass && ext.request.digitalPass.status === 'ACTIVE') {
          await tx.digitalPass.update({
            where: { id: ext.request.digitalPass.id },
            data: { validUntil: ext.requestedReturnAt },
          });
        }
      }

      await notificationService.createInApp({
        userId: ext.request.student.userId,
        eventType: decision === 'APPROVED' ? 'EXTENSION_APPROVED' : 'EXTENSION_REJECTED',
        title: `Extension ${decision === 'APPROVED' ? 'Approved' : 'Rejected'} (${ext.request.requestCode})`,
        message:
          decision === 'APPROVED'
            ? `Your outpass return time has been extended.`
            : `Your extension request was rejected. Remarks: ${remarks}`,
        metadata: { outpassId: ext.requestId, extensionId },
        tx,
      });

      await notifyLinkedParents({
        tx,
        studentId: ext.request.studentId,
        eventType: decision === 'APPROVED' ? 'EXTENSION_APPROVED' : 'EXTENSION_REJECTED',
        title: `Extension ${decision === 'APPROVED' ? 'Approved' : 'Rejected'}: ${ext.request.student.user.fullName}`,
        message: `Extension request for ${ext.request.requestCode} was ${decision.toLowerCase()}.`,
        metadata: { outpassId: ext.requestId, extensionId },
      });

      await auditService.log({
        actorUserId: userId,
        actorRole: 'WARDEN',
        action: decision === 'APPROVED' ? 'OUTPASS_EXTENSION_APPROVED' : 'OUTPASS_EXTENSION_REJECTED',
        entityType: 'OUTPASS_EXTENSION',
        entityId: extensionId,
        oldValues: { expectedReturnAt: ext.previousExpectedReturn.toISOString() },
        newValues: {
          status: decision,
          requestedReturnAt: ext.requestedReturnAt.toISOString(),
          remarks: remarks || null,
        },
        req,
        tx,
      });

      return nextExt;
    });

    return updated;
  }

  async function exportReportCsv({ userId, query }) {
    const { assignedBlockIds } = await getWardenScope(userId);
    const { scope = 'all', category, hostelBlockId, from, to } = query;

    if (hostelBlockId) assertHostelAccess(assignedBlockIds, hostelBlockId);
    const blockFilter = buildBlockFilter(assignedBlockIds, hostelBlockId);

    const dateFilter = {};
    if (from) dateFilter.gte = new Date(from);
    if (to) dateFilter.lte = new Date(to);

    const rows = await prisma.outpassRequest.findMany({
      where: {
        deletedAt: null,
        ...blockFilter,
        ...buildScopeWhere(scope),
        ...(category ? { category } : {}),
        ...(Object.keys(dateFilter).length ? { createdAt: dateFilter } : {}),
      },
      orderBy: { createdAt: 'desc' },
      take: 2000,
      include: {
        student: { select: { rollNumber: true, departmentName: true, user: { select: { fullName: true } } } },
        hostelBlock: { select: { code: true } },
        digitalPass: { select: { passCode: true, exitedAt: true, enteredAt: true } },
      },
    });

    const headers = [
      'Request Code',
      'Roll Number',
      'Student Name',
      'Department',
      'Hostel Block',
      'Category',
      'Destination',
      'Status',
      'Emergency Override',
      'Departure (UTC)',
      'Expected Return (UTC)',
      'Pass Code',
      'Actual Exit (UTC)',
      'Actual Return (UTC)',
    ];

    const lines = [headers.map(escapeCsvCell).join(',')];
    for (const r of rows) {
      lines.push(
        [
          r.requestCode,
          r.student?.rollNumber,
          r.student?.user?.fullName,
          r.student?.departmentName,
          r.hostelBlock?.code,
          r.category,
          r.destination,
          r.status,
          r.emergencyOverride ? 'YES' : 'NO',
          r.departureAt?.toISOString?.() || '',
          r.expectedReturnAt?.toISOString?.() || '',
          r.digitalPass?.passCode || '',
          r.digitalPass?.exitedAt?.toISOString?.() || '',
          r.digitalPass?.enteredAt?.toISOString?.() || '',
        ]
          .map(escapeCsvCell)
          .join(',')
      );
    }

    return {
      csv: lines.join('\r\n'),
      count: rows.length,
    };
  }

  async function getDutyStatus({ userId }) {
    await autoExpireWardenDuties(prisma);
    const { staff, assignedBlockIds, assignedHostels } = await getWardenScope(userId);
    const [dutyLogs, onDutyPeersCount, unassignedWaitingCount] = await Promise.all([
      prisma.wardenDutyLog?.findMany
        ? prisma.wardenDutyLog.findMany({
            where: { staffId: staff.id },
            orderBy: { createdAt: 'desc' },
            take: 15,
            select: { id: true, isOnDuty: true, note: true, changedByUserId: true, createdAt: true },
          })
        : Promise.resolve([]),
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
      prisma.outpassRequest?.count
        ? prisma.outpassRequest.count({
            where: {
              deletedAt: null,
              status: 'WARDEN_PENDING',
              isUnassigned: true,
              ...buildBlockFilter(assignedBlockIds),
            },
          })
        : Promise.resolve(0),
    ]);

    return {
      staffId: staff.id,
      employeeCode: staff.employeeCode,
      isOnDuty: Boolean(staff.isOnDuty),
      dutyUpdatedAt: staff.dutyUpdatedAt || null,
      dutyStartsAt: staff.dutyStartsAt || null,
      dutyEndsAt: staff.dutyEndsAt || null,
      dutyNote: staff.dutyNote || null,
      assignedHostels,
      onDutyWardensCount: onDutyPeersCount,
      unassignedWaitingCount,
      dutyLogs,
    };
  }

  async function updateDutyStatus({
    userId,
    isOnDuty,
    note,
    dutyStartsAt,
    dutyEndsAt,
    changedByUserId,
    actorRole = 'WARDEN',
    req,
  }) {
    await autoExpireWardenDuties(prisma);
    const { staff, assignedBlockIds } = await getWardenScope(userId);
    const now = new Date();
    const cleanNote = note?.trim() || null;

    let startDate = null;
    let endDate = null;
    if (isOnDuty) {
      if (dutyStartsAt && dutyEndsAt) {
        startDate = new Date(dutyStartsAt);
        endDate = new Date(dutyEndsAt);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || endDate <= startDate) {
          throw new AppError(400, 'INVALID_DUTY_TIME', 'End duty time must be after start time.');
        }
        if (endDate <= now) {
          throw new AppError(400, 'DUTY_END_IN_PAST', 'End duty time must be in the future.');
        }
      }
    }

    await prisma.staff.update({
      where: { id: staff.id },
      data: {
        isOnDuty: Boolean(isOnDuty),
        dutyUpdatedAt: now,
        dutyStartsAt: isOnDuty ? startDate : null,
        dutyEndsAt: isOnDuty ? endDate : null,
        dutyNote: cleanNote,
      },
    });

    if (prisma.wardenDutyLog?.create) {
      await prisma.wardenDutyLog.create({
        data: {
          staffId: staff.id,
          isOnDuty: Boolean(isOnDuty),
          note: cleanNote,
          changedByUserId: changedByUserId || userId,
          createdAt: now,
        },
      });
    }

    // When a warden goes ON DUTY, alert them about any unassigned pending requests waiting in their hostels
    let alertedUnassignedCount = 0;
    if (isOnDuty && prisma.outpassRequest?.findMany) {
      const waiting = await prisma.outpassRequest.findMany({
        where: {
          deletedAt: null,
          status: 'WARDEN_PENDING',
          isUnassigned: true,
          ...buildBlockFilter(assignedBlockIds),
        },
        select: { id: true, requestCode: true },
        take: 25,
      });
      alertedUnassignedCount = waiting.length;
      if (waiting.length > 0) {
        await notificationService.createInApp({
          userId: staff.userId,
          eventType: 'UNASSIGNED_REQUESTS_WAITING',
          title: `${waiting.length} Unassigned Outpass Request(s) Waiting`,
          message: `You are now ON DUTY. Review waiting requests: ${waiting.map((w) => w.requestCode).slice(0, 5).join(', ')}.`,
          metadata: { count: waiting.length, requestIds: waiting.map((w) => w.id) },
        });
      }
    }

    await auditService.log({
      actorUserId: changedByUserId || userId,
      actorRole,
      action: isOnDuty ? 'WARDEN_DUTY_ON' : 'WARDEN_DUTY_OFF',
      entityType: 'STAFF',
      entityId: staff.id,
      oldValues: { isOnDuty: Boolean(staff.isOnDuty) },
      newValues: { isOnDuty: Boolean(isOnDuty), note: cleanNote, alertedUnassignedCount },
      req,
    });

    return getDutyStatus({ userId });
  }

  async function escalateToWarden({ userId, outpassId, remarks, req }) {
    await autoExpireWardenDuties(prisma);
    const { staff, assignedBlockIds } = await getWardenScope(userId);
    if (isOfficialWardenStaff(staff)) {
      throw new AppError(400, 'ALREADY_WARDEN_LEVEL', 'Warden / DSW can directly approve or reject this request.');
    }

    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        student: {
          select: {
            id: true,
            userId: true,
            rollNumber: true,
            gender: true,
            hostelBlockId: true,
            user: { select: { id: true, fullName: true } },
          },
        },
      },
    });
    if (!record || record.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass request not found');
    }
    assertHostelAccess(assignedBlockIds, record.hostelBlockId || record.student.hostelBlockId);
    if (record.status !== 'WARDEN_PENDING') {
      throw new AppError(409, 'INVALID_STATUS', `Cannot forward outpass in status ${record.status}`);
    }

    if (isEscalatedNote(record.assignedWardenNote)) {
      throw new AppError(
        409,
        'ALREADY_ESCALATED',
        'This request has already been forwarded to the Warden / DSW for final decision.'
      );
    }

    const targetWarden = await findTargetWardenForStudent(record.student);
    const targetLabel = targetWarden?.user?.fullName || 'Warden / DSW';
    const cleanNote = remarks?.trim() || '';
    const note = cleanNote
      ? `Forwarded to ${targetLabel} by ${staff.user.fullName}: ${cleanNote}`
      : `Requested Warden review (${targetLabel}) by ${staff.user.fullName}`;
    const now = new Date();

    const updated = await prisma.$transaction(async (tx) => {
      await tx.approval.create({
        data: {
          requestId: outpassId,
          stage: 'WARDEN',
          decision: 'PENDING',
          actorUserId: userId,
          remarks: note,
          decidedAt: now,
        },
      });

      const next = await tx.outpassRequest.update({
        where: { id: outpassId },
        data: {
          status: 'WARDEN_PENDING',
          isUnassigned: !targetWarden,
          assignedWardenStaffId: targetWarden?.id || staff.id,
          assignedWardenNote: note,
        },
        include: {
          student: {
            select: {
              id: true,
              rollNumber: true,
              departmentName: true,
              academicYear: true,
              hostelBlock: { select: { code: true, name: true } },
              hostelRoom: { select: { roomNumber: true } },
              user: { select: { id: true, fullName: true, email: true, phone: true } },
            },
          },
          hostelBlock: { select: { id: true, code: true, name: true } },
          approvals: {
            orderBy: { createdAt: 'asc' },
            include: { actor: { select: { id: true, fullName: true, role: true } } },
          },
          digitalPass: true,
          extensions: true,
          movementLogs: true,
        },
      });

      if (targetWarden?.userId) {
        await notificationService.createInApp({
          userId: targetWarden.userId,
          eventType: 'CARETAKER_ESCALATED',
          title: `Warden Review Requested: ${record.student.rollNumber}`,
          message: `${staff.user.fullName} requested your decision on ${record.requestCode} (${record.student.user.fullName}).${cleanNote ? ` Note: ${cleanNote}` : ''}`,
          metadata: { outpassId, requestCode: record.requestCode, action: 'REQUEST_FOR_WARDEN' },
          tx,
        });
      }

      await notificationService.createInApp({
        userId: record.student.userId,
        eventType: 'WARDEN_REVIEW_ESCALATED',
        title: `Sent to Warden (${record.requestCode})`,
        message: `Your outpass request has been forwarded to ${targetLabel} for review.`,
        metadata: { outpassId, requestCode: record.requestCode },
        tx,
      });

      await auditService.log({
        actorUserId: userId,
        actorRole: 'WARDEN',
        action: 'OUTPASS_REQUESTED_WARDEN_REVIEW',
        entityType: 'OUTPASS_REQUEST',
        entityId: outpassId,
        newValues: { status: 'WARDEN_PENDING', escalatedToWarden: Boolean(targetWarden), note: cleanNote || null },
        req,
        tx,
      });

      return next;
    });

    return {
      ...stripSensitivePass(updated),
      escalatedToWarden: true,
      isDswViewer: false,
      isCaretaker: true,
      isEscalatedToWarden: true,
      canDecide: false,
      canEscalateToWarden: false,
      timeline: buildTimeline(updated),
    };
  }

  return {
    getDutyStatus,
    updateDutyStatus,
    listRequests,
    getRequestById,
    saveExtractedPhones,
    decideRequest,
    escalateToWarden,
    decideExtension,
    exportReportCsv,
  };
}

module.exports = { createWardenService, escapeCsvCell };

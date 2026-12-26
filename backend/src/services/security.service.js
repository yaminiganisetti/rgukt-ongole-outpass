const QRCode = require('qrcode');
const { AppError } = require('../utils/errors');
const { hashToken } = require('../utils/crypto');
const { derivePassQrToken, parseQrToken, verifyInToken } = require('../utils/qr');
const { syncOutpassUpdatedAsync } = require('./googleSheets');
const { summarizeApprovalsForSheet } = require('./workflow-policy.service');
const { assertTransition } = require('./outpass-state.service');

// Lightweight in-process promise chain keyed by pass ID so concurrent scan
// attempts serialize cleanly even on non-PG test doubles.
const localPassLocks = new Map();

async function withLocalLock(key, fn) {
  const prev = localPassLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  localPassLocks.set(key, prev.then(() => next));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (localPassLocks.get(key) === next) {
      localPassLocks.delete(key);
    }
  }
}

const QR_OPTIONS = {
  errorCorrectionLevel: 'M',
  margin: 4,
  width: 360,
  color: { dark: '#000000', light: '#FFFFFF' },
};

function createSecurityService(prisma, auditService, notificationService) {
  async function getSecurityOfficer(userId, requestedGateId = null) {
    const staff = await prisma.staff.findUnique({
      where: { userId },
      include: {
        user: { select: { id: true, fullName: true, email: true } },
        assignments: {
          where: { isActive: true, gateId: { not: null } },
          include: { gate: { select: { id: true, code: true, name: true, location: true, isActive: true } } },
        },
      },
    });
    if (!staff || staff.deletedAt) {
      throw new AppError(404, 'STAFF_PROFILE_NOT_FOUND', 'Security staff profile not found');
    }

    let gate = null;
    if (requestedGateId) {
      const assigned = staff.assignments.find((a) => a.gateId === requestedGateId);
      gate = assigned?.gate || (await prisma.gate.findUnique({ where: { id: requestedGateId } }));
      if (!gate || !gate.isActive) {
        throw new AppError(400, 'INVALID_GATE', 'Selected campus gate is not active or does not exist');
      }
    } else {
      const primary = staff.assignments.find((a) => a.isPrimary) || staff.assignments[0];
      gate = primary?.gate || (await prisma.gate.findFirst({ where: { isActive: true, deletedAt: null } }));
      if (!gate) {
        throw new AppError(400, 'NO_GATE_CONFIGURED', 'No active campus gate is assigned or configured');
      }
    }

    return { staff, gate };
  }

  function formatPassVerificationPayload(pass, tokenType = null) {
    const req = pass.request;
    const stu = pass.student;
    let nextSuggestedAction = null;
    if (pass.status === 'ACTIVE') {
      if (!pass.exitedAt) nextSuggestedAction = 'EXIT';
      else if (!pass.enteredAt) nextSuggestedAction = 'ENTRY';
    }
    return {
      passId: pass.id,
      passCode: pass.passCode,
      passStatus: pass.status,
      qrType: tokenType || nextSuggestedAction || 'OUT',
      validFrom: pass.validFrom,
      validUntil: pass.validUntil,
      exitedAt: pass.exitedAt,
      enteredAt: pass.enteredAt,
      outUsed: Boolean(pass.exitedAt),
      inUsed: Boolean(pass.enteredAt),
      nextSuggestedAction,
      outpass: {
        id: req.id,
        requestCode: req.requestCode,
        category: req.category,
        destination: req.destination,
        departureAt: req.departureAt,
        expectedReturnAt: req.expectedReturnAt,
        status: req.status,
        isEmergency: req.isEmergency,
      },
      student: {
        id: stu.id,
        fullName: stu.user.fullName,
        rollNumber: stu.rollNumber,
        photoUrl: stu.photoUrl || stu.user.avatarUrl || null,
        departmentName: stu.departmentName,
        academicYear: stu.academicYear,
        hostelBlock: stu.hostelBlock?.code || null,
        hostelName: stu.hostelBlock?.name || null,
        roomNumber: stu.hostelRoom?.roomNumber || null,
        isOutsideCampus: stu.isOutsideCampus,
      },
    };
  }

  async function lookupPassByParsedToken(client, parsed) {
    if (!parsed.validFormat) return null;
    const include = {
      request: {
        include: {
          approvals: {
            orderBy: { createdAt: 'asc' },
            include: { actor: { select: { fullName: true } } },
          },
        },
      },
      student: {
        include: {
          user: { select: { id: true, fullName: true, avatarUrl: true } },
          hostelBlock: { select: { code: true, name: true } },
          hostelRoom: { select: { roomNumber: true } },
        },
      },
    };

    if (parsed.tokenType === 'IN') {
      const pass = await client.digitalPass.findUnique({
        where: { passCode: parsed.passCode },
        include,
      });
      if (!pass) return null;
      if (!verifyInToken({ passCode: pass.passCode, requestId: pass.requestId, mac: parsed.mac })) {
        return null;
      }
      return pass;
    }

    return client.digitalPass.findUnique({
      where: { qrTokenHash: parsed.tokenHash },
      include,
    });
  }

  /**
   * Generates BOTH separate opaque QR codes (OUT QR for exit, IN QR for return)
   * exclusively for the owning student. Zero PII is encoded in either QR.
   */
  async function getStudentPassQr({ userId, outpassId }) {
    const record = await prisma.outpassRequest.findUnique({
      where: { id: outpassId },
      include: {
        student: { select: { id: true, userId: true } },
        digitalPass: true,
      },
    });

    if (!record || record.deletedAt) {
      throw new AppError(404, 'OUTPASS_NOT_FOUND', 'Outpass request not found');
    }
    if (record.student.userId !== userId) {
      throw new AppError(403, 'FORBIDDEN', 'You can only view the QR passes for your own outpass');
    }
    if (!record.digitalPass) {
      throw new AppError(404, 'PASS_NOT_ISSUED', 'No digital pass has been issued for this outpass yet');
    }

    const pass = record.digitalPass;
    if (pass.status !== 'ACTIVE') {
      throw new AppError(
        409,
        'PASS_NOT_ACTIVE',
        `Digital pass is ${pass.status} and cannot be presented for scanning`
      );
    }

    const outToken = derivePassQrToken({ passCode: pass.passCode, requestId: record.id, type: 'OUT' });
    if (hashToken(outToken) !== pass.qrTokenHash) {
      throw new AppError(
        409,
        'PASS_TOKEN_MISMATCH',
        'Pass token requires regeneration by the hostel warden'
      );
    }
    const inToken = derivePassQrToken({ passCode: pass.passCode, requestId: record.id, type: 'IN' });

    const [outQrDataUrl, inQrDataUrl] = await Promise.all([
      QRCode.toDataURL(outToken, QR_OPTIONS),
      QRCode.toDataURL(inToken, QR_OPTIONS),
    ]);

    return {
      passId: pass.id,
      passCode: pass.passCode,
      status: pass.status,
      validFrom: pass.validFrom,
      validUntil: pass.validUntil,
      exitedAt: pass.exitedAt,
      enteredAt: pass.enteredAt,
      outUsed: Boolean(pass.exitedAt),
      inUsed: Boolean(pass.enteredAt),
      nextAction: !pass.exitedAt ? 'EXIT' : 'ENTRY',
      // Dual separate QR codes
      outQrDataUrl,
      outToken,
      inQrDataUrl,
      inToken,
      // Backward-compatible aliases
      qrDataUrl: !pass.exitedAt ? outQrDataUrl : inQrDataUrl,
      manualToken: !pass.exitedAt ? outToken : inToken,
    };
  }

  async function verifyQr({ qrToken }) {
    const parsed = parseQrToken(qrToken);
    const pass = await lookupPassByParsedToken(prisma, parsed);
    if (!pass) {
      throw new AppError(404, 'INVALID_QR', 'Invalid QR code. No matching campus pass found.');
    }

    const now = new Date();
    const isExpired = !pass.exitedAt && pass.validUntil && new Date(pass.validUntil) < now;

    return {
      ...formatPassVerificationPayload(pass, parsed.tokenType),
      isExpired,
      isRevoked: pass.status === 'REVOKED',
      isUsed: pass.status === 'USED',
      isOverdue:
        pass.request?.status === 'OVERDUE' ||
        (Boolean(pass.exitedAt) && !pass.enteredAt && new Date(pass.validUntil) < now),
    };
  }

  async function processScan({ userId, qrToken, movementType, gateId, remarks, req }) {
    const { staff, gate } = await getSecurityOfficer(userId, gateId);
    const parsed = parseQrToken(qrToken);
    const lockKey = parsed.tokenType === 'IN' ? `in:${parsed.passCode}` : `out:${parsed.tokenHash || qrToken}`;

    return withLocalLock(lockKey, async () => {
      const now = new Date();
      let sheetSyncPayload = null;

      const result = await prisma.$transaction(async (tx) => {
        if (typeof tx.$executeRaw === 'function' && parsed.tokenHash) {
          try {
            await tx.$executeRaw`SELECT id FROM digital_passes WHERE qr_token_hash = ${parsed.tokenHash} FOR UPDATE`;
          } catch {
            // Non-PG test double fallback
          }
        } else if (typeof tx.$executeRaw === 'function' && parsed.passCode) {
          try {
            await tx.$executeRaw`SELECT id FROM digital_passes WHERE pass_code = ${parsed.passCode} FOR UPDATE`;
          } catch {
            // Non-PG test double fallback
          }
        }

        const pass = await lookupPassByParsedToken(tx, parsed);

        async function recordFailure(rejectionCode, message, statusCode = 409) {
          await tx.movementLog.create({
            data: {
              requestId: pass?.requestId || null,
              digitalPassId: pass?.id || null,
              studentId: pass?.studentId || null,
              gateId: gate.id,
              scannedByStaffId: staff.id,
              movementType,
              isSuccess: false,
              rejectionCode,
              remarks: remarks || message,
              scannedAt: now,
            },
          });

          await auditService.log({
            actorUserId: userId,
            actorRole: 'SECURITY',
            action: 'GATE_SCAN_REJECTED',
            entityType: 'DIGITAL_PASS',
            entityId: pass?.id || null,
            newValues: { movementType, qrType: parsed.tokenType || null, rejectionCode, gateCode: gate.code },
            req,
            tx,
          });

          throw new AppError(statusCode, rejectionCode, message);
        }

        if (!pass) {
          await recordFailure('INVALID_QR', 'Invalid QR pass token. Pass not recognized.', 404);
        }

        // Strict dual QR separation: OUT QR only for EXIT, IN QR only for ENTRY
        if (movementType === 'EXIT' && parsed.tokenType === 'IN') {
          await recordFailure(
            'WRONG_QR_TYPE',
            'This is the IN QR code. Please scan the OUT QR code to record campus exit.'
          );
        }
        if (movementType === 'ENTRY' && parsed.tokenType === 'OUT') {
          await recordFailure(
            'WRONG_QR_TYPE',
            'This is the OUT QR code. Please scan the IN QR code to record return entry.'
          );
        }

        if (pass.status === 'REVOKED') {
          await recordFailure('PASS_REVOKED', 'This digital pass has been revoked and cannot be used.');
        }

        if (pass.status === 'USED') {
          await recordFailure('PASS_ALREADY_USED', 'This digital pass has already completed its exit and return cycle.');
        }

        if (movementType === 'EXIT') {
          if (pass.exitedAt) {
            await recordFailure('DUPLICATE_EXIT', 'Duplicate exit blocked: OUT QR was already used.');
          }
          if (pass.status === 'EXPIRED' || (pass.validUntil && new Date(pass.validUntil) < now)) {
            await tx.digitalPass.update({ where: { id: pass.id }, data: { status: 'EXPIRED' } });
            if (pass.request.status === 'APPROVED') {
              await tx.outpassRequest.update({ where: { id: pass.requestId }, data: { status: 'EXPIRED' } });
            }
            await recordFailure('PASS_EXPIRED', 'This digital pass has expired and cannot be used for exit.');
          }
          if (!['APPROVED', 'QR_GENERATED'].includes(pass.request.status)) {
            await recordFailure(
              'INVALID_OUTPASS_STATE',
              `Cannot record EXIT for outpass in status ${pass.request.status}.`
            );
          }

          assertTransition(pass.request.status, 'OUTSIDE_CAMPUS');

          const updatedPass = await tx.digitalPass.update({
            where: { id: pass.id },
            data: { exitedAt: now },
          });
          const updatedReq = await tx.outpassRequest.update({
            where: { id: pass.requestId },
            data: { status: 'OUTSIDE_CAMPUS' },
          });
          await tx.student.update({
            where: { id: pass.studentId },
            data: { isOutsideCampus: true },
          });

          const movement = await tx.movementLog.create({
            data: {
              requestId: pass.requestId,
              digitalPassId: pass.id,
              studentId: pass.studentId,
              gateId: gate.id,
              scannedByStaffId: staff.id,
              movementType: 'EXIT',
              isSuccess: true,
              remarks: remarks || null,
              scannedAt: now,
            },
          });

          await notificationService.createInApp({
            userId: pass.student.userId,
            eventType: 'DEPARTURE_RECORDED',
            title: `Exit Recorded (${pass.request.requestCode})`,
            message: `OUT QR verified at ${gate.name}. Scan your IN QR when returning to campus.`,
            metadata: { outpassId: pass.requestId, gateCode: gate.code },
            tx,
          });

          await auditService.log({
            actorUserId: userId,
            actorRole: 'SECURITY',
            action: 'GATE_EXIT_RECORDED',
            entityType: 'MOVEMENT_LOG',
            entityId: movement.id,
            oldValues: { status: pass.request.status, isOutsideCampus: false },
            newValues: { status: 'OUTSIDE_CAMPUS', isOutsideCampus: true, gateCode: gate.code },
            req,
            tx,
          });

          const approvedList = (pass.request?.approvals || []).filter((a) => a.decision === 'APPROVED');
          const approvedBy = approvedList[approvedList.length - 1]?.actor?.fullName || '';
          const approvalCols = summarizeApprovalsForSheet(pass.request?.approvals, 'APPROVED');
          sheetSyncPayload = {
            outpassCode: pass.request.requestCode,
            updates: { status: 'OUT STUDENT', approvedBy, outTime: now, ...approvalCols },
            fallback: {
              outpassId: pass.request.requestCode,
              studentId: pass.studentId,
              studentName: pass.student?.user?.fullName || '',
              registerNumber: pass.student?.rollNumber || '',
              department: pass.student?.departmentName || '',
              reason: pass.request.reason || '',
              fromDate: pass.request.departureAt,
              toDate: pass.request.expectedReturnAt,
              status: 'OUT STUDENT',
              appliedAt: pass.request.submittedAt || pass.request.createdAt,
              approvedBy,
              outTime: now,
              ...approvalCols,
            },
          };

          return {
            movement,
            gate: { id: gate.id, code: gate.code, name: gate.name },
            ...formatPassVerificationPayload(
              {
                ...pass,
                exitedAt: updatedPass.exitedAt,
                request: updatedReq,
                student: { ...pass.student, isOutsideCampus: true },
              },
              'OUT'
            ),
          };
        }

        // ENTRY flow (requires IN QR + prior EXIT)
        if (!pass.exitedAt) {
          await recordFailure(
            'ENTRY_WITHOUT_EXIT',
            'Entry blocked: no verified EXIT (OUT QR scan) has been recorded yet.'
          );
        }
        if (pass.enteredAt) {
          await recordFailure('DUPLICATE_ENTRY', 'Duplicate entry blocked: IN QR was already used.');
        }

        const wasLate =
          pass.request.status === 'OVERDUE' ||
          (pass.validUntil && new Date(pass.validUntil) < now);
        assertTransition(pass.request.status, 'RETURNED');
        assertTransition('RETURNED', 'COMPLETED');

        const updatedPass = await tx.digitalPass.update({
          where: { id: pass.id },
          data: { enteredAt: now, status: 'USED' },
        });
        const updatedReq = await tx.outpassRequest.update({
          where: { id: pass.requestId },
          data: { status: 'COMPLETED', completedAt: now },
        });
        await tx.student.update({
          where: { id: pass.studentId },
          data: { isOutsideCampus: false },
        });

        const movement = await tx.movementLog.create({
          data: {
            requestId: pass.requestId,
            digitalPassId: pass.id,
            studentId: pass.studentId,
            gateId: gate.id,
            scannedByStaffId: staff.id,
            movementType: 'ENTRY',
            isSuccess: true,
            remarks: remarks || (wasLate ? 'Returned after expected return time' : null),
            scannedAt: now,
          },
        });

        await notificationService.createInApp({
          userId: pass.student.userId,
          eventType: 'RETURN_RECORDED',
          title: `Entry Recorded (${pass.request.requestCode})`,
          message: wasLate
            ? `IN QR verified at ${gate.name} (marked late). Outpass completed.`
            : `IN QR verified at ${gate.name}. Welcome back — outpass completed.`,
          metadata: { outpassId: pass.requestId, gateCode: gate.code, wasLate },
          tx,
        });

        await auditService.log({
          actorUserId: userId,
          actorRole: 'SECURITY',
          action: 'GATE_ENTRY_RECORDED',
          entityType: 'MOVEMENT_LOG',
          entityId: movement.id,
          oldValues: { status: pass.request.status, isOutsideCampus: true },
          newValues: { status: 'COMPLETED', isOutsideCampus: false, gateCode: gate.code, wasLate },
          req,
          tx,
        });

        const approvedList = (pass.request?.approvals || []).filter((a) => a.decision === 'APPROVED');
        const approvedBy = approvedList[approvedList.length - 1]?.actor?.fullName || '';
        const approvalCols = summarizeApprovalsForSheet(pass.request?.approvals, 'COMPLETED');
        sheetSyncPayload = {
          outpassCode: pass.request.requestCode,
          updates: { status: 'IN STUDENT', approvedBy, inTime: now, ...approvalCols },
          fallback: {
            outpassId: pass.request.requestCode,
            studentId: pass.studentId,
            studentName: pass.student?.user?.fullName || '',
            registerNumber: pass.student?.rollNumber || '',
            department: pass.student?.departmentName || '',
            reason: pass.request.reason || '',
            fromDate: pass.request.departureAt,
            toDate: pass.request.expectedReturnAt,
            status: 'IN STUDENT',
            appliedAt: pass.request.submittedAt || pass.request.createdAt,
            approvedBy,
            outTime: pass.exitedAt,
            inTime: now,
            ...approvalCols,
          },
        };

        return {
          movement,
          wasLate,
          gate: { id: gate.id, code: gate.code, name: gate.name },
          ...formatPassVerificationPayload(
            {
              ...pass,
              enteredAt: updatedPass.enteredAt,
              status: updatedPass.status,
              request: updatedReq,
              student: { ...pass.student, isOutsideCampus: false },
            },
            'IN'
          ),
        };
      });

      if (sheetSyncPayload) {
        await syncOutpassUpdatedAsync(
          sheetSyncPayload.outpassCode,
          sheetSyncPayload.updates,
          sheetSyncPayload.fallback
        );
      }

      return result;
    });
  }

  async function listMovements(query) {
    const { page = 1, limit = 20, movementType, isSuccess, gateId, search } = query;
    const where = {
      ...(movementType ? { movementType } : {}),
      ...(isSuccess !== undefined ? { isSuccess } : {}),
      ...(gateId ? { gateId } : {}),
      ...(search
        ? {
            OR: [
              { student: { rollNumber: { contains: search, mode: 'insensitive' } } },
              { student: { user: { fullName: { contains: search, mode: 'insensitive' } } } },
              { rejectionCode: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.movementLog.count({ where }),
      prisma.movementLog.findMany({
        where,
        orderBy: { scannedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
        include: {
          gate: { select: { id: true, code: true, name: true } },
          student: {
            select: {
              rollNumber: true,
              user: { select: { fullName: true } },
              hostelBlock: { select: { code: true } },
            },
          },
          request: { select: { id: true, requestCode: true, destination: true, category: true } },
          scannedBy: { select: { employeeCode: true, user: { select: { fullName: true } } } },
        },
      }),
    ]);

    return {
      items,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  return {
    getStudentPassQr,
    verifyQr,
    processScan,
    listMovements,
  };
}

module.exports = { createSecurityService };

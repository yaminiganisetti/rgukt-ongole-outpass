const crypto = require('crypto');
const { AppError } = require('../utils/errors');
const { hashPassword } = require('../utils/crypto');
const { env } = require('../config/env');
const {
  findAuthorizedWardenByEmail,
  findAuthorizedWardenByName,
  isCaretakerStaff,
} = require('../config/authorizedWardens');
const {
  loadWorkflowPolicy,
  mergePolicy,
  loadResponsibleAuthorities,
  mergeAuthorities,
} = require('./workflow-policy.service');
const { STUDENT_ID_FULL_REGEX } = require('../validators/auth.validators');

function parseSimpleCsv(csvText) {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    throw new AppError(400, 'INVALID_CSV', 'CSV must include a header row and at least one student row');
  }

  function splitLine(line) {
    const cells = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i += 1;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        cells.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    cells.push(current.trim());
    return cells;
  }

  const headers = splitLine(lines[0]).map((h) => h.toLowerCase().replace(/\s+/g, ''));
  return lines.slice(1).map((line, idx) => {
    const values = splitLine(line);
    const row = { _rowNumber: idx + 2 };
    headers.forEach((h, i) => {
      row[h] = values[i] ?? '';
    });
    return row;
  });
}

function createAdminService(prisma, auditService) {
  async function createUser({ payload, actor, req }) {
    const existing = await prisma.user.findUnique({ where: { email: payload.email } });
    if (existing) {
      throw new AppError(409, 'EMAIL_EXISTS', 'An account with this email already exists');
    }

    if (payload.role === 'STUDENT' && !payload.rollNumber) {
      throw new AppError(400, 'ROLL_NUMBER_REQUIRED', 'College ID (roll number) is required for student accounts');
    }
    if (payload.role === 'STUDENT' && !STUDENT_ID_FULL_REGEX.test(payload.rollNumber.trim())) {
      throw new AppError(
        400,
        'INVALID_COLLEGE_ID',
        'Enter a valid RGUKT Student ID (e.g. O220001, O230001, S210001).'
      );
    }
    if (['WARDEN', 'SECURITY', 'ADMIN'].includes(payload.role) && !payload.employeeCode) {
      throw new AppError(400, 'EMPLOYEE_CODE_REQUIRED', 'Employee code is required for staff accounts');
    }
    if (
      payload.role === 'WARDEN' &&
      env.NODE_ENV !== 'test' &&
      !isCaretakerStaff({ employeeCode: payload.employeeCode }) &&
      !findAuthorizedWardenByEmail(payload.email) &&
      !findAuthorizedWardenByName(payload.fullName)
    ) {
      throw new AppError(
        403,
        'UNAUTHORIZED_WARDEN',
        'Use an official warden/DSW email (boyswarden, girlswarden, dsw @rguktong.ac.in) or a caretaker employee code starting with CT-.'
      );
    }

    const passwordHash = await hashPassword(payload.password);
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: payload.fullName,
          email: payload.email,
          phone: payload.phone || null,
          passwordHash,
          role: payload.role,
          isActive: true,
          emailVerifiedAt: now,
        },
        select: { id: true, fullName: true, email: true, phone: true, role: true, isActive: true, createdAt: true },
      });

      let profile = null;
      if (payload.role === 'STUDENT') {
        profile = await tx.student.create({
          data: {
            userId: user.id,
            rollNumber: payload.rollNumber.toUpperCase(),
            departmentId: payload.departmentId || null,
            departmentName: payload.departmentName || 'Engineering',
            academicYear: payload.academicYear || 'E1',
            batch: payload.batch || null,
            hostelBlockId: payload.hostelBlockId || null,
            hostelRoomId: payload.hostelRoomId || null,
            emergencyContact: payload.emergencyContact || null,
          },
        });
      } else if (payload.role === 'PARENT') {
        profile = await tx.parent.create({
          data: {
            userId: user.id,
            occupation: payload.occupation || null,
          },
        });
      } else {
        profile = await tx.staff.create({
          data: {
            userId: user.id,
            employeeCode: payload.employeeCode.toUpperCase(),
            designation: payload.designation || payload.role,
            department: payload.department || null,
            shiftInfo: payload.shiftInfo || null,
          },
        });
      }

      await auditService.log({
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: 'ADMIN_USER_CREATED',
        entityType: 'USER',
        entityId: user.id,
        newValues: { email: user.email, role: user.role },
        req,
        tx,
      });

      return { user, profile };
    });

    return created;
  }

  async function updateUser({ userId, payload, actor, req }) {
    const target = await prisma.user.findUnique({
      where: { id: userId },
      include: { studentProfile: true, staffProfile: true },
    });
    if (!target || target.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    }
    if (userId === actor.userId && payload.isActive === false) {
      throw new AppError(400, 'SELF_DEACTIVATION_FORBIDDEN', 'You cannot deactivate your own account');
    }

    const userData = {};
    if (payload.fullName !== undefined) userData.fullName = payload.fullName;
    if (payload.phone !== undefined) userData.phone = payload.phone || null;
    if (payload.isActive !== undefined) userData.isActive = payload.isActive;

    const updated = await prisma.$transaction(async (tx) => {
      const u = Object.keys(userData).length
        ? await tx.user.update({
            where: { id: userId },
            data: userData,
            select: { id: true, fullName: true, email: true, phone: true, role: true, isActive: true, updatedAt: true },
          })
        : target;

      if (payload.isActive === false) {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date(), revokeReason: 'ADMIN_DEACTIVATED' },
        });
      }

      if (target.studentProfile) {
        const sData = {};
        if (payload.hostelBlockId !== undefined) sData.hostelBlockId = payload.hostelBlockId;
        if (payload.hostelRoomId !== undefined) sData.hostelRoomId = payload.hostelRoomId;
        if (payload.academicYear !== undefined) sData.academicYear = payload.academicYear;
        if (Object.keys(sData).length) {
          await tx.student.update({ where: { id: target.studentProfile.id }, data: sData });
        }
      }

      if (target.staffProfile) {
        const stData = {};
        if (payload.designation !== undefined) stData.designation = payload.designation;
        if (payload.shiftInfo !== undefined) stData.shiftInfo = payload.shiftInfo;
        if (Object.keys(stData).length) {
          await tx.staff.update({ where: { id: target.staffProfile.id }, data: stData });
        }
      }

      await auditService.log({
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: 'ADMIN_USER_UPDATED',
        entityType: 'USER',
        entityId: userId,
        newValues: payload,
        req,
        tx,
      });

      return u;
    });

    return updated;
  }

  async function adminResetPassword({ userId, newPassword, actor, req }) {
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target || target.deletedAt) throw new AppError(404, 'USER_NOT_FOUND', 'User not found');
    const passwordHash = await hashPassword(newPassword);
    const now = new Date();
    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash, passwordChangedAt: now, failedLoginAttempts: 0, lockedUntil: null },
      });
      await tx.session.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: now, revokeReason: 'ADMIN_PASSWORD_RESET' },
      });
      await auditService.log({
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: 'ADMIN_PASSWORD_RESET',
        entityType: 'USER',
        entityId: userId,
        req,
        tx,
      });
    });
    return { message: 'Password reset and all active sessions revoked' };
  }

  async function bulkImportStudents({ csv, defaultPassword, actor, req }) {
    const rows = parseSimpleCsv(csv);
    const blocks = await prisma.hostelBlock.findMany({ where: { deletedAt: null } });
    const blockByCode = new Map(blocks.map((b) => [b.code.toUpperCase(), b]));
    const fallbackPwd = defaultPassword || `Cp@${crypto.randomBytes(6).toString('hex')}!1`;
    const fallbackHash = await hashPassword(fallbackPwd);

    let created = 0;
    let skipped = 0;
    const errors = [];

    for (const row of rows) {
      const email = (row.email || '').toLowerCase();
      const fullName = row.fullname || row.name || '';
      const rollNumber = (row.rollnumber || row.rollno || '').toUpperCase();
      const departmentName = row.department || row.departmentname || 'Engineering';
      const academicYear = row.academicyear || row.year || 'E1';
      const phone = row.phone || null;
      const hostelCode = (row.hostelcode || row.hostel || '').toUpperCase();
      const emergencyContact = row.emergencycontact || null;

      if (!email || !fullName || !rollNumber) {
        skipped += 1;
        errors.push({ row: row._rowNumber, error: 'Missing required email, fullName, or rollNumber' });
        continue;
      }

      if (!STUDENT_ID_FULL_REGEX.test(rollNumber)) {
        skipped += 1;
        errors.push({ row: row._rowNumber, email, error: 'Invalid RGUKT Student ID format' });
        continue;
      }

      const exists = await prisma.user.findUnique({ where: { email } });
      if (exists) {
        skipped += 1;
        errors.push({ row: row._rowNumber, email, error: 'Account email already exists' });
        continue;
      }

      const block = hostelCode ? blockByCode.get(hostelCode) : null;
      try {
        await prisma.$transaction(async (tx) => {
          const user = await tx.user.create({
            data: {
              email,
              fullName,
              phone,
              passwordHash: fallbackHash,
              role: 'STUDENT',
              isActive: true,
              emailVerifiedAt: new Date(),
            },
          });
          await tx.student.create({
            data: {
              userId: user.id,
              rollNumber,
              departmentName,
              academicYear,
              hostelBlockId: block?.id || null,
              emergencyContact,
            },
          });
        });
        created += 1;
      } catch (err) {
        skipped += 1;
        errors.push({ row: row._rowNumber, email, error: err?.code === 'P2002' ? 'Duplicate roll number or phone' : 'Failed to import row' });
      }
    }

    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_STUDENTS_BULK_IMPORTED',
      entityType: 'STUDENT',
      newValues: { totalRows: rows.length, created, skipped },
      req,
    });

    return { totalRows: rows.length, created, skipped, errors };
  }

  // Hostels & Rooms
  async function listHostels() {
    return prisma.hostelBlock.findMany({
      where: { deletedAt: null },
      orderBy: { code: 'asc' },
      include: {
        rooms: { where: { deletedAt: null }, orderBy: { roomNumber: 'asc' } },
        _count: { select: { students: true } },
      },
    });
  }

  async function createHostel({ payload, actor, req }) {
    const hostel = await prisma.hostelBlock.create({ data: payload });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_HOSTEL_CREATED',
      entityType: 'HOSTEL_BLOCK',
      entityId: hostel.id,
      newValues: payload,
      req,
    });
    return hostel;
  }

  async function updateHostel({ id, payload, actor, req }) {
    const hostel = await prisma.hostelBlock.update({ where: { id }, data: payload });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_HOSTEL_UPDATED',
      entityType: 'HOSTEL_BLOCK',
      entityId: id,
      newValues: payload,
      req,
    });
    return hostel;
  }

  async function createRoom({ hostelBlockId, payload, actor, req }) {
    const room = await prisma.hostelRoom.create({
      data: { hostelBlockId, ...payload },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_ROOM_CREATED',
      entityType: 'HOSTEL_ROOM',
      entityId: room.id,
      newValues: { hostelBlockId, ...payload },
      req,
    });
    return room;
  }

  // Gates & Departments
  async function listGates() {
    return prisma.gate.findMany({ where: { deletedAt: null }, orderBy: { code: 'asc' } });
  }

  async function createGate({ payload, actor, req }) {
    const gate = await prisma.gate.create({ data: payload });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_GATE_CREATED',
      entityType: 'GATE',
      entityId: gate.id,
      newValues: payload,
      req,
    });
    return gate;
  }

  async function updateGate({ id, payload, actor, req }) {
    return prisma.gate.update({ where: { id }, data: payload });
  }

  async function listDepartments() {
    return prisma.department.findMany({ orderBy: { code: 'asc' } });
  }

  async function createDepartment({ payload }) {
    return prisma.department.create({ data: payload });
  }

  // Staff & Assignments
  async function listStaff() {
    return prisma.staff.findMany({
      where: { deletedAt: null },
      orderBy: { employeeCode: 'asc' },
      include: {
        user: { select: { id: true, fullName: true, email: true, role: true, isActive: true } },
        assignments: {
          where: { isActive: true },
          include: {
            hostelBlock: { select: { id: true, code: true, name: true } },
            gate: { select: { id: true, code: true, name: true } },
          },
        },
      },
    });
  }

  async function createStaffAssignment({ payload, actor, req }) {
    const staff = await prisma.staff.findUnique({ where: { id: payload.staffId } });
    if (!staff || staff.deletedAt) throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff member not found');

    const assignment = await prisma.staffAssignment.create({
      data: {
        staffId: payload.staffId,
        hostelBlockId: payload.hostelBlockId || null,
        gateId: payload.gateId || null,
        roleLabel: payload.roleLabel || null,
        isPrimary: payload.isPrimary,
        isActive: true,
      },
      include: {
        staff: { include: { user: { select: { fullName: true, role: true } } } },
        hostelBlock: { select: { code: true, name: true } },
        gate: { select: { code: true, name: true } },
      },
    });

    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_STAFF_ASSIGNED',
      entityType: 'STAFF_ASSIGNMENT',
      entityId: assignment.id,
      newValues: payload,
      req,
    });
    return assignment;
  }

  async function revokeStaffAssignment({ id, actor, req }) {
    const assignment = await prisma.staffAssignment.update({
      where: { id },
      data: { isActive: false, revokedAt: new Date() },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_STAFF_ASSIGNMENT_REVOKED',
      entityType: 'STAFF_ASSIGNMENT',
      entityId: id,
      req,
    });
    return assignment;
  }

  // Settings & Holidays
  async function listSettings() {
    return prisma.institutionSetting.findMany({ orderBy: [{ category: 'asc' }, { key: 'asc' }] });
  }

  async function upsertSetting({ key, payload, actor, req }) {
    const setting = await prisma.institutionSetting.upsert({
      where: { key },
      update: {
        value: payload.value,
        ...(payload.category ? { category: payload.category } : {}),
        ...(payload.description ? { description: payload.description } : {}),
        updatedById: actor.userId,
      },
      create: {
        key,
        value: payload.value,
        category: payload.category || 'GENERAL',
        description: payload.description || null,
        updatedById: actor.userId,
      },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_SETTING_UPDATED',
      entityType: 'INSTITUTION_SETTING',
      entityId: setting.id,
      newValues: { key, value: payload.value },
      req,
    });
    return setting;
  }

  async function listHolidays() {
    return prisma.holiday.findMany({ where: { isActive: true }, orderBy: { startDate: 'asc' } });
  }

  async function createHoliday({ payload, actor, req }) {
    const holiday = await prisma.holiday.create({
      data: {
        name: payload.name,
        startDate: new Date(`${payload.startDate}T00:00:00.000Z`),
        endDate: new Date(`${payload.endDate}T00:00:00.000Z`),
        description: payload.description || null,
        isActive: true,
      },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_HOLIDAY_CREATED',
      entityType: 'HOLIDAY',
      entityId: holiday.id,
      newValues: payload,
      req,
    });
    return holiday;
  }

  async function deleteHoliday({ id }) {
    return prisma.holiday.update({ where: { id }, data: { isActive: false } });
  }

  async function getWardenDutyRoster() {
    const [wardens, unassignedPendingCount, dutyLogs] = await Promise.all([
      prisma.staff.findMany({
        where: { deletedAt: null, user: { role: 'WARDEN', deletedAt: null } },
        orderBy: [{ isOnDuty: 'desc' }, { employeeCode: 'asc' }],
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true, isActive: true } },
          assignments: {
            where: { isActive: true, hostelBlockId: { not: null } },
            include: { hostelBlock: { select: { id: true, code: true, name: true } } },
          },
        },
      }),
      prisma.outpassRequest.count({
        where: { deletedAt: null, status: 'WARDEN_PENDING', isUnassigned: true },
      }),
      prisma.wardenDutyLog?.findMany
        ? prisma.wardenDutyLog.findMany({
            orderBy: { createdAt: 'desc' },
            take: 25,
            include: {
              staff: { select: { employeeCode: true, user: { select: { fullName: true } } } },
            },
          })
        : Promise.resolve([]),
    ]);

    return {
      onDutyCount: wardens.filter((w) => w.isOnDuty && w.user?.isActive).length,
      totalWardens: wardens.length,
      unassignedPendingCount,
      wardens,
      dutyLogs,
    };
  }

  async function overrideWardenDuty({ staffId, isOnDuty, note, actor, req }) {
    const staff = await prisma.staff.findUnique({
      where: { id: staffId },
      include: { user: { select: { id: true, fullName: true, role: true } } },
    });
    if (!staff || staff.deletedAt || staff.user?.role !== 'WARDEN') {
      throw new AppError(404, 'WARDEN_NOT_FOUND', 'Warden staff record not found');
    }
    const now = new Date();
    const cleanNote = note?.trim() || (isOnDuty ? 'Set On Duty by Admin' : 'Set Off Duty by Admin');

    await prisma.staff.update({
      where: { id: staffId },
      data: { isOnDuty: Boolean(isOnDuty), dutyUpdatedAt: now, dutyNote: cleanNote },
    });
    if (prisma.wardenDutyLog?.create) {
      await prisma.wardenDutyLog.create({
        data: {
          staffId,
          isOnDuty: Boolean(isOnDuty),
          note: cleanNote,
          changedByUserId: actor.userId,
          createdAt: now,
        },
      });
    }
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: isOnDuty ? 'ADMIN_WARDEN_DUTY_ON' : 'ADMIN_WARDEN_DUTY_OFF',
      entityType: 'STAFF',
      entityId: staffId,
      oldValues: { isOnDuty: Boolean(staff.isOnDuty) },
      newValues: { isOnDuty: Boolean(isOnDuty), note: cleanNote },
      req,
    });
    return getWardenDutyRoster();
  }

  async function deleteUser({ userId, actor, req }) {
    if (userId === actor.userId) {
      throw new AppError(400, 'SELF_DELETION_FORBIDDEN', 'You cannot delete your own account');
    }

    const target = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        studentProfile: { select: { id: true } },
        parentProfile: { select: { id: true } },
        staffProfile: { select: { id: true } },
      },
    });
    if (!target || target.deletedAt) {
      throw new AppError(404, 'USER_NOT_FOUND', 'User account not found');
    }

    const [outpassCount, movementAsStudentCount, movementAsStaffCount, approvalCount] = await Promise.all([
      target.studentProfile
        ? prisma.outpassRequest.count({ where: { studentId: target.studentProfile.id } })
        : Promise.resolve(0),
      target.studentProfile
        ? prisma.movementLog.count({ where: { studentId: target.studentProfile.id } })
        : Promise.resolve(0),
      target.staffProfile
        ? prisma.movementLog.count({ where: { scannedByStaffId: target.staffProfile.id } })
        : Promise.resolve(0),
      prisma.approval.count({ where: { actorUserId: userId } }),
    ]);

    const hasHistory =
      outpassCount + movementAsStudentCount + movementAsStaffCount + approvalCount > 0;
    const now = new Date();

    if (hasHistory) {
      // Preserve immutable institutional movement/outpass/approval records via soft delete
      await prisma.$transaction(async (tx) => {
        await tx.session.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: now, revokeReason: 'ADMIN_DELETED' },
        });
        await tx.user.update({
          where: { id: userId },
          data: { isActive: false, deletedAt: now },
        });
        if (target.studentProfile) {
          await tx.student.update({
            where: { id: target.studentProfile.id },
            data: { deletedAt: now },
          });
        }
        if (target.parentProfile) {
          await tx.parent.update({
            where: { id: target.parentProfile.id },
            data: { deletedAt: now },
          });
        }
        if (target.staffProfile) {
          await tx.staff.update({
            where: { id: target.staffProfile.id },
            data: { deletedAt: now, isOnDuty: false },
          });
          await tx.staffAssignment.updateMany({
            where: { staffId: target.staffProfile.id, isActive: true },
            data: { isActive: false, revokedAt: now },
          });
        }
      });
    } else {
      // No historical movement/approval records: permanently delete user and free email/phone/ID
      await prisma.$transaction(async (tx) => {
        await tx.session.deleteMany({ where: { userId } });
        await tx.passwordResetToken.deleteMany({ where: { userId } });
        await tx.notification.deleteMany({ where: { userId } });
        if (target.studentProfile) {
          await tx.guardianLink.deleteMany({ where: { studentId: target.studentProfile.id } });
          await tx.digitalPass.deleteMany({ where: { studentId: target.studentProfile.id } });
          await tx.student.delete({ where: { id: target.studentProfile.id } });
        }
        if (target.parentProfile) {
          await tx.guardianLink.deleteMany({ where: { parentId: target.parentProfile.id } });
          await tx.parent.delete({ where: { id: target.parentProfile.id } });
        }
        if (target.staffProfile) {
          await tx.staffAssignment.deleteMany({ where: { staffId: target.staffProfile.id } });
          if (tx.wardenDutyLog?.deleteMany) {
            await tx.wardenDutyLog.deleteMany({ where: { staffId: target.staffProfile.id } });
          }
          await tx.staff.delete({ where: { id: target.staffProfile.id } });
        }
        await tx.user.delete({ where: { id: userId } });
      });
    }

    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_USER_DELETED',
      entityType: 'USER',
      entityId: userId,
      oldValues: { email: target.email, role: target.role, fullName: target.fullName },
      newValues: { mode: hasHistory ? 'soft' : 'hard' },
      req,
    });

    return {
      deletedId: userId,
      mode: hasHistory ? 'soft' : 'hard',
      message: hasHistory
        ? 'Account removed (past movement records preserved).'
        : 'Account permanently deleted.',
    };
  }

  async function getWorkflowPolicy() {
    return loadWorkflowPolicy(prisma);
  }

  async function updateWorkflowPolicy({ payload, actor, req }) {
    const merged = mergePolicy(payload);
    const saved = await prisma.institutionSetting.upsert({
      where: { key: 'approval_workflow_policy' },
      update: {
        value: merged,
        category: 'WORKFLOW',
        description: 'Configurable multi-level outpass approval rules and escalation targets',
        updatedById: actor.userId,
      },
      create: {
        key: 'approval_workflow_policy',
        value: merged,
        category: 'WORKFLOW',
        description: 'Configurable multi-level outpass approval rules and escalation targets',
        updatedById: actor.userId,
      },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_WORKFLOW_POLICY_UPDATED',
      entityType: 'SETTING',
      entityId: saved.key,
      newValues: merged,
      req,
    });
    return merged;
  }

  async function getResponsibleAuthorities() {
    return loadResponsibleAuthorities(prisma);
  }

  async function updateResponsibleAuthorities({ payload, actor, req }) {
    const merged = mergeAuthorities(payload);
    const saved = await prisma.institutionSetting.upsert({
      where: { key: 'responsible_authorities' },
      update: {
        value: merged,
        category: 'WORKFLOW',
        description: 'Explicitly designated responsible Warden, Associate DSW, and DSW staff assignments',
        updatedById: actor.userId,
      },
      create: {
        key: 'responsible_authorities',
        value: merged,
        category: 'WORKFLOW',
        description: 'Explicitly designated responsible Warden, Associate DSW, and DSW staff assignments',
        updatedById: actor.userId,
      },
    });
    await auditService.log({
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'ADMIN_RESPONSIBLE_AUTHORITIES_UPDATED',
      entityType: 'SETTING',
      entityId: saved.key,
      newValues: merged,
      req,
    });
    return merged;
  }

  return {
    createUser,
    updateUser,
    deleteUser,
    adminResetPassword,
    bulkImportStudents,
    listHostels,
    createHostel,
    updateHostel,
    createRoom,
    listGates,
    createGate,
    updateGate,
    listDepartments,
    createDepartment,
    listStaff,
    createStaffAssignment,
    revokeStaffAssignment,
    getWardenDutyRoster,
    overrideWardenDuty,
    getWorkflowPolicy,
    updateWorkflowPolicy,
    getResponsibleAuthorities,
    updateResponsibleAuthorities,
    listSettings,
    upsertSetting,
    listHolidays,
    createHoliday,
    deleteHoliday,
  };
}

module.exports = { createAdminService, parseSimpleCsv };

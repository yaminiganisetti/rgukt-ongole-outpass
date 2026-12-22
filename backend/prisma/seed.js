require('dotenv').config();
const { PrismaClient } = require('@prisma/client');
const argon2 = require('argon2');

const prisma = new PrismaClient({
  datasources: process.env.DIRECT_URL
    ? { db: { url: process.env.DIRECT_URL } }
    : undefined,
});

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1,
};

const SEED_PASSWORDS = {
  warden: process.env.SEED_WARDEN_PASSWORD || 'Warden@2026!',
  security: process.env.SEED_SECURITY_PASSWORD || 'Security@2026!',
  admin: process.env.SEED_ADMIN_PASSWORD || 'Admin@2026!',
};

async function hashPwd(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

async function main() {
  console.log('Bootstrapping CampusPass institutional configuration (no mock student/outpass data)...');

  const deptCSE = await prisma.department.upsert({
    where: { code: 'CSE' },
    update: {},
    create: { code: 'CSE', name: 'Computer Science & Engineering' },
  });
  const deptECE = await prisma.department.upsert({
    where: { code: 'ECE' },
    update: {},
    create: { code: 'ECE', name: 'Electronics & Communication Engineering' },
  });
  const deptMECH = await prisma.department.upsert({
    where: { code: 'ME' },
    update: {},
    create: { code: 'ME', name: 'Mechanical Engineering' },
  });

  const hostelCodes = ['A-BLOCK', 'B-BLOCK', 'C-BLOCK', 'D-BLOCK', 'I-BLOCK', 'J-BLOCK'];
  const hostelBlocks = [];
  for (const code of hostelCodes) {
    const block = await prisma.hostelBlock.upsert({
      where: { code },
      update: { isActive: true, deletedAt: null },
      create: {
        code,
        name: `Hostel ${code}`,
        totalFloors: 4,
        curfewTime: '21:00',
        isActive: true,
      },
    });
    hostelBlocks.push(block);
  }

  const mainGate = await prisma.gate.upsert({
    where: { code: 'GATE-1' },
    update: {},
    create: { code: 'GATE-1', name: 'Main Campus Gate', location: 'South Highway Entrance' },
  });
  await prisma.gate.upsert({
    where: { code: 'GATE-2' },
    update: {},
    create: { code: 'GATE-2', name: 'Academic East Gate', location: 'Hostel Avenue' },
  });

  const adminUser = await prisma.user.upsert({
    where: { email: 'admin@campuspass.example.edu' },
    update: {},
    create: {
      email: 'admin@campuspass.example.edu',
      phone: '9000000001',
      passwordHash: await hashPwd(SEED_PASSWORDS.admin),
      fullName: 'Chief Administrator',
      role: 'ADMIN',
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  const wardenUser = await prisma.user.upsert({
    where: { email: 'warden.bh1@campuspass.example.edu' },
    update: {},
    create: {
      email: 'warden.bh1@campuspass.example.edu',
      phone: '9000000002',
      passwordHash: await hashPwd(SEED_PASSWORDS.warden),
      fullName: 'Hostel Warden (BH-1)',
      role: 'WARDEN',
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  const securityUser = await prisma.user.upsert({
    where: { email: 'security.gate1@campuspass.example.edu' },
    update: {},
    create: {
      email: 'security.gate1@campuspass.example.edu',
      phone: '9000000003',
      passwordHash: await hashPwd(SEED_PASSWORDS.security),
      fullName: 'Gate Security Officer',
      role: 'SECURITY',
      isActive: true,
      emailVerifiedAt: new Date(),
    },
  });

  await prisma.staff.upsert({
    where: { userId: adminUser.id },
    update: {},
    create: {
      userId: adminUser.id,
      employeeCode: 'ADM-001',
      designation: 'Chief System Administrator',
      department: 'Administration',
    },
  });

  const wardenStaff = await prisma.staff.upsert({
    where: { userId: wardenUser.id },
    update: {},
    create: {
      userId: wardenUser.id,
      employeeCode: 'WRD-101',
      designation: 'Hostel Warden',
      department: 'Hostel Administration',
      shiftInfo: '08:00 - 20:00',
      isOnDuty: true,
      dutyUpdatedAt: new Date(),
      dutyNote: 'Initial default shift',
    },
  });

  const securityStaff = await prisma.staff.upsert({
    where: { userId: securityUser.id },
    update: {},
    create: {
      userId: securityUser.id,
      employeeCode: 'SEC-201',
      designation: 'Senior Gate Security Officer',
      department: 'Campus Security',
      shiftInfo: 'Morning Shift (06:00 - 14:00)',
    },
  });

  for (const block of hostelBlocks) {
    if (!(await prisma.staffAssignment.findFirst({ where: { staffId: wardenStaff.id, hostelBlockId: block.id } }))) {
      await prisma.staffAssignment.create({
        data: { staffId: wardenStaff.id, hostelBlockId: block.id, roleLabel: 'PRIMARY_WARDEN', isPrimary: true },
      });
    }
  }

  if (!(await prisma.staffAssignment.findFirst({ where: { staffId: securityStaff.id, gateId: mainGate.id } }))) {
    await prisma.staffAssignment.create({
      data: { staffId: securityStaff.id, gateId: mainGate.id, roleLabel: 'GATE_OFFICER', isPrimary: true },
    });
  }

  const defaultSettings = [
    {
      key: 'institution_name',
      category: 'GENERAL',
      value: { name: 'RGUKT Ongole', shortCode: 'RGUKT-O', timezone: 'Asia/Kolkata' },
      description: 'Institution display identity and timezone',
    },
    {
      key: 'parent_approval_policy',
      category: 'OUTPASS_RULES',
      value: { timeoutHours: 12, reminderAfterHours: 4, autoApproveOnTimeout: false },
      description: 'Legacy approval policy setting',
    },
    {
      key: 'curfew_policy',
      category: 'OUTPASS_RULES',
      value: { defaultCurfew: '21:00', dayPassMaxHours: 10, requireParentForAll: false },
      description: 'Default campus curfew and outing limits',
    },
    {
      key: 'emergency_policy',
      category: 'SECURITY',
      value: { allowWardenOverride: true, requireAuditReason: true, notifyParentsImmediately: false },
      description: 'Emergency outpass override governance policy',
    },
  ];

  for (const s of defaultSettings) {
    await prisma.institutionSetting.upsert({
      where: { key: s.key },
      update: {},
      create: { ...s, updatedById: adminUser.id },
    });
  }

  console.log(`Bootstrap completed cleanly (${deptCSE.code}, ${deptECE.code}, ${deptMECH.code}). Provision real O22/S22/R22/N22 students via Admin portal or CSV import.`);
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

const { z } = require('zod');
const { passwordPolicy } = require('./auth.validators');
const { OUTPASS_CATEGORIES, OUTPASS_STATUSES } = require('./outpass.validators');

const USER_ROLES = ['STUDENT', 'PARENT', 'WARDEN', 'SECURITY', 'ADMIN'];

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150),
  email: z.string().trim().toLowerCase().email().max(255),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/).optional().or(z.literal('')),
  password: passwordPolicy,
  role: z.enum(USER_ROLES),
  // Student fields
  rollNumber: z.string().trim().max(40).optional(),
  departmentId: z.string().uuid().optional().or(z.literal('')),
  departmentName: z.string().trim().max(120).optional(),
  academicYear: z.string().trim().max(20).optional(),
  batch: z.string().trim().max(20).optional(),
  hostelBlockId: z.string().uuid().optional().or(z.literal('')),
  hostelRoomId: z.string().uuid().optional().or(z.literal('')),
  emergencyContact: z.string().trim().max(20).optional(),
  // Staff fields
  employeeCode: z.string().trim().max(40).optional(),
  designation: z.string().trim().max(120).optional(),
  department: z.string().trim().max(120).optional(),
  shiftInfo: z.string().trim().max(100).optional(),
  // Parent fields
  occupation: z.string().trim().max(120).optional(),
});

const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(150).optional(),
  phone: z.string().trim().regex(/^\+?[0-9]{10,15}$/).optional().or(z.literal('')),
  isActive: z.boolean().optional(),
  hostelBlockId: z.string().uuid().nullable().optional(),
  hostelRoomId: z.string().uuid().nullable().optional(),
  academicYear: z.string().trim().max(20).optional(),
  designation: z.string().trim().max(120).optional(),
  shiftInfo: z.string().trim().max(100).optional(),
});

const adminResetPasswordSchema = z.object({
  newPassword: passwordPolicy,
});

const bulkImportStudentsSchema = z.object({
  csv: z.string().min(10, 'CSV data is required').max(2_000_000, 'CSV payload is too large'),
  defaultPassword: passwordPolicy.optional(),
});

const createHostelSchema = z.object({
  code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  genderCategory: z.enum(['MALE', 'FEMALE', 'COED']).optional(),
  totalFloors: z.coerce.number().int().min(1).max(25).default(1),
  curfewTime: z.string().regex(/^\d{2}:\d{2}$/, 'Use HH:MM format').default('21:00'),
});

const updateHostelSchema = createHostelSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const createRoomSchema = z.object({
  roomNumber: z.string().trim().min(1).max(20),
  floorNumber: z.coerce.number().int().min(0).max(25).default(1),
  capacity: z.coerce.number().int().min(1).max(20).default(3),
});

const createGateSchema = z.object({
  code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(120),
  location: z.string().trim().max(255).optional(),
});

const updateGateSchema = createGateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const createDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(20).transform((v) => v.toUpperCase()),
  name: z.string().trim().min(2).max(150),
});

const createStaffAssignmentSchema = z
  .object({
    staffId: z.string().uuid('Select a valid staff member'),
    hostelBlockId: z.string().uuid().optional().nullable(),
    gateId: z.string().uuid().optional().nullable(),
    roleLabel: z.string().trim().max(60).optional(),
    isPrimary: z.boolean().default(true),
  })
  .refine((d) => Boolean(d.hostelBlockId) !== Boolean(d.gateId), {
    message: 'Provide exactly one of hostelBlockId (for wardens) or gateId (for security staff)',
  });

const upsertSettingSchema = z.object({
  value: z.record(z.any()),
  category: z.string().trim().max(50).optional(),
  description: z.string().trim().max(300).optional(),
});

const createHolidaySchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format'),
    description: z.string().trim().max(300).optional(),
  })
  .refine((d) => d.endDate >= d.startDate, {
    path: ['endDate'],
    message: 'End date must be on or after start date',
  });

const reportsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(OUTPASS_STATUSES).optional(),
  category: z.enum(OUTPASS_CATEGORIES).optional(),
  hostelBlockId: z.string().uuid().optional(),
  movementType: z.enum(['EXIT', 'ENTRY']).optional(),
  isSuccess: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
});

const AUTHORITY_ROLES = ['CARETAKER', 'WARDEN', 'ASSOCIATE_DSW', 'DSW'];

const rolePolicySchema = z.object({
  canApprove: z.boolean().optional(),
  canReject: z.boolean().optional(),
  canEscalate: z.boolean().optional(),
  escalationTargets: z.array(z.enum(AUTHORITY_ROLES)).optional(),
  isFinalApprover: z.boolean().optional(),
});

const workflowPolicySchema = z.object({
  initialStage: z.enum(AUTHORITY_ROLES).optional(),
  roles: z.record(z.enum(AUTHORITY_ROLES), rolePolicySchema).optional(),
  categoryOverrides: z
    .record(
      z.enum(OUTPASS_CATEGORIES),
      z.object({
        requireAdditionalApproval: z.boolean().optional(),
        finalApproverRoles: z.array(z.enum(AUTHORITY_ROLES)).optional(),
      })
    )
    .optional(),
  allowWardenSelfDutyUpdate: z.boolean().optional(),
});

const responsibleAuthoritiesSchema = z.object({
  boysWardenStaffId: z.string().uuid().nullable().optional().or(z.literal('')),
  girlsWardenStaffId: z.string().uuid().nullable().optional().or(z.literal('')),
  associateDswStaffId: z.string().uuid().nullable().optional().or(z.literal('')),
  dswStaffId: z.string().uuid().nullable().optional().or(z.literal('')),
});

module.exports = {
  createUserSchema,
  updateUserSchema,
  adminResetPasswordSchema,
  bulkImportStudentsSchema,
  createHostelSchema,
  updateHostelSchema,
  createRoomSchema,
  createGateSchema,
  updateGateSchema,
  createDepartmentSchema,
  createStaffAssignmentSchema,
  upsertSettingSchema,
  createHolidaySchema,
  workflowPolicySchema,
  responsibleAuthoritiesSchema,
  reportsQuerySchema,
};

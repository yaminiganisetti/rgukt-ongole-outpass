const { z } = require('zod');

const passwordPolicy = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

const STUDENT_ID_PREFIX_REGEX = /^(o22|s22|r22|n22)/i;
const STUDENT_ID_FULL_REGEX = /^(o22|s22|r22|n22)[a-z0-9]+$/i;

const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(255);

const loginIdentifierSchema = z.string().trim().min(3, 'Enter your College ID or email address').max(255);

const loginSchema = z
  .object({
    email: emailSchema.optional(),
    identifier: loginIdentifierSchema.optional(),
    password: z.string().min(1, 'Password is required').max(128),
    portalRole: z.enum(['STUDENT', 'WARDEN', 'SECURITY', 'ADMIN']).optional(),
  })
  .refine((data) => Boolean(data.identifier || data.email), {
    path: ['identifier'],
    message: 'College ID or email address is required',
  });

const ACADEMIC_YEARS = ['PUC-1', 'PUC-2', 'E1', 'E2', 'E3', 'E4'];

const registerStudentSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  rollNumber: z
    .string()
    .trim()
    .min(4, 'College ID is required')
    .max(40)
    .regex(STUDENT_ID_FULL_REGEX, 'College ID must start with O22, S22, R22, or N22'),
  email: emailSchema.optional().or(z.literal('')),
  password: passwordPolicy,
  academicYear: z.enum(ACADEMIC_YEARS).optional().default('E1'),
  hostelBlockId: z.string().uuid('Select a valid hostel block').optional().or(z.literal('')),
  emergencyContact: z
    .string()
    .trim()
    .regex(/^\+?[0-9]{10,15}$/, 'Enter a valid 10-digit phone number')
    .optional()
    .or(z.literal('')),
});

const forgotPasswordSchema = z.object({ email: emailSchema });

const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Reset token is required').max(256),
  newPassword: passwordPolicy,
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: passwordPolicy,
});

const uuidParamSchema = z.object({ id: z.string().uuid('Invalid identifier format') });

const updateUserStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().trim().max(250).optional(),
});

const adminUsersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  role: z.enum(['STUDENT', 'PARENT', 'WARDEN', 'SECURITY', 'ADMIN']).optional(),
  isActive: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  search: z.string().trim().max(120).optional(),
});

module.exports = {
  STUDENT_ID_PREFIX_REGEX,
  STUDENT_ID_FULL_REGEX,
  passwordPolicy,
  loginSchema,
  registerStudentSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  uuidParamSchema,
  updateUserStatusSchema,
  adminUsersQuerySchema,
};

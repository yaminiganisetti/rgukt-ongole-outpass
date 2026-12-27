const { z } = require('zod');

const passwordPolicy = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password must not exceed 128 characters')
  .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
  .regex(/[a-z]/, 'Password must contain at least one lowercase letter')
  .regex(/[0-9]/, 'Password must contain at least one number')
  .regex(/[^A-Za-z0-9]/, 'Password must contain at least one special character');

// Accepts all RGUKT batches across O/S/R/N/B campuses (Ongole, Srikakulam, RK Valley, Nuzvid, Basar)
const STUDENT_ID_PREFIX_REGEX = /^[osrnb]\d{2}/i;
const STUDENT_ID_FULL_REGEX = /^[osrnb]\d{2}[a-z0-9]+$/i;
const STUDENT_EMAIL_REGEX = /^[osrnb]\d{2}[a-z0-9]+@rguktong\.ac\.in$/i;
const PHONE_REGEX = /^\+?[0-9]{10,15}$/;

const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address').max(255);

const loginIdentifierSchema = z.string().trim().min(3, 'Enter your College ID, email, or phone number').max(255);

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

const googleLoginSchema = z.object({
  credential: z.string().trim().min(20, 'Google credential is required').max(4096),
  portalRole: z.enum(['STUDENT', 'WARDEN', 'SECURITY', 'ADMIN']).optional(),
});

const googleExchangeSchema = z.object({
  code: z.string().trim().min(20, 'Google sign-in code is required').max(256),
  portalRole: z.enum(['STUDENT', 'WARDEN', 'SECURITY', 'ADMIN']).optional(),
});

const ACADEMIC_YEARS = ['PUC-1', 'PUC-2', 'E1', 'E2', 'E3', 'E4'];
const MAX_DOC_DATA_URL_LENGTH = 1_200_000;
const documentImageSchema = z
  .string()
  .trim()
  .max(MAX_DOC_DATA_URL_LENGTH, 'Image is too large (max ~900 KB after compression)')
  .regex(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload a valid JPG, PNG, or WebP image');

const registerStudentSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(150),
    rollNumber: z
      .string()
      .trim()
      .min(4, 'Student ID is required')
      .max(40)
      .regex(STUDENT_ID_FULL_REGEX, 'Enter a valid RGUKT Student ID (e.g. O220001, O230001, S210001)'),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .min(1, 'College email is required')
      .regex(STUDENT_EMAIL_REGEX, 'Use your official email format: studentid@rguktong.ac.in')
      .max(255),
    password: passwordPolicy,
    academicYear: z.enum(ACADEMIC_YEARS).optional().default('E1'),
    gender: z.enum(['MALE', 'FEMALE']).optional(),
    hostelBlockId: z.string().uuid('Select a valid hostel block').optional().or(z.literal('')),
    roomNumber: z.string().trim().max(20, 'Room number is too long').optional().or(z.literal('')),
    emergencyContact: z
      .string()
      .trim()
      .regex(PHONE_REGEX, 'Enter a valid 10-digit phone number')
      .optional()
      .or(z.literal('')),
    idCardFrontUrl: documentImageSchema.optional().or(z.literal('')),
    idCardBackUrl: documentImageSchema.optional().or(z.literal('')),
    undertakingLetterUrl: documentImageSchema.optional().or(z.literal('')),
    extractedIdPhones: z.array(z.string().trim().regex(PHONE_REGEX, 'Invalid phone number')).max(20).optional(),
    extractedUndertakingPhones: z.array(z.string().trim().regex(PHONE_REGEX, 'Invalid phone number')).max(20).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.gender === 'FEMALE' && !data.undertakingLetterUrl) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['undertakingLetterUrl'],
        message: 'Female students must upload the undertaking letter',
      });
    }
  });

const registerStaffSchema = z.object({
  role: z.enum(['WARDEN', 'SECURITY'], {
    errorMap: () => ({ message: 'Select Warden or Security role' }),
  }),
  fullName: z.string().trim().min(2, 'Full name is required').max(150),
  email: emailSchema,
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[\s\-()]/g, ''))
    .refine((v) => PHONE_REGEX.test(v), 'Enter a valid 10-digit phone number'),
  employeeCode: z.string().trim().max(40).optional().or(z.literal('')),
  designation: z.string().trim().max(120).optional().or(z.literal('')),
  hostelBlockId: z.string().uuid('Select a valid hostel block').optional().or(z.literal('')),
  gateId: z.string().uuid('Select a valid gate').optional().or(z.literal('')),
  password: passwordPolicy,
});

const MAX_SCAN_DATA_URL_LENGTH = 2_400_000;
const scanImageSchema = z
  .string()
  .trim()
  .max(MAX_SCAN_DATA_URL_LENGTH, 'Scan image is too large')
  .regex(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload a valid JPG, PNG, or WebP image');

const scanDocumentSchema = z.object({
  imageDataUrl: scanImageSchema,
  enhancedImageDataUrl: scanImageSchema.optional().or(z.literal('')),
  side: z.enum(['front', 'back', 'undertaking']),
  expectedRollNumber: z.string().trim().max(40).optional().or(z.literal('')),
  expectedFullName: z.string().trim().max(150).optional().or(z.literal('')),
});

const forgotPasswordSchema = z
  .object({
    email: emailSchema.optional(),
    identifier: z.string().trim().min(1, 'Enter your registered email or phone number').max(255).optional(),
  })
  .refine(
    (data) => {
      const raw = (data.identifier || data.email || '').trim();
      if (!raw) return false;
      if (raw.includes('@')) return z.string().email().safeParse(raw).success;
      return PHONE_REGEX.test(raw.replace(/[\s\-()]/g, ''));
    },
    { message: 'Enter a valid registered email address or 10-digit phone number' }
  );

const verifyResetOtpSchema = z
  .object({
    email: emailSchema.optional(),
    identifier: z.string().trim().min(1).max(255).optional(),
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
  })
  .refine((data) => Boolean(data.email || data.identifier), {
    message: 'Enter your registered email or phone number',
  });

const resetPasswordSchema = z
  .object({
    token: z.string().trim().min(20, 'Reset token is required').max(256).optional(),
    email: emailSchema.optional(),
    identifier: z.string().trim().min(1).max(255).optional(),
    otp: z
      .string()
      .trim()
      .regex(/^\d{6}$/, 'Enter the 6-digit OTP')
      .optional(),
    newPassword: passwordPolicy,
  })
  .refine(
    (data) => Boolean(data.token || ((data.email || data.identifier) && data.otp)),
    { message: 'Provide either a valid reset token or your registered email/phone with the 6-digit OTP' }
  );

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: passwordPolicy,
});

const updateMyProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required').max(150).optional(),
  phone: z
    .string()
    .trim()
    .refine(
      (v) => v === '' || PHONE_REGEX.test(v.replace(/[\s\-()]/g, '')),
      'Enter a valid 10-digit phone number'
    )
    .optional(),
  designation: z.string().trim().min(2, 'Designation is required').max(120).optional(),
  department: z.string().trim().max(120).optional(),
  shiftInfo: z.string().trim().max(100).optional(),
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
  STUDENT_EMAIL_REGEX,
  PHONE_REGEX,
  passwordPolicy,
  loginSchema,
  googleLoginSchema,
  googleExchangeSchema,
  registerStudentSchema,
  registerStaffSchema,
  scanDocumentSchema,
  forgotPasswordSchema,
  verifyResetOtpSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateMyProfileSchema,
  uuidParamSchema,
  updateUserStatusSchema,
  adminUsersQuerySchema,
};

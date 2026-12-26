const { z } = require('zod');

const OUTPASS_CATEGORIES = [
  'DAY_PASS',
  'OVERNIGHT_PASS',
  'WEEKEND_PASS',
  'EMERGENCY_PASS',
  'MEDICAL_PASS',
  'OFFICIAL_COLLEGE_DUTY',
];

const OUTPASS_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'CARETAKER_PENDING',
  'PARENT_PENDING',
  'PARENT_TIMEOUT',
  'WARDEN_PENDING',
  'ASSOCIATE_DSW_PENDING',
  'DSW_PENDING',
  'APPROVED',
  'QR_GENERATED',
  'REJECTED',
  'CANCELLED',
  'OUTSIDE_CAMPUS',
  'OVERDUE',
  'RETURNED',
  'COMPLETED',
  'EXPIRED',
];

const phoneSchema = z
  .string()
  .trim()
  .regex(/^\+?[0-9]{10,15}$/, 'Enter a valid 10 to 15 digit contact number');

const MAX_ID_CARD_DATA_URL_LENGTH = 1_200_000; // ~900 KB binary image after base64 encoding
const idCardImageSchema = z
  .string()
  .trim()
  .max(MAX_ID_CARD_DATA_URL_LENGTH, 'ID card image is too large (max ~900 KB after compression)')
  .regex(/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Upload a valid JPG, PNG, or WebP image');

const createOutpassSchema = z
  .object({
    category: z.enum(OUTPASS_CATEGORIES, {
      errorMap: () => ({ message: 'Select a valid outpass category' }),
    }),
    reason: z
      .string()
      .trim()
      .min(10, 'Reason must be at least 10 characters')
      .max(600, 'Reason must not exceed 600 characters'),
    destination: z
      .string()
      .trim()
      .min(3, 'Destination must be at least 3 characters')
      .max(200, 'Destination must not exceed 200 characters')
      .refine((v) => /[A-Za-z]/.test(v), 'Destination must contain a valid place name'),
    departureAt: z.string().datetime({ offset: true, message: 'Provide a valid departure date and time' }),
    expectedReturnAt: z
      .string()
      .datetime({ offset: true, message: 'Provide a valid expected return date and time' }),
    emergencyContact: phoneSchema.optional().or(z.literal('')),
    idCardFrontUrl: idCardImageSchema.optional().nullable(),
    idCardBackUrl: idCardImageSchema.optional().nullable(),
    remarks: z.string().trim().max(500, 'Remarks must not exceed 500 characters').optional().nullable(),
  })
  .superRefine((data, ctx) => {
    const dep = new Date(data.departureAt);
    const ret = new Date(data.expectedReturnAt);
    if (Number.isNaN(dep.getTime()) || Number.isNaN(ret.getTime())) return;
    if (ret <= dep) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['expectedReturnAt'],
        message: 'Expected return must be after departure time',
      });
    }
  });

const listMyOutpassesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  scope: z.enum(['all', 'pending', 'active', 'history']).default('all'),
  status: z.enum(OUTPASS_STATUSES).optional(),
  category: z.enum(OUTPASS_CATEGORIES).optional(),
  search: z.string().trim().max(100).optional(),
});

const cancelOutpassSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(5, 'Please provide a brief cancellation reason (at least 5 characters)')
    .max(300, 'Cancellation reason must not exceed 300 characters')
    .optional(),
});

const requestExtensionSchema = z.object({
  requestedReturnAt: z
    .string()
    .datetime({ offset: true, message: 'Provide a valid requested return date and time' }),
  reason: z
    .string()
    .trim()
    .min(10, 'Extension reason must be at least 10 characters')
    .max(400, 'Extension reason must not exceed 400 characters'),
});

const updateStudentProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(150).optional(),
  academicYear: z.enum(['PUC-1', 'PUC-2', 'E1', 'E2', 'E3', 'E4']).optional(),
  departmentName: z.string().trim().min(2).max(120).optional(),
  hostelBlockId: z.string().uuid('Select a valid hostel block').optional().or(z.literal('')).nullable(),
  roomNumber: z.string().trim().max(20, 'Room number is too long').optional().or(z.literal('')).nullable(),
  emergencyContact: phoneSchema.optional().or(z.literal('')),
  homeAddress: z
    .string()
    .trim()
    .max(500, 'Home address must not exceed 500 characters')
    .optional()
    .or(z.literal('')),
  idCardFrontUrl: idCardImageSchema.optional().or(z.literal('')),
  idCardBackUrl: idCardImageSchema.optional().or(z.literal('')),
  undertakingLetterUrl: idCardImageSchema.optional().or(z.literal('')),
  extractedIdPhones: z.array(z.string().trim().regex(/^\+?[0-9]{10,15}$/)).max(20).optional(),
  extractedUndertakingPhones: z.array(z.string().trim().regex(/^\+?[0-9]{10,15}$/)).max(20).optional(),
});

const listNotificationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  unreadOnly: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
});

module.exports = {
  OUTPASS_CATEGORIES,
  OUTPASS_STATUSES,
  createOutpassSchema,
  listMyOutpassesQuerySchema,
  cancelOutpassSchema,
  requestExtensionSchema,
  updateStudentProfileSchema,
  listNotificationsQuerySchema,
};

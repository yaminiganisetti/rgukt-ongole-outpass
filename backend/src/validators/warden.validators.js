const { z } = require('zod');
const { OUTPASS_CATEGORIES, OUTPASS_STATUSES } = require('./outpass.validators');

const wardenRequestsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
  scope: z
    .enum(['all', 'pending', 'unassigned', 'approved', 'rejected', 'active', 'outside', 'overdue', 'emergency'])
    .default('all'),
  status: z.enum(OUTPASS_STATUSES).optional(),
  category: z.enum(OUTPASS_CATEGORIES).optional(),
  hostelBlockId: z.string().uuid().optional(),
  search: z.string().trim().max(120).optional(),
});

const wardenDecisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    remarks: z.string().trim().max(600, 'Remarks must not exceed 600 characters').optional(),
    isEmergencyOverride: z.boolean().optional().default(false),
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECTED' && (!data.remarks || data.remarks.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'Rejection remarks are required (at least 5 characters)',
      });
    }
    if (data.isEmergencyOverride && (!data.remarks || data.remarks.length < 10)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'Emergency override requires a detailed audit justification (at least 10 characters)',
      });
    }
  });

const wardenExtensionDecisionSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    remarks: z.string().trim().max(500).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.decision === 'REJECTED' && (!data.remarks || data.remarks.length < 5)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['remarks'],
        message: 'Rejection remarks are required (at least 5 characters)',
      });
    }
  });

const wardenReportQuerySchema = z.object({
  scope: z
    .enum(['all', 'pending', 'unassigned', 'approved', 'rejected', 'active', 'outside', 'overdue', 'emergency'])
    .default('all'),
  category: z.enum(OUTPASS_CATEGORIES).optional(),
  hostelBlockId: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

const wardenDutyUpdateSchema = z
  .object({
    isOnDuty: z.boolean(),
    note: z.string().trim().max(200, 'Duty note must not exceed 200 characters').optional().nullable(),
    dutyStartsAt: z.string().datetime({ offset: true }).optional().nullable(),
    dutyEndsAt: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    if (data.isOnDuty && (data.dutyStartsAt || data.dutyEndsAt)) {
      if (!data.dutyStartsAt || !data.dutyEndsAt) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dutyEndsAt'],
          message: 'Provide both start time and end duty time',
        });
        return;
      }
      const start = new Date(data.dutyStartsAt);
      const end = new Date(data.dutyEndsAt);
      if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dutyEndsAt'],
          message: 'End duty time must be after start time',
        });
      }
    }
  });

const wardenEscalateSchema = z.object({
  targetAuthority: z.enum(['WARDEN', 'ASSOCIATE_DSW', 'DSW']).optional(),
  remarks: z
    .string()
    .trim()
    .min(5, 'Please provide a reason (at least 5 characters) for escalation')
    .max(600, 'Remarks must not exceed 600 characters'),
});

const wardenSavePhonesSchema = z.object({
  extractedIdPhones: z.array(z.string().trim().regex(/^\+?[0-9]{10,15}$/)).max(20).optional(),
  extractedUndertakingPhones: z.array(z.string().trim().regex(/^\+?[0-9]{10,15}$/)).max(20).optional(),
});

module.exports = {
  wardenRequestsQuerySchema,
  wardenDecisionSchema,
  wardenExtensionDecisionSchema,
  wardenReportQuerySchema,
  wardenDutyUpdateSchema,
  wardenEscalateSchema,
  wardenSavePhonesSchema,
};

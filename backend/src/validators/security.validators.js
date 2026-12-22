const { z } = require('zod');

const scanActionSchema = z.object({
  qrToken: z
    .string()
    .trim()
    .min(10, 'Scan or enter a valid QR pass token')
    .max(256, 'QR token exceeds maximum allowed length'),
  movementType: z.enum(['EXIT', 'ENTRY']),
  gateId: z.string().uuid('Invalid gate ID').optional(),
  remarks: z.string().trim().max(300).optional(),
});

const verifyTokenSchema = z.object({
  qrToken: z
    .string()
    .trim()
    .min(10, 'Scan or enter a valid QR pass token')
    .max(256, 'QR token exceeds maximum allowed length'),
});

const movementHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  movementType: z.enum(['EXIT', 'ENTRY']).optional(),
  isSuccess: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  gateId: z.string().uuid().optional(),
  search: z.string().trim().max(100).optional(),
});

module.exports = {
  scanActionSchema,
  verifyTokenSchema,
  movementHistoryQuerySchema,
};

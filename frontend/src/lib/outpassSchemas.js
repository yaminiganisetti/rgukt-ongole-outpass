import { z } from 'zod';

export const OUTPASS_CATEGORY_OPTIONS = [
  { value: 'OVERNIGHT_PASS', label: 'Going to Home' },
  { value: 'DAY_PASS', label: 'General Outing' },
  { value: 'EMERGENCY_PASS', label: 'Emergency' },
];

const phoneRegex = /^\+?[0-9]{10,15}$/;

export function combineLocalDateTimeToISO(dateStr, timeStr) {
  if (!dateStr || !timeStr) return null;
  // Treat date/time inputs as Asia/Kolkata (+05:30) wall clock for consistent campus rules
  const isoCandidate = `${dateStr}T${timeStr}:00+05:30`;
  const d = new Date(isoCandidate);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

export const applyOutpassSchema = z
  .object({
    category: z.enum([
      'DAY_PASS',
      'OVERNIGHT_PASS',
      'WEEKEND_PASS',
      'EMERGENCY_PASS',
      'MEDICAL_PASS',
      'OFFICIAL_COLLEGE_DUTY',
    ]),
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
      .refine((v) => /[A-Za-z]/.test(v), 'Enter a valid destination name'),
    departureDate: z.string().min(1, 'Departure date is required'),
    departureTime: z.string().min(1, 'Departure time is required'),
    emergencyContact: z
      .string()
      .trim()
      .regex(phoneRegex, 'Enter a valid 10 to 15 digit phone number'),
    remarks: z.string().trim().max(500, 'Remarks must not exceed 500 characters').optional(),
  })
  .superRefine((data, ctx) => {
    const depIso = combineLocalDateTimeToISO(data.departureDate, data.departureTime);
    if (!depIso) {
      ctx.addIssue({ code: 'custom', path: ['departureDate'], message: 'Invalid departure date/time' });
      return;
    }
    const dep = new Date(depIso);
    const isEmergency = data.category === 'EMERGENCY_PASS' || data.category === 'MEDICAL_PASS';
    if (!isEmergency && dep < new Date(Date.now() - 15 * 60 * 1000)) {
      ctx.addIssue({
        code: 'custom',
        path: ['departureDate'],
        message: 'Departure cannot be in the past',
      });
    }
  });

export const extensionSchema = z.object({
  returnDate: z.string().min(1, 'New return date is required'),
  returnTime: z.string().min(1, 'New return time is required'),
  reason: z
    .string()
    .trim()
    .min(10, 'Provide at least 10 characters explaining the extension')
    .max(400, 'Reason must not exceed 400 characters'),
});

export const contactProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'Enter your full name').max(150),
  academicYear: z.enum(['PUC-1', 'PUC-2', 'E1', 'E2', 'E3', 'E4']),
  departmentName: z.string().trim().min(2, 'Enter your department').max(120),
  hostelBlockId: z.string().optional().or(z.literal('')),
  roomNumber: z.string().trim().max(20, 'Room number is too long').optional().or(z.literal('')),
  emergencyContact: z
    .string()
    .trim()
    .refine((v) => v === '' || phoneRegex.test(v), 'Enter a valid 10 to 15 digit phone number'),
  homeAddress: z
    .string()
    .trim()
    .max(500, 'Home address must not exceed 500 characters')
    .optional()
    .or(z.literal('')),
});

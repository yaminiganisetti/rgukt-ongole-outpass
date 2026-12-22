import { z } from 'zod';

export const OUTPASS_CATEGORY_OPTIONS = [
  { value: 'OVERNIGHT_PASS', label: 'Going to Home', hint: 'Multi-day or overnight home visit' },
  { value: 'DAY_PASS', label: 'General Outing', hint: 'Same-day outing returning before hostel curfew' },
  { value: 'EMERGENCY_PASS', label: 'Emergency', hint: 'Urgent medical or family emergency' },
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
    returnDate: z.string().min(1, 'Expected return date is required'),
    returnTime: z.string().min(1, 'Expected return time is required'),
    emergencyContact: z
      .string()
      .trim()
      .regex(phoneRegex, 'Enter a valid 10 to 15 digit phone number'),
    remarks: z.string().trim().max(500, 'Remarks must not exceed 500 characters').optional(),
  })
  .superRefine((data, ctx) => {
    const depIso = combineLocalDateTimeToISO(data.departureDate, data.departureTime);
    const retIso = combineLocalDateTimeToISO(data.returnDate, data.returnTime);
    if (!depIso) {
      ctx.addIssue({ code: 'custom', path: ['departureDate'], message: 'Invalid departure date/time' });
      return;
    }
    if (!retIso) {
      ctx.addIssue({ code: 'custom', path: ['returnDate'], message: 'Invalid return date/time' });
      return;
    }
    const dep = new Date(depIso);
    const ret = new Date(retIso);
    if (ret <= dep) {
      ctx.addIssue({
        code: 'custom',
        path: ['returnTime'],
        message: 'Expected return must be after departure time',
      });
    }
    const isEmergency = data.category === 'EMERGENCY_PASS' || data.category === 'MEDICAL_PASS';
    if (!isEmergency && dep < new Date(Date.now() - 15 * 60 * 1000)) {
      ctx.addIssue({
        code: 'custom',
        path: ['departureDate'],
        message: 'Departure cannot be in the past',
      });
    }
    if (data.category === 'DAY_PASS' && data.departureDate !== data.returnDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['returnDate'],
        message: 'Day Pass must start and return on the same day',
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
  emergencyContact: z
    .string()
    .trim()
    .regex(phoneRegex, 'Enter a valid 10 to 15 digit phone number'),
  homeAddress: z
    .string()
    .trim()
    .min(5, 'Home address must be at least 5 characters')
    .max(500, 'Home address must not exceed 500 characters'),
});

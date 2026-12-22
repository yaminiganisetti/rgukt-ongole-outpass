import { z } from 'zod';

export const passwordPolicy = z
  .string()
  .min(8, 'Must be at least 8 characters')
  .max(128, 'Must not exceed 128 characters')
  .regex(/[A-Z]/, 'Include at least one uppercase letter')
  .regex(/[a-z]/, 'Include at least one lowercase letter')
  .regex(/[0-9]/, 'Include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Include at least one special character');

export const STUDENT_ID_PREFIX_REGEX = /^(o22|s22|r22|n22)/i;
export const STUDENT_ID_FULL_REGEX = /^(o22|s22|r22|n22)[a-z0-9]+$/i;

export const loginSchema = z.object({
  identifier: z.string().trim().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

export const studentLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(4, 'Enter your College ID (e.g. O220001) or RGUKT email')
    .refine(
      (val) => {
        if (val.includes('@')) {
          const emailOk = z.string().email().safeParse(val).success;
          const localPart = val.split('@')[0] || '';
          return emailOk && STUDENT_ID_PREFIX_REGEX.test(localPart);
        }
        return STUDENT_ID_FULL_REGEX.test(val);
      },
      { message: 'Student College ID must start with O22, S22, R22, or N22' }
    ),
  password: z.string().min(1, 'Password is required'),
});

export const ACADEMIC_YEAR_OPTIONS = ['PUC-1', 'PUC-2', 'E1', 'E2', 'E3', 'E4'];

export const registerStudentSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(150),
    rollNumber: z
      .string()
      .trim()
      .min(4, 'Enter your College ID (e.g. O220001)')
      .max(40)
      .regex(STUDENT_ID_FULL_REGEX, 'College ID must start with O22, S22, R22, or N22'),
    email: z.string().trim().email('Enter a valid email address').optional().or(z.literal('')),
    academicYear: z.enum(ACADEMIC_YEAR_OPTIONS, { errorMap: () => ({ message: 'Select your year' }) }),
    hostelBlockId: z.string().optional().or(z.literal('')),
    emergencyContact: z
      .string()
      .trim()
      .regex(/^\+?[0-9]{10,15}$/, 'Enter a valid 10-digit phone number')
      .optional()
      .or(z.literal('')),
    password: passwordPolicy,
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

export const resetPasswordSchema = z
  .object({
    newPassword: passwordPolicy,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordPolicy,
    confirmPassword: z.string().min(1, 'Please confirm your new password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

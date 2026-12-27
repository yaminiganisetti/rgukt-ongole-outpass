import { z } from 'zod';

export const passwordPolicy = z
  .string()
  .min(8, 'Must be at least 8 characters')
  .max(128, 'Must not exceed 128 characters')
  .regex(/[A-Z]/, 'Include at least one uppercase letter')
  .regex(/[a-z]/, 'Include at least one lowercase letter')
  .regex(/[0-9]/, 'Include at least one number')
  .regex(/[^A-Za-z0-9]/, 'Include at least one special character');

// Accepts all RGUKT batches across O/S/R/N/B campuses (Ongole, Srikakulam, RK Valley, Nuzvid, Basar)
export const STUDENT_ID_PREFIX_REGEX = /^[osrnb]\d{2}/i;
export const STUDENT_ID_FULL_REGEX = /^[osrnb]\d{2}[a-z0-9]+$/i;
export const STUDENT_EMAIL_REGEX = /^[osrnb]\d{2}[a-z0-9]+@rguktong\.ac\.in$/i;
export const PHONE_REGEX = /^\+?[0-9]{10,15}$/;

export const loginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your email or phone number')
    .refine(
      (val) => {
        if (val.includes('@')) return z.string().email().safeParse(val).success;
        const compact = val.replace(/[\s\-()]/g, '');
        return PHONE_REGEX.test(compact);
      },
      { message: 'Enter a valid email address or 10-digit phone number' }
    ),
  password: z.string().min(1, 'Password is required'),
});

export const studentLoginSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(4, 'Enter your Student ID (e.g. O220001) or studentid@rguktong.ac.in')
    .refine(
      (val) => {
        if (val.includes('@')) return STUDENT_EMAIL_REGEX.test(val);
        return STUDENT_ID_FULL_REGEX.test(val);
      },
      { message: 'Use your RGUKT Student ID (any batch) or studentid@rguktong.ac.in email' }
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
      .min(4, 'Enter your Student ID (e.g. O220001)')
      .max(40)
      .regex(STUDENT_ID_FULL_REGEX, 'Enter a valid RGUKT Student ID (e.g. O210001, O220001, O230001)'),
    email: z
      .string()
      .trim()
      .min(1, 'College email is required')
      .regex(STUDENT_EMAIL_REGEX, 'Use your official college email: studentid@rguktong.ac.in'),
    academicYear: z.enum(ACADEMIC_YEAR_OPTIONS, { errorMap: () => ({ message: 'Select your year' }) }),
    gender: z.enum(['MALE', 'FEMALE'], { errorMap: () => ({ message: 'Select your gender' }) }),
    hostelBlockId: z.string().trim().min(1, 'Select your hostel block'),
    roomNumber: z.string().trim().min(1, 'Enter your hostel room number').max(20, 'Room number is too long'),
    emergencyContact: z
      .string()
      .trim()
      .min(1, 'Parent phone number is required')
      .regex(PHONE_REGEX, 'Enter a valid 10-digit phone number'),
    password: passwordPolicy,
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const registerStaffSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Enter your full name').max(150),
    email: z.string().trim().email('Enter a valid email address').max(255),
    phone: z
      .string()
      .trim()
      .refine((v) => PHONE_REGEX.test(v.replace(/[\s\-()]/g, '')), 'Enter a valid 10-digit phone number'),
    password: passwordPolicy,
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

export const forgotPasswordSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(1, 'Enter your registered email or phone number')
    .refine(
      (val) => {
        if (val.includes('@')) return z.string().email().safeParse(val).success;
        return PHONE_REGEX.test(val.replace(/[\s\-()]/g, ''));
      },
      { message: 'Enter a valid email address or 10-digit phone number' }
    ),
});

export const verifyOtpSchema = z.object({
  otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
});

export const resetPasswordOtpSchema = z
  .object({
    otp: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit OTP'),
    newPassword: passwordPolicy,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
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

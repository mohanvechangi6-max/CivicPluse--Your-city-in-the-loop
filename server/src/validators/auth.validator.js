import { z } from 'zod';

const passwordPattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;
const passwordErrorMessage =
  'Password must be at least 8 characters long and contain at least one uppercase letter, one lowercase letter, one number, and one special character (@$!%*?&)';

export const registerSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().email('Invalid email address').toLowerCase().trim(),
    password: z.string().regex(passwordPattern, passwordErrorMessage),
    phone: z.string().trim().optional().nullable(),
    wardId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ward ObjectId').optional().nullable(),
  }),
});

export const registerOfficerSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().email('Invalid email address').toLowerCase().trim(),
    password: z.string().regex(passwordPattern, passwordErrorMessage),
    phone: z.string().trim().optional().nullable(),
    departmentId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Department ID is required and must be a valid ObjectId'),
    wardId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Ward ID is required and must be a valid ObjectId'),
  }),
});

export const loginSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').toLowerCase().trim(),
    password: z.string().min(1, 'Password is required'),
  }),
});

export const verifyEmailSchema = z.object({
  body: z.object({
    token: z.string().min(10, 'Verification token is required'),
  }),
});

export const resendVerificationSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').toLowerCase().trim(),
  }),
});

export const forgotPasswordSchema = z.object({
  body: z.object({
    email: z.string().email('Invalid email address').toLowerCase().trim(),
  }),
});

export const resetPasswordSchema = z.object({
  body: z.object({
    token: z.string().min(10, 'Reset token is required'),
    newPassword: z.string().regex(passwordPattern, passwordErrorMessage),
  }),
});

export const changePasswordSchema = z.object({
  body: z.object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().regex(passwordPattern, passwordErrorMessage),
  }),
});

export const updateProfileSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Name must be at least 2 characters').max(100).optional(),
    phone: z.string().trim().optional().nullable(),
    wardId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid ward ObjectId').optional().nullable(),
    notificationPrefs: z
      .object({
        email: z.boolean().optional(),
        push: z.boolean().optional(),
        sms: z.boolean().optional(),
      })
      .optional(),
    avatar: z
      .object({
        url: z.string().url(),
        publicId: z.string().optional(),
      })
      .optional(),
    deviceToken: z.string().optional(),
  }),
});

export default {
  registerSchema,
  registerOfficerSchema,
  loginSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateProfileSchema,
};

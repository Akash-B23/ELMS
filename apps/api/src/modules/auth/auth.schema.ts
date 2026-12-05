import { z } from 'zod';

export const registerSchema = z.object({
  organizationSlug: z.string().trim().min(1),
  officialEmail: z.string().trim().email().toLowerCase(),
  employeeId: z.string().trim().min(2).max(64),
  legalName: z.string().trim().min(2).max(160),
  password: z.string().min(8).max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(16),
});

export const activateAccountSchema = z.object({
  token: z.string().trim().min(16),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  organizationSlug: z.string().trim().min(1).optional(),
  identifier: z.string().trim().min(1, 'Email or Employee ID is required'),
  password: z.string().min(1, 'Password is required'),
});

export const mfaChallengeVerifySchema = z.object({
  mfaToken: z.string().trim().min(10),
  code: z.string().trim().regex(/^\d{6}$/, 'MFA code must be 6 digits'),
});

export const mfaCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'MFA code must be 6 digits'),
});

export const forgotPasswordSchema = z.object({
  organizationSlug: z.string().trim().min(1).optional(),
  email: z.string().trim().email().toLowerCase(),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(16),
  newPassword: z.string().min(8).max(128),
});

export const sessionIdParamSchema = z.object({
  id: z.string().uuid(),
});

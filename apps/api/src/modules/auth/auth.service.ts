import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { AccountStatus, TokenPurpose } from '@prisma/client';
import { ERROR_CODES, SYSTEM_ROLES } from '@elms/shared';
import { env } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  decryptSecret,
  encryptSecret,
  generateRandomToken,
  hashPassword,
  sha256,
  validatePasswordAgainstPolicy,
  verifyPassword,
} from '../../utils/crypto.js';
import {
  AppError,
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
} from '../../utils/errors.js';

interface RequestMeta {
  ipAddress?: string;
  userAgent?: string;
  requestId?: string;
}

interface MfaTempPayload {
  sub: string;
  orgId: string;
  type: 'mfa_challenge';
}

function parseDurationMs(ttl: string): number {
  const match = ttl.match(/^(\d+)([smhd])$/);
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  const val = Number(match[1]);
  const unit = match[2];
  const multipliers: Record<string, number> = {
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
  };
  return val * (multipliers[unit!] ?? 86400000);
}

function signAccessToken(userId: string, orgId: string, sessionId: string): string {
  return jwt.sign({ sub: userId, orgId, sessionId, type: 'access' }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL as jwt.SignOptions['expiresIn'],
  });
}

function signMfaChallengeToken(userId: string, orgId: string): string {
  return jwt.sign({ sub: userId, orgId, type: 'mfa_challenge' }, env.JWT_ACCESS_SECRET, {
    expiresIn: '5m',
  });
}

async function checkPasswordHistory(newPassword: string, historyHashes: string[]): Promise<void> {
  for (const oldHash of historyHashes) {
    if (await verifyPassword(oldHash, newPassword)) {
      throw new BusinessRuleError('New password must not reuse recent passwords');
    }
  }
}

async function createUserSessionAndTokens(
  userId: string,
  organizationId: string,
  maxConcurrentSessions: number,
  meta: RequestMeta,
) {
  const rawRefreshToken = generateRandomToken(40);
  const refreshTokenHash = sha256(rawRefreshToken);
  const familyId = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_TTL));

  const session = await prisma.$transaction(async (tx) => {
    const activeSessions = await tx.userSession.findMany({
      where: { userId, organizationId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: 'asc' },
    });

    if (activeSessions.length >= maxConcurrentSessions) {
      const overflowCount = activeSessions.length - maxConcurrentSessions + 1;
      const toRevoke = activeSessions.slice(0, overflowCount).map((s) => s.id);
      await tx.userSession.updateMany({
        where: { id: { in: toRevoke } },
        data: { revokedAt: new Date() },
      });
    }

    return tx.userSession.create({
      data: {
        organizationId,
        userId,
        refreshTokenHash,
        familyId,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt,
      },
    });
  });

  const accessToken = signAccessToken(userId, organizationId, session.id);
  return { accessToken, refreshToken: rawRefreshToken, sessionId: session.id, expiresAt };
}

export async function login(
  input: { organizationSlug?: string; identifier: string; password: string },
  meta: RequestMeta,
) {
  const org = input.organizationSlug
    ? await prisma.organization.findFirst({
        where: { slug: input.organizationSlug, status: 'ACTIVE' },
        include: { settings: true },
      })
    : await prisma.organization.findFirst({
        where: { status: 'ACTIVE' },
        orderBy: { createdAt: 'asc' },
        include: { settings: true },
      });

  if (!org || !org.settings) {
    throw new UnauthorizedError('Invalid credentials', ERROR_CODES.INVALID_CREDENTIALS);
  }

  const normalizedIdentifier = input.identifier.trim();
  const isEmail = normalizedIdentifier.includes('@');

  if (!isEmail && !org.settings.allowEmployeeIdLogin) {
    throw new UnauthorizedError('Employee ID login is disabled for this organization', ERROR_CODES.INVALID_CREDENTIALS);
  }

  const user = await prisma.user.findFirst({
    where: {
      organizationId: org.id,
      deletedAt: null,
      ...(isEmail
        ? { officialEmail: normalizedIdentifier.toLowerCase() }
        : { employeeCodeLogin: normalizedIdentifier }),
    },
  });

  if (!user || !user.passwordHash) {
    await prisma.loginAttempt.create({
      data: {
        organizationId: org.id,
        emailAttempted: normalizedIdentifier.toLowerCase(),
        success: false,
        failureReason: 'USER_NOT_FOUND_OR_NO_PASSWORD',
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    throw new UnauthorizedError('Invalid credentials', ERROR_CODES.INVALID_CREDENTIALS);
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await prisma.loginAttempt.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        emailAttempted: user.officialEmail,
        success: false,
        failureReason: 'ACCOUNT_LOCKED',
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    throw new AppError(423, ERROR_CODES.ACCOUNT_LOCKED, 'Account is temporarily locked due to failed login attempts');
  }

  if (user.status !== AccountStatus.ACTIVE) {
    throw new ForbiddenError(`Account status is ${user.status}`);
  }

  const passwordValid = await verifyPassword(user.passwordHash, input.password);
  if (!passwordValid) {
    const nextFailedCount = user.failedLoginCount + 1;
    const shouldLock = nextFailedCount >= org.settings.maxFailedLogins;
    const lockedUntil = shouldLock
      ? new Date(Date.now() + org.settings.lockoutDurationMinutes * 60 * 1000)
      : null;

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: user.id },
        data: {
          failedLoginCount: shouldLock ? 0 : nextFailedCount,
          lockedUntil,
        },
      });
      await tx.loginAttempt.create({
        data: {
          organizationId: org.id,
          userId: user.id,
          emailAttempted: user.officialEmail,
          success: false,
          failureReason: shouldLock ? 'LOCKED_AFTER_MAX_ATTEMPTS' : 'INVALID_PASSWORD',
          ipAddress: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });
    });

    if (shouldLock) {
      throw new AppError(423, ERROR_CODES.ACCOUNT_LOCKED, 'Account locked after too many failed attempts');
    }
    throw new UnauthorizedError('Invalid credentials', ERROR_CODES.INVALID_CREDENTIALS);
  }

  if (user.mfaEnabled && user.mfaSecretEncrypted) {
    const mfaToken = signMfaChallengeToken(user.id, org.id);
    return {
      mfaRequired: true as const,
      mfaToken,
    };
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: user.id },
      data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
    });
    await tx.loginAttempt.create({
      data: {
        organizationId: org.id,
        userId: user.id,
        emailAttempted: user.officialEmail,
        success: true,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
      },
    });
    await recordAuditLog(tx, {
      organizationId: org.id,
      actorId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  });

  const tokens = await createUserSessionAndTokens(
    user.id,
    org.id,
    org.settings.maxConcurrentSessions,
    meta,
  );
  const profile = await getCurrentUserProfile(user.id, org.id);

  return {
    mfaRequired: false as const,
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    user: profile,
  };
}

export async function verifyMfaChallenge(
  input: { mfaToken: string; code: string },
  meta: RequestMeta,
) {
  let payload: MfaTempPayload;
  try {
    payload = jwt.verify(input.mfaToken, env.JWT_ACCESS_SECRET) as MfaTempPayload;
  } catch {
    throw new UnauthorizedError('Invalid or expired MFA challenge token');
  }
  if (payload.type !== 'mfa_challenge') {
    throw new UnauthorizedError('Invalid MFA challenge token');
  }

  const user = await prisma.user.findFirst({
    where: { id: payload.sub, organizationId: payload.orgId, status: AccountStatus.ACTIVE, deletedAt: null },
    include: { organization: { include: { settings: true } } },
  });
  if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
    throw new UnauthorizedError('MFA is not configured for this user');
  }

  const secret = decryptSecret(user.mfaSecretEncrypted);
  const valid = authenticator.verify({ token: input.code, secret });
  if (!valid) {
    throw new UnauthorizedError('Invalid MFA verification code', ERROR_CODES.INVALID_CREDENTIALS);
  }

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() },
  });

  const maxSessions = user.organization.settings?.maxConcurrentSessions ?? 5;
  const tokens = await createUserSessionAndTokens(user.id, user.organizationId, maxSessions, meta);
  const profile = await getCurrentUserProfile(user.id, user.organizationId);

  return {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresAt: tokens.expiresAt,
    user: profile,
  };
}

export async function refreshSession(rawRefreshToken: string | undefined, meta: RequestMeta) {
  if (!rawRefreshToken) {
    throw new UnauthorizedError('Missing refresh token');
  }
  const tokenHash = sha256(rawRefreshToken);

  const existing = await prisma.userSession.findFirst({
    where: { refreshTokenHash: tokenHash },
    include: { user: true },
  });

  if (!existing) {
    throw new UnauthorizedError('Invalid refresh token');
  }

  // Refresh token reuse detection: revoke the entire family if an already-revoked token is replayed
  if (existing.revokedAt) {
    await prisma.userSession.updateMany({
      where: { familyId: existing.familyId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('Refresh token reuse detected; session family revoked');
  }

  if (existing.expiresAt <= new Date() || existing.user.status !== AccountStatus.ACTIVE) {
    throw new UnauthorizedError('Session expired or user inactive');
  }

  const nextRawRefreshToken = generateRandomToken(40);
  const nextRefreshHash = sha256(nextRawRefreshToken);
  const nextExpiresAt = new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_TTL));

  const newSession = await prisma.$transaction(async (tx) => {
    await tx.userSession.update({
      where: { id: existing.id },
      data: { revokedAt: new Date(), lastUsedAt: new Date() },
    });
    return tx.userSession.create({
      data: {
        organizationId: existing.organizationId,
        userId: existing.userId,
        refreshTokenHash: nextRefreshHash,
        familyId: existing.familyId,
        ipAddress: meta.ipAddress ?? null,
        userAgent: meta.userAgent ?? null,
        expiresAt: nextExpiresAt,
      },
    });
  });

  const accessToken = signAccessToken(existing.userId, existing.organizationId, newSession.id);
  return {
    accessToken,
    refreshToken: nextRawRefreshToken,
    expiresAt: nextExpiresAt,
  };
}

export async function logoutSession(sessionId: string, userId: string, organizationId: string) {
  await prisma.userSession.updateMany({
    where: { id: sessionId, userId, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function logoutAllSessions(userId: string, organizationId: string) {
  await prisma.userSession.updateMany({
    where: { userId, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function listActiveSessions(userId: string, organizationId: string) {
  return prisma.userSession.findMany({
    where: { userId, organizationId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastUsedAt: 'desc' },
    select: {
      id: true,
      ipAddress: true,
      userAgent: true,
      createdAt: true,
      lastUsedAt: true,
      expiresAt: true,
    },
  });
}

export async function revokeSpecificSession(sessionId: string, userId: string, organizationId: string) {
  const result = await prisma.userSession.updateMany({
    where: { id: sessionId, userId, organizationId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (result.count === 0) {
    throw new NotFoundError('Session not found');
  }
}

export async function selfRegister(
  input: {
    organizationSlug: string;
    officialEmail: string;
    employeeId: string;
    legalName: string;
    password: string;
  },
  meta: RequestMeta,
) {
  const org = await prisma.organization.findFirst({
    where: { slug: input.organizationSlug, status: 'ACTIVE' },
    include: { settings: true },
  });
  if (!org || !org.settings) {
    throw new NotFoundError('Organization not found');
  }
  if (!org.settings.selfRegistrationEnabled) {
    throw new ForbiddenError('Self-registration is disabled for this organization');
  }

  validatePasswordAgainstPolicy(input.password, org.settings);
  const passwordHash = await hashPassword(input.password);

  const existingEmail = await prisma.user.findFirst({
    where: { organizationId: org.id, officialEmail: input.officialEmail },
  });
  if (existingEmail) {
    throw new ConflictError('Official email already exists in organization', ERROR_CODES.DUPLICATE_RECORD);
  }
  const existingEmpCode = await prisma.user.findFirst({
    where: { organizationId: org.id, employeeCodeLogin: input.employeeId },
  });
  if (existingEmpCode) {
    throw new ConflictError('Employee ID already exists in organization', ERROR_CODES.DUPLICATE_RECORD);
  }

  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        organizationId: org.id,
        officialEmail: input.officialEmail,
        employeeCodeLogin: input.employeeId,
        passwordHash,
        passwordHistoryJson: [passwordHash],
        status: AccountStatus.PENDING_APPROVAL,
      },
    });
    const employeeRole = await tx.role.findFirst({
      where: { organizationId: org.id, code: SYSTEM_ROLES.EMPLOYEE },
    });
    if (employeeRole) {
      await tx.userRole.create({
        data: { organizationId: org.id, userId: created.id, roleId: employeeRole.id },
      });
    }
    await tx.verificationToken.create({
      data: {
        organizationId: org.id,
        userId: created.id,
        purpose: TokenPurpose.EMAIL_VERIFICATION,
        tokenHash,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
    await recordAuditLog(tx, {
      organizationId: org.id,
      actorId: created.id,
      action: 'AUTH_SELF_REGISTER',
      entityType: 'user',
      entityId: created.id,
      newValues: { officialEmail: input.officialEmail, employeeId: input.employeeId },
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return created;
  });

  return {
    userId: user.id,
    status: user.status,
    ...(env.NODE_ENV !== 'production' ? { devVerificationToken: rawToken } : {}),
  };
}

export async function verifyEmailToken(rawToken: string) {
  const tokenHash = sha256(rawToken);
  const record = await prisma.verificationToken.findUnique({ where: { tokenHash } });
  if (!record || record.usedAt || record.expiresAt <= new Date() || record.purpose !== TokenPurpose.EMAIL_VERIFICATION) {
    throw new BusinessRuleError('Verification token is invalid or expired');
  }

  await prisma.$transaction(async (tx) => {
    await tx.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    await tx.user.update({ where: { id: record.userId }, data: { emailVerifiedAt: new Date() } });
  });

  return { verified: true };
}

export async function activateInvitedAccount(rawToken: string, password: string, meta: RequestMeta) {
  const tokenHash = sha256(rawToken);
  const record = await prisma.verificationToken.findUnique({
    where: { tokenHash },
    include: { organization: { include: { settings: true } } },
  });
  if (!record || record.usedAt || record.expiresAt <= new Date() || record.purpose !== TokenPurpose.INVITE_ACTIVATION) {
    throw new BusinessRuleError('Activation token is invalid or expired');
  }

  if (record.organization.settings) {
    validatePasswordAgainstPolicy(password, record.organization.settings);
  }
  const passwordHash = await hashPassword(password);

  await prisma.$transaction(async (tx) => {
    await tx.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        passwordHistoryJson: [passwordHash],
        status: AccountStatus.ACTIVE,
        emailVerifiedAt: new Date(),
      },
    });
    await recordAuditLog(tx, {
      organizationId: record.organizationId,
      actorId: record.userId,
      action: 'AUTH_ACCOUNT_ACTIVATED',
      entityType: 'user',
      entityId: record.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  });

  return { activated: true };
}

export async function requestPasswordReset(input: { organizationSlug?: string; email: string }) {
  const org = input.organizationSlug
    ? await prisma.organization.findFirst({ where: { slug: input.organizationSlug, status: 'ACTIVE' } })
    : await prisma.organization.findFirst({ where: { status: 'ACTIVE' }, orderBy: { createdAt: 'asc' } });

  if (!org) {
    return { submitted: true };
  }

  const user = await prisma.user.findFirst({
    where: { organizationId: org.id, officialEmail: input.email.toLowerCase(), deletedAt: null },
  });
  if (!user) {
    return { submitted: true };
  }

  const rawToken = generateRandomToken(32);
  await prisma.verificationToken.create({
    data: {
      organizationId: org.id,
      userId: user.id,
      purpose: TokenPurpose.PASSWORD_RESET,
      tokenHash: sha256(rawToken),
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    },
  });

  return {
    submitted: true,
    ...(env.NODE_ENV !== 'production' ? { devResetToken: rawToken } : {}),
  };
}

export async function resetPassword(rawToken: string, newPassword: string, meta: RequestMeta) {
  const record = await prisma.verificationToken.findUnique({
    where: { tokenHash: sha256(rawToken) },
    include: { user: true, organization: { include: { settings: true } } },
  });
  if (!record || record.usedAt || record.expiresAt <= new Date() || record.purpose !== TokenPurpose.PASSWORD_RESET) {
    throw new BusinessRuleError('Password reset token is invalid or expired');
  }

  const settings = record.organization.settings;
  if (settings) {
    validatePasswordAgainstPolicy(newPassword, settings);
  }
  const history = Array.isArray(record.user.passwordHistoryJson)
    ? (record.user.passwordHistoryJson as string[])
    : [];
  await checkPasswordHistory(newPassword, history.slice(0, settings?.passwordHistoryCount ?? 5));

  const nextHash = await hashPassword(newPassword);
  const updatedHistory = [nextHash, ...history].slice(0, settings?.passwordHistoryCount ?? 5);

  await prisma.$transaction(async (tx) => {
    await tx.verificationToken.update({ where: { id: record.id }, data: { usedAt: new Date() } });
    await tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash: nextHash,
        passwordHistoryJson: updatedHistory,
        failedLoginCount: 0,
        lockedUntil: null,
      },
    });
    await tx.userSession.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog(tx, {
      organizationId: record.organizationId,
      actorId: record.userId,
      action: 'AUTH_PASSWORD_RESET',
      entityType: 'user',
      entityId: record.userId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
  });

  return { reset: true };
}

export async function setupMfa(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
  });
  if (!user) throw new NotFoundError('User not found');

  const secret = authenticator.generateSecret();
  const otpauthUrl = authenticator.keyuri(user.officialEmail, 'ELMS', secret);
  const qrCodeDataUrl = await QRCode.toDataURL(otpauthUrl);

  await prisma.user.update({
    where: { id: user.id },
    data: { mfaSecretEncrypted: encryptSecret(secret), mfaEnabled: false },
  });

  return { secret, otpauthUrl, qrCodeDataUrl };
}

export async function enableMfa(userId: string, organizationId: string, code: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
  });
  if (!user || !user.mfaSecretEncrypted) {
    throw new BusinessRuleError('MFA setup has not been initiated');
  }
  const secret = decryptSecret(user.mfaSecretEncrypted);
  if (!authenticator.verify({ token: code, secret })) {
    throw new BusinessRuleError('Invalid TOTP verification code');
  }
  await prisma.user.update({ where: { id: user.id }, data: { mfaEnabled: true } });
  return { mfaEnabled: true };
}

export async function disableMfa(userId: string, organizationId: string, code: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
  });
  if (!user || !user.mfaEnabled || !user.mfaSecretEncrypted) {
    throw new BusinessRuleError('MFA is not currently enabled');
  }
  const secret = decryptSecret(user.mfaSecretEncrypted);
  if (!authenticator.verify({ token: code, secret })) {
    throw new BusinessRuleError('Invalid TOTP verification code');
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { mfaEnabled: false, mfaSecretEncrypted: null },
  });
  return { mfaEnabled: false };
}

export async function getCurrentUserProfile(userId: string, organizationId: string) {
  const user = await prisma.user.findFirst({
    where: { id: userId, organizationId, deletedAt: null },
    select: {
      id: true,
      organizationId: true,
      officialEmail: true,
      employeeCodeLogin: true,
      mfaEnabled: true,
      status: true,
      lastLoginAt: true,
      organization: {
        select: { id: true, name: true, slug: true, code: true, defaultTimezone: true },
      },
      employeeProfile: {
        include: {
          department: { select: { id: true, name: true, code: true } },
          designation: { select: { id: true, name: true, code: true } },
          location: { select: { id: true, name: true, code: true, timezone: true } },
          employmentType: { select: { id: true, name: true, code: true } },
        },
      },
      userRoles: {
        include: {
          role: {
            include: {
              rolePermissions: { include: { permission: true } },
            },
          },
        },
      },
    },
  });
  if (!user) throw new NotFoundError('User not found');

  const permissions: Record<string, string> = {};
  const roles = user.userRoles.map((ur) => {
    for (const rp of ur.role.rolePermissions) {
      permissions[rp.permission.code] = ur.scopeOverride ?? rp.scope;
    }
    return { id: ur.role.id, code: ur.role.code, name: ur.role.name };
  });

  return {
    id: user.id,
    organizationId: user.organizationId,
    officialEmail: user.officialEmail,
    employeeCodeLogin: user.employeeCodeLogin,
    mfaEnabled: user.mfaEnabled,
    status: user.status,
    lastLoginAt: user.lastLoginAt,
    organization: user.organization,
    employeeProfile: user.employeeProfile,
    roles,
    permissions,
  };
}

export async function getSsoProviderMetadata(provider: string, organizationSlug?: string) {
  const supported = ['saml', 'oidc'];
  if (!supported.includes(provider.toLowerCase())) {
    throw new NotFoundError('Unsupported SSO provider');
  }
  const org = organizationSlug
    ? await prisma.organization.findFirst({ where: { slug: organizationSlug }, include: { settings: true } })
    : await prisma.organization.findFirst({ orderBy: { createdAt: 'asc' }, include: { settings: true } });

  const ssoConfig = (org?.settings?.ssoConfigJson as Record<string, unknown> | null) ?? null;
  return {
    provider: provider.toLowerCase(),
    configured: Boolean(ssoConfig && ssoConfig[provider.toLowerCase()]),
    message: 'SSO hook endpoint active; configure IdP metadata in Organization Settings.',
  };
}

import type { Request, Response } from 'express';
import { env } from '../../config/env.js';
import { clearCsrfCookie, issueCsrfCookie } from '../../middleware/csrf.js';
import { sendSuccess } from '../../utils/response.js';
import * as authService from './auth.service.js';

const REFRESH_COOKIE_NAME = 'elms_refresh';

function setRefreshCookie(res: Response, token: string, expiresAt: Date): void {
  res.cookie(REFRESH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: env.NODE_ENV === 'production' || env.NODE_ENV === 'staging',
    sameSite: 'lax',
    expires: expiresAt,
    path: '/api/v1/auth',
  });
}

function clearRefreshCookie(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/v1/auth' });
}

function requestMeta(req: Request) {
  return {
    ipAddress: req.ip,
    userAgent: req.header('user-agent'),
    requestId: req.requestId,
  };
}

export async function registerHandler(req: Request, res: Response) {
  const result = await authService.selfRegister(req.body, requestMeta(req));
  sendSuccess(res, result, 201);
}

export async function verifyEmailHandler(req: Request, res: Response) {
  const result = await authService.verifyEmailToken(req.body.token);
  sendSuccess(res, result);
}

export async function activateHandler(req: Request, res: Response) {
  const result = await authService.activateInvitedAccount(req.body.token, req.body.password, requestMeta(req));
  sendSuccess(res, result);
}

export async function csrfTokenHandler(_req: Request, res: Response) {
  const csrfToken = issueCsrfCookie(res);
  sendSuccess(res, { csrfToken });
}

export async function loginHandler(req: Request, res: Response) {
  const result = await authService.login(req.body, requestMeta(req));
  if (result.mfaRequired) {
    sendSuccess(res, { mfaRequired: true, mfaToken: result.mfaToken });
    return;
  }
  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  const csrfToken = issueCsrfCookie(res);
  sendSuccess(res, {
    mfaRequired: false,
    accessToken: result.accessToken,
    csrfToken,
    user: result.user,
  });
}

export async function verifyMfaLoginHandler(req: Request, res: Response) {
  const result = await authService.verifyMfaChallenge(req.body, requestMeta(req));
  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  const csrfToken = issueCsrfCookie(res);
  sendSuccess(res, {
    accessToken: result.accessToken,
    csrfToken,
    user: result.user,
  });
}

export async function refreshHandler(req: Request, res: Response) {
  const token = (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) || req.body?.refreshToken;
  const result = await authService.refreshSession(token, requestMeta(req));
  setRefreshCookie(res, result.refreshToken, result.expiresAt);
  const csrfToken = issueCsrfCookie(res);
  sendSuccess(res, { accessToken: result.accessToken, csrfToken });
}

export async function logoutHandler(req: Request, res: Response) {
  if (req.auth) {
    await authService.logoutSession(req.auth.sessionId, req.auth.userId, req.auth.organizationId);
  }
  clearRefreshCookie(res);
  clearCsrfCookie(res);
  sendSuccess(res, { loggedOut: true });
}

export async function logoutAllHandler(req: Request, res: Response) {
  await authService.logoutAllSessions(req.auth!.userId, req.auth!.organizationId);
  clearRefreshCookie(res);
  clearCsrfCookie(res);
  sendSuccess(res, { loggedOutAll: true });
}

export async function listSessionsHandler(req: Request, res: Response) {
  const sessions = await authService.listActiveSessions(req.auth!.userId, req.auth!.organizationId);
  sendSuccess(res, sessions);
}

export async function revokeSessionHandler(req: Request, res: Response) {
  await authService.revokeSpecificSession(String(req.params.id), req.auth!.userId, req.auth!.organizationId);
  sendSuccess(res, { revoked: true });
}

export async function forgotPasswordHandler(req: Request, res: Response) {
  const result = await authService.requestPasswordReset(req.body);
  sendSuccess(res, result);
}

export async function resetPasswordHandler(req: Request, res: Response) {
  const result = await authService.resetPassword(req.body.token, req.body.newPassword, requestMeta(req));
  sendSuccess(res, result);
}

export async function meHandler(req: Request, res: Response) {
  const profile = await authService.getCurrentUserProfile(req.auth!.userId, req.auth!.organizationId);
  sendSuccess(res, profile);
}

export async function setupMfaHandler(req: Request, res: Response) {
  const result = await authService.setupMfa(req.auth!.userId, req.auth!.organizationId);
  sendSuccess(res, result);
}

export async function enableMfaHandler(req: Request, res: Response) {
  const result = await authService.enableMfa(req.auth!.userId, req.auth!.organizationId, req.body.code);
  sendSuccess(res, result);
}

export async function disableMfaHandler(req: Request, res: Response) {
  const result = await authService.disableMfa(req.auth!.userId, req.auth!.organizationId, req.body.code);
  sendSuccess(res, result);
}

export async function ssoLoginHookHandler(req: Request, res: Response) {
  const meta = await authService.getSsoProviderMetadata(
    String(req.params.provider),
    typeof req.query.org === 'string' ? req.query.org : undefined,
  );
  sendSuccess(res, meta);
}

export async function ssoCallbackHookHandler(req: Request, res: Response) {
  const meta = await authService.getSsoProviderMetadata(String(req.params.provider));
  sendSuccess(res, { ...meta, status: 'callback_hook_ready' });
}

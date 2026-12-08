import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { ERROR_CODES } from '@elms/shared';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

export const CSRF_COOKIE_NAME = 'elms_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function signCsrfValue(nonce: string): string {
  const sig = crypto.createHmac('sha256', env.COOKIE_SECRET).update(nonce).digest('hex');
  return `${nonce}.${sig}`;
}

export function verifyCsrfToken(token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [nonce, providedSig] = parts;
  if (!nonce || !providedSig || nonce.length < 16) return false;
  const expectedSig = crypto.createHmac('sha256', env.COOKIE_SECRET).update(nonce).digest('hex');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function issueCsrfCookie(res: Response): string {
  const nonce = crypto.randomBytes(24).toString('hex');
  const signed = signCsrfValue(nonce);
  res.cookie(CSRF_COOKIE_NAME, signed, {
    httpOnly: false,
    secure: env.NODE_ENV === 'production' || env.NODE_ENV === 'staging',
    sameSite: 'lax',
    path: '/',
  });
  return signed;
}

export function clearCsrfCookie(res: Response): void {
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
}

function getAllowedOrigins(): Set<string> {
  const origins = new Set<string>();
  try {
    origins.add(new URL(env.APP_URL).origin);
  } catch {
    // ignore invalid URL
  }
  try {
    origins.add(new URL(env.API_URL).origin);
  } catch {
    // ignore invalid URL
  }
  return origins;
}

/**
 * Enforces Origin/Referer validation and Double-Submit CSRF verification
 * for cookie-authenticated state-changing HTTP requests.
 */
export function csrfProtection(req: Request, _res: Response, next: NextFunction): void {
  if (!env.CSRF_ENABLED || SAFE_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const originHeader = req.header('origin');
  const refererHeader = req.header('referer');
  const allowedOrigins = getAllowedOrigins();

  if (originHeader) {
    try {
      const parsedOrigin = new URL(originHeader).origin;
      if (!allowedOrigins.has(parsedOrigin)) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'CSRF check failed: disallowed request origin');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'CSRF check failed: invalid Origin header');
    }
  } else if (refererHeader) {
    try {
      const parsedRefererOrigin = new URL(refererHeader).origin;
      if (!allowedOrigins.has(parsedRefererOrigin)) {
        throw new AppError(403, ERROR_CODES.FORBIDDEN, 'CSRF check failed: disallowed request referer');
      }
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'CSRF check failed: invalid Referer header');
    }
  }

  const hasBearer = Boolean(req.header('authorization')?.startsWith('Bearer '));
  const isRefreshWithCookie = req.path === '/auth/refresh' && Boolean(req.cookies?.elms_refresh);
  const usesAccessCookie = Boolean(req.cookies?.elms_access) && !hasBearer;
  const cookieCsrf = req.cookies?.[CSRF_COOKIE_NAME] as string | undefined;

  // Enforce signed double-submit CSRF whenever cookie auth is used (or when a browser CSRF cookie is present on refresh)
  if (usesAccessCookie || isRefreshWithCookie) {
    const headerCsrf = req.header(CSRF_HEADER_NAME);
    if (!cookieCsrf || !headerCsrf || cookieCsrf !== headerCsrf || !verifyCsrfToken(cookieCsrf)) {
      throw new AppError(403, ERROR_CODES.FORBIDDEN, 'CSRF validation failed: missing or invalid X-CSRF-Token');
    }
  }

  next();
}

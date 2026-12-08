import { Router } from 'express';
import { authenticate, resolveTenant } from '../../middleware/auth.js';
import { authRateLimiter, passwordResetRateLimiter } from '../../middleware/rateLimit.js';
import { validateRequest } from '../../middleware/validate.js';
import * as controller from './auth.controller.js';
import {
  activateAccountSchema,
  forgotPasswordSchema,
  loginSchema,
  mfaChallengeVerifySchema,
  mfaCodeSchema,
  registerSchema,
  resetPasswordSchema,
  sessionIdParamSchema,
  verifyEmailSchema,
} from './auth.schema.js';

export const authRouter = Router();

authRouter.get('/csrf', controller.csrfTokenHandler);
authRouter.post('/register', authRateLimiter, validateRequest({ body: registerSchema }), controller.registerHandler);
authRouter.post('/verify-email', authRateLimiter, validateRequest({ body: verifyEmailSchema }), controller.verifyEmailHandler);
authRouter.post('/activate', authRateLimiter, validateRequest({ body: activateAccountSchema }), controller.activateHandler);
authRouter.post('/login', authRateLimiter, validateRequest({ body: loginSchema }), controller.loginHandler);
authRouter.post(
  '/mfa/verify',
  authRateLimiter,
  validateRequest({ body: mfaChallengeVerifySchema }),
  controller.verifyMfaLoginHandler,
);
authRouter.post('/refresh', authRateLimiter, controller.refreshHandler);
authRouter.post(
  '/forgot-password',
  passwordResetRateLimiter,
  validateRequest({ body: forgotPasswordSchema }),
  controller.forgotPasswordHandler,
);
authRouter.post(
  '/reset-password',
  passwordResetRateLimiter,
  validateRequest({ body: resetPasswordSchema }),
  controller.resetPasswordHandler,
);

authRouter.get('/sso/:provider/login', controller.ssoLoginHookHandler);
authRouter.post('/sso/:provider/callback', controller.ssoCallbackHookHandler);

// Authenticated routes
authRouter.post('/logout', authenticate, resolveTenant, controller.logoutHandler);
authRouter.post('/logout-all', authenticate, resolveTenant, controller.logoutAllHandler);
authRouter.get('/me', authenticate, resolveTenant, controller.meHandler);
authRouter.get('/sessions', authenticate, resolveTenant, controller.listSessionsHandler);
authRouter.delete(
  '/sessions/:id',
  authenticate,
  resolveTenant,
  validateRequest({ params: sessionIdParamSchema }),
  controller.revokeSessionHandler,
);
authRouter.post('/mfa/setup', authenticate, resolveTenant, controller.setupMfaHandler);
authRouter.post(
  '/mfa/enable',
  authenticate,
  resolveTenant,
  validateRequest({ body: mfaCodeSchema }),
  controller.enableMfaHandler,
);
authRouter.post(
  '/mfa/disable',
  authenticate,
  resolveTenant,
  validateRequest({ body: mfaCodeSchema }),
  controller.disableMfaHandler,
);

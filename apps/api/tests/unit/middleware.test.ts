import { describe, expect, it, vi } from 'vitest';
import type { NextFunction, Request, Response } from 'express';
import { ZodError, z } from 'zod';
import { DataScope } from '@prisma/client';
import { PERMISSIONS } from '@elms/shared';
import { requirePermission } from '../../src/middleware/auth.js';
import { errorHandler } from '../../src/middleware/errorHandler.js';
import { ForbiddenError, UnauthorizedError } from '../../src/utils/errors.js';

describe('RBAC & Error Middleware', () => {
  it('requirePermission allows authorized role permission and sets requiredScope', () => {
    const middleware = requirePermission(PERMISSIONS.EMPLOYEE_READ);
    const req = {
      auth: {
        userId: 'u1',
        organizationId: 'o1',
        sessionId: 's1',
        employeeProfileId: 'e1',
        departmentId: 'd1',
        locationId: 'l1',
        roles: ['MANAGER'],
        permissions: { [PERMISSIONS.EMPLOYEE_READ]: DataScope.TEAM },
      },
    } as unknown as Request;
    const next = vi.fn() as unknown as NextFunction;

    middleware(req, {} as Response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.requiredScope).toBe(DataScope.TEAM);
  });

  it('requirePermission throws ForbiddenError when permission missing', () => {
    const middleware = requirePermission(PERMISSIONS.ROLE_MANAGE);
    const req = {
      auth: {
        userId: 'u1',
        organizationId: 'o1',
        sessionId: 's1',
        employeeProfileId: 'e1',
        departmentId: 'd1',
        locationId: 'l1',
        roles: ['EMPLOYEE'],
        permissions: { [PERMISSIONS.EMPLOYEE_READ]: DataScope.SELF },
      },
    } as unknown as Request;

    expect(() => middleware(req, {} as Response, vi.fn())).toThrow(ForbiddenError);
  });

  it('requirePermission throws UnauthorizedError when unauthenticated', () => {
    const middleware = requirePermission(PERMISSIONS.EMPLOYEE_READ);
    expect(() => middleware({} as Request, {} as Response, vi.fn())).toThrow(UnauthorizedError);
  });

  it('errorHandler maps ZodError to standard 400 error envelope', () => {
    const schema = z.object({ name: z.string().min(3) });
    let caught: ZodError | null = null;
    try {
      schema.parse({ name: 'ab' });
    } catch (err) {
      caught = err as ZodError;
    }

    const json = vi.fn();
    const status = vi.fn(() => ({ json }));
    const res = { status } as unknown as Response;
    const req = { requestId: 'req_test_1' } as Request;

    errorHandler(caught, req, res, vi.fn());
    expect(status).toHaveBeenCalledWith(400);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: 'VALIDATION_ERROR',
          requestId: 'req_test_1',
        }),
      }),
    );
  });
});

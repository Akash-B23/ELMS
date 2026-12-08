import { Router, type Request, type Response } from 'express';
import { PERMISSIONS, SYSTEM_ROLES, uuidParamSchema } from '@elms/shared';
import { prisma } from '../../config/prisma.js';
import { authenticate, requirePermission, resolveTenant } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';
import { encryptSecret } from '../../utils/crypto.js';
import { sendSuccess } from '../../utils/response.js';
import { recordAuditLog } from '../audit/audit.service.js';
import {
  createOrganizationSchema,
  departmentBodySchema,
  designationBodySchema,
  employmentTypeBodySchema,
  locationBodySchema,
  updateOrganizationSchema,
  updateOrgSettingsSchema,
} from './organizations.schema.js';

export const organizationsRouter = Router();
organizationsRouter.use(authenticate, resolveTenant);

organizationsRouter.get('/current', async (req: Request, res: Response) => {
  const org = await prisma.organization.findFirst({
    where: { id: req.auth!.organizationId },
    include: { settings: true },
  });
  if (!org) throw new NotFoundError('Organization not found');
  sendSuccess(res, org);
});

organizationsRouter.patch(
  '/current',
  requirePermission(PERMISSIONS.ORG_MANAGE),
  validateRequest({ body: updateOrganizationSchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const before = await prisma.organization.findUnique({ where: { id: organizationId } });
    if (!before) throw new NotFoundError('Organization not found');

    const updated = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.update({
        where: { id: organizationId },
        data: req.body,
        include: { settings: true },
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'ORG_UPDATED',
        entityType: 'organization',
        entityId: organizationId,
        oldValues: before,
        newValues: org,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return org;
    });
    sendSuccess(res, updated);
  },
);

organizationsRouter.get('/', requirePermission(PERMISSIONS.ORG_MANAGE), async (req: Request, res: Response) => {
  if (!req.auth!.roles.includes(SYSTEM_ROLES.SUPER_ADMIN)) {
    throw new ForbiddenError('Super Admin role required');
  }
  const orgs = await prisma.organization.findMany({ orderBy: { createdAt: 'asc' } });
  sendSuccess(res, orgs);
});

organizationsRouter.post(
  '/',
  requirePermission(PERMISSIONS.ORG_MANAGE),
  validateRequest({ body: createOrganizationSchema }),
  async (req: Request, res: Response) => {
    if (!req.auth!.roles.includes(SYSTEM_ROLES.SUPER_ADMIN)) {
      throw new ForbiddenError('Super Admin role required');
    }
    const created = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          ...req.body,
          settings: { create: {} },
        },
        include: { settings: true },
      });
      await recordAuditLog(tx, {
        organizationId: org.id,
        actorId: req.auth!.userId,
        action: 'ORG_CREATED',
        entityType: 'organization',
        entityId: org.id,
        newValues: org,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return org;
    });
    sendSuccess(res, created, 201);
  },
);

function sanitizeSettings<T extends { smtpConfigJson?: unknown }>(settings: T): T {
  if (!settings.smtpConfigJson || typeof settings.smtpConfigJson !== 'object') {
    return settings;
  }
  const raw = settings.smtpConfigJson as Record<string, unknown>;
  const { passEncrypted, pass, ...rest } = raw;
  return {
    ...settings,
    smtpConfigJson: {
      ...rest,
      hasPassword: Boolean(passEncrypted || pass),
    },
  };
}

organizationsRouter.get(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  async (req: Request, res: Response) => {
    const settings = await prisma.organizationSettings.findUnique({
      where: { organizationId: req.auth!.organizationId },
    });
    if (!settings) throw new NotFoundError('Organization settings not found');
    sendSuccess(res, sanitizeSettings(settings));
  },
);

organizationsRouter.patch(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ body: updateOrgSettingsSchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const before = await prisma.organizationSettings.findUnique({ where: { organizationId } });
    if (!before) throw new NotFoundError('Organization settings not found');

    const payload = { ...req.body };
    if (payload.smtpConfigJson !== undefined) {
      if (payload.smtpConfigJson === null) {
        payload.smtpConfigJson = null;
      } else {
        const prevSmtp = (before.smtpConfigJson as Record<string, unknown> | null) ?? {};
        const { pass, ...rest } = payload.smtpConfigJson;
        payload.smtpConfigJson = {
          ...rest,
          passEncrypted: pass
            ? encryptSecret(pass)
            : typeof prevSmtp.passEncrypted === 'string'
              ? prevSmtp.passEncrypted
              : undefined,
        };
      }
    }

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.organizationSettings.update({
        where: { organizationId },
        data: payload,
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'ORG_SETTINGS_UPDATED',
        entityType: 'organization_settings',
        entityId: next.id,
        oldValues: sanitizeSettings(before),
        newValues: sanitizeSettings(next),
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return next;
    });
    sendSuccess(res, sanitizeSettings(updated));
  },
);

// --- Organization Structure Router (/api/v1/admin/structure/*) ---
export const orgStructureRouter = Router();
orgStructureRouter.use(authenticate, resolveTenant);

// Departments
orgStructureRouter.get(
  '/departments',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  async (req: Request, res: Response) => {
    const items = await prisma.department.findMany({
      where: { organizationId: req.auth!.organizationId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    sendSuccess(res, items);
  },
);

orgStructureRouter.post(
  '/departments',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ body: departmentBodySchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.department.create({
        data: { organizationId, ...req.body },
      });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'DEPARTMENT_CREATED',
        entityType: 'department',
        entityId: created.id,
        newValues: created,
        requestId: req.requestId,
      });
      return created;
    });
    sendSuccess(res, item, 201);
  },
);

orgStructureRouter.patch(
  '/departments/:id',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ params: uuidParamSchema, body: departmentBodySchema.partial() }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const existing = await prisma.department.findFirst({
      where: { id: String(req.params.id), organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Department not found');

    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.department.update({ where: { id: existing.id }, data: req.body });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'DEPARTMENT_UPDATED',
        entityType: 'department',
        entityId: next.id,
        oldValues: existing,
        newValues: next,
        requestId: req.requestId,
      });
      return next;
    });
    sendSuccess(res, updated);
  },
);

// Designations
orgStructureRouter.get(
  '/designations',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  async (req: Request, res: Response) => {
    const items = await prisma.designation.findMany({
      where: { organizationId: req.auth!.organizationId, deletedAt: null },
      orderBy: [{ level: 'desc' }, { name: 'asc' }],
    });
    sendSuccess(res, items);
  },
);

orgStructureRouter.post(
  '/designations',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ body: designationBodySchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.designation.create({ data: { organizationId, ...req.body } });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'DESIGNATION_CREATED',
        entityType: 'designation',
        entityId: created.id,
        newValues: created,
        requestId: req.requestId,
      });
      return created;
    });
    sendSuccess(res, item, 201);
  },
);

orgStructureRouter.patch(
  '/designations/:id',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ params: uuidParamSchema, body: designationBodySchema.partial() }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const existing = await prisma.designation.findFirst({
      where: { id: String(req.params.id), organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Designation not found');
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.designation.update({ where: { id: existing.id }, data: req.body });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'DESIGNATION_UPDATED',
        entityType: 'designation',
        entityId: next.id,
        oldValues: existing,
        newValues: next,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return next;
    });
    sendSuccess(res, updated);
  },
);

// Locations
orgStructureRouter.get(
  '/locations',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  async (req: Request, res: Response) => {
    const items = await prisma.location.findMany({
      where: { organizationId: req.auth!.organizationId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    sendSuccess(res, items);
  },
);

orgStructureRouter.post(
  '/locations',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ body: locationBodySchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.location.create({ data: { organizationId, ...req.body } });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'LOCATION_CREATED',
        entityType: 'location',
        entityId: created.id,
        newValues: created,
        requestId: req.requestId,
      });
      return created;
    });
    sendSuccess(res, item, 201);
  },
);

orgStructureRouter.patch(
  '/locations/:id',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ params: uuidParamSchema, body: locationBodySchema.partial() }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const existing = await prisma.location.findFirst({
      where: { id: String(req.params.id), organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Location not found');
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.location.update({ where: { id: existing.id }, data: req.body });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'LOCATION_UPDATED',
        entityType: 'location',
        entityId: next.id,
        oldValues: existing,
        newValues: next,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return next;
    });
    sendSuccess(res, updated);
  },
);

// Employment Types
orgStructureRouter.get(
  '/employment-types',
  requirePermission(PERMISSIONS.EMPLOYEE_READ),
  async (req: Request, res: Response) => {
    const items = await prisma.employmentType.findMany({
      where: { organizationId: req.auth!.organizationId, deletedAt: null },
      orderBy: { name: 'asc' },
    });
    sendSuccess(res, items);
  },
);

orgStructureRouter.post(
  '/employment-types',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ body: employmentTypeBodySchema }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.employmentType.create({ data: { organizationId, ...req.body } });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'EMPLOYMENT_TYPE_CREATED',
        entityType: 'employment_type',
        entityId: created.id,
        newValues: created,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return created;
    });
    sendSuccess(res, item, 201);
  },
);

orgStructureRouter.patch(
  '/employment-types/:id',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  validateRequest({ params: uuidParamSchema, body: employmentTypeBodySchema.partial() }),
  async (req: Request, res: Response) => {
    const organizationId = req.auth!.organizationId;
    const existing = await prisma.employmentType.findFirst({
      where: { id: String(req.params.id), organizationId, deletedAt: null },
    });
    if (!existing) throw new NotFoundError('Employment type not found');
    const updated = await prisma.$transaction(async (tx) => {
      const next = await tx.employmentType.update({ where: { id: existing.id }, data: req.body });
      await recordAuditLog(tx, {
        organizationId,
        actorId: req.auth!.userId,
        action: 'EMPLOYMENT_TYPE_UPDATED',
        entityType: 'employment_type',
        entityId: next.id,
        oldValues: existing,
        newValues: next,
        ipAddress: req.ip,
        userAgent: req.header('user-agent'),
        requestId: req.requestId,
      });
      return next;
    });
    sendSuccess(res, updated);
  },
);

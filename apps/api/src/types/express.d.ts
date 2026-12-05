import type { DataScope } from '@prisma/client';

export interface AuthContext {
  userId: string;
  organizationId: string;
  sessionId: string;
  employeeProfileId: string | null;
  departmentId: string | null;
  locationId: string | null;
  roles: string[];
  permissions: Record<string, DataScope>;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      auth?: AuthContext;
      requiredScope?: DataScope;
      validatedQuery?: unknown;
    }
  }
}

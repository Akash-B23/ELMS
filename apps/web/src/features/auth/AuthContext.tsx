import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { PermissionCode } from '@elms/shared';
import { apiFetch, registerUnauthorizedHandler, setAccessToken } from '../../lib/api-client';

export interface AuthUserProfile {
  id: string;
  organizationId: string;
  officialEmail: string;
  employeeCodeLogin: string | null;
  mfaEnabled: boolean;
  status: string;
  lastLoginAt: string | null;
  organization: {
    id: string;
    name: string;
    slug: string;
    code: string;
    defaultTimezone: string;
  };
  employeeProfile: {
    id: string;
    employeeId: string;
    legalName: string;
    preferredName: string | null;
    officialEmail: string;
    personalEmail: string | null;
    phone: string | null;
    employmentStatus: string;
    timezone: string;
    department: { id: string; name: string; code: string };
    designation: { id: string; name: string; code: string };
    location: { id: string; name: string; code: string; timezone: string };
    employmentType: { id: string; name: string; code: string };
  } | null;
  roles: Array<{ id: string; code: string; name: string }>;
  permissions: Record<string, string>;
}

interface LoginResult {
  mfaRequired: boolean;
  mfaToken?: string;
}

interface AuthContextValue {
  user: AuthUserProfile | null;
  isLoading: boolean;
  login: (identifier: string, password: string, organizationSlug?: string) => Promise<LoginResult>;
  verifyMfa: (mfaToken: string, code: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  hasPermission: (permission: PermissionCode | string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserProfile | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setUser(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const res = await apiFetch<AuthUserProfile>('/auth/me');
    setUser(res.data);
  }, []);

  useEffect(() => {
    registerUnauthorizedHandler(clearSession);
  }, [clearSession]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const refreshRes = await apiFetch<{ accessToken: string }>('/auth/refresh', {
          method: 'POST',
          skipAuthRefresh: true,
        });
        setAccessToken(refreshRes.data.accessToken);
        const meRes = await apiFetch<AuthUserProfile>('/auth/me');
        if (active) setUser(meRes.data);
      } catch {
        if (active) clearSession();
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [clearSession]);

  const login = async (identifier: string, password: string, organizationSlug?: string): Promise<LoginResult> => {
    const res = await apiFetch<{
      mfaRequired: boolean;
      mfaToken?: string;
      accessToken?: string;
      user?: AuthUserProfile;
    }>('/auth/login', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ identifier, password, organizationSlug: organizationSlug || undefined }),
    });

    if (res.data.mfaRequired) {
      return { mfaRequired: true, mfaToken: res.data.mfaToken };
    }

    if (res.data.accessToken && res.data.user) {
      setAccessToken(res.data.accessToken);
      setUser(res.data.user);
    }
    return { mfaRequired: false };
  };

  const verifyMfa = async (mfaToken: string, code: string) => {
    const res = await apiFetch<{ accessToken: string; user: AuthUserProfile }>('/auth/mfa/verify', {
      method: 'POST',
      skipAuthRefresh: true,
      body: JSON.stringify({ mfaToken, code }),
    });
    setAccessToken(res.data.accessToken);
    setUser(res.data.user);
  };

  const logout = async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } finally {
      clearSession();
    }
  };

  const hasPermission = useCallback(
    (permission: PermissionCode | string) => Boolean(user?.permissions[permission]),
    [user],
  );

  return (
    <AuthContext.Provider value={{ user, isLoading, login, verifyMfa, logout, refreshProfile, hasPermission }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

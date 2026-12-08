import type { ApiErrorResponse, ApiSuccessResponse } from '@elms/shared';

const API_BASE = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:4000/api/v1';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

let accessTokenRef: string | null = null;
let refreshPromise: Promise<string | null> | null = null;
let onUnauthorizedCallback: (() => void) | null = null;

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie
    .split('; ')
    .find((row) => row.startsWith('elms_csrf='));
  return match ? decodeURIComponent(match.slice('elms_csrf='.length)) : null;
}

async function ensureCsrfToken(): Promise<string | null> {
  const existing = readCsrfCookie();
  if (existing) return existing;
  try {
    const res = await fetch(`${API_BASE}/auth/csrf`, {
      method: 'GET',
      credentials: 'include',
    });
    if (!res.ok) return readCsrfCookie();
    const json = (await res.json()) as ApiSuccessResponse<{ csrfToken?: string }>;
    return json.data?.csrfToken ?? readCsrfCookie();
  } catch {
    return null;
  }
}

export function setAccessToken(token: string | null): void {
  accessTokenRef = token;
}

export function getAccessToken(): string | null {
  return accessTokenRef;
}

export function registerUnauthorizedHandler(cb: () => void): void {
  onUnauthorizedCallback = cb;
}

async function attemptTokenRefresh(): Promise<string | null> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const csrfToken = await ensureCsrfToken();
        const res = await fetch(`${API_BASE}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
          },
        });
        if (!res.ok) return null;
        const body = (await res.json()) as ApiSuccessResponse<{ accessToken: string }>;
        accessTokenRef = body.data.accessToken;
        return accessTokenRef;
      } catch {
        return null;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {},
): Promise<ApiSuccessResponse<T>> {
  const { skipAuthRefresh, headers, ...rest } = options;

  const csrfToken = readCsrfCookie();
  const execute = async (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      ...rest,
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(headers ?? {}),
      },
    });

  let response = await execute(accessTokenRef);

  if (response.status === 401 && !skipAuthRefresh) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      response = await execute(refreshed);
    } else {
      accessTokenRef = null;
      onUnauthorizedCallback?.();
    }
  }

  const json = (await response.json().catch(() => null)) as ApiSuccessResponse<T> | ApiErrorResponse | null;

  if (!response.ok || !json || !json.success) {
    const errPayload = json && !json.success ? json.error : null;
    throw new ApiClientError(
      response.status,
      errPayload?.code ?? 'HTTP_ERROR',
      errPayload?.message ?? `Request failed with status ${response.status}`,
      errPayload?.details,
    );
  }

  return json;
}

export async function apiUpload<T>(path: string, formData: FormData): Promise<ApiSuccessResponse<T>> {
  const csrfToken = readCsrfCookie();
  const execute = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      method: 'POST',
      credentials: 'include',
      headers: {
        ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    });

  let response = await execute(accessTokenRef);
  if (response.status === 401) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      response = await execute(refreshed);
    } else {
      accessTokenRef = null;
      onUnauthorizedCallback?.();
    }
  }

  const json = (await response.json().catch(() => null)) as ApiSuccessResponse<T> | ApiErrorResponse | null;
  if (!response.ok || !json || !json.success) {
    const errPayload = json && !json.success ? json.error : null;
    throw new ApiClientError(
      response.status,
      errPayload?.code ?? 'HTTP_ERROR',
      errPayload?.message ?? `Upload failed with status ${response.status}`,
      errPayload?.details,
    );
  }
  return json;
}

export async function apiDownloadFile(path: string, fallbackName: string): Promise<void> {
  const execute = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      method: 'GET',
      credentials: 'include',
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

  let response = await execute(accessTokenRef);
  if (response.status === 401) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      response = await execute(refreshed);
    }
  }

  if (!response.ok) {
    throw new ApiClientError(response.status, 'DOWNLOAD_ERROR', 'Failed to download attachment');
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

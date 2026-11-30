let memoryAuthToken: string | null = null;
let memoryAdminToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setAdminToken(token: string | null): void {
  memoryAdminToken = token;
}

export function getAdminToken(): string | null {
  return memoryAdminToken;
}

export class ApiError extends Error {
  status: number;
  quotaExceeded: boolean;

  constructor(message: string, status: number, quotaExceeded = false) {
    super(message);
    this.status = status;
    this.quotaExceeded = quotaExceeded;
  }
}

export async function apiRequest<T>(
  url: string,
  options: RequestInit = {},
  includeAdminToken = false
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };

  if (memoryAuthToken) {
    headers['Authorization'] = `Bearer ${memoryAuthToken}`;
  }
  if (includeAdminToken && memoryAdminToken) {
    headers['x-admin-token'] = memoryAdminToken;
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const payload = (await res.json().catch(() => ({}))) as {
    error?: string;
    quotaExceeded?: boolean;
  } & T;

  if (res.status === 429 || payload.quotaExceeded) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }

  if (!res.ok) {
    throw new ApiError(
      payload.error || `Request failed (${res.status})`,
      res.status,
      Boolean(payload.quotaExceeded || res.status === 429)
    );
  }

  return payload;
}

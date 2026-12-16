import type { BreakRecord, BreakRule, PaginationMeta, Profile, Shift, TimeEntry } from '../types/api';

const API_BASE = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001').replace(/\/+$/, '');

export class MobileApiError extends Error {
  public readonly statusCode: number;

  public constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'MobileApiError';
    this.statusCode = statusCode;
  }
}

let unauthorizedHandler: (() => void) | null = null;
export function setMobileUnauthorizedHandler(handler: () => void): void {
  unauthorizedHandler = handler;
}

async function request<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string };
      if (body?.message) message = body.message;
    } catch {
      // ignore non-JSON error
    }
    if (res.status === 401 && unauthorizedHandler) {
      unauthorizedHandler();
    }
    throw new MobileApiError(res.status, message);
  }

  return (await res.json()) as T;
}

export const mobileApi = {
  login: (email: string, password: string) =>
    request<{ accessToken: string; expiresAt: number | null; user: Profile }>('/auth/login', null, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (name: string, email: string, password: string) =>
    request<{ accessToken: string | null; expiresAt: number | null; user: Profile }>('/auth/register', null, {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
    }),

  forgotPassword: (email: string) =>
    request<{ message: string }>('/auth/forgot-password', null, {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  me: (token: string) => request<{ user: Profile }>('/auth/me', token),

  getActiveEntry: (token: string) =>
    request<{ activeEntry: TimeEntry | null; todayShift: Shift | null; breakRules: BreakRule[]; serverTime: string }>(
      '/time-entries/active',
      token,
    ),

  clockIn: (token: string) =>
    request<{ data: TimeEntry }>('/time-entries/clock-in', token, { method: 'POST' }),

  clockOut: (token: string) =>
    request<{ data: TimeEntry }>('/time-entries/clock-out', token, { method: 'POST' }),

  startBreak: (token: string, entryId: string) =>
    request<{ data: BreakRecord }>(`/time-entries/${entryId}/breaks`, token, { method: 'POST' }),

  endBreak: (token: string, breakId: string) =>
    request<{ data: BreakRecord }>(`/breaks/${breakId}/end`, token, { method: 'PATCH' }),

  getMyShifts: (token: string, from?: string, to?: string) => {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ data: Shift[] }>(`/shifts/my${suffix}`, token);
  },

  getMyTimeEntries: (token: string, page = 1, limit = 15) =>
    request<{ data: TimeEntry[]; pagination: PaginationMeta }>(
      `/time-entries/my?page=${page}&limit=${limit}`,
      token,
    ),

  getBreakRules: (token: string) => request<{ data: BreakRule[] }>('/break-rules', token),

  uploadAvatar: (token: string, uri: string, mimeType: string, fileName: string) => {
    const form = new FormData();
    form.append('file', { uri, type: mimeType, name: fileName } as unknown as Blob);
    return request<{ avatar_path: string; avatar_url: string }>('/profile/avatar', token, {
      method: 'POST',
      body: form,
    });
  },
};

import type {
  DashboardSummary,
  ExportResponse,
  PaginatedResponse,
  Profile,
  ReportPeriod,
  ReportSummary,
  Shift,
  ShiftStatus,
  TimeEntry,
  TimeEntryStatus,
} from '../types/api';

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/+$/, '') || 'http://localhost:3001';

export class ApiClientError extends Error {
  public readonly statusCode: number;

  public constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.statusCode = statusCode;
  }
}

let onUnauthorizedCallback: (() => void) | null = null;
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedCallback = handler;
}

async function request<T>(path: string, token: string | null, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const errBody = (await res.json()) as { message?: string };
      if (errBody?.message) message = errBody.message;
    } catch {
      // ignore non-JSON error body
    }
    if (res.status === 401 && onUnauthorizedCallback) {
      onUnauthorizedCallback();
    }
    throw new ApiClientError(res.status, message);
  }

  return (await res.json()) as T;
}

export const api = {
  login: (email: string, password: string) =>
    request<{ accessToken: string; expiresAt: number | null; user: Profile }>('/auth/login', null, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  me: (token: string) => request<{ user: Profile }>('/auth/me', token),

  getDashboardSummary: (token: string) => request<DashboardSummary>('/dashboard/summary', token),

  listEmployees: (token: string) => request<{ data: Profile[] }>('/employees', token),

  listTimeEntries: (
    token: string,
    params: { employee_id?: string; from?: string; to?: string; status?: TimeEntryStatus; page?: number; limit?: number },
  ) => {
    const qs = new URLSearchParams();
    if (params.employee_id) qs.set('employee_id', params.employee_id);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<PaginatedResponse<TimeEntry>>(`/time-entries?${qs.toString()}`, token);
  },

  correctTimeEntry: (
    token: string,
    id: string,
    payload: { clock_in?: string; clock_out?: string; correction_note: string },
  ) =>
    request<{ data: TimeEntry }>(`/time-entries/${id}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  approveTimeEntry: (token: string, id: string) =>
    request<{ data: TimeEntry }>(`/time-entries/${id}/approve`, token, {
      method: 'PATCH',
    }),

  listShifts: (
    token: string,
    params: { employee_id?: string; week?: string; status?: ShiftStatus; page?: number; limit?: number },
  ) => {
    const qs = new URLSearchParams();
    if (params.employee_id) qs.set('employee_id', params.employee_id);
    if (params.week) qs.set('week', params.week);
    if (params.status) qs.set('status', params.status);
    if (params.page) qs.set('page', String(params.page));
    if (params.limit) qs.set('limit', String(params.limit));
    return request<PaginatedResponse<Shift>>(`/shifts?${qs.toString()}`, token);
  },

  createShift: (
    token: string,
    payload: { user_id: string; planned_start: string; planned_end: string; location: string },
  ) =>
    request<{ data: Shift }>('/shifts', token, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateShift: (
    token: string,
    id: string,
    payload: { planned_start?: string; planned_end?: string; location?: string; status?: ShiftStatus },
  ) =>
    request<{ data: Shift }>(`/shifts/${id}`, token, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getReportSummary: (
    token: string,
    params: { period: ReportPeriod; from?: string; to?: string; employee_id?: string },
  ) => {
    const qs = new URLSearchParams({ period: params.period });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.employee_id) qs.set('employee_id', params.employee_id);
    return request<ReportSummary>(`/reports/summary?${qs.toString()}`, token);
  },

  exportReport: (
    token: string,
    params: { period: ReportPeriod; from?: string; to?: string; employee_id?: string },
  ) => {
    const qs = new URLSearchParams({ period: params.period, format: 'json' });
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    if (params.employee_id) qs.set('employee_id', params.employee_id);
    return request<ExportResponse>(`/reports/export?${qs.toString()}`, token);
  },
};

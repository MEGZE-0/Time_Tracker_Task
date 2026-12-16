import { normalizeBaseUrl } from './config.js';
import type {
  ActiveEntryResponse,
  AdminShiftsQuery,
  AdminTimeEntriesQuery,
  AuthResponse,
  AvatarBase64UploadRequest,
  AvatarMultipartUploadRequest,
  AvatarUploadResponse,
  BreakRecord,
  BreakRule,
  CorrectTimeEntryRequest,
  CreateShiftRequest,
  DashboardSummaryResponse,
  DataResponse,
  ExportJsonResponse,
  ForgotPasswordRequest,
  HealthResponse,
  LoginRequest,
  LoginResponse,
  MeResponse,
  MessageResponse,
  MyShiftsQuery,
  MyTimeEntriesQuery,
  Paginated,
  Profile,
  RegisterRequest,
  ReportExportQuery,
  ReportSummaryQuery,
  ReportSummaryResponse,
  Shift,
  TimeEntry,
  UpdateShiftRequest,
} from './types.js';

export interface ApiResponse<T = unknown> {
  status: number;
  ok: boolean;
  headers: Headers;
  data: T;
  rawText: string;
}

export type QueryParams = Record<string, string | number | boolean | undefined>;

export interface RequestOptions {
  token?: string | undefined;
  query?: QueryParams | undefined;
  body?: unknown;
  headers?: Record<string, string> | undefined;
  timeoutMs?: number | undefined;
}

export interface ClientOptions {
  defaultToken?: string | undefined;
  timeoutMs?: number | undefined;
}

function isMultipartPayload(
  payload: AvatarBase64UploadRequest | AvatarMultipartUploadRequest,
): payload is AvatarMultipartUploadRequest {
  return 'content' in payload;
}

function shouldParseAsJson(contentType: string | null, trimmedText: string): boolean {
  if (trimmedText.length === 0) {
    return false;
  }
  const lowerCt = (contentType ?? '').toLowerCase();
  if (lowerCt.includes('application/json') || lowerCt.includes('+json')) {
    return true;
  }
  return trimmedText.startsWith('{') || trimmedText.startsWith('[');
}

export class TimeTrackerClient {
  public readonly baseUrl: string;
  private readonly defaultToken: string | undefined;
  private readonly timeoutMs: number;

  public constructor(baseUrl: string, options?: ClientOptions) {
    const normalized = normalizeBaseUrl(baseUrl);
    if (!normalized) {
      throw new Error('TimeTrackerClient requires a non-empty baseUrl.');
    }
    this.baseUrl = normalized;
    this.defaultToken = options?.defaultToken;
    this.timeoutMs = options?.timeoutMs ?? 15_000;
  }

  public withToken(token?: string): TimeTrackerClient {
    return new TimeTrackerClient(this.baseUrl, {
      defaultToken: token,
      timeoutMs: this.timeoutMs,
    });
  }

  public buildUrl(endpointPath: string, query?: QueryParams): string {
    const normalizedPath = endpointPath.startsWith('/') ? endpointPath : `/${endpointPath}`;
    const url = new URL(`${this.baseUrl}${normalizedPath}`);
    if (query) {
      for (const [key, value] of Object.entries(query)) {
        if (value !== undefined) {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  public async request<T = unknown>(
    method: string,
    endpointPath: string,
    options?: RequestOptions,
  ): Promise<ApiResponse<T>> {
    const url = this.buildUrl(endpointPath, options?.query);
    return this.executeFetch<T>(method, url, options);
  }

  private async executeFetch<T>(
    method: string,
    url: string,
    options?: RequestOptions,
    attachAuth = true,
  ): Promise<ApiResponse<T>> {
    const headers: Record<string, string> = {};
    if (options?.headers) {
      for (const [key, value] of Object.entries(options.headers)) {
        headers[key] = value;
      }
    }

    const token = options?.token ?? this.defaultToken;
    if (attachAuth && token !== undefined && token.length > 0 && !('authorization' in lowerKeys(headers))) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    let bodyToSend: RequestInit['body'] | undefined;
    if (options?.body !== undefined) {
      if (options.body instanceof FormData) {
        bodyToSend = options.body;
      } else if (typeof options.body === 'string') {
        bodyToSend = options.body;
        if (!('content-type' in lowerKeys(headers))) {
          headers['Content-Type'] = 'application/json';
        }
      } else if (options.body instanceof Uint8Array) {
        bodyToSend = new Blob([new Uint8Array(options.body)]);
      } else {
        bodyToSend = JSON.stringify(options.body);
        if (!('content-type' in lowerKeys(headers))) {
          headers['Content-Type'] = 'application/json';
        }
      }
    }

    const init: RequestInit = { method };
    if (Object.keys(headers).length > 0) {
      init.headers = headers;
    }
    if (bodyToSend !== undefined) {
      init.body = bodyToSend;
    }
    const timeoutMs = options?.timeoutMs ?? this.timeoutMs;
    if (timeoutMs > 0) {
      init.signal = AbortSignal.timeout(timeoutMs);
    }

    const response = await fetch(url, init);
    const rawText = await response.text();
    const trimmed = rawText.trim();

    let data: unknown = rawText;
    if (shouldParseAsJson(response.headers.get('content-type'), trimmed)) {
      try {
        data = JSON.parse(trimmed) as unknown;
      } catch {
        data = rawText;
      }
    }

    return {
      status: response.status,
      ok: response.ok,
      headers: response.headers,
      data: data as T,
      rawText,
    };
  }

  // Health
  public health(): Promise<ApiResponse<HealthResponse>> {
    return this.request<HealthResponse>('GET', '/health');
  }

  // Auth & Profile
  public register(body: RegisterRequest | Record<string, unknown>): Promise<ApiResponse<AuthResponse>> {
    return this.request<AuthResponse>('POST', '/auth/register', { body });
  }

  public login(body: LoginRequest | Record<string, unknown>): Promise<ApiResponse<LoginResponse>> {
    return this.request<LoginResponse>('POST', '/auth/login', { body });
  }

  public forgotPassword(
    body: ForgotPasswordRequest | Record<string, unknown>,
  ): Promise<ApiResponse<MessageResponse>> {
    return this.request<MessageResponse>('POST', '/auth/forgot-password', { body });
  }

  public me(token?: string): Promise<ApiResponse<MeResponse>> {
    return this.request<MeResponse>('GET', '/auth/me', { token });
  }

  public uploadAvatar(
    payload: AvatarBase64UploadRequest | AvatarMultipartUploadRequest | Record<string, unknown>,
    token?: string,
  ): Promise<ApiResponse<AvatarUploadResponse>> {
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'fileName' in payload &&
      'mimeType' in payload &&
      'content' in payload &&
      isMultipartPayload(payload as AvatarBase64UploadRequest | AvatarMultipartUploadRequest)
    ) {
      const mp = payload as AvatarMultipartUploadRequest;
      const form = new FormData();
      const blob = new Blob([new Uint8Array(mp.content)], { type: mp.mimeType });
      form.append(mp.fieldName ?? 'file', blob, mp.fileName);
      return this.request<AvatarUploadResponse>('POST', '/profile/avatar', {
        token,
        body: form,
      });
    }
    return this.request<AvatarUploadResponse>('POST', '/profile/avatar', {
      token,
      body: payload,
    });
  }

  // Break rules & Employees
  public getBreakRules(token?: string): Promise<ApiResponse<DataResponse<BreakRule[]>>> {
    return this.request<DataResponse<BreakRule[]>>('GET', '/break-rules', { token });
  }

  public getEmployees(token?: string): Promise<ApiResponse<DataResponse<Profile[]>>> {
    return this.request<DataResponse<Profile[]>>('GET', '/employees', { token });
  }

  // Shifts
  public getMyShifts(
    query?: MyShiftsQuery,
    token?: string,
  ): Promise<ApiResponse<DataResponse<Shift[]>>> {
    return this.request<DataResponse<Shift[]>>('GET', '/shifts/my', {
      token,
      query: query ? { ...query } : undefined,
    });
  }

  public getShifts(
    query?: AdminShiftsQuery,
    token?: string,
  ): Promise<ApiResponse<Paginated<Shift>>> {
    return this.request<Paginated<Shift>>('GET', '/shifts', {
      token,
      query: query ? { ...query } : undefined,
    });
  }

  public createShift(
    body: CreateShiftRequest | Record<string, unknown>,
    token?: string,
  ): Promise<ApiResponse<DataResponse<Shift>>> {
    return this.request<DataResponse<Shift>>('POST', '/shifts', { token, body });
  }

  public updateShift(
    shiftId: string,
    body: UpdateShiftRequest | Record<string, unknown>,
    token?: string,
  ): Promise<ApiResponse<DataResponse<Shift>>> {
    return this.request<DataResponse<Shift>>('PATCH', `/shifts/${encodeURIComponent(shiftId)}`, {
      token,
      body,
    });
  }

  // Time Entries & Breaks
  public getActiveTimeEntry(token?: string): Promise<ApiResponse<ActiveEntryResponse>> {
    return this.request<ActiveEntryResponse>('GET', '/time-entries/active', { token });
  }

  public clockIn(
    token?: string,
    body?: Record<string, unknown>,
  ): Promise<ApiResponse<DataResponse<TimeEntry>>> {
    return this.request<DataResponse<TimeEntry>>('POST', '/time-entries/clock-in', {
      token,
      body,
    });
  }

  public clockOut(
    token?: string,
    body?: Record<string, unknown>,
  ): Promise<ApiResponse<DataResponse<TimeEntry>>> {
    return this.request<DataResponse<TimeEntry>>('POST', '/time-entries/clock-out', {
      token,
      body,
    });
  }

  public startBreak(
    entryId: string,
    token?: string,
    body?: Record<string, unknown>,
  ): Promise<ApiResponse<DataResponse<BreakRecord>>> {
    return this.request<DataResponse<BreakRecord>>(
      'POST',
      `/time-entries/${encodeURIComponent(entryId)}/breaks`,
      { token, body },
    );
  }

  public endBreak(
    breakId: string,
    token?: string,
    body?: Record<string, unknown>,
  ): Promise<ApiResponse<DataResponse<BreakRecord>>> {
    return this.request<DataResponse<BreakRecord>>(
      'PATCH',
      `/breaks/${encodeURIComponent(breakId)}/end`,
      { token, body },
    );
  }

  public getMyTimeEntries(
    query?: MyTimeEntriesQuery,
    token?: string,
  ): Promise<ApiResponse<Paginated<TimeEntry>>> {
    return this.request<Paginated<TimeEntry>>('GET', '/time-entries/my', {
      token,
      query: query ? { ...query } : undefined,
    });
  }

  public getTimeEntries(
    query?: AdminTimeEntriesQuery,
    token?: string,
  ): Promise<ApiResponse<Paginated<TimeEntry>>> {
    return this.request<Paginated<TimeEntry>>('GET', '/time-entries', {
      token,
      query: query ? { ...query } : undefined,
    });
  }

  public correctTimeEntry(
    entryId: string,
    body: CorrectTimeEntryRequest | Record<string, unknown>,
    token?: string,
  ): Promise<ApiResponse<DataResponse<TimeEntry>>> {
    return this.request<DataResponse<TimeEntry>>(
      'PATCH',
      `/time-entries/${encodeURIComponent(entryId)}`,
      { token, body },
    );
  }

  public approveTimeEntry(
    entryId: string,
    token?: string,
  ): Promise<ApiResponse<DataResponse<TimeEntry>>> {
    return this.request<DataResponse<TimeEntry>>(
      'PATCH',
      `/time-entries/${encodeURIComponent(entryId)}/approve`,
      { token },
    );
  }

  // Dashboard & Reports
  public getDashboardSummary(token?: string): Promise<ApiResponse<DashboardSummaryResponse>> {
    return this.request<DashboardSummaryResponse>('GET', '/dashboard/summary', { token });
  }

  public getReportSummary(
    query?: ReportSummaryQuery,
    token?: string,
  ): Promise<ApiResponse<ReportSummaryResponse>> {
    return this.request<ReportSummaryResponse>('GET', '/reports/summary', {
      token,
      query: query ? { ...query } : undefined,
    });
  }

  public exportReport(
    query?: ReportExportQuery,
    token?: string,
    headers?: Record<string, string>,
  ): Promise<ApiResponse<ExportJsonResponse | string>> {
    return this.request<ExportJsonResponse | string>('GET', '/reports/export', {
      token,
      query: query ? { ...query } : undefined,
      headers,
    });
  }

  public downloadExport(pathOrUrl: string, token?: string): Promise<ApiResponse<string>> {
    if (pathOrUrl.startsWith('http://') || pathOrUrl.startsWith('https://')) {
      const targetOrigin = new URL(pathOrUrl).origin;
      const baseOrigin = new URL(this.baseUrl).origin;
      const sameOrigin = targetOrigin === baseOrigin;
      return this.executeFetch<string>('GET', pathOrUrl, { token }, sameOrigin);
    }
    if (pathOrUrl.startsWith('/')) {
      return this.request<string>('GET', pathOrUrl, { token });
    }
    return this.request<string>('GET', '/reports/exports/download', {
      token,
      query: { path: pathOrUrl },
    });
  }
}

function lowerKeys(record: Record<string, string>): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    result[k.toLowerCase()] = v;
  }
  return result;
}

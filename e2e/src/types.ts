export type Role = 'employee' | 'admin' | 'manager';

export type ShiftStatus = 'scheduled' | 'cancelled';

export type TimeEntryStatus = 'pending' | 'approved' | 'corrected';

export type ReportPeriod = 'day' | 'week' | 'month';

export type TimeEntryView = 'day' | 'week';

export type ServerMode = 'supabase' | 'memory';

export interface Credentials {
  email: string;
  password: string;
}

export interface Profile {
  id: string;
  email: string;
  name: string;
  role: Role;
  weekly_target_hours: number;
  avatar_path: string | null;
  avatar_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface Shift {
  id: string;
  user_id: string;
  employee_name?: string;
  planned_start: string;
  planned_end: string;
  location: string;
  status: ShiftStatus;
  created_at: string;
  updated_at: string;
}

export interface BreakRecord {
  id: string;
  time_entry_id: string;
  start_at: string;
  end_at: string | null;
  duration_minutes: number | null;
}

export interface BreakRule {
  id: string;
  min_work_minutes: number;
  required_break_minutes: number;
  is_active: boolean;
}

export interface EntryMetrics {
  gross_minutes: number;
  break_minutes: number;
  net_minutes: number;
  overtime_minutes: number;
  late_minutes: number;
  required_break_minutes: number;
  break_compliant: boolean;
  break_warning: string | null;
}

export interface TimeEntry {
  id: string;
  user_id: string;
  employee_name?: string;
  employee_email?: string;
  shift_id: string | null;
  shift?: Shift | null;
  clock_in: string;
  clock_out: string | null;
  status: TimeEntryStatus;
  corrected_by: string | null;
  correction_note: string | null;
  corrected_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  breaks: BreakRecord[];
  metrics: EntryMetrics;
  created_at: string;
  updated_at: string;
}

export interface ErrorEnvelope {
  statusCode: number;
  error: string;
  message: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface Paginated<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface DataResponse<T> {
  data: T;
}

export interface HealthResponse {
  status: string;
  timestamp: string;
  timezone: string;
  mode: ServerMode;
}

export interface AuthResponse {
  accessToken: string | null;
  refreshToken?: string | null;
  expiresAt: number | null;
  user: Profile;
}

export interface LoginResponse {
  accessToken: string;
  refreshToken?: string | null;
  expiresAt: number;
  user: Profile;
}

export interface MeResponse {
  user: Profile;
}

export interface MessageResponse {
  message: string;
}

export interface AvatarUploadResponse {
  avatar_path: string;
  avatar_url: string;
  user: Profile;
}

export interface ActiveEntryResponse {
  activeEntry: TimeEntry | null;
  todayShift: Shift | null;
  breakRules: BreakRule[];
  serverTime: string;
}

export interface DashboardComplianceWarning {
  entryId: string;
  userId: string;
  employeeName: string;
  date: string;
  warning: string;
}

export interface DashboardKpis {
  clockedInNow: number;
  weeklyHours: number;
  overtimeHours: number;
  lateArrivalsToday: number;
}

export interface DashboardSummaryResponse {
  kpis: DashboardKpis;
  recentActivity: TimeEntry[];
  complianceWarnings: DashboardComplianceWarning[];
  activeClockedIn: TimeEntry[];
}

export interface ReportSummaryTotals {
  totalNetMinutes: number;
  totalBreakMinutes: number;
  totalOvertimeMinutes: number;
  totalLateMinutes: number;
  entryCount: number;
  missingBreakCount: number;
  shiftOvertimeMinutes?: number;
  weeklyOvertimeMinutes?: number;
}

export interface ReportSummaryBucket {
  key: string;
  label: string;
  netMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  entryCount: number;
  missingBreakCount: number;
}

export interface ReportSummaryByEmployee {
  userId: string;
  employeeName: string;
  netMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  entryCount: number;
  missingBreakCount: number;
  shiftOvertimeMinutes?: number;
  weeklyOvertimeMinutes?: number;
}

export interface ReportSummaryResponse {
  period: ReportPeriod;
  from: string;
  to: string;
  totals: ReportSummaryTotals;
  buckets: ReportSummaryBucket[];
  byEmployee: ReportSummaryByEmployee[];
}

export interface ExportJsonResponse {
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  rowCount?: number;
  contentType?: string;
  csv?: string;
  csvPreview?: string;
}

// Request & Query DTOs (optional fields allow `| undefined` for exactOptionalPropertyTypes compatibility)

export interface RegisterRequest {
  name: string;
  email: string;
  password: string;
  role?: string | undefined;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface AvatarBase64UploadRequest {
  fileName: string;
  mimeType: string;
  base64Data: string;
}

export interface AvatarMultipartUploadRequest {
  fileName: string;
  mimeType: string;
  content: Uint8Array;
  fieldName?: string | undefined;
}

export interface CreateShiftRequest {
  user_id: string;
  planned_start: string;
  planned_end: string;
  location: string;
}

export interface UpdateShiftRequest {
  planned_start?: string | undefined;
  planned_end?: string | undefined;
  location?: string | undefined;
  status?: ShiftStatus | undefined;
}

export interface CorrectTimeEntryRequest {
  clock_in?: string | undefined;
  clock_out?: string | undefined;
  correction_note: string;
}

export interface MyShiftsQuery {
  from?: string | undefined;
  to?: string | undefined;
}

export interface AdminShiftsQuery {
  userId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  status?: ShiftStatus | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface MyTimeEntriesQuery {
  from?: string | undefined;
  to?: string | undefined;
  view?: TimeEntryView | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface AdminTimeEntriesQuery {
  userId?: string | undefined;
  from?: string | undefined;
  to?: string | undefined;
  status?: TimeEntryStatus | undefined;
  page?: number | undefined;
  limit?: number | undefined;
}

export interface ReportSummaryQuery {
  period?: ReportPeriod | undefined;
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
}

export interface ReportExportQuery {
  period?: ReportPeriod | undefined;
  from?: string | undefined;
  to?: string | undefined;
  userId?: string | undefined;
  format?: 'json' | 'csv' | undefined;
  download?: 1 | 0 | boolean | undefined;
}

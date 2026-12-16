export type Role = 'employee' | 'admin' | 'manager';
export type ShiftStatus = 'scheduled' | 'cancelled';
export type TimeEntryStatus = 'pending' | 'approved' | 'corrected';
export type ReportPeriod = 'day' | 'week' | 'month';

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

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: PaginationMeta;
}

export interface DashboardSummary {
  kpis: {
    clockedInNow: number;
    weeklyHours: number;
    overtimeHours: number;
    lateArrivalsToday: number;
  };
  activeClockedIn: TimeEntry[];
  weeklyChart: Array<{
    date: string;
    netMinutes: number;
    plannedMinutes: number;
    overtimeMinutes: number;
    lateMinutes: number;
  }>;
  complianceWarnings: Array<{
    entryId: string;
    userId: string;
    employeeName: string;
    date: string;
    warning: string;
  }>;
  recentActivity: TimeEntry[];
}

export interface ReportEmployeeSummary {
  userId: string;
  employeeName: string;
  employeeEmail: string;
  weeklyTargetHours: number;
  entryCount: number;
  netMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  missingBreakCount: number;
}

export interface ReportSummary {
  period: ReportPeriod;
  from: string;
  to: string;
  timezone: string;
  totals: {
    entryCount: number;
    totalNetMinutes: number;
    totalBreakMinutes: number;
    totalOvertimeMinutes: number;
    totalLateMinutes: number;
    missingBreakCount: number;
  };
  byEmployee: ReportEmployeeSummary[];
  buckets: Array<{
    key: string;
    label: string;
    netMinutes: number;
    breakMinutes: number;
    overtimeMinutes: number;
    lateMinutes: number;
    entryCount: number;
    missingBreakCount: number;
  }>;
}

export interface ExportResponse {
  fileName: string;
  storagePath: string;
  downloadUrl: string;
  rowCount: number;
  contentType: string;
  csv: string;
}

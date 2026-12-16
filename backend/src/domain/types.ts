export type Role = 'employee' | 'admin' | 'manager';

export type ShiftStatus = 'scheduled' | 'cancelled';

export type TimeEntryStatus = 'pending' | 'approved' | 'corrected';

export type ReportPeriod = 'day' | 'week' | 'month';

export type ServerMode = 'supabase' | 'memory';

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

export interface AuthSession {
  accessToken: string | null;
  refreshToken: string | null;
  expiresAt: number | null;
  user: Profile;
}

// Low-level persistence records (timestamps are ISO-8601 UTC strings)

export interface ProfileRecord {
  id: string;
  email: string;
  name: string;
  role: Role;
  weekly_target_hours: number;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
}

export interface ShiftRecord {
  id: string;
  user_id: string;
  planned_start: string;
  planned_end: string;
  location: string;
  status: ShiftStatus;
  created_at: string;
  updated_at: string;
}

export interface TimeEntryRecord {
  id: string;
  user_id: string;
  shift_id: string | null;
  clock_in: string;
  clock_out: string | null;
  status: TimeEntryStatus;
  corrected_by: string | null;
  correction_note: string | null;
  corrected_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface BreakRecordRow {
  id: string;
  time_entry_id: string;
  start_at: string;
  end_at: string | null;
}

export interface BreakRuleRecord {
  id: string;
  min_work_minutes: number;
  required_break_minutes: number;
  is_active: boolean;
}

export interface PaginationQuery {
  page: number;
  limit: number;
}

export interface PageResult<T> {
  items: T[];
  total: number;
}

export function toBreakRecord(row: BreakRecordRow): BreakRecord {
  const duration =
    row.end_at === null
      ? null
      : Math.max(0, Math.floor((Date.parse(row.end_at) - Date.parse(row.start_at)) / 60_000));
  return {
    id: row.id,
    time_entry_id: row.time_entry_id,
    start_at: row.start_at,
    end_at: row.end_at,
    duration_minutes: duration,
  };
}

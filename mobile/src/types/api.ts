export type Role = 'employee' | 'admin' | 'manager';
export type ShiftStatus = 'scheduled' | 'cancelled';
export type TimeEntryStatus = 'pending' | 'approved' | 'corrected';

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

export interface OfflineAttendanceAction {
  id: string;
  kind: 'clock-in' | 'clock-out' | 'start-break' | 'end-break';
  occurredAt: string;
  entryId: string;
  breakId?: string;
}

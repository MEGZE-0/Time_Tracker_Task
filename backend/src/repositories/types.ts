import type {
  BreakRecordRow,
  BreakRuleRecord,
  PageResult,
  Profile,
  ProfileRecord,
  ServerMode,
  ShiftRecord,
  ShiftStatus,
  TimeEntryRecord,
  TimeEntryStatus,
} from '../domain/types.js';

export interface ProviderSession {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number;
}

export interface AccountResult {
  profile: Profile;
  session: ProviderSession | null;
}

export interface RegisterAccountInput {
  name: string;
  email: string;
  password: string;
}

export interface StoreAvatarInput {
  userId: string;
  objectPath: string;
  bytes: Buffer;
  contentType: 'image/png' | 'image/jpeg' | 'image/webp';
}

export interface ShiftListFilter {
  userId?: string | undefined;
  fromIso?: string | null | undefined;
  toExclusiveIso?: string | null | undefined;
  status?: ShiftStatus | undefined;
  page: number;
  limit: number;
}

export interface EntryListFilter {
  userId?: string | undefined;
  fromIso?: string | null | undefined;
  toExclusiveIso?: string | null | undefined;
  status?: TimeEntryStatus | undefined;
  page: number;
  limit: number;
}

export interface EntryRangeFilter {
  userId?: string | undefined;
  fromIso?: string | null | undefined;
  toExclusiveIso?: string | null | undefined;
}

export interface CreateShiftInput {
  user_id: string;
  planned_start: string;
  planned_end: string;
  location: string;
}

export interface UpdateShiftPatch {
  planned_start?: string | undefined;
  planned_end?: string | undefined;
  location?: string | undefined;
  status?: ShiftStatus | undefined;
}

export interface UpdateEntryPatch {
  clock_in?: string | undefined;
  clock_out?: string | null | undefined;
  status?: TimeEntryStatus | undefined;
  corrected_by?: string | null | undefined;
  correction_note?: string | null | undefined;
  corrected_at?: string | null | undefined;
  approved_by?: string | null | undefined;
  approved_at?: string | null | undefined;
  updated_at?: string | undefined;
}

export interface OfflineAttendanceAction {
  id: string;
  kind: 'clock-in' | 'clock-out' | 'start-break' | 'end-break';
  entryId: string;
  breakId?: string;
  occurredAt: string;
}

export interface Repository {
  readonly mode: ServerMode;

  // Accounts & profiles
  registerAccount(input: RegisterAccountInput): Promise<AccountResult>;
  loginWithPassword(email: string, password: string): Promise<AccountResult | null>;
  refreshSession?(refreshToken: string): Promise<AccountResult | null>;
  requestPasswordReset(email: string): Promise<void>;
  findProfileById(id: string): Promise<Profile | null>;
  listEmployees(): Promise<Profile[]>;
  storeAvatar(input: StoreAvatarInput): Promise<{ avatar_path: string; avatar_url: string }>;
  resolveAvatarUrl(path: string | null): Promise<string | null>;
  updateProfileAvatarPath(userId: string, path: string): Promise<ProfileRecord | null>;

  // Shifts
  createShift(input: CreateShiftInput): Promise<ShiftRecord>;
  updateShift(id: string, patch: UpdateShiftPatch): Promise<ShiftRecord | null>;
  getShift(id: string): Promise<ShiftRecord | null>;
  getShiftsByIds(ids: readonly string[]): Promise<Map<string, ShiftRecord>>;
  listShifts(filter: ShiftListFilter): Promise<PageResult<ShiftRecord>>;
  listShiftsForUserRange(
    userId: string,
    fromIso: string | null,
    toExclusiveIso: string | null,
  ): Promise<ShiftRecord[]>;

  // Time entries
  clockInAtomic(userId: string, shiftId: string | null, clockInIso: string): Promise<TimeEntryRecord>;
  clockOutAtomic(userId: string, clockOutIso: string): Promise<TimeEntryRecord>;
  syncAttendanceAction(userId: string, action: OfflineAttendanceAction, shiftId: string | null): Promise<void>;
  getActiveEntry(userId: string): Promise<TimeEntryRecord | null>;
  getEntry(id: string): Promise<TimeEntryRecord | null>;
  updateEntry(id: string, patch: UpdateEntryPatch): Promise<TimeEntryRecord | null>;
  approveEntry(id: string, approverId: string, approvedAtIso: string): Promise<TimeEntryRecord | null>;
  listEntries(filter: EntryListFilter): Promise<PageResult<TimeEntryRecord>>;
  listEntriesForRange(filter: EntryRangeFilter): Promise<TimeEntryRecord[]>;

  // Breaks
  listBreaksForEntries(entryIds: readonly string[]): Promise<BreakRecordRow[]>;
  startBreakAtomic(entryId: string, userId: string, startAtIso: string): Promise<BreakRecordRow>;
  endBreakAtomic(breakId: string, userId: string, endAtIso: string): Promise<BreakRecordRow>;

  // Break rules
  listBreakRules(activeOnly: boolean): Promise<BreakRuleRecord[]>;

  // Report export storage
  storeExport(storagePath: string, csv: string): Promise<void>;
  getExport(storagePath: string): Promise<string | null>;
}

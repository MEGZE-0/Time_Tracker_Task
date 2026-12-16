import { randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import type {
  BreakRecordRow,
  BreakRuleRecord,
  PageResult,
  Profile,
  ProfileRecord,
  Role,
  ShiftRecord,
  TimeEntryRecord,
  TimeEntryStatus,
} from '../domain/types.js';
import { conflict, forbidden, notFound } from '../lib/errors.js';
import { localWallClockToUtcMs, toDateKey } from '../lib/time.js';
import type {
  AccountResult,
  CreateShiftInput,
  EntryListFilter,
  EntryRangeFilter,
  OfflineAttendanceAction,
  RegisterAccountInput,
  Repository,
  ShiftListFilter,
  StoreAvatarInput,
  UpdateEntryPatch,
  UpdateShiftPatch,
} from './types.js';

interface MemoryUser {
  record: ProfileRecord;
  passwordSalt: string;
  passwordHash: string;
}

interface MemoryBreak {
  row: BreakRecordRow;
}

interface MemoryAvatar {
  bytes: Buffer;
  contentType: string;
}

export interface MemoryRepoOptions {
  seed?: boolean;
  timezone?: string;
  now?: () => number;
}

const MEMORY_JWT_PASSWORD_PEPPER = 'time-tracker-memory-repo';

function hashPassword(password: string, salt: string): string {
  return scryptSync(`${password}:${MEMORY_JWT_PASSWORD_PEPPER}`, salt, 32).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function sortByDate<T>(items: T[], key: (item: T) => string, direction: 'asc' | 'desc' = 'asc'): T[] {
  const factor = direction === 'asc' ? 1 : -1;
  return items.sort((a, b) => (Date.parse(key(a)) - Date.parse(key(b))) * factor);
}

export class MemoryRepo implements Repository {
  public readonly mode = 'memory' as const;

  private readonly users = new Map<string, MemoryUser>();
  private readonly userIdByEmail = new Map<string, string>();
  private readonly shifts = new Map<string, ShiftRecord>();
  private readonly entries = new Map<string, TimeEntryRecord>();
  private readonly breaks = new Map<string, MemoryBreak>();
  private readonly syncedActions = new Map<string, { payload: string; result: Promise<void> }>();
  private readonly rules: BreakRuleRecord[] = [];
  private readonly avatars = new Map<string, MemoryAvatar>();
  private readonly exportsStore = new Map<string, string>();
  private readonly timezone: string;
  private readonly now: () => number;

  public constructor(options: MemoryRepoOptions = {}) {
    this.timezone = options.timezone ?? 'Africa/Cairo';
    this.now = options.now ?? (() => Date.now());

    this.rules.push({
      id: '11111111-1111-4111-8111-111111111111',
      min_work_minutes: 360,
      required_break_minutes: 30,
      is_active: true,
    });

    if (options.seed !== false) {
      this.seedDefaults();
    }
  }

  // ---------------------------------------------------------------------------
  // Accounts & profiles
  // ---------------------------------------------------------------------------

  private toProfile(record: ProfileRecord): Profile {
    const avatar = record.avatar_path === null ? null : this.dataUrlForAvatar(record.avatar_path);
    return { ...record, avatar_url: avatar };
  }

  private dataUrlForAvatar(path: string): string | null {
    const stored = this.avatars.get(path);
    if (!stored) {
      return null;
    }
    return `data:${stored.contentType};base64,${stored.bytes.toString('base64')}`;
  }

  private insertUser(
    input: { name: string; email: string; password: string; role: Role; weeklyTargetHours?: number },
    createdAtIso: string,
  ): MemoryUser {
    const salt = randomUUID();
    const record: ProfileRecord = {
      id: randomUUID(),
      email: input.email.toLowerCase(),
      name: input.name,
      role: input.role,
      weekly_target_hours: input.weeklyTargetHours ?? 40,
      avatar_path: null,
      created_at: createdAtIso,
      updated_at: createdAtIso,
    };
    const user: MemoryUser = {
      record,
      passwordSalt: salt,
      passwordHash: hashPassword(input.password, salt),
    };
    this.users.set(record.id, user);
    this.userIdByEmail.set(record.email, record.id);
    return user;
  }

  public async registerAccount(input: RegisterAccountInput): Promise<AccountResult> {
    const email = input.email.trim().toLowerCase();
    if (this.userIdByEmail.has(email)) {
      throw conflict('An account with this email already exists.');
    }
    // Public registration ALWAYS creates an employee account.
    const user = this.insertUser(
      { name: input.name.trim(), email, password: input.password, role: 'employee' },
      new Date(this.now()).toISOString(),
    );
    return { profile: this.toProfile(user.record), session: null };
  }

  public async loginWithPassword(email: string, password: string): Promise<AccountResult | null> {
    const userId = this.userIdByEmail.get(email.trim().toLowerCase());
    if (userId === undefined) {
      return null;
    }
    const user = this.users.get(userId);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      return null;
    }
    return { profile: this.toProfile(user.record), session: null };
  }

  public async requestPasswordReset(_email: string): Promise<void> {
    // Memory mode has no mail transport; the route still returns the anti-enumeration response.
  }

  public async findProfileById(id: string): Promise<Profile | null> {
    const user = this.users.get(id);
    return user ? this.toProfile(user.record) : null;
  }

  public async listEmployees(): Promise<Profile[]> {
    return Array.from(this.users.values())
      .map((user) => this.toProfile(user.record))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  public async storeAvatar(input: StoreAvatarInput): Promise<{ avatar_path: string; avatar_url: string }> {
    this.avatars.set(input.objectPath, { bytes: input.bytes, contentType: input.contentType });
    const avatarUrl = this.dataUrlForAvatar(input.objectPath);
    if (avatarUrl === null) {
      throw new Error('Failed to store avatar in memory.');
    }
    return { avatar_path: input.objectPath, avatar_url: avatarUrl };
  }

  public async resolveAvatarUrl(path: string | null): Promise<string | null> {
    return path === null ? null : this.dataUrlForAvatar(path);
  }

  public async updateProfileAvatarPath(userId: string, path: string): Promise<ProfileRecord | null> {
    const user = this.users.get(userId);
    if (!user) {
      return null;
    }
    user.record.avatar_path = path;
    user.record.updated_at = new Date(this.now()).toISOString();
    return { ...user.record };
  }

  // ---------------------------------------------------------------------------
  // Shifts
  // ---------------------------------------------------------------------------

  public async createShift(input: CreateShiftInput): Promise<ShiftRecord> {
    const now = new Date(this.now()).toISOString();
    const record: ShiftRecord = {
      id: randomUUID(),
      user_id: input.user_id,
      planned_start: input.planned_start,
      planned_end: input.planned_end,
      location: input.location,
      status: 'scheduled',
      created_at: now,
      updated_at: now,
    };
    this.shifts.set(record.id, record);
    return { ...record };
  }

  public async updateShift(id: string, patch: UpdateShiftPatch): Promise<ShiftRecord | null> {
    const existing = this.shifts.get(id);
    if (!existing) {
      return null;
    }
    existing.planned_start = patch.planned_start ?? existing.planned_start;
    existing.planned_end = patch.planned_end ?? existing.planned_end;
    existing.location = patch.location ?? existing.location;
    existing.status = patch.status ?? existing.status;
    existing.updated_at = new Date(this.now()).toISOString();
    return { ...existing };
  }

  public async getShift(id: string): Promise<ShiftRecord | null> {
    const shift = this.shifts.get(id);
    return shift ? { ...shift } : null;
  }

  public async getShiftsByIds(ids: readonly string[]): Promise<Map<string, ShiftRecord>> {
    const result = new Map<string, ShiftRecord>();
    for (const id of ids) {
      const shift = this.shifts.get(id);
      if (shift) {
        result.set(id, { ...shift });
      }
    }
    return result;
  }

  private shiftMatchesRange(
    shift: ShiftRecord,
    fromIso: string | null | undefined,
    toExclusiveIso: string | null | undefined,
  ): boolean {
    if (fromIso != null && Date.parse(shift.planned_end) <= Date.parse(fromIso)) {
      return false;
    }
    if (toExclusiveIso != null && Date.parse(shift.planned_start) >= Date.parse(toExclusiveIso)) {
      return false;
    }
    return true;
  }

  public async listShifts(filter: ShiftListFilter): Promise<PageResult<ShiftRecord>> {
    const filtered = sortByDate(
      Array.from(this.shifts.values()).filter((shift) => {
        if (filter.userId !== undefined && shift.user_id !== filter.userId) {
          return false;
        }
        if (filter.status !== undefined && shift.status !== filter.status) {
          return false;
        }
        return this.shiftMatchesRange(shift, filter.fromIso, filter.toExclusiveIso);
      }),
      (s) => s.planned_start,
      'asc',
    );
    const total = filtered.length;
    const start = (filter.page - 1) * filter.limit;
    return { items: filtered.slice(start, start + filter.limit).map((s) => ({ ...s })), total };
  }

  public async listShiftsForUserRange(
    userId: string,
    fromIso: string | null,
    toExclusiveIso: string | null,
  ): Promise<ShiftRecord[]> {
    const filtered = Array.from(this.shifts.values()).filter(
      (shift) =>
        shift.user_id === userId && this.shiftMatchesRange(shift, fromIso, toExclusiveIso),
    );
    return sortByDate(filtered, (s) => s.planned_start, 'asc').map((s) => ({ ...s }));
  }

  // ---------------------------------------------------------------------------
  // Time entries
  // ---------------------------------------------------------------------------

  private breakRowsForEntry(entryId: string): BreakRecordRow[] {
    return sortByDate(
      Array.from(this.breaks.values())
        .map((b) => b.row)
        .filter((row) => row.time_entry_id === entryId),
      (row) => row.start_at,
      'asc',
    ).map((row) => ({ ...row }));
  }

  public async clockInAtomic(
    userId: string,
    shiftId: string | null,
    clockInIso: string,
    id = randomUUID() as string,
  ): Promise<TimeEntryRecord> {
    for (const entry of this.entries.values()) {
      if (entry.user_id === userId && entry.clock_out === null) {
        throw conflict('You already have an open time entry. Clock out before clocking in again.');
      }
    }
    const record: TimeEntryRecord = {
      id,
      user_id: userId,
      shift_id: shiftId,
      clock_in: clockInIso,
      clock_out: null,
      status: 'pending',
      corrected_by: null,
      correction_note: null,
      corrected_at: null,
      approved_by: null,
      approved_at: null,
      created_at: clockInIso,
      updated_at: clockInIso,
    };
    this.entries.set(record.id, record);
    return { ...record };
  }

  public async syncAttendanceAction(userId: string, action: OfflineAttendanceAction, shiftId: string | null): Promise<void> {
    const key = `${userId}:${action.id}`;
    const payload = JSON.stringify(action);
    const existing = this.syncedActions.get(key);
    if (existing) {
      if (existing.payload !== payload) throw conflict('Offline action ID is already in use.');
      return existing.result;
    }

    const result = this.applyAttendanceAction(userId, action, shiftId);
    this.syncedActions.set(key, { payload, result });
    try {
      await result;
    } catch (error) {
      this.syncedActions.delete(key);
      throw error;
    }
  }

  private async applyAttendanceAction(userId: string, action: OfflineAttendanceAction, shiftId: string | null): Promise<void> {
    const { kind, entryId, breakId, occurredAt } = action;
    const at = Date.parse(occurredAt);
    if (kind === 'clock-in') {
      if (this.entries.has(entryId) || [...this.entries.values()].some((entry) =>
        entry.user_id === userId && entry.clock_out !== null && Date.parse(entry.clock_out) > at
      )) throw conflict('Recorded clock-in overlaps an existing entry.');
      await this.clockInAtomic(userId, shiftId, occurredAt, entryId);
      return;
    }

    const entry = this.entries.get(entryId);
    if (entry?.user_id !== userId || entry.clock_out !== null) {
      throw conflict('The recorded entry is no longer open.');
    }
    const entryBreaks = [...this.breaks.values()].map(({ row }) => row)
      .filter((row) => row.time_entry_id === entryId);
    if (at < Date.parse(entry.clock_in) || entryBreaks.some((row) => Date.parse(row.end_at ?? row.start_at) > at)) {
      throw conflict('Recorded action precedes the latest attendance event.');
    }
    if (kind === 'clock-out') {
      await this.clockOutAtomic(userId, occurredAt);
    } else if (kind === 'start-break' && breakId && !this.breaks.has(breakId)) {
      await this.startBreakAtomic(entryId, userId, occurredAt, breakId);
    } else if (kind === 'end-break' && breakId && this.breaks.get(breakId)?.row.time_entry_id === entryId) {
      await this.endBreakAtomic(breakId, userId, occurredAt);
    } else {
      throw conflict('The recorded break no longer matches this entry.');
    }
  }

  public async clockOutAtomic(userId: string, clockOutIso: string): Promise<TimeEntryRecord> {
    const open = Array.from(this.entries.values()).find(
      (entry) => entry.user_id === userId && entry.clock_out === null,
    );
    if (!open) {
      throw conflict('No active clock-in was found for this account.');
    }
    const activeBreak = Array.from(this.breaks.values()).find(
      (b) => b.row.time_entry_id === open.id && b.row.end_at === null,
    );
    if (activeBreak) {
      throw conflict('End your active break before clocking out.');
    }
    open.clock_out = clockOutIso < open.clock_in ? open.clock_in : clockOutIso;
    open.updated_at = clockOutIso;
    return { ...open };
  }

  public async getActiveEntry(userId: string): Promise<TimeEntryRecord | null> {
    const open = Array.from(this.entries.values()).find(
      (entry) => entry.user_id === userId && entry.clock_out === null,
    );
    return open ? { ...open } : null;
  }

  public async getEntry(id: string): Promise<TimeEntryRecord | null> {
    const entry = this.entries.get(id);
    return entry ? { ...entry } : null;
  }

  public async updateEntry(id: string, patch: UpdateEntryPatch): Promise<TimeEntryRecord | null> {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }
    if (patch.clock_in !== undefined) {
      entry.clock_in = patch.clock_in;
    }
    if (patch.clock_out !== undefined) {
      entry.clock_out = patch.clock_out;
    }
    if (patch.status !== undefined) {
      entry.status = patch.status;
    }
    if (patch.corrected_by !== undefined) {
      entry.corrected_by = patch.corrected_by;
    }
    if (patch.correction_note !== undefined) {
      entry.correction_note = patch.correction_note;
    }
    if (patch.corrected_at !== undefined) {
      entry.corrected_at = patch.corrected_at;
    }
    if (patch.approved_by !== undefined) {
      entry.approved_by = patch.approved_by;
    }
    if (patch.approved_at !== undefined) {
      entry.approved_at = patch.approved_at;
    }
    entry.updated_at = patch.updated_at ?? new Date(this.now()).toISOString();
    return { ...entry };
  }

  public async approveEntry(
    id: string,
    approverId: string,
    approvedAtIso: string,
  ): Promise<TimeEntryRecord | null> {
    const entry = this.entries.get(id);
    if (!entry) {
      return null;
    }
    entry.status = 'approved';
    entry.approved_by = approverId;
    entry.approved_at = approvedAtIso;
    entry.updated_at = approvedAtIso;
    return { ...entry };
  }

  private entryMatchesRange(
    entry: TimeEntryRecord,
    fromIso: string | null | undefined,
    toExclusiveIso: string | null | undefined,
  ): boolean {
    const clockIn = Date.parse(entry.clock_in);
    if (fromIso != null && clockIn < Date.parse(fromIso)) {
      return false;
    }
    if (toExclusiveIso != null && clockIn >= Date.parse(toExclusiveIso)) {
      return false;
    }
    return true;
  }

  public async listEntries(filter: EntryListFilter): Promise<PageResult<TimeEntryRecord>> {
    const filtered = sortByDate(
      Array.from(this.entries.values()).filter((entry) => {
        if (filter.userId !== undefined && entry.user_id !== filter.userId) {
          return false;
        }
        if (filter.status !== undefined && entry.status !== filter.status) {
          return false;
        }
        return this.entryMatchesRange(entry, filter.fromIso, filter.toExclusiveIso);
      }),
      (entry) => entry.clock_in,
      'desc',
    );
    const total = filtered.length;
    const start = (filter.page - 1) * filter.limit;
    return { items: filtered.slice(start, start + filter.limit).map((e) => ({ ...e })), total };
  }

  public async listEntriesForRange(filter: EntryRangeFilter): Promise<TimeEntryRecord[]> {
    const filtered = Array.from(this.entries.values()).filter((entry) => {
      if (filter.userId !== undefined && entry.user_id !== filter.userId) {
        return false;
      }
      return this.entryMatchesRange(entry, filter.fromIso, filter.toExclusiveIso);
    });
    return sortByDate(filtered, (entry) => entry.clock_in, 'asc').map((e) => ({ ...e }));
  }

  // ---------------------------------------------------------------------------
  // Breaks
  // ---------------------------------------------------------------------------

  public async listBreaksForEntries(entryIds: readonly string[]): Promise<BreakRecordRow[]> {
    const wanted = new Set(entryIds);
    return sortByDate(
      Array.from(this.breaks.values())
        .map((b) => b.row)
        .filter((row) => wanted.has(row.time_entry_id)),
      (row) => row.start_at,
      'asc',
    ).map((row) => ({ ...row }));
  }

  public async startBreakAtomic(
    entryId: string,
    userId: string,
    startAtIso: string,
    id = randomUUID() as string,
  ): Promise<BreakRecordRow> {
    const entry = this.entries.get(entryId);
    if (!entry) {
      throw notFound('Time entry not found.');
    }
    if (entry.user_id !== userId) {
      throw forbidden('You can only manage breaks on your own time entry.');
    }
    if (entry.clock_out !== null) {
      throw conflict('Cannot start a break on a closed time entry.');
    }
    for (const item of this.breaks.values()) {
      if (item.row.time_entry_id === entryId && item.row.end_at === null) {
        throw conflict('An active break is already in progress.');
      }
    }
    const row: BreakRecordRow = {
      id,
      time_entry_id: entryId,
      start_at: startAtIso,
      end_at: null,
    };
    this.breaks.set(row.id, { row });
    return { ...row };
  }

  public async endBreakAtomic(
    breakId: string,
    userId: string,
    endAtIso: string,
  ): Promise<BreakRecordRow> {
    const stored = this.breaks.get(breakId);
    if (!stored) {
      throw notFound('Break not found.');
    }
    const entry = this.entries.get(stored.row.time_entry_id);
    if (!entry || entry.user_id !== userId) {
      throw forbidden('You can only manage breaks on your own time entry.');
    }
    if (stored.row.end_at !== null) {
      throw conflict('This break has already ended.');
    }
    stored.row.end_at = endAtIso < stored.row.start_at ? stored.row.start_at : endAtIso;
    return { ...stored.row };
  }

  // ---------------------------------------------------------------------------
  // Break rules
  // ---------------------------------------------------------------------------

  public async listBreakRules(activeOnly: boolean): Promise<BreakRuleRecord[]> {
    return this.rules
      .filter((rule) => !activeOnly || rule.is_active)
      .sort((a, b) => a.min_work_minutes - b.min_work_minutes)
      .map((rule) => ({ ...rule }));
  }

  // ---------------------------------------------------------------------------
  // Export storage
  // ---------------------------------------------------------------------------

  public async storeExport(storagePath: string, csv: string): Promise<void> {
    this.exportsStore.set(storagePath, csv);
  }

  public async getExport(storagePath: string): Promise<string | null> {
    return this.exportsStore.get(storagePath) ?? null;
  }

  // ---------------------------------------------------------------------------
  // Development / test seed
  // ---------------------------------------------------------------------------

  private seedDefaults(): void {
    const nowMs = this.now();
    const nowIso = new Date(nowMs).toISOString();
    const createdIso = new Date(nowMs - 30 * 86_400_000).toISOString();

    const admin = this.insertUser(
      {
        name: 'Omar Administrator',
        email: 'admin@orderking.local',
        password: 'Admin1234!',
        role: 'admin',
      },
      createdIso,
    );
    this.insertUser(
      {
        name: 'Mona Manager',
        email: 'manager@orderking.local',
        password: 'Manager1234!',
        role: 'manager',
      },
      createdIso,
    );
    const employeeNames = [
      'Youssef Hassan',
      'Salma Ibrahim',
      'Karim Mostafa',
      'Nour El Din',
      'Hana Samir',
    ];
    const employees: MemoryUser[] = employeeNames.map((name, index) =>
      this.insertUser(
        {
          name,
          email: `employee${index + 1}@orderking.local`,
          password: 'Employee1234!',
          role: 'employee',
        },
        createdIso,
      ),
    );

    const adminId = admin.record.id;
    const todayKey = toDateKey(nowMs, this.timezone);

    const dayKeyFor = (offsetDays: number): string => {
      const base = new Date(`${todayKey}T12:00:00.000Z`);
      const targetMs = base.getTime() + offsetDays * 86_400_000;
      return toDateKey(targetMs, this.timezone);
    };

    const addHistoricalEntry = (params: {
      userId: string;
      dateKey: string;
      startHour: number;
      startMinute: number;
      endHour: number;
      endMinute: number;
      breakRanges: Array<[number, number, number, number]>;
      lateStart?: boolean;
      status: TimeEntryStatus;
      correctionNote?: string;
    }): void => {
      const plannedStart = new Date(
        localWallClockToUtcMs(params.dateKey, params.startHour, params.startMinute, this.timezone),
      ).toISOString();
      const plannedEnd = new Date(
        localWallClockToUtcMs(params.dateKey, params.endHour, params.endMinute, this.timezone),
      ).toISOString();
      const shift: ShiftRecord = {
        id: randomUUID(),
        user_id: params.userId,
        planned_start: plannedStart,
        planned_end: plannedEnd,
        location: 'Cairo HQ',
        status: 'scheduled',
        created_at: plannedStart,
        updated_at: plannedStart,
      };
      this.shifts.set(shift.id, shift);

      const clockIn = new Date(Date.parse(plannedStart) + (params.lateStart ? 18 * 60_000 : 0)).toISOString();
      const clockOut = new Date(Date.parse(plannedEnd) + (params.status === 'pending' ? 0 : 20 * 60_000)).toISOString();
      const entry: TimeEntryRecord = {
        id: randomUUID(),
        user_id: params.userId,
        shift_id: shift.id,
        clock_in: clockIn,
        clock_out: clockOut,
        status: params.status,
        corrected_by: params.status === 'corrected' || params.correctionNote ? adminId : null,
        correction_note: params.correctionNote ?? null,
        corrected_at: params.correctionNote ? new Date(nowMs - 86_400_000).toISOString() : null,
        approved_by: params.status === 'approved' ? adminId : null,
        approved_at: params.status === 'approved' ? new Date(nowMs - 43_200_000).toISOString() : null,
        created_at: clockIn,
        updated_at: clockOut,
      };
      if (params.correctionNote) {
        entry.status = 'corrected';
      }
      this.entries.set(entry.id, entry);

      for (const [sh, sm, eh, em] of params.breakRanges) {
        const startAt = new Date(
          localWallClockToUtcMs(params.dateKey, sh, sm, this.timezone),
        ).toISOString();
        const endAt = new Date(
          localWallClockToUtcMs(params.dateKey, eh, em, this.timezone),
        ).toISOString();
        const row: BreakRecordRow = {
          id: randomUUID(),
          time_entry_id: entry.id,
          start_at: startAt,
          end_at: endAt,
        };
        this.breaks.set(row.id, { row });
      }
    };

    const schedule: Array<{ offset: number; status: TimeEntryStatus; note?: string }> = [
      { offset: -13, status: 'approved' },
      { offset: -12, status: 'approved' },
      { offset: -10, status: 'approved' },
      { offset: -9, status: 'approved' },
      { offset: -7, status: 'corrected', note: 'Adjusted clock-out after supervisor review' },
      { offset: -6, status: 'approved' },
      { offset: -5, status: 'pending' },
      { offset: -3, status: 'approved' },
      { offset: -2, status: 'pending' },
      { offset: -1, status: 'pending' },
    ];

    employees.forEach((user, employeeIndex) => {
      schedule.forEach((item, scheduleIndex) => {
        // Vary coverage per employee while keeping >= 2 weeks of history overall.
        if ((employeeIndex + scheduleIndex) % 4 === 3 && !(employeeIndex === 0 && item.offset === -1)) {
          return;
        }
        const dayKey = dayKeyFor(item.offset);
        const late = (employeeIndex + scheduleIndex) % 5 === 0;
        const missingBreak = employeeIndex === 3 && item.offset === -1;
        const extraBreak = (employeeIndex + item.offset) % 2 === 0;
        addHistoricalEntry({
          userId: user.record.id,
          dateKey: dayKey,
          startHour: 9,
          startMinute: 0,
          endHour: employeeIndex === 2 && item.offset === -2 ? 18 : 17,
          endMinute: 0,
          breakRanges: missingBreak
            ? []
            : extraBreak
              ? [
                  [12, 0, 12, 15],
                  [12, 15, 12, 30],
                ]
              : [[12, 30, 13, 0]],
          lateStart: late,
          status: item.status,
          correctionNote: item.note,
        });
      });
    });

    // One currently clocked-in employee with an active shift and completed 12m break.
    const clockedInUser = employees[1];
    if (clockedInUser) {
      const openStartMs = nowMs - 95 * 60_000;
      const openClockIn = new Date(openStartMs).toISOString();
      const openShift: ShiftRecord = {
        id: randomUUID(),
        user_id: clockedInUser.record.id,
        planned_start: new Date(nowMs - 60 * 60_000).toISOString(),
        planned_end: new Date(nowMs + 420 * 60_000).toISOString(),
        location: 'Cairo HQ',
        status: 'scheduled',
        created_at: openClockIn,
        updated_at: openClockIn,
      };
      this.shifts.set(openShift.id, openShift);
      const openEntry: TimeEntryRecord = {
        id: randomUUID(),
        user_id: clockedInUser.record.id,
        shift_id: openShift.id,
        clock_in: openClockIn,
        clock_out: null,
        status: 'pending',
        corrected_by: null,
        correction_note: null,
        corrected_at: null,
        approved_by: null,
        approved_at: null,
        created_at: openClockIn,
        updated_at: openClockIn,
      };
      this.entries.set(openEntry.id, openEntry);
      const breakStart = new Date(openStartMs + 30 * 60_000).toISOString();
      const breakEnd = new Date(openStartMs + 42 * 60_000).toISOString();
      const breakRow: BreakRecordRow = {
        id: randomUUID(),
        time_entry_id: openEntry.id,
        start_at: breakStart,
        end_at: breakEnd,
      };
      this.breaks.set(breakRow.id, { row: breakRow });
    }

    // Ensure at least one open-shift record exists for the seeded employee1? No: employee1 stays available to clock in.
    void nowIso;
  }
}

export type { BreakRecordRow };

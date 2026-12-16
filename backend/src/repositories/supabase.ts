import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type {
  BreakRecordRow,
  BreakRuleRecord,
  PageResult,
  Profile,
  ProfileRecord,
  Role,
  ServerMode,
  ShiftRecord,
  ShiftStatus,
  TimeEntryRecord,
  TimeEntryStatus,
} from '../domain/types.js';
import { conflict, forbidden, HttpError, notFound } from '../lib/errors.js';
import { isPostgresUniqueViolation } from '../lib/validation.js';
import type {
  AccountResult,
  CreateShiftInput,
  EntryListFilter,
  EntryRangeFilter,
  OfflineAttendanceAction,
  ProviderSession,
  RegisterAccountInput,
  Repository,
  ShiftListFilter,
  StoreAvatarInput,
  UpdateEntryPatch,
  UpdateShiftPatch,
} from './types.js';

export interface SupabaseRepoOptions {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
  passwordResetRedirectUrl?: string | undefined;
  autoConfirmSignup?: boolean | undefined;
  signedUrlTtlSeconds?: number | undefined;
}

interface ProfileRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  weekly_target_hours: number;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
}

interface ShiftRow {
  id: string;
  user_id: string;
  planned_start: string;
  planned_end: string;
  location: string;
  status: ShiftStatus;
  created_at: string;
  updated_at: string;
}

interface TimeEntryRow {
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

interface BreakRow {
  id: string;
  time_entry_id: string;
  start_at: string;
  end_at: string | null;
}

interface BreakRuleRow {
  id: string;
  min_work_minutes: number;
  required_break_minutes: number;
  is_active: boolean;
}

interface PostgrestErrorLike {
  code?: string | undefined;
  message: string;
}

function mapProfile(row: ProfileRow): ProfileRecord {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    role: row.role,
    weekly_target_hours: Number(row.weekly_target_hours),
    avatar_path: row.avatar_path,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapShift(row: ShiftRow): ShiftRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    planned_start: row.planned_start,
    planned_end: row.planned_end,
    location: row.location,
    status: row.status,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapEntry(row: TimeEntryRow): TimeEntryRecord {
  return {
    id: row.id,
    user_id: row.user_id,
    shift_id: row.shift_id,
    clock_in: row.clock_in,
    clock_out: row.clock_out,
    status: row.status,
    corrected_by: row.corrected_by,
    correction_note: row.correction_note,
    corrected_at: row.corrected_at,
    approved_by: row.approved_by,
    approved_at: row.approved_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function mapBreak(row: BreakRow): BreakRecordRow {
  return {
    id: row.id,
    time_entry_id: row.time_entry_id,
    start_at: row.start_at,
    end_at: row.end_at,
  };
}

function raiseDbError(error: PostgrestErrorLike, context: string): never {
  throw new Error(`${context}: ${error.message}`);
}

export class SupabaseRepo implements Repository {
  public readonly mode: ServerMode = 'supabase';

  private readonly adminClient: SupabaseClient;
  private readonly anonClient: SupabaseClient;
  private readonly passwordResetRedirectUrl: string | undefined;
  private readonly autoConfirmSignup: boolean;
  private readonly signedUrlTtlSeconds: number;

  public constructor(options: SupabaseRepoOptions) {
    this.adminClient = createClient(options.url, options.serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    this.anonClient = createClient(options.url, options.anonKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    this.passwordResetRedirectUrl = options.passwordResetRedirectUrl;
    this.autoConfirmSignup = options.autoConfirmSignup ?? true;
    this.signedUrlTtlSeconds = options.signedUrlTtlSeconds ?? 3600;
  }

  public async syncAttendanceAction(userId: string, action: OfflineAttendanceAction, shiftId: string | null): Promise<void> {
    const { error } = await this.adminClient.rpc('sync_offline_attendance', {
      p_user: userId, p_action: action.id, p_kind: action.kind, p_entry: action.entryId,
      p_break: action.breakId ?? null, p_at: action.occurredAt, p_shift: shiftId,
    });
    if (!error) return;
    if (error.code === 'P0001' || error.code === '23505' || error.code === '23514') {
      throw conflict(error.code === 'P0001' ? error.message : 'The recorded action conflicts with another attendance update.');
    }
    raiseDbError(error, 'Failed to sync attendance');
  }

  // ---------------------------------------------------------------------------
  // Accounts & profiles
  // ---------------------------------------------------------------------------

  private async profileWithAvatar(row: ProfileRow): Promise<Profile> {
    const avatarUrl = await this.resolveAvatarUrl(row.avatar_path);
    return { ...mapProfile(row), avatar_url: avatarUrl };
  }

  private async signInProvider(email: string, password: string): Promise<ProviderSession | null> {
    const { data, error } = await this.anonClient.auth.signInWithPassword({ email, password });
    if (error || !data.session) {
      return null;
    }
    const session = data.session;
    return {
      accessToken: session.access_token,
      refreshToken: session.refresh_token ?? null,
      expiresAt: session.expires_at ?? Math.floor(Date.now() / 1000) + (session.expires_in ?? 3600),
    };
  }

  public async refreshSession(refreshToken: string): Promise<AccountResult | null> {
    const { data, error } = await this.anonClient.auth.refreshSession({ refresh_token: refreshToken });
    if (error || !data.session || !data.user) return null;
    const profile = await this.findProfileById(data.user.id);
    if (!profile) return null;
    return {
      profile,
      session: {
        accessToken: data.session.access_token,
        refreshToken: data.session.refresh_token,
        expiresAt: data.session.expires_at ?? Math.floor(Date.now() / 1000) + data.session.expires_in,
      },
    };
  }

  public async registerAccount(input: RegisterAccountInput): Promise<AccountResult> {
    const email = input.email.trim().toLowerCase();
    const credentials = { email, password: input.password };
    const metadata = { name: input.name.trim() };
    const { data, error } = this.autoConfirmSignup
      ? await this.adminClient.auth.admin.createUser({
        ...credentials,
        email_confirm: true,
        user_metadata: metadata,
      })
      : await this.anonClient.auth.signUp({
        ...credentials,
        options: { data: metadata },
      });

    if (error || !data.user) {
      const message = error?.message ?? 'Unable to create account.';
      if (/already|exists|registered/i.test(message)) {
        throw conflict('An account with this email already exists.');
      }
      throw new HttpError(400, message);
    }

    let profileRow: ProfileRow | null = null;
    const fetched = await this.adminClient
      .from('profiles')
      .select('*')
      .eq('id', data.user.id)
      .maybeSingle();
    if (fetched.error) {
      raiseDbError(fetched.error, 'Failed to load profile after registration');
    }
    profileRow = (fetched.data as unknown as ProfileRow | null) ?? null;

    if (!profileRow) {
      const inserted = await this.adminClient
        .from('profiles')
        .insert({
          id: data.user.id,
          email,
          name: input.name.trim(),
          role: 'employee',
          weekly_target_hours: 40,
        })
        .select('*')
        .single();
      if (inserted.error) {
        raiseDbError(inserted.error, 'Failed to create employee profile');
      }
      profileRow = inserted.data as unknown as ProfileRow;
    }

    const session = this.autoConfirmSignup ? await this.signInProvider(email, input.password) : null;
    return { profile: await this.profileWithAvatar(profileRow), session };
  }

  public async loginWithPassword(email: string, password: string): Promise<AccountResult | null> {
    const session = await this.signInProvider(email.trim().toLowerCase(), password);
    if (!session) {
      return null;
    }
    const { data, error } = await this.adminClient.auth.getUser(session.accessToken);
    if (error || !data.user) {
      return null;
    }
    const profile = await this.findProfileById(data.user.id);
    if (!profile) {
      return null;
    }
    return { profile, session };
  }

  public async requestPasswordReset(email: string): Promise<void> {
    try {
      await this.anonClient.auth.resetPasswordForEmail(email.trim().toLowerCase(), {
        redirectTo: this.passwordResetRedirectUrl,
      });
    } catch {
      // Anti-enumeration: never reveal whether the address exists.
    }
  }

  public async findProfileById(id: string): Promise<Profile | null> {
    const { data, error } = await this.adminClient
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to load profile');
    }
    if (!data) {
      return null;
    }
    return this.profileWithAvatar(data as unknown as ProfileRow);
  }

  public async listEmployees(): Promise<Profile[]> {
    const { data, error } = await this.adminClient
      .from('profiles')
      .select('*')
      .order('name', { ascending: true });
    if (error) {
      raiseDbError(error, 'Failed to list employees');
    }
    const rows = (data as unknown as ProfileRow[] | null) ?? [];
    const result: Profile[] = [];
    for (const row of rows) {
      result.push(await this.profileWithAvatar(row));
    }
    return result;
  }

  public async storeAvatar(
    input: StoreAvatarInput,
  ): Promise<{ avatar_path: string; avatar_url: string }> {
    const upload = await this.adminClient.storage
      .from('avatars')
      .upload(input.objectPath, input.bytes, { contentType: input.contentType, upsert: true });
    if (upload.error) {
      throw new Error(`Failed to upload avatar: ${upload.error.message}`);
    }
    const signed = await this.adminClient.storage
      .from('avatars')
      .createSignedUrl(input.objectPath, this.signedUrlTtlSeconds);
    if (signed.error || !signed.data) {
      throw new Error(`Failed to sign avatar URL: ${signed.error?.message ?? 'unknown error'}`);
    }
    return { avatar_path: input.objectPath, avatar_url: signed.data.signedUrl };
  }

  public async resolveAvatarUrl(path: string | null): Promise<string | null> {
    if (path === null || path.length === 0) {
      return null;
    }
    const signed = await this.adminClient.storage
      .from('avatars')
      .createSignedUrl(path, this.signedUrlTtlSeconds);
    if (signed.error || !signed.data) {
      return null;
    }
    return signed.data.signedUrl;
  }

  public async updateProfileAvatarPath(userId: string, path: string): Promise<ProfileRecord | null> {
    const { data, error } = await this.adminClient
      .from('profiles')
      .update({ avatar_path: path, updated_at: new Date().toISOString() })
      .eq('id', userId)
      .select('*')
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to update avatar path');
    }
    return data ? mapProfile(data as unknown as ProfileRow) : null;
  }

  // ---------------------------------------------------------------------------
  // Shifts
  // ---------------------------------------------------------------------------

  public async createShift(input: CreateShiftInput): Promise<ShiftRecord> {
    const { data, error } = await this.adminClient
      .from('shifts')
      .insert({
        user_id: input.user_id,
        planned_start: input.planned_start,
        planned_end: input.planned_end,
        location: input.location,
      })
      .select('*')
      .single();
    if (error) {
      if (isPostgresUniqueViolation(error)) {
        throw conflict('A conflicting shift already exists.');
      }
      raiseDbError(error, 'Failed to create shift');
    }
    return mapShift(data as unknown as ShiftRow);
  }

  public async updateShift(id: string, patch: UpdateShiftPatch): Promise<ShiftRecord | null> {
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.planned_start !== undefined) payload['planned_start'] = patch.planned_start;
    if (patch.planned_end !== undefined) payload['planned_end'] = patch.planned_end;
    if (patch.location !== undefined) payload['location'] = patch.location;
    if (patch.status !== undefined) payload['status'] = patch.status;
    const { data, error } = await this.adminClient
      .from('shifts')
      .update(payload)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to update shift');
    }
    return data ? mapShift(data as unknown as ShiftRow) : null;
  }

  public async getShift(id: string): Promise<ShiftRecord | null> {
    const { data, error } = await this.adminClient
      .from('shifts')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to load shift');
    }
    return data ? mapShift(data as unknown as ShiftRow) : null;
  }

  public async getShiftsByIds(ids: readonly string[]): Promise<Map<string, ShiftRecord>> {
    const result = new Map<string, ShiftRecord>();
    if (ids.length === 0) {
      return result;
    }
    const { data, error } = await this.adminClient.from('shifts').select('*').in('id', [...ids]);
    if (error) {
      raiseDbError(error, 'Failed to load shifts');
    }
    for (const row of (data as unknown as ShiftRow[] | null) ?? []) {
      result.set(row.id, mapShift(row));
    }
    return result;
  }

  public async listShifts(filter: ShiftListFilter): Promise<PageResult<ShiftRecord>> {
    let query = this.adminClient.from('shifts').select('*', { count: 'exact' });
    if (filter.userId !== undefined) query = query.eq('user_id', filter.userId);
    if (filter.status !== undefined) query = query.eq('status', filter.status);
    if (filter.fromIso != null) query = query.gt('planned_end', filter.fromIso);
    if (filter.toExclusiveIso != null) query = query.lt('planned_start', filter.toExclusiveIso);
    const fromIndex = (filter.page - 1) * filter.limit;
    const { data, error, count } = await query
      .order('planned_start', { ascending: true })
      .range(fromIndex, fromIndex + filter.limit - 1);
    if (error) {
      raiseDbError(error, 'Failed to list shifts');
    }
    return {
      items: ((data as unknown as ShiftRow[] | null) ?? []).map(mapShift),
      total: count ?? 0,
    };
  }

  public async listShiftsForUserRange(
    userId: string,
    fromIso: string | null,
    toExclusiveIso: string | null,
  ): Promise<ShiftRecord[]> {
    let query = this.adminClient.from('shifts').select('*').eq('user_id', userId);
    if (fromIso !== null) query = query.gt('planned_end', fromIso);
    if (toExclusiveIso !== null) query = query.lt('planned_start', toExclusiveIso);
    const { data, error } = await query.order('planned_start', { ascending: true });
    if (error) {
      raiseDbError(error, 'Failed to list employee shifts');
    }
    return ((data as unknown as ShiftRow[] | null) ?? []).map(mapShift);
  }

  // ---------------------------------------------------------------------------
  // Time entries
  // ---------------------------------------------------------------------------

  public async clockInAtomic(
    userId: string,
    shiftId: string | null,
    clockInIso: string,
  ): Promise<TimeEntryRecord> {
    const { data, error } = await this.adminClient
      .from('time_entries')
      .insert({
        user_id: userId,
        shift_id: shiftId,
        clock_in: clockInIso,
        clock_out: null,
        status: 'pending',
      })
      .select('*')
      .single();
    if (error) {
      if (isPostgresUniqueViolation(error)) {
        throw conflict('You already have an open time entry. Clock out before clocking in again.');
      }
      raiseDbError(error, 'Failed to clock in');
    }
    return mapEntry(data as unknown as TimeEntryRow);
  }

  public async clockOutAtomic(userId: string, clockOutIso: string): Promise<TimeEntryRecord> {
    const openRes = await this.adminClient
      .from('time_entries')
      .select('*')
      .eq('user_id', userId)
      .is('clock_out', null)
      .maybeSingle();
    if (openRes.error) {
      raiseDbError(openRes.error, 'Failed to load active entry');
    }
    if (!openRes.data) {
      throw conflict('No active clock-in was found for this account.');
    }
    const open = openRes.data as unknown as TimeEntryRow;

    const breaksRes = await this.adminClient
      .from('breaks')
      .select('id')
      .eq('time_entry_id', open.id)
      .is('end_at', null)
      .limit(1);
    if (breaksRes.error) {
      raiseDbError(breaksRes.error, 'Failed to check active breaks');
    }
    if ((breaksRes.data ?? []).length > 0) {
      throw conflict('End your active break before clocking out.');
    }

    const updated = await this.adminClient
      .from('time_entries')
      .update({ clock_out: clockOutIso, updated_at: clockOutIso })
      .eq('id', open.id)
      .is('clock_out', null)
      .select('*')
      .maybeSingle();
    if (updated.error) {
      if (/active break/i.test(updated.error.message)) {
        throw conflict('End your active break before clocking out.');
      }
      raiseDbError(updated.error, 'Failed to clock out');
    }
    if (!updated.data) {
      throw conflict('No active clock-in was found for this account.');
    }
    return mapEntry(updated.data as unknown as TimeEntryRow);
  }

  public async getActiveEntry(userId: string): Promise<TimeEntryRecord | null> {
    const { data, error } = await this.adminClient
      .from('time_entries')
      .select('*')
      .eq('user_id', userId)
      .is('clock_out', null)
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to load active entry');
    }
    return data ? mapEntry(data as unknown as TimeEntryRow) : null;
  }

  public async getEntry(id: string): Promise<TimeEntryRecord | null> {
    const { data, error } = await this.adminClient
      .from('time_entries')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to load time entry');
    }
    return data ? mapEntry(data as unknown as TimeEntryRow) : null;
  }

  public async updateEntry(id: string, patch: UpdateEntryPatch): Promise<TimeEntryRecord | null> {
    const payload: Record<string, unknown> = {
      updated_at: patch.updated_at ?? new Date().toISOString(),
    };
    if (patch.clock_in !== undefined) payload['clock_in'] = patch.clock_in;
    if (patch.clock_out !== undefined) payload['clock_out'] = patch.clock_out;
    if (patch.status !== undefined) payload['status'] = patch.status;
    if (patch.corrected_by !== undefined) payload['corrected_by'] = patch.corrected_by;
    if (patch.correction_note !== undefined) payload['correction_note'] = patch.correction_note;
    if (patch.corrected_at !== undefined) payload['corrected_at'] = patch.corrected_at;
    if (patch.approved_by !== undefined) payload['approved_by'] = patch.approved_by;
    if (patch.approved_at !== undefined) payload['approved_at'] = patch.approved_at;

    const { data, error } = await this.adminClient
      .from('time_entries')
      .update(payload)
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to update time entry');
    }
    return data ? mapEntry(data as unknown as TimeEntryRow) : null;
  }

  public async approveEntry(
    id: string,
    approverId: string,
    approvedAtIso: string,
  ): Promise<TimeEntryRecord | null> {
    const { data, error } = await this.adminClient
      .from('time_entries')
      .update({
        status: 'approved',
        approved_by: approverId,
        approved_at: approvedAtIso,
        updated_at: approvedAtIso,
      })
      .eq('id', id)
      .select('*')
      .maybeSingle();
    if (error) {
      raiseDbError(error, 'Failed to approve time entry');
    }
    return data ? mapEntry(data as unknown as TimeEntryRow) : null;
  }

  public async listEntries(filter: EntryListFilter): Promise<PageResult<TimeEntryRecord>> {
    let query = this.adminClient.from('time_entries').select('*', { count: 'exact' });
    if (filter.userId !== undefined) query = query.eq('user_id', filter.userId);
    if (filter.status !== undefined) query = query.eq('status', filter.status);
    if (filter.fromIso != null) query = query.gte('clock_in', filter.fromIso);
    if (filter.toExclusiveIso != null) query = query.lt('clock_in', filter.toExclusiveIso);
    const fromIndex = (filter.page - 1) * filter.limit;
    const { data, error, count } = await query
      .order('clock_in', { ascending: false })
      .range(fromIndex, fromIndex + filter.limit - 1);
    if (error) {
      raiseDbError(error, 'Failed to list time entries');
    }
    return {
      items: ((data as unknown as TimeEntryRow[] | null) ?? []).map(mapEntry),
      total: count ?? 0,
    };
  }

  public async listEntriesForRange(filter: EntryRangeFilter): Promise<TimeEntryRecord[]> {
    let query = this.adminClient.from('time_entries').select('*');
    if (filter.userId !== undefined) query = query.eq('user_id', filter.userId);
    if (filter.fromIso != null) query = query.gte('clock_in', filter.fromIso);
    if (filter.toExclusiveIso != null) query = query.lt('clock_in', filter.toExclusiveIso);
    const { data, error } = await query.order('clock_in', { ascending: true }).limit(5000);
    if (error) {
      raiseDbError(error, 'Failed to load time entries for reporting');
    }
    return ((data as unknown as TimeEntryRow[] | null) ?? []).map(mapEntry);
  }

  // ---------------------------------------------------------------------------
  // Breaks
  // ---------------------------------------------------------------------------

  public async listBreaksForEntries(entryIds: readonly string[]): Promise<BreakRecordRow[]> {
    if (entryIds.length === 0) {
      return [];
    }
    const { data, error } = await this.adminClient
      .from('breaks')
      .select('*')
      .in('time_entry_id', [...entryIds])
      .order('start_at', { ascending: true });
    if (error) {
      raiseDbError(error, 'Failed to load breaks');
    }
    return ((data as unknown as BreakRow[] | null) ?? []).map(mapBreak);
  }

  public async startBreakAtomic(
    entryId: string,
    userId: string,
    startAtIso: string,
  ): Promise<BreakRecordRow> {
    const entryRes = await this.adminClient
      .from('time_entries')
      .select('*')
      .eq('id', entryId)
      .maybeSingle();
    if (entryRes.error) {
      raiseDbError(entryRes.error, 'Failed to load time entry');
    }
    if (!entryRes.data) {
      throw notFound('Time entry not found.');
    }
    const entry = entryRes.data as unknown as TimeEntryRow;
    if (entry.user_id !== userId) {
      throw forbidden('You can only manage breaks on your own time entry.');
    }
    if (entry.clock_out !== null) {
      throw conflict('Cannot start a break on a closed time entry.');
    }

    const activeRes = await this.adminClient
      .from('breaks')
      .select('id')
      .eq('time_entry_id', entryId)
      .is('end_at', null)
      .limit(1);
    if (activeRes.error) {
      raiseDbError(activeRes.error, 'Failed to check active breaks');
    }
    if ((activeRes.data ?? []).length > 0) {
      throw conflict('An active break is already in progress.');
    }

    const { data, error } = await this.adminClient
      .from('breaks')
      .insert({ time_entry_id: entryId, start_at: startAtIso, end_at: null })
      .select('*')
      .single();
    if (error) {
      if (isPostgresUniqueViolation(error) || /active break/i.test(error.message)) {
        throw conflict('An active break is already in progress.');
      }
      raiseDbError(error, 'Failed to start break');
    }
    return mapBreak(data as unknown as BreakRow);
  }

  public async endBreakAtomic(
    breakId: string,
    userId: string,
    endAtIso: string,
  ): Promise<BreakRecordRow> {
    const breakRes = await this.adminClient
      .from('breaks')
      .select('*')
      .eq('id', breakId)
      .maybeSingle();
    if (breakRes.error) {
      raiseDbError(breakRes.error, 'Failed to load break');
    }
    if (!breakRes.data) {
      throw notFound('Break not found.');
    }
    const breakRow = breakRes.data as unknown as BreakRow;

    const entryRes = await this.adminClient
      .from('time_entries')
      .select('user_id')
      .eq('id', breakRow.time_entry_id)
      .maybeSingle();
    if (entryRes.error) {
      raiseDbError(entryRes.error, 'Failed to load break owner');
    }
    const owner = entryRes.data as unknown as { user_id: string } | null;
    if (!owner || owner.user_id !== userId) {
      throw forbidden('You can only manage breaks on your own time entry.');
    }
    if (breakRow.end_at !== null) {
      throw conflict('This break has already ended.');
    }

    const effectiveEnd = endAtIso < breakRow.start_at ? breakRow.start_at : endAtIso;
    const updated = await this.adminClient
      .from('breaks')
      .update({ end_at: effectiveEnd })
      .eq('id', breakId)
      .is('end_at', null)
      .select('*')
      .maybeSingle();
    if (updated.error) {
      raiseDbError(updated.error, 'Failed to end break');
    }
    if (!updated.data) {
      throw conflict('This break has already ended.');
    }
    return mapBreak(updated.data as unknown as BreakRow);
  }

  // ---------------------------------------------------------------------------
  // Break rules
  // ---------------------------------------------------------------------------

  public async listBreakRules(activeOnly: boolean): Promise<BreakRuleRecord[]> {
    let query = this.adminClient.from('break_rules').select('*');
    if (activeOnly) query = query.eq('is_active', true);
    const { data, error } = await query.order('min_work_minutes', { ascending: true });
    if (error) {
      raiseDbError(error, 'Failed to load break rules');
    }
    return ((data as unknown as BreakRuleRow[] | null) ?? []).map((row) => ({
      id: row.id,
      min_work_minutes: Number(row.min_work_minutes),
      required_break_minutes: Number(row.required_break_minutes),
      is_active: row.is_active,
    }));
  }

  // ---------------------------------------------------------------------------
  // Export storage
  // ---------------------------------------------------------------------------

  public async storeExport(storagePath: string, csv: string): Promise<void> {
    const upload = await this.adminClient.storage
      .from('exports')
      .upload(storagePath, Buffer.from(csv, 'utf8'), { contentType: 'text/csv; charset=utf-8', upsert: true });
    if (upload.error) {
      throw new Error(`Failed to store report export: ${upload.error.message}`);
    }
  }

  public async getExport(storagePath: string): Promise<string | null> {
    const { data, error } = await this.adminClient.storage.from('exports').download(storagePath);
    if (error || !data) {
      return null;
    }
    return data.text();
  }
}

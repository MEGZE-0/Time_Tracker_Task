/**
 * Idempotent development seed script for Supabase.
 * Run from backend/ context (uses @supabase/supabase-js and dotenv):
 *   npx tsx ../supabase/seed/seed.ts
 *
 * Requires SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, and optional SEED_DEMO_PASSWORD.
 */
import { createRequire } from 'node:module';

const requireBackend = createRequire(new URL('../../backend/package.json', import.meta.url));
requireBackend('dotenv/config');
const { createClient } = requireBackend('@supabase/supabase-js');

const SUPABASE_URL = process.env['SUPABASE_URL'];
const SERVICE_ROLE_KEY = process.env['SUPABASE_SERVICE_ROLE_KEY'];
const DEMO_PASSWORD = process.env['SEED_DEMO_PASSWORD'] ??
  (process.env['NODE_ENV'] === 'production' ? undefined : 'DemoPass123!');

if (!SUPABASE_URL || !SERVICE_ROLE_KEY) {
  console.error('Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.');
  process.exit(1);
}
if (!DEMO_PASSWORD) {
  console.error('Set a unique SEED_DEMO_PASSWORD before seeding a production environment.');
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

interface SeedUserSpec {
  email: string;
  name: string;
  role: 'employee' | 'admin' | 'manager';
  weekly_target_hours: number;
}

const SEED_USERS: SeedUserSpec[] = [
  { email: 'admin@orderking.demo', name: 'Amira Hassan (Admin)', role: 'admin', weekly_target_hours: 40 },
  { email: 'manager@orderking.demo', name: 'Karim Nabil (Manager)', role: 'manager', weekly_target_hours: 40 },
  { email: 'employee1@orderking.demo', name: 'Omar Farouk', role: 'employee', weekly_target_hours: 40 },
  { email: 'employee2@orderking.demo', name: 'Nour El-Din', role: 'employee', weekly_target_hours: 40 },
  { email: 'employee3@orderking.demo', name: 'Salma Tarek', role: 'employee', weekly_target_hours: 40 },
  { email: 'employee4@orderking.demo', name: 'Youssef Adel', role: 'employee', weekly_target_hours: 35 },
  { email: 'employee5@orderking.demo', name: 'Mariam Samir', role: 'employee', weekly_target_hours: 40 },
];

async function ensureUser(spec: SeedUserSpec): Promise<string> {
  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers({
    page: 1,
    perPage: 200,
  });
  if (listErr) throw listErr;

  const existing = listData.users.find((u) => u.email?.toLowerCase() === spec.email.toLowerCase());
  let userId: string;

  if (existing) {
    userId = existing.id;
  } else {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email: spec.email,
      password: DEMO_PASSWORD,
      email_confirm: true,
      user_metadata: { name: spec.name },
    });
    if (createErr || !created.user) {
      throw createErr ?? new Error(`Failed to create user ${spec.email}`);
    }
    userId = created.user.id;
  }

  // Upsert profile with authoritative role & weekly target hours using service_role
  const { error: profErr } = await supabase.from('profiles').upsert(
    {
      id: userId,
      email: spec.email,
      name: spec.name,
      role: spec.role,
      weekly_target_hours: spec.weekly_target_hours,
    },
    { onConflict: 'id' },
  );
  if (profErr) throw profErr;

  return userId;
}

function isoCairoOffset(daysOffset: number, hourUtc: number, minute = 0): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  d.setUTCHours(hourUtc, minute, 0, 0);
  return d.toISOString();
}

async function seed(): Promise<void> {
  console.log('Seeding Time Tracker development data...');

  const userIds = new Map<string, string>();
  for (const spec of SEED_USERS) {
    const id = await ensureUser(spec);
    userIds.set(spec.email, id);
  }

  const adminId = userIds.get('admin@orderking.demo')!;
  const employees = SEED_USERS.filter((u) => u.role === 'employee');

  // Ensure 6h/30m break rule exists
  await supabase.from('break_rules').upsert(
    {
      id: '00000000-0000-0000-0000-000000000001',
      min_work_minutes: 360,
      required_break_minutes: 30,
      is_active: true,
    },
    { onConflict: 'id' },
  );

  // Create 2 weeks of shifts & historical entries idempotently (check if shifts already exist)
  const { count: existingShiftCount } = await supabase
    .from('shifts')
    .select('id', { count: 'exact', head: true });

  if ((existingShiftCount ?? 0) > 0) {
    console.log(`Seed skipped shifts/entries: ${existingShiftCount} shifts already exist.`);
    return;
  }

  for (let empIdx = 0; empIdx < employees.length; empIdx++) {
    const emp = employees[empIdx]!;
    const empId = userIds.get(emp.email)!;

    // 7 past days + 7 upcoming days = 14 days
    for (let day = -7; day <= 6; day++) {
      // Skip weekend day (Friday = 5)
      if ((day + 14) % 7 === 5) continue;

      const plannedStart = isoCairoOffset(day, 7, 0); // 09:00 Cairo (UTC+2)
      const plannedEnd = isoCairoOffset(day, 15, 0);  // 17:00 Cairo (8h)
      const isCancelled = day === 3 && empIdx === 2;

      const { data: shift, error: shiftErr } = await supabase
        .from('shifts')
        .insert({
          user_id: empId,
          planned_start: plannedStart,
          planned_end: plannedEnd,
          location: empIdx % 2 === 0 ? 'Cairo HQ - Floor 3' : 'Maadi Tech Hub',
          status: isCancelled ? 'cancelled' : 'scheduled',
        })
        .select('id')
        .single();

      if (shiftErr || !shift) throw shiftErr;

      // Historical time entries for past days
      if (day < 0) {
        const isLate = empIdx === 1 && day === -2;
        const isOvertime = empIdx === 0 && day === -1;
        const isMissingBreak = empIdx === 3 && day === -3;
        const isCorrected = empIdx === 2 && day === -4;
        const isApproved = day <= -4 && !isCorrected;

        const clockIn = isLate ? isoCairoOffset(day, 7, 25) : isoCairoOffset(day, 7, 0);
        const clockOut = isOvertime ? isoCairoOffset(day, 17, 0) : isoCairoOffset(day, 15, 0);

        const { data: entry, error: entryErr } = await supabase
          .from('time_entries')
          .insert({
            user_id: empId,
            shift_id: shift.id,
            clock_in: clockIn,
            clock_out: clockOut,
            status: isCorrected ? 'corrected' : isApproved ? 'approved' : 'pending',
            corrected_by: isCorrected ? adminId : null,
            correction_note: isCorrected ? 'Adjusted clock-out for verified client call.' : null,
            corrected_at: isCorrected ? isoCairoOffset(day + 1, 9, 0) : null,
            approved_by: isApproved ? adminId : null,
            approved_at: isApproved ? isoCairoOffset(day + 1, 9, 30) : null,
          })
          .select('id')
          .single();

        if (entryErr || !entry) throw entryErr;

        // Add completed 30-min break unless testing missing-break compliance
        if (!isMissingBreak) {
          const { error: breakErr } = await supabase.from('breaks').insert({
            time_entry_id: entry.id,
            start_at: isoCairoOffset(day, 11, 0),
            end_at: isoCairoOffset(day, 11, 30),
          });
          if (breakErr) throw breakErr;
        }
      }
    }
  }

  console.log('Seed completed successfully.');
}

seed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});

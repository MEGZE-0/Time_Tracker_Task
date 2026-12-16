import type {
  BreakRecord,
  BreakRule,
  Profile,
  ShiftRecord,
  TimeEntry,
  TimeEntryRecord,
} from '../domain/types.js';
import { toBreakRecord } from '../domain/types.js';
import { computeEntryMetrics } from '../lib/metrics.js';
import { nowIso } from '../lib/time.js';
import type { Repository } from '../repositories/types.js';

export async function hydrateTimeEntries(
  repo: Repository,
  records: readonly TimeEntryRecord[],
  options?: {
    now?: string;
    includeEmployeeInfo?: boolean;
  },
): Promise<TimeEntry[]> {
  if (records.length === 0) {
    return [];
  }

  const currentNow = options?.now ?? nowIso();
  const entryIds = records.map((r) => r.id);
  const shiftIds = [...new Set(records.map((r) => r.shift_id).filter((id): id is string => id !== null))];

  const [allBreaks, shiftsMap, breakRules, employees] = await Promise.all([
    repo.listBreaksForEntries(entryIds),
    repo.getShiftsByIds(shiftIds),
    repo.listBreakRules(true),
    options?.includeEmployeeInfo ? repo.listEmployees() : Promise.resolve<Profile[]>([]),
  ]);

  const breaksByEntry = new Map<string, BreakRecord[]>();
  for (const row of allBreaks) {
    const list = breaksByEntry.get(row.time_entry_id) ?? [];
    list.push(toBreakRecord(row));
    breaksByEntry.set(row.time_entry_id, list);
  }

  const employeeMap = new Map<string, Profile>();
  for (const emp of employees) {
    employeeMap.set(emp.id, emp);
  }

  return records.map((record) => {
    const breaks = breaksByEntry.get(record.id) ?? [];
    const shift: ShiftRecord | null = record.shift_id ? shiftsMap.get(record.shift_id) ?? null : null;
    const metrics = computeEntryMetrics({
      clockIn: record.clock_in,
      clockOut: record.clock_out,
      nowIso: currentNow,
      breaks,
      shift: shift ? { planned_start: shift.planned_start, planned_end: shift.planned_end } : null,
      breakRules: breakRules as readonly BreakRule[],
    });

    const emp = employeeMap.get(record.user_id);
    const hydrated: TimeEntry = {
      id: record.id,
      user_id: record.user_id,
      shift_id: record.shift_id,
      clock_in: record.clock_in,
      clock_out: record.clock_out,
      status: record.status,
      corrected_by: record.corrected_by,
      correction_note: record.correction_note,
      corrected_at: record.corrected_at,
      approved_by: record.approved_by,
      approved_at: record.approved_at,
      breaks,
      metrics,
      created_at: record.created_at,
      updated_at: record.updated_at,
    };

    if (emp) {
      hydrated.employee_name = emp.name;
      hydrated.employee_email = emp.email;
    }

    return hydrated;
  });
}

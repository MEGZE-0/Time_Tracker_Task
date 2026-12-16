import type { BreakRule, EntryMetrics } from '../domain/types.js';

/** Unscheduled attendance is benchmarked against a standard 8-hour (480m) shift. */
export const DEFAULT_SHIFT_MINUTES = 480;

export interface MetricsBreakInput {
  start_at: string;
  end_at: string | null;
}

export interface MetricsShiftInput {
  planned_start: string;
  planned_end: string;
}

export interface MetricsInput {
  clockIn: string;
  clockOut: string | null;
  nowIso: string;
  breaks: readonly MetricsBreakInput[];
  shift: MetricsShiftInput | null;
  breakRules: readonly BreakRule[];
}

export function minutesBetween(startIso: string, endIso: string): number {
  return Math.max(0, Math.floor((Date.parse(endIso) - Date.parse(startIso)) / 60_000));
}

/** Finds the most demanding active rule whose threshold is met by the gross span. */
export function applicableBreakRule(
  grossMinutes: number,
  rules: readonly BreakRule[],
): BreakRule | null {
  let selected: BreakRule | null = null;
  for (const rule of rules) {
    if (!rule.is_active) {
      continue;
    }
    if (grossMinutes >= rule.min_work_minutes) {
      if (
        selected === null ||
        rule.min_work_minutes > selected.min_work_minutes ||
        (rule.min_work_minutes === selected.min_work_minutes &&
          rule.required_break_minutes > selected.required_break_minutes)
      ) {
        selected = rule;
      }
    }
  }
  return selected;
}

/**
 * Computation contract (documented in docs/BUSINESS_RULES.md):
 * - gross_minutes: whole elapsed minutes from clock_in to clock_out (or now if open).
 * - break_minutes: sum of COMPLETED break durations; untaken required breaks are never deducted.
 * - net_minutes: max(0, gross - completed breaks).
 * - late_minutes: whole minutes clock_in is after the linked shift's planned_start (0 if unscheduled).
 * - overtime_minutes: net beyond the linked shift's planned duration, or beyond 480m if unscheduled.
 * - break_compliant: gross span meets a rule threshold => completed break >= required minutes.
 */
export function computeEntryMetrics(input: MetricsInput): EntryMetrics {
  const endIso = input.clockOut ?? input.nowIso;
  const gross = minutesBetween(input.clockIn, endIso);

  let breakMinutes = 0;
  for (const item of input.breaks) {
    if (item.end_at !== null) {
      breakMinutes += minutesBetween(item.start_at, item.end_at);
    }
  }

  const net = Math.max(0, gross - breakMinutes);

  let overtime = 0;
  let late = 0;
  if (input.shift !== null) {
    const plannedMinutes = minutesBetween(input.shift.planned_start, input.shift.planned_end);
    overtime = Math.max(0, net - plannedMinutes);
    late = Math.max(0, Math.floor((Date.parse(input.clockIn) - Date.parse(input.shift.planned_start)) / 60_000));
  } else {
    overtime = Math.max(0, net - DEFAULT_SHIFT_MINUTES);
    late = 0;
  }

  const rule = applicableBreakRule(gross, input.breakRules);
  const required = rule?.required_break_minutes ?? 0;
  const compliant = required === 0 || breakMinutes >= required;
  let warning: string | null = null;
  if (!compliant && rule !== null) {
    warning =
      `Break requirement not met: ${required} minutes of break is required after ` +
      `${rule.min_work_minutes} minutes of work (recorded ${breakMinutes} minutes).`;
  }

  return {
    gross_minutes: gross,
    break_minutes: breakMinutes,
    net_minutes: net,
    overtime_minutes: overtime,
    late_minutes: late,
    required_break_minutes: required,
    break_compliant: compliant,
    break_warning: warning,
  };
}

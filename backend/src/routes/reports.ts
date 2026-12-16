import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthGuards } from '../auth/middleware.js';
import type { Profile, ReportPeriod, TimeEntry } from '../domain/types.js';
import { buildCsv, isValidExportStoragePath } from '../lib/csv.js';
import { badRequest, notFound } from '../lib/errors.js';
import {
  addDaysToDateKey,
  dateInputToDateKey,
  endOfDayExclusiveUtc,
  listDateKeys,
  monthEndDateKey,
  monthStartDateKey,
  nowIso,
  startOfDayUtc,
  toDateKey,
  weekStartDateKey,
} from '../lib/time.js';
import {
  dateFilterSchema,
  parseOrThrow,
  reportPeriodSchema,
  uuidSchema,
} from '../lib/validation.js';
import type { Repository } from '../repositories/types.js';
import { hydrateTimeEntries } from '../services/entry-hydrator.js';

const reportQuerySchema = z.object({
  period: reportPeriodSchema.default('week'),
  date: dateFilterSchema.optional(),
  from: dateFilterSchema.optional(),
  to: dateFilterSchema.optional(),
  employee_id: uuidSchema.optional(),
  userId: uuidSchema.optional(),
});

const exportQuerySchema = reportQuerySchema.extend({
  format: z.enum(['json', 'csv']).default('json'),
  download: z.coerce.boolean().optional(),
});

const downloadQuerySchema = z.object({
  path: z.string().trim().min(1, 'path is required.'),
});

function resolvePeriodRange(
  period: ReportPeriod,
  dateInput: string | undefined,
  fromInput: string | undefined,
  toInput: string | undefined,
  timezone: string,
): { fromKey: string; toKey: string; fromIso: string; toExclusiveIso: string } {
  const anchorKey = dateInput
    ? dateInputToDateKey(dateInput, timezone)
    : toDateKey(nowIso(), timezone);

  let fromKey: string;
  let toKey: string;

  if (fromInput && toInput) {
    fromKey = dateInputToDateKey(fromInput, timezone);
    toKey = dateInputToDateKey(toInput, timezone);
  } else if (period === 'day') {
    fromKey = anchorKey;
    toKey = anchorKey;
  } else if (period === 'week') {
    fromKey = weekStartDateKey(anchorKey, 1);
    toKey = addDaysToDateKey(fromKey, 6);
  } else {
    fromKey = monthStartDateKey(anchorKey);
    toKey = monthEndDateKey(anchorKey);
  }

  if (fromKey > toKey) {
    throw badRequest('The "from" date must not be later than the "to" date.');
  }

  return {
    fromKey,
    toKey,
    fromIso: startOfDayUtc(fromKey, timezone),
    toExclusiveIso: endOfDayExclusiveUtc(toKey, timezone),
  };
}

interface EmployeeBucket {
  userId: string;
  employeeName: string;
  employeeEmail: string;
  weeklyTargetHours: number;
  netMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  entryCount: number;
  missingBreakCount: number;
  shiftOvertimeMinutes: number;
  weeklyOvertimeMinutes: number;
}

interface DayBucket {
  key: string;
  label: string;
  date: string;
  netMinutes: number;
  plannedMinutes: number;
  breakMinutes: number;
  overtimeMinutes: number;
  lateMinutes: number;
  entryCount: number;
  missingBreakCount: number;
}

function buildReportAggregation(
  entries: readonly TimeEntry[],
  profiles: readonly Profile[],
  timezone: string,
  fromKey: string,
  toKey: string,
) {
  const profileMap = new Map<string, Profile>();
  for (const p of profiles) {
    profileMap.set(p.id, p);
  }

  const byUser = new Map<string, EmployeeBucket>();
  const dailyMap = new Map<string, DayBucket>();

  for (const key of listDateKeys(fromKey, toKey)) {
    dailyMap.set(key, {
      key,
      label: key,
      date: key,
      netMinutes: 0,
      plannedMinutes: 0,
      breakMinutes: 0,
      overtimeMinutes: 0,
      lateMinutes: 0,
      entryCount: 0,
      missingBreakCount: 0,
    });
  }

  const userWeekNet = new Map<string, number>();

  for (const entry of entries) {
    const profile = profileMap.get(entry.user_id);
    const summary: EmployeeBucket = byUser.get(entry.user_id) ?? {
      userId: entry.user_id,
      employeeName: profile?.name ?? entry.employee_name ?? 'Unknown',
      employeeEmail: profile?.email ?? entry.employee_email ?? '',
      weeklyTargetHours: profile?.weekly_target_hours ?? 40,
      netMinutes: 0,
      breakMinutes: 0,
      overtimeMinutes: 0,
      lateMinutes: 0,
      entryCount: 0,
      missingBreakCount: 0,
      shiftOvertimeMinutes: 0,
      weeklyOvertimeMinutes: 0,
    };

    summary.entryCount += 1;
    summary.netMinutes += entry.metrics.net_minutes;
    summary.breakMinutes += entry.metrics.break_minutes;
    summary.shiftOvertimeMinutes += entry.metrics.overtime_minutes;
    summary.lateMinutes += entry.metrics.late_minutes;
    if (!entry.metrics.break_compliant) {
      summary.missingBreakCount += 1;
    }
    byUser.set(entry.user_id, summary);

    const dateKey = toDateKey(entry.clock_in, timezone);
    const dayBucket = dailyMap.get(dateKey);
    if (dayBucket) {
      dayBucket.entryCount += 1;
      dayBucket.netMinutes += entry.metrics.net_minutes;
      dayBucket.breakMinutes += entry.metrics.break_minutes;
      dayBucket.overtimeMinutes += entry.metrics.overtime_minutes;
      dayBucket.lateMinutes += entry.metrics.late_minutes;
      if (!entry.metrics.break_compliant) {
        dayBucket.missingBreakCount += 1;
      }
    }

    const wkKey = `${entry.user_id}::${weekStartDateKey(dateKey, 1)}`;
    userWeekNet.set(wkKey, (userWeekNet.get(wkKey) ?? 0) + entry.metrics.net_minutes);
  }

  for (const [wkKey, netMinutes] of userWeekNet.entries()) {
    const [userId] = wkKey.split('::');
    if (!userId) continue;
    const summary = byUser.get(userId);
    if (!summary) continue;
    const targetMinutes = Math.round(summary.weeklyTargetHours * 60);
    summary.weeklyOvertimeMinutes += Math.max(0, netMinutes - targetMinutes);
  }

  let totalNetMinutes = 0;
  let totalBreakMinutes = 0;
  let totalOvertimeMinutes = 0;
  let totalLateMinutes = 0;
  let totalShiftOvertimeMinutes = 0;
  let totalWeeklyOvertimeMinutes = 0;
  let totalMissingBreakCount = 0;

  const byEmployee = [...byUser.values()].map((emp) => {
    emp.overtimeMinutes = Math.max(emp.shiftOvertimeMinutes, emp.weeklyOvertimeMinutes);
    totalNetMinutes += emp.netMinutes;
    totalBreakMinutes += emp.breakMinutes;
    totalOvertimeMinutes += emp.overtimeMinutes;
    totalLateMinutes += emp.lateMinutes;
    totalShiftOvertimeMinutes += emp.shiftOvertimeMinutes;
    totalWeeklyOvertimeMinutes += emp.weeklyOvertimeMinutes;
    totalMissingBreakCount += emp.missingBreakCount;
    return emp;
  });

  return {
    totals: {
      totalNetMinutes,
      totalBreakMinutes,
      totalOvertimeMinutes,
      totalLateMinutes,
      entryCount: entries.length,
      missingBreakCount: totalMissingBreakCount,
      shiftOvertimeMinutes: totalShiftOvertimeMinutes,
      weeklyOvertimeMinutes: totalWeeklyOvertimeMinutes,
    },
    buckets: [...dailyMap.values()],
    byEmployee,
  };
}

export function registerReportRoutes(
  app: FastifyInstance,
  repo: Repository,
  guards: AuthGuards,
  timezone: string,
): void {
  app.get(
    '/dashboard/summary',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Dashboard'],
        security: [{ bearerAuth: [] }],
        description: 'Get real DB-backed KPIs, weekly hours chart, active employees, and warnings.',
      },
    },
    async () => {
      const currentNow = nowIso();
      const todayKey = toDateKey(currentNow, timezone);
      const weekStartKey = weekStartDateKey(todayKey, 1);
      const weekEndKey = addDaysToDateKey(weekStartKey, 6);

      const weekFromIso = startOfDayUtc(weekStartKey, timezone);
      const weekToExclusiveIso = endOfDayExclusiveUtc(weekEndKey, timezone);
      const todayFromIso = startOfDayUtc(todayKey, timezone);
      const todayToExclusiveIso = endOfDayExclusiveUtc(todayKey, timezone);

      const [employees, weekEntriesRaw, weekShiftsPage] = await Promise.all([
        repo.listEmployees(),
        repo.listEntriesForRange({ fromIso: weekFromIso, toExclusiveIso: weekToExclusiveIso }),
        repo.listShifts({ fromIso: weekFromIso, toExclusiveIso: weekToExclusiveIso, page: 1, limit: 1000 }),
      ]);

      const hydratedWeek = await hydrateTimeEntries(repo, weekEntriesRaw, {
        now: currentNow,
        includeEmployeeInfo: true,
      });

      const activeClockedIn = hydratedWeek.filter((e) => e.clock_out === null);
      const todayEntries = hydratedWeek.filter(
        (e) =>
          Date.parse(e.clock_in) >= Date.parse(todayFromIso) &&
          Date.parse(e.clock_in) < Date.parse(todayToExclusiveIso),
      );

      const agg = buildReportAggregation(hydratedWeek, employees, timezone, weekStartKey, weekEndKey);

      const dailyByDate = new Map(agg.buckets.map((d) => [d.date, d]));
      for (const shift of weekShiftsPage.items) {
        if (shift.status !== 'scheduled') continue;
        const dateKey = toDateKey(shift.planned_start, timezone);
        const bucket = dailyByDate.get(dateKey);
        if (bucket) {
          bucket.plannedMinutes += Math.max(
            0,
            Math.floor((Date.parse(shift.planned_end) - Date.parse(shift.planned_start)) / 60_000),
          );
        }
      }

      const lateArrivalsToday = todayEntries.filter((e) => e.metrics.late_minutes > 0).length;
      const complianceWarnings = hydratedWeek
        .filter((e) => !e.metrics.break_compliant && e.metrics.break_warning !== null)
        .slice(0, 10)
        .map((e) => ({
          entryId: e.id,
          userId: e.user_id,
          employeeName: e.employee_name ?? 'Employee',
          date: toDateKey(e.clock_in, timezone),
          warning: e.metrics.break_warning ?? '',
        }));

      const recentActivity = [...hydratedWeek]
        .sort((a, b) => Date.parse(b.clock_in) - Date.parse(a.clock_in))
        .slice(0, 10);

      return {
        kpis: {
          clockedInNow: activeClockedIn.length,
          weeklyHours: Number((agg.totals.totalNetMinutes / 60).toFixed(2)),
          overtimeHours: Number((agg.totals.totalOvertimeMinutes / 60).toFixed(2)),
          lateArrivalsToday,
        },
        activeClockedIn,
        complianceWarnings,
        recentActivity,
        weeklyChart: agg.buckets,
      };
    },
  );

  app.get(
    '/reports/summary',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Reports'],
        security: [{ bearerAuth: [] }],
        description: 'Get summarized working hours, overtime, and late arrivals (daily/weekly/monthly).',
      },
    },
    async (request) => {
      const query = parseOrThrow(reportQuerySchema, request.query);
      const range = resolvePeriodRange(query.period, query.date, query.from, query.to, timezone);

      const [employees, entriesRaw] = await Promise.all([
        repo.listEmployees(),
        repo.listEntriesForRange({
          userId: query.employee_id ?? query.userId,
          fromIso: range.fromIso,
          toExclusiveIso: range.toExclusiveIso,
        }),
      ]);

      const hydrated = await hydrateTimeEntries(repo, entriesRaw, { includeEmployeeInfo: true });
      const agg = buildReportAggregation(hydrated, employees, timezone, range.fromKey, range.toKey);

      return {
        period: query.period,
        from: range.fromKey,
        to: range.toKey,
        timezone,
        ...agg,
      };
    },
  );

  app.get(
    '/reports/export',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Reports'],
        security: [{ bearerAuth: [] }],
        description: 'Generate formula-safe CSV report, store in private Supabase Storage, and return authorized download.',
      },
    },
    async (request, reply) => {
      const query = parseOrThrow(exportQuerySchema, request.query);
      const range = resolvePeriodRange(query.period, query.date, query.from, query.to, timezone);

      const [employees, entriesRaw] = await Promise.all([
        repo.listEmployees(),
        repo.listEntriesForRange({
          userId: query.employee_id ?? query.userId,
          fromIso: range.fromIso,
          toExclusiveIso: range.toExclusiveIso,
        }),
      ]);

      const hydrated = await hydrateTimeEntries(repo, entriesRaw, { includeEmployeeInfo: true });
      const agg = buildReportAggregation(hydrated, employees, timezone, range.fromKey, range.toKey);

      const header = [
        'Employee Name',
        'Employee Email',
        'Entries Count',
        'Net Working Hours',
        'Break Minutes',
        'Overtime Hours',
        'Late Minutes',
        'Missing Break Warnings',
      ];

      const rows: string[][] = [
        header,
        ...agg.byEmployee.map((emp) => [
          emp.employeeName,
          emp.employeeEmail,
          String(emp.entryCount),
          (emp.netMinutes / 60).toFixed(2),
          String(emp.breakMinutes),
          (emp.overtimeMinutes / 60).toFixed(2),
          String(emp.lateMinutes),
          String(emp.missingBreakCount),
        ]),
      ];

      const csv = buildCsv(rows);
      const stamp = Date.now();
      const fileName = `time-report-${query.period}-${range.fromKey}-to-${range.toKey}-${stamp}.csv`;
      const storagePath = `exports/${fileName}`;

      await repo.storeExport(storagePath, csv);

      if (query.format === 'csv' || query.download === true) {
        return reply
          .header('Content-Type', 'text/csv; charset=utf-8')
          .header('Content-Disposition', `attachment; filename="${fileName}"`)
          .send(csv);
      }

      return {
        fileName,
        storagePath,
        downloadUrl: `/reports/export/download?path=${encodeURIComponent(storagePath)}`,
        rowCount: agg.byEmployee.length,
        contentType: 'text/csv; charset=utf-8',
        csv,
      };
    },
  );

  const downloadHandler = async (request: { query: unknown }, reply: { header: (k: string, v: string) => typeof reply; send: (b: string) => unknown }) => {
    const query = parseOrThrow(downloadQuerySchema, request.query);
    if (!isValidExportStoragePath(query.path)) {
      throw badRequest('Invalid export storage path.');
    }

    const csv = await repo.getExport(query.path);
    if (csv === null) {
      throw notFound('Export file not found.');
    }

    const fileName = query.path.split('/').pop() ?? 'report.csv';
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${fileName}"`)
      .send(csv);
  };

  app.get(
    '/reports/export/download',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Reports'],
        security: [{ bearerAuth: [] }],
        description: 'Download a previously generated CSV export from private storage (admin/manager only).',
      },
    },
    downloadHandler,
  );

  app.get(
    '/reports/exports/download',
    {
      preHandler: guards.requireAdmin,
      schema: {
        tags: ['Reports'],
        security: [{ bearerAuth: [] }],
        description: 'Download a previously generated CSV export from private storage (admin/manager only).',
      },
    },
    downloadHandler,
  );
}

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { toCairoDateKey } from '../../src/assertions.js';
import {
  type E2EHarness,
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
} from '../../src/harness.js';
import {
  addCairoDays,
  cairoLocalToUtcIso,
  createFakeDateController,
  expectApiStatus,
  getCairoWallClock,
  loginFreshToken,
  requireItem,
} from '../tier3/_helpers.js';

describe('Tier 4: Africa/Cairo Overnight Shifts & Weekly Overtime', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('Scenario 2: Overnight shift across Africa/Cairo midnight (22:00 Day 1 -> 06:00 Day 2) links shift, computes 480m, and attributes report without double-counting', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client, { name: 'Omar Overnight' });

    const realNowMs = Date.now();
    const cairoNow = getCairoWallClock(realNowMs);
    const day1Key =
      harness.mode === 'memory'
        ? cairoNow.hour < 22
          ? cairoNow.dateKey
          : addCairoDays(cairoNow.dateKey, 1)
        : '2026-01-12';
    const day2Key = addCairoDays(day1Key, 1);

    const plannedStartIso = cairoLocalToUtcIso(day1Key, 22, 0);
    const plannedEndIso = cairoLocalToUtcIso(day2Key, 6, 0);

    const shiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: plannedStartIso,
        planned_end: plannedEndIso,
        location: 'Cairo Night Desk',
      },
      admin.accessToken,
    );
    expectApiStatus(shiftRes, 201, 'Scenario 2 create overnight shift');
    const shift = shiftRes.data.data;

    let entryId: string;

    if (harness.mode === 'memory') {
      // Advance Date strictly forward to 22:05 Cairo Day 1 -> clockIn -> advance +475m to 06:00 Day 2 -> clockOut
      const clockInTargetMs = Date.parse(cairoLocalToUtcIso(day1Key, 22, 5));
      const clockOutTargetMs = Date.parse(cairoLocalToUtcIso(day2Key, 6, 0));
      const controller = createFakeDateController(realNowMs);

      try {
        controller.setTime(clockInTargetMs);
        let empToken = await loginFreshToken(harness.client, emp.credentials);
        const clockInRes = await harness.client.clockIn(empToken);
        expectApiStatus(clockInRes, 201, 'Scenario 2 overnight clockIn at 22:05 Cairo');
        entryId = clockInRes.data.data.id;
        expect(clockInRes.data.data.shift_id).toBe(shift.id);
        expect(clockInRes.data.data.metrics.late_minutes).toBe(5);

        controller.setTime(clockOutTargetMs);
        empToken = await loginFreshToken(harness.client, emp.credentials);
        const clockOutRes = await harness.client.clockOut(empToken);
        expectApiStatus(clockOutRes, 200, 'Scenario 2 overnight clockOut at 06:00 Cairo');
        expect(clockOutRes.data.data.metrics.gross_minutes).toBe(475);
        expect(clockOutRes.data.data.metrics.net_minutes).toBe(475);
      } finally {
        controller.restore();
      }
    } else {
      const clockInRes = await harness.client.clockIn(emp.accessToken);
      expectApiStatus(clockInRes, 201, 'Scenario 2 clockIn external');
      entryId = clockInRes.data.data.id;
      const clockOutRes = await harness.client.clockOut(emp.accessToken);
      expectApiStatus(clockOutRes, 200, 'Scenario 2 clockOut external');
    }

    // Normalize exact 22:00 -> 06:00 (480m) overnight interval and verify metrics + Cairo day attribution
    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: plannedStartIso,
        clock_out: plannedEndIso,
        correction_note: 'Exact 22:00-06:00 overnight shift verification',
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'Scenario 2 correct overnight timestamps');
    const entry = correctRes.data.data;

    expect(toCairoDateKey(entry.clock_in)).toBe(day1Key);
    expect(toCairoDateKey(entry.clock_out ?? '')).toBe(day2Key);
    expect(entry.metrics.gross_minutes).toBe(480);
    expect(entry.metrics.net_minutes).toBe(480);
    expect(entry.metrics.overtime_minutes).toBe(0);
    expect(entry.metrics.late_minutes).toBe(0);

    const reportRes = await harness.client.getReportSummary(
      { period: 'day', from: day1Key, to: day2Key, userId: emp.user.id },
      admin.accessToken,
    );
    expectApiStatus(reportRes, 200, 'Scenario 2 report summary across midnight');
    expect(reportRes.data.totals.totalNetMinutes).toBe(480);
    expect(reportRes.data.totals.entryCount).toBe(1);

    const nonEmptyBuckets = reportRes.data.buckets.filter((b) => b.entryCount > 0);
    expect(nonEmptyBuckets.length).toBe(1);
    const bucket = requireItem(nonEmptyBuckets, 0, 'overnight bucket');
    expect(bucket.key).toBe(day1Key);
    expect(bucket.netMinutes).toBe(480);
  });

  it('Scenario 4: Weekly overtime without double-counting (40h target: 4x8h + 1x9h = 41h => 60m overtime, plus partial week < 40h)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const fullWeekEmp = await registerUniqueEmployee(harness.client, { name: 'Tarek FullWeek' });
    expect(fullWeekEmp.user.weekly_target_hours).toBe(40);

    // Fixed Cairo week Tue 2026-01-06 .. Sat 2026-01-10 (same week under both Sun-Sat and Mon-Sun)
    const weekFrom = '2026-01-05';
    const weekTo = '2026-01-11';
    const days = [
      { dateKey: '2026-01-06', actualEndHour: 17 }, // 8h on 8h shift
      { dateKey: '2026-01-07', actualEndHour: 17 }, // 8h on 8h shift
      { dateKey: '2026-01-08', actualEndHour: 17 }, // 8h on 8h shift
      { dateKey: '2026-01-09', actualEndHour: 17 }, // 8h on 8h shift
      { dateKey: '2026-01-10', actualEndHour: 18 }, // 9h on 8h shift -> 60m shift overtime
    ];

    let overtimeEntryId = '';

    for (const day of days) {
      const plannedStart = cairoLocalToUtcIso(day.dateKey, 9, 0);
      const plannedEnd = cairoLocalToUtcIso(day.dateKey, 17, 0);
      const shiftRes = await harness.client.createShift(
        {
          user_id: fullWeekEmp.user.id,
          planned_start: plannedStart,
          planned_end: plannedEnd,
          location: 'Cairo HQ',
        },
        admin.accessToken,
      );
      expectApiStatus(shiftRes, 201, `createShift ${day.dateKey}`);

      const cIn = await harness.client.clockIn(fullWeekEmp.accessToken);
      expectApiStatus(cIn, 201, `clockIn ${day.dateKey}`);
      const cOut = await harness.client.clockOut(fullWeekEmp.accessToken);
      expectApiStatus(cOut, 200, `clockOut ${day.dateKey}`);

      const corr = await harness.client.correctTimeEntry(
        cIn.data.data.id,
        {
          clock_in: plannedStart,
          clock_out: cairoLocalToUtcIso(day.dateKey, day.actualEndHour, 0),
          correction_note: `Week test ${day.dateKey}`,
        },
        admin.accessToken,
      );
      expectApiStatus(corr, 200, `correct ${day.dateKey}`);

      if (day.actualEndHour === 18) {
        overtimeEntryId = corr.data.data.id;
        expect(corr.data.data.metrics.net_minutes).toBe(540);
        expect(corr.data.data.metrics.overtime_minutes).toBe(60);
      } else {
        expect(corr.data.data.metrics.net_minutes).toBe(480);
        expect(corr.data.data.metrics.overtime_minutes).toBe(0);
      }
    }

    expect(overtimeEntryId.length).toBeGreaterThan(0);

    const fullWeekReport = await harness.client.getReportSummary(
      { period: 'week', from: weekFrom, to: weekTo, userId: fullWeekEmp.user.id },
      admin.accessToken,
    );
    expectApiStatus(fullWeekReport, 200, 'Scenario 4 full week report');
    expect(fullWeekReport.data.totals.entryCount).toBe(5);
    expect(fullWeekReport.data.totals.totalNetMinutes).toBe(2460);
    // Non-duplicated overtime: 2460 - 2400 = 60 (must NOT be 60 + 60 = 120)
    expect(fullWeekReport.data.totals.totalOvertimeMinutes).toBe(60);
    if (fullWeekReport.data.totals.weeklyOvertimeMinutes !== undefined) {
      expect(fullWeekReport.data.totals.weeklyOvertimeMinutes).toBe(60);
    }
    if (fullWeekReport.data.totals.shiftOvertimeMinutes !== undefined) {
      expect(fullWeekReport.data.totals.shiftOvertimeMinutes).toBe(60);
    }

    const empSummary = requireItem(fullWeekReport.data.byEmployee, 0, 'fullWeek byEmployee[0]');
    expect(empSummary.netMinutes).toBe(2460);
    expect(empSummary.overtimeMinutes).toBe(60);

    // Partial week (< 40h target): 2x 9h shifts = 18h (1080m < 2400m) -> shift overtime 120m, weekly overtime 0m
    const partialEmp = await registerUniqueEmployee(harness.client, { name: 'Salma PartialWeek' });
    for (const dateKey of ['2026-01-06', '2026-01-07']) {
      const plannedStart = cairoLocalToUtcIso(dateKey, 9, 0);
      const plannedEnd = cairoLocalToUtcIso(dateKey, 17, 0);
      const sRes = await harness.client.createShift(
        {
          user_id: partialEmp.user.id,
          planned_start: plannedStart,
          planned_end: plannedEnd,
          location: 'Cairo HQ',
        },
        admin.accessToken,
      );
      expectApiStatus(sRes, 201, `partial createShift ${dateKey}`);

      const cIn = await harness.client.clockIn(partialEmp.accessToken);
      expectApiStatus(cIn, 201, `partial clockIn ${dateKey}`);
      const cOut = await harness.client.clockOut(partialEmp.accessToken);
      expectApiStatus(cOut, 200, `partial clockOut ${dateKey}`);
      const corr = await harness.client.correctTimeEntry(
        cIn.data.data.id,
        {
          clock_in: plannedStart,
          clock_out: cairoLocalToUtcIso(dateKey, 18, 0),
          correction_note: `Partial week 9h ${dateKey}`,
        },
        admin.accessToken,
      );
      expectApiStatus(corr, 200, `partial correct ${dateKey}`);
      expect(corr.data.data.metrics.overtime_minutes).toBe(60);
    }

    const partialReport = await harness.client.getReportSummary(
      { period: 'week', from: weekFrom, to: weekTo, userId: partialEmp.user.id },
      admin.accessToken,
    );
    expectApiStatus(partialReport, 200, 'Scenario 4 partial week report');
    expect(partialReport.data.totals.totalNetMinutes).toBe(1080);
    if (partialReport.data.totals.weeklyOvertimeMinutes !== undefined) {
      expect(partialReport.data.totals.weeklyOvertimeMinutes).toBe(0);
    }
    if (partialReport.data.totals.shiftOvertimeMinutes !== undefined) {
      expect(partialReport.data.totals.shiftOvertimeMinutes).toBe(120);
    }
    expect(partialReport.data.totals.totalOvertimeMinutes).toBeLessThanOrEqual(120);
  });
});

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertErrorEnvelope, assertIsoUtcTimestamp } from '../../src/assertions.js';
import {
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
  type E2EHarness,
} from '../../src/harness.js';

describe('Tier 2 — A7 & A8: Clock-In/Out, Breaks & 6h/30m Compliance Boundary Cases', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('[A7-T2-01] blocks duplicate clock-in (409) while employee already has an open entry', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const firstClockIn = await harness.client.clockIn(emp.accessToken);
    expect(firstClockIn.status).toBe(201);
    const entryId = firstClockIn.data.data.id;
    assertIsoUtcTimestamp(firstClockIn.data.data.clock_in, 'clock_in');
    expect(firstClockIn.data.data.clock_out).toBeNull();

    const duplicateClockIn = await harness.client.clockIn(emp.accessToken);
    assertErrorEnvelope(duplicateClockIn, 409);

    const activeRes = await harness.client.getActiveTimeEntry(emp.accessToken);
    expect(activeRes.status).toBe(200);
    expect(activeRes.data.activeEntry?.id).toBe(entryId);
  });

  it('[A7-T2-02] blocks clock-out (409) when employee has no open entry', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    assertErrorEnvelope(clockOutRes, 409);
  });

  it('[A7-T2-03] blocks double clock-out (409) after entry is already closed', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);

    const outRes1 = await harness.client.clockOut(emp.accessToken);
    expect(outRes1.status).toBe(200);
    assertIsoUtcTimestamp(outRes1.data.data.clock_out, 'clock_out');

    const outRes2 = await harness.client.clockOut(emp.accessToken);
    assertErrorEnvelope(outRes2, 409);
  });

  it('[A7-T2-04] blocks clock-out (409) while an active break is open, then succeeds after ending break', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const entryId = inRes.data.data.id;

    const startBreakRes = await harness.client.startBreak(entryId, emp.accessToken);
    expect(startBreakRes.status).toBe(201);
    const breakId = startBreakRes.data.data.id;

    const blockedOutRes = await harness.client.clockOut(emp.accessToken);
    assertErrorEnvelope(blockedOutRes, 409);

    const endBreakRes = await harness.client.endBreak(breakId, emp.accessToken);
    expect(endBreakRes.status).toBe(200);
    assertIsoUtcTimestamp(endBreakRes.data.data.end_at, 'break.end_at');

    const allowedOutRes = await harness.client.clockOut(emp.accessToken);
    expect(allowedOutRes.status).toBe(200);
    assertIsoUtcTimestamp(allowedOutRes.data.data.clock_out, 'clock_out');
  });

  it('[A7-T2-05] does not link cancelled shifts or out-of-window future shifts on clock-in (shift_id: null)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const now = Date.now();
    // Cancelled shift for today
    const cancelledRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: new Date(now - 15 * 60_000).toISOString(),
        planned_end: new Date(now + 465 * 60_000).toISOString(),
        location: 'Cancelled Shift',
      },
      admin.accessToken,
    );
    expect(cancelledRes.status).toBe(201);
    const cancelPatch = await harness.client.updateShift(
      cancelledRes.data.data.id,
      { status: 'cancelled' },
      admin.accessToken,
    );
    expect(cancelPatch.status).toBe(200);

    // Out-of-window future shift (+26h to +34h)
    const futureRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: new Date(now + 26 * 3_600_000).toISOString(),
        planned_end: new Date(now + 34 * 3_600_000).toISOString(),
        location: 'Future Shift',
      },
      admin.accessToken,
    );
    expect(futureRes.status).toBe(201);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    expect(inRes.data.data.shift_id).toBeNull();
    expect(inRes.data.data.metrics.late_minutes).toBe(0);
  });

  it('[A7-T2-06] links today active/pre-window shift cleanly (early => 0 late vs late => >=34m late) and exposes breakRules', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const earlyEmp = await registerUniqueEmployee(harness.client);
    const lateEmp = await registerUniqueEmployee(harness.client);

    const now = Date.now();
    const earlyShiftRes = await harness.client.createShift(
      {
        user_id: earlyEmp.user.id,
        planned_start: new Date(now + 10 * 60_000).toISOString(),
        planned_end: new Date(now + 490 * 60_000).toISOString(),
        location: 'Early Link Site',
      },
      admin.accessToken,
    );
    expect(earlyShiftRes.status).toBe(201);

    const lateShiftRes = await harness.client.createShift(
      {
        user_id: lateEmp.user.id,
        planned_start: new Date(now - 35 * 60_000).toISOString(),
        planned_end: new Date(now + 445 * 60_000).toISOString(),
        location: 'Late Link Site',
      },
      admin.accessToken,
    );
    expect(lateShiftRes.status).toBe(201);

    const earlyClockIn = await harness.client.clockIn(earlyEmp.accessToken);
    expect(earlyClockIn.status).toBe(201);
    expect(earlyClockIn.data.data.shift_id).toBe(earlyShiftRes.data.data.id);
    expect(earlyClockIn.data.data.metrics.late_minutes).toBe(0);

    const lateClockIn = await harness.client.clockIn(lateEmp.accessToken);
    expect(lateClockIn.status).toBe(201);
    expect(lateClockIn.data.data.shift_id).toBe(lateShiftRes.data.data.id);
    expect(lateClockIn.data.data.metrics.late_minutes).toBeGreaterThanOrEqual(34);

    const activeRes = await harness.client.getActiveTimeEntry(lateEmp.accessToken);
    expect(activeRes.status).toBe(200);
    assertIsoUtcTimestamp(activeRes.data.serverTime, 'serverTime');
    expect(activeRes.data.activeEntry?.id).toBe(lateClockIn.data.data.id);
    expect(
      activeRes.data.breakRules.some(
        (r) => r.min_work_minutes === 360 && r.required_break_minutes === 30 && r.is_active,
      ),
    ).toBe(true);
  });

  it('[A7-T2-07] enforces concurrency guard on parallel clock-in requests (exactly one 201 and one 409)', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const [res1, res2] = await Promise.all([
      harness.client.clockIn(emp.accessToken),
      harness.client.clockIn(emp.accessToken),
    ]);

    const sortedStatuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(sortedStatuses).toEqual([201, 409]);

    const winner = res1.status === 201 ? res1 : res2;
    const loser = res1.status === 409 ? res1 : res2;

    assertErrorEnvelope(loser, 409);
    const activeRes = await harness.client.getActiveTimeEntry(emp.accessToken);
    expect(activeRes.status).toBe(200);
    expect(activeRes.data.activeEntry?.id).toBe(winner.data.data.id);

    const cleanupOut = await harness.client.clockOut(emp.accessToken);
    expect(cleanupOut.status).toBe(200);
  });

  it('[A8-T2-08] blocks concurrent second break (409) while an active break is open', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const entryId = inRes.data.data.id;

    const brk1 = await harness.client.startBreak(entryId, emp.accessToken);
    expect(brk1.status).toBe(201);
    expect(brk1.data.data.end_at).toBeNull();

    const brk2 = await harness.client.startBreak(entryId, emp.accessToken);
    assertErrorEnvelope(brk2, 409);
  });

  it('[A8-T2-09] blocks starting a break (409) on an already-closed time entry', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const outRes = await harness.client.clockOut(emp.accessToken);
    expect(outRes.status).toBe(200);

    const brkOnClosed = await harness.client.startBreak(outRes.data.data.id, emp.accessToken);
    assertErrorEnvelope(brkOnClosed, 409);
  });

  it('[A8-T2-10] blocks ending an already-ended break (409) and unknown break ID (404)', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);

    const brkRes = await harness.client.startBreak(inRes.data.data.id, emp.accessToken);
    expect(brkRes.status).toBe(201);
    const breakId = brkRes.data.data.id;

    const end1 = await harness.client.endBreak(breakId, emp.accessToken);
    expect(end1.status).toBe(200);

    const end2 = await harness.client.endBreak(breakId, emp.accessToken);
    assertErrorEnvelope(end2, 409);

    const unknownEnd = await harness.client.endBreak(
      '00000000-0000-4000-8000-000000000999',
      emp.accessToken,
    );
    assertErrorEnvelope(unknownEnd, 404);
  });

  it('[A8-T2-11] enforces cross-user isolation on starting and ending breaks', async () => {
    const empA = await registerUniqueEmployee(harness.client);
    const empB = await registerUniqueEmployee(harness.client);

    const inA = await harness.client.clockIn(empA.accessToken);
    expect(inA.status).toBe(201);
    const entryAId = inA.data.data.id;

    const brkA = await harness.client.startBreak(entryAId, empA.accessToken);
    expect(brkA.status).toBe(201);
    const breakAId = brkA.data.data.id;

    const hijackStart = await harness.client.startBreak(entryAId, empB.accessToken);
    assertErrorEnvelope(hijackStart, [403, 404]);

    const hijackEnd = await harness.client.endBreak(breakAId, empB.accessToken);
    assertErrorEnvelope(hijackEnd, [403, 404]);
  });

  it('[A8-T2-12] enforces exact 359m vs 360m 6h/30m break compliance boundary and never deducts untaken breaks', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const outRes = await harness.client.clockOut(emp.accessToken);
    expect(outRes.status).toBe(200);
    const entryId = outRes.data.data.id;

    // 359 minutes gross, 0 break -> compliant
    const clockIn359 = '2026-01-10T08:00:00.000Z';
    const clockOut359 = '2026-01-10T13:59:00.000Z';
    const res359 = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: clockIn359,
        clock_out: clockOut359,
        correction_note: 'Boundary check 359m',
      },
      admin.accessToken,
    );
    expect(res359.status).toBe(200);
    expect(res359.data.data.metrics.gross_minutes).toBe(359);
    expect(res359.data.data.metrics.break_minutes).toBe(0);
    expect(res359.data.data.metrics.net_minutes).toBe(359);
    expect(res359.data.data.metrics.break_compliant).toBe(true);
    expect(res359.data.data.metrics.break_warning).toBeNull();

    // 360 minutes gross, 0 break -> non-compliant + warning, untaken break NOT deducted
    const clockOut360 = '2026-01-10T14:00:00.000Z';
    const res360 = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: clockIn359,
        clock_out: clockOut360,
        correction_note: 'Boundary check 360m',
      },
      admin.accessToken,
    );
    expect(res360.status).toBe(200);
    expect(res360.data.data.metrics.gross_minutes).toBe(360);
    expect(res360.data.data.metrics.break_minutes).toBe(0);
    expect(res360.data.data.metrics.net_minutes).toBe(360);
    expect(res360.data.data.metrics.break_compliant).toBe(false);
    expect(typeof res360.data.data.metrics.break_warning).toBe('string');
    expect((res360.data.data.metrics.break_warning ?? '').trim().length).toBeGreaterThan(0);
  });

  it('[A8-T2-13] records multiple sequential breaks and flags <30m total break on >=360m gross entry', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const entryId = inRes.data.data.id;

    const brk1Start = await harness.client.startBreak(entryId, emp.accessToken);
    expect(brk1Start.status).toBe(201);
    const brk1End = await harness.client.endBreak(brk1Start.data.data.id, emp.accessToken);
    expect(brk1End.status).toBe(200);

    const brk2Start = await harness.client.startBreak(entryId, emp.accessToken);
    expect(brk2Start.status).toBe(201);
    const brk2End = await harness.client.endBreak(brk2Start.data.data.id, emp.accessToken);
    expect(brk2End.status).toBe(200);

    const outRes = await harness.client.clockOut(emp.accessToken);
    expect(outRes.status).toBe(200);

    // Stretch parent window to 360m while keeping recorded short (<30m) breaks
    const corrected = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: new Date(Date.now() - 360 * 60_000).toISOString(),
        clock_out: new Date().toISOString(),
        correction_note: 'Multi-break insufficient total break check',
      },
      admin.accessToken,
    );
    expect(corrected.status).toBe(200);
    const entry = corrected.data.data;
    expect(entry.breaks).toHaveLength(2);
    expect(entry.breaks.every((b) => b.end_at !== null)).toBe(true);
    expect(entry.metrics.gross_minutes).toBeGreaterThanOrEqual(360);
    expect(entry.metrics.break_minutes).toBeLessThan(30);
    expect(entry.metrics.net_minutes).toBe(
      entry.metrics.gross_minutes - entry.metrics.break_minutes,
    );
    expect(entry.metrics.break_compliant).toBe(false);
    expect(entry.metrics.break_warning).toBeTruthy();
  });
});

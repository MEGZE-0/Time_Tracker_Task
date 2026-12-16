import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertErrorEnvelope,
  assertIsoUtcTimestamp,
} from '../../src/assertions.js';
import {
  type E2EHarness,
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
} from '../../src/harness.js';
import {
  buildSameCairoDayShift,
  expectApiStatus,
  requireItem,
  simulateBreakDurationsInMemory,
} from './_helpers.js';

describe('Tier 3: Breaks, Corrections & Approvals Pairwise', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('T3-BCA-01: clock-in -> start break -> clock-out blocked (409) -> end break -> clock-out succeeds (200)', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;

    const startBreakRes = await harness.client.startBreak(entryId, emp.accessToken);
    expectApiStatus(startBreakRes, 201, 'startBreak');
    const breakRecord = startBreakRes.data.data;
    expect(breakRecord.time_entry_id).toBe(entryId);
    expect(breakRecord.end_at).toBeNull();
    assertIsoUtcTimestamp(breakRecord.start_at, 'break.start_at');

    const blockedClockOutRes = await harness.client.clockOut(emp.accessToken);
    assertErrorEnvelope(blockedClockOutRes, 409);

    const endBreakRes = await harness.client.endBreak(breakRecord.id, emp.accessToken);
    expectApiStatus(endBreakRes, 200, 'endBreak');
    expect(endBreakRes.data.data.end_at).not.toBeNull();
    assertIsoUtcTimestamp(endBreakRes.data.data.end_at, 'break.end_at');

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut after ending break');
    expect(clockOutRes.data.data.clock_out).not.toBeNull();
    assertIsoUtcTimestamp(clockOutRes.data.data.clock_out, 'entry.clock_out');
  });

  it('T3-BCA-02: multiple sequential breaks -> break_minutes equals sum of completed duration_minutes; net_minutes === gross - break', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    if (harness.mode === 'memory') {
      const { entry } = await simulateBreakDurationsInMemory({
        client: harness.client,
        credentials: emp.credentials,
        breakDurationsMin: [12, 18],
        totalShiftMinutes: 420,
      });

      expect(entry.breaks.length).toBe(2);
      const sumDuration = entry.breaks.reduce((acc, b) => acc + (b.duration_minutes ?? 0), 0);
      expect(entry.metrics.gross_minutes).toBe(420);
      expect(entry.metrics.break_minutes).toBe(30);
      expect(entry.metrics.break_minutes).toBe(sumDuration);
      expect(entry.metrics.net_minutes).toBe(entry.metrics.gross_minutes - entry.metrics.break_minutes);
      expect(entry.metrics.net_minutes).toBe(390);
      expect(entry.metrics.break_compliant).toBe(true);
      return;
    }

    // External server mode: real sequential break lifecycle + 420m correction + seeded >=30m verification
    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn external');
    const entryId = clockInRes.data.data.id;

    const brk1Start = await harness.client.startBreak(entryId, emp.accessToken);
    expectApiStatus(brk1Start, 201, 'startBreak 1');
    const brk1End = await harness.client.endBreak(brk1Start.data.data.id, emp.accessToken);
    expectApiStatus(brk1End, 200, 'endBreak 1');

    const brk2Start = await harness.client.startBreak(entryId, emp.accessToken);
    expectApiStatus(brk2Start, 201, 'startBreak 2');
    const brk2End = await harness.client.endBreak(brk2Start.data.data.id, emp.accessToken);
    expectApiStatus(brk2End, 200, 'endBreak 2');

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut external');

    const endMs = Date.parse(clockOutRes.data.data.clock_out ?? new Date().toISOString());
    const startMs = endMs - 420 * 60_000;
    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: new Date(startMs).toISOString(),
        clock_out: new Date(endMs).toISOString(),
        correction_note: 'External mode sequential break check (420m shift)',
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'correctTimeEntry 420m');
    const corrected = correctRes.data.data;
    expect(corrected.breaks.length).toBe(2);
    const sumCompleted = corrected.breaks.reduce((acc, b) => acc + (b.duration_minutes ?? 0), 0);
    expect(corrected.metrics.break_minutes).toBe(sumCompleted);
    expect(corrected.metrics.net_minutes).toBe(
      corrected.metrics.gross_minutes - corrected.metrics.break_minutes,
    );
    expect(corrected.metrics.break_compliant).toBe(false);

    const seededEntriesRes = await harness.client.getTimeEntries({ page: 1, limit: 50 }, admin.accessToken);
    expectApiStatus(seededEntriesRes, 200, 'getTimeEntries seeded check');
    const compliantSeeded = seededEntriesRes.data.data.find(
      (e) => e.clock_out !== null && e.metrics.gross_minutes >= 360 && e.metrics.break_minutes >= 30,
    );
    expect(compliantSeeded).toBeDefined();
    expect(compliantSeeded?.metrics.break_compliant).toBe(true);
  });

  it('T3-BCA-03: concurrent POST /time-entries/:id/breaks -> exactly 1 succeeds (201), 1 fails (409), only 1 active break allowed', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;

    const [res1, res2] = await Promise.all([
      harness.client.startBreak(entryId, emp.accessToken),
      harness.client.startBreak(entryId, emp.accessToken),
    ]);

    const statuses = [res1.status, res2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const conflictRes = res1.status === 409 ? res1 : res2;
    assertErrorEnvelope(conflictRes, 409);

    const activeRes = await harness.client.getActiveTimeEntry(emp.accessToken);
    expectApiStatus(activeRes, 200, 'getActiveTimeEntry after concurrent startBreak');
    const activeBreaks = (activeRes.data.activeEntry?.breaks ?? []).filter((b) => b.end_at === null);
    expect(activeBreaks.length).toBe(1);

    const activeBreak = requireItem(activeBreaks, 0, 'activeBreak');
    const endRes = await harness.client.endBreak(activeBreak.id, emp.accessToken);
    expectApiStatus(endRes, 200, 'endBreak cleanup');
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut cleanup');
  });

  it('T3-BCA-04: cross-user break protection -> Employee B cannot start or end break on Employee A entry (403/404)', async () => {
    const empA = await registerUniqueEmployee(harness.client);
    const empB = await registerUniqueEmployee(harness.client);

    const clockInA = await harness.client.clockIn(empA.accessToken);
    expectApiStatus(clockInA, 201, 'empA clockIn');
    const entryAId = clockInA.data.data.id;

    const hijackStartRes = await harness.client.startBreak(entryAId, empB.accessToken);
    assertErrorEnvelope(hijackStartRes, [403, 404]);

    const startBreakA = await harness.client.startBreak(entryAId, empA.accessToken);
    expectApiStatus(startBreakA, 201, 'empA startBreak');
    const breakAId = startBreakA.data.data.id;

    const hijackEndRes = await harness.client.endBreak(breakAId, empB.accessToken);
    assertErrorEnvelope(hijackEndRes, [403, 404]);

    // Original owner A can still end break and clock out cleanly
    const endA = await harness.client.endBreak(breakAId, empA.accessToken);
    expectApiStatus(endA, 200, 'empA endBreak');
    const outA = await harness.client.clockOut(empA.accessToken);
    expectApiStatus(outA, 200, 'empA clockOut');
  });

  it('T3-BCA-05: admin corrects clock_in/clock_out with note -> status corrected & metrics recomputed -> admin approves preserving correction metadata', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const nowMs = Date.now();
    const shiftWin = buildSameCairoDayShift(nowMs, 0, 480);

    const shiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: shiftWin.planned_start,
        planned_end: shiftWin.planned_end,
        location: 'Alexandria Hub',
      },
      admin.accessToken,
    );
    expectApiStatus(shiftRes, 201, 'createShift');

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut');

    // Correct to 20 minutes late and 540 minutes gross/net (9h on 8h shift => 60m overtime)
    const plannedStartMs = Date.parse(shiftWin.planned_start);
    const correctedInIso = new Date(plannedStartMs + 20 * 60_000).toISOString();
    const correctedOutIso = new Date(plannedStartMs + 560 * 60_000).toISOString();
    const note = 'Adjusted missing badge punch and verified overtime';

    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: correctedInIso,
        clock_out: correctedOutIso,
        correction_note: note,
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'admin correctTimeEntry');
    const corrected = correctRes.data.data;

    expect(corrected.status).toBe('corrected');
    expect(corrected.corrected_by).toBe(admin.user.id);
    expect(corrected.correction_note).toBe(note);
    expect(corrected.corrected_at).not.toBeNull();
    assertIsoUtcTimestamp(corrected.corrected_at, 'corrected_at');
    expect(corrected.metrics.gross_minutes).toBe(540);
    expect(corrected.metrics.net_minutes).toBe(540);
    expect(corrected.metrics.late_minutes).toBe(20);
    expect(corrected.metrics.overtime_minutes).toBe(60);

    const approveRes = await harness.client.approveTimeEntry(entryId, admin.accessToken);
    expectApiStatus(approveRes, 200, 'admin approveTimeEntry');
    const approved = approveRes.data.data;

    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(admin.user.id);
    expect(approved.approved_at).not.toBeNull();
    assertIsoUtcTimestamp(approved.approved_at, 'approved_at');
    // Audit trail preservation
    expect(approved.corrected_by).toBe(admin.user.id);
    expect(approved.correction_note).toBe(note);
    expect(approved.corrected_at).toBe(corrected.corrected_at);
  });

  it('T3-BCA-06: manager role performs createShift, updateShift, correctTimeEntry, and approveTimeEntry identically to admin', async () => {
    const auth = await ensureAuthUsers(harness.client, harness.config, { includeManager: true });
    const manager = auth.manager;
    expect(manager).toBeDefined();
    if (!manager) {
      throw new Error('Manager user was not returned by ensureAuthUsers');
    }

    const emp = await registerUniqueEmployee(harness.client);
    const nowMs = Date.now();
    const shiftWin = buildSameCairoDayShift(nowMs, 10, 480);

    const createShiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: shiftWin.planned_start,
        planned_end: shiftWin.planned_end,
        location: 'Giza Desk 1',
      },
      manager.accessToken,
    );
    expectApiStatus(createShiftRes, 201, 'manager createShift');
    const shiftId = createShiftRes.data.data.id;

    const updateShiftRes = await harness.client.updateShift(
      shiftId,
      { location: 'Giza Desk 2' },
      manager.accessToken,
    );
    expectApiStatus(updateShiftRes, 200, 'manager updateShift');
    expect(updateShiftRes.data.data.location).toBe('Giza Desk 2');

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'emp clockIn');
    const entryId = clockInRes.data.data.id;
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'emp clockOut');

    const baseMs = Date.parse(shiftWin.planned_start);
    const managerNote = 'Manager verified shift completion';
    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: new Date(baseMs).toISOString(),
        clock_out: new Date(baseMs + 300 * 60_000).toISOString(),
        correction_note: managerNote,
      },
      manager.accessToken,
    );
    expectApiStatus(correctRes, 200, 'manager correctTimeEntry');
    expect(correctRes.data.data.status).toBe('corrected');
    expect(correctRes.data.data.corrected_by).toBe(manager.user.id);
    expect(correctRes.data.data.correction_note).toBe(managerNote);

    const approveRes = await harness.client.approveTimeEntry(entryId, manager.accessToken);
    expectApiStatus(approveRes, 200, 'manager approveTimeEntry');
    expect(approveRes.data.data.status).toBe('approved');
    expect(approveRes.data.data.approved_by).toBe(manager.user.id);
    expect(approveRes.data.data.corrected_by).toBe(manager.user.id);
    expect(approveRes.data.data.correction_note).toBe(managerNote);
  });

  it('T3-BCA-07: correction recomputes break compliance from compliant (<6h) to non-compliant (>=6h, 0m break) without deducting untaken 30m', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut');
    expect(clockOutRes.data.data.metrics.gross_minutes).toBeLessThan(360);
    expect(clockOutRes.data.data.metrics.break_compliant).toBe(true);

    const endMs = Date.parse(clockOutRes.data.data.clock_out ?? new Date().toISOString());
    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: new Date(endMs - 420 * 60_000).toISOString(),
        clock_out: new Date(endMs).toISOString(),
        correction_note: 'Corrected full 7h shift with no break taken',
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'correctTimeEntry 7h 0m break');
    const updated = correctRes.data.data;

    expect(updated.metrics.gross_minutes).toBe(420);
    expect(updated.metrics.break_minutes).toBe(0);
    expect(updated.metrics.net_minutes).toBe(420); // untaken 30m never deducted
    expect(updated.metrics.break_compliant).toBe(false);
    expect(updated.metrics.break_warning).not.toBeNull();
    expect((updated.metrics.break_warning ?? '').length).toBeGreaterThan(0);
  });

  it('T3-BCA-08: guardrails block open-entry approval, whitespace correction_note, break on closed entry, and double endBreak', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;

    // Cannot approve an open entry
    const approveOpenRes = await harness.client.approveTimeEntry(entryId, admin.accessToken);
    assertErrorEnvelope(approveOpenRes, [400, 409]);

    const brkStartRes = await harness.client.startBreak(entryId, emp.accessToken);
    expectApiStatus(brkStartRes, 201, 'startBreak');
    const breakId = brkStartRes.data.data.id;

    const brkEndRes = await harness.client.endBreak(breakId, emp.accessToken);
    expectApiStatus(brkEndRes, 200, 'endBreak');

    // Cannot end an already-ended break
    const doubleEndRes = await harness.client.endBreak(breakId, emp.accessToken);
    assertErrorEnvelope(doubleEndRes, 409);

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut');

    // Cannot start a break on a closed entry
    const breakClosedRes = await harness.client.startBreak(entryId, emp.accessToken);
    assertErrorEnvelope(breakClosedRes, 409);

    // Cannot correct with whitespace-only note
    const blankNoteRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_out: new Date(Date.parse(clockInRes.data.data.clock_in) + 60_000).toISOString(),
        correction_note: '   \t  ',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(blankNoteRes, [400, 422]);
  });
});

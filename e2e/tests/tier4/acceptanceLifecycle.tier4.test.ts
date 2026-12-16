import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertCsvFormulaSafe,
  assertIsoUtcTimestamp,
  assertPaginationEnvelope,
  decodeJwtPayload,
  toCairoDateKey,
} from '../../src/assertions.js';
import {
  type E2EHarness,
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
} from '../../src/harness.js';
import type { ExportJsonResponse } from '../../src/types.js';
import {
  TINY_VALID_PNG_BASE64,
  TINY_VALID_PNG_BYTES,
  addCairoDays,
  buildSameCairoDayShift,
  cairoLocalToUtcIso,
  expectApiStatus,
  requireItem,
} from '../tier3/_helpers.js';

describe('Tier 4: Acceptance & Mobile API Lifecycles', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('Scenario 1: 12-Step Full Acceptance Workflow (register -> shift -> clock/break -> admin review/correct/approve -> reports/CSV -> avatar)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);

    // Step 1-3: Register -> Login -> /auth/me
    const emp = await registerUniqueEmployee(harness.client, {
      name: 'Nadia Acceptance',
    });
    const loginRes = await harness.client.login(emp.credentials);
    expectApiStatus(loginRes, 200, 'Scenario 1 login');
    const token = loginRes.data.accessToken;
    const jwtPayload = decodeJwtPayload(token);
    expect(typeof jwtPayload['sub']).toBe('string');

    const meBeforeRes = await harness.client.me(token);
    expectApiStatus(meBeforeRes, 200, 'Scenario 1 /auth/me');
    expect(meBeforeRes.data.user.email).toBe(emp.credentials.email);
    expect(meBeforeRes.data.user.role).toBe('employee');

    // Step 4-5: Admin creates scheduled shift -> Employee /shifts/my
    const nowMs = Date.now();
    const shiftWin = buildSameCairoDayShift(nowMs, 10, 480);
    const createShiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: shiftWin.planned_start,
        planned_end: shiftWin.planned_end,
        location: 'Cairo Main Office',
      },
      admin.accessToken,
    );
    expectApiStatus(createShiftRes, 201, 'Scenario 1 admin createShift');
    const shift = createShiftRes.data.data;

    const myShiftsRes = await harness.client.getMyShifts(
      {
        from: addCairoDays(shiftWin.cairoDateKey, -1),
        to: addCairoDays(shiftWin.cairoDateKey, 2),
      },
      token,
    );
    expectApiStatus(myShiftsRes, 200, 'Scenario 1 /shifts/my');
    expect(myShiftsRes.data.data.some((s) => s.id === shift.id)).toBe(true);

    // Step 6-8: Clock-in -> Start break -> End break -> Clock-out
    const clockInRes = await harness.client.clockIn(token);
    expectApiStatus(clockInRes, 201, 'Scenario 1 clock-in');
    const entryId = clockInRes.data.data.id;
    expect(clockInRes.data.data.shift_id).toBe(shift.id);

    const startBreakRes = await harness.client.startBreak(entryId, token);
    expectApiStatus(startBreakRes, 201, 'Scenario 1 startBreak');
    const endBreakRes = await harness.client.endBreak(startBreakRes.data.data.id, token);
    expectApiStatus(endBreakRes, 200, 'Scenario 1 endBreak');

    const clockOutRes = await harness.client.clockOut(token);
    expectApiStatus(clockOutRes, 200, 'Scenario 1 clock-out');
    expect(clockOutRes.data.data.clock_out).not.toBeNull();

    // Step 9: Admin views /time-entries & /dashboard/summary
    const adminEntriesRes = await harness.client.getTimeEntries(
      { userId: emp.user.id, page: 1, limit: 10 },
      admin.accessToken,
    );
    assertPaginationEnvelope(adminEntriesRes, 1, 10);
    expect(adminEntriesRes.data.data.some((e) => e.id === entryId)).toBe(true);

    const dashRes = await harness.client.getDashboardSummary(admin.accessToken);
    expectApiStatus(dashRes, 200, 'Scenario 1 /dashboard/summary');
    expect(typeof dashRes.data.kpis.weeklyHours).toBe('number');
    expect(dashRes.data.recentActivity.some((e) => e.id === entryId)).toBe(true);

    // Step 10-11: Admin corrects with note -> approves preserving correction metadata
    const plannedStartMs = Date.parse(shift.planned_start);
    const correctionNote = 'Verified 8h shift arrival and departure';
    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: new Date(plannedStartMs).toISOString(),
        clock_out: new Date(plannedStartMs + 480 * 60_000).toISOString(),
        correction_note: correctionNote,
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'Scenario 1 correctTimeEntry');
    const corrected = correctRes.data.data;
    expect(corrected.status).toBe('corrected');
    expect(corrected.corrected_by).toBe(admin.user.id);
    expect(corrected.correction_note).toBe(correctionNote);
    assertIsoUtcTimestamp(corrected.corrected_at, 'corrected_at');

    const approveRes = await harness.client.approveTimeEntry(entryId, admin.accessToken);
    expectApiStatus(approveRes, 200, 'Scenario 1 approveTimeEntry');
    const approved = approveRes.data.data;
    expect(approved.status).toBe('approved');
    expect(approved.approved_by).toBe(admin.user.id);
    assertIsoUtcTimestamp(approved.approved_at, 'approved_at');
    expect(approved.corrected_by).toBe(admin.user.id);
    expect(approved.correction_note).toBe(correctionNote);
    expect(approved.corrected_at).toBe(corrected.corrected_at);

    // Step 12: Admin /reports/summary & /reports/export + download + Employee avatar upload
    const rangeFrom = addCairoDays(shiftWin.cairoDateKey, -1);
    const rangeTo = addCairoDays(shiftWin.cairoDateKey, 1);
    const reportRes = await harness.client.getReportSummary(
      { period: 'week', from: rangeFrom, to: rangeTo, userId: emp.user.id },
      admin.accessToken,
    );
    expectApiStatus(reportRes, 200, 'Scenario 1 /reports/summary');
    expect(reportRes.data.totals.totalNetMinutes).toBe(480);
    expect(reportRes.data.totals.entryCount).toBe(1);

    const exportRes = await harness.client.exportReport(
      { period: 'week', from: rangeFrom, to: rangeTo, userId: emp.user.id, format: 'json' },
      admin.accessToken,
    );
    expectApiStatus(exportRes, 200, 'Scenario 1 /reports/export');
    const exportMeta = exportRes.data as ExportJsonResponse;
    const csvRes = await harness.client.downloadExport(exportMeta.downloadUrl, admin.accessToken);
    expectApiStatus(csvRes, 200, 'Scenario 1 downloadExport');
    const csvRows = assertCsvFormulaSafe(csvRes.rawText);
    expect(csvRows.length).toBeGreaterThanOrEqual(2);
    expect(csvRes.rawText).toContain('Nadia Acceptance');

    const avatarRes = await harness.client.uploadAvatar(
      {
        fileName: 'nadia.png',
        mimeType: 'image/png',
        base64Data: TINY_VALID_PNG_BASE64,
      },
      token,
    );
    expectApiStatus(avatarRes, 200, 'Scenario 1 uploadAvatar');
    const meAfterRes = await harness.client.me(token);
    expectApiStatus(meAfterRes, 200, 'Scenario 1 /auth/me after avatar');
    expect(meAfterRes.data.user.avatar_path).toBe(avatarRes.data.avatar_path);
    expect(meAfterRes.data.user.avatar_url).toBeTruthy();
  });

  it('Scenario 8: Employee Mobile API Lifecycle (register, login, avatar, active session restore, breaks, day/week paginated history)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client, { name: 'Karim Mobile' });

    const loginRes = await harness.client.login(emp.credentials);
    expectApiStatus(loginRes, 200, 'Scenario 8 login');
    const token = loginRes.data.accessToken;

    // Multipart avatar upload as mobile client does
    const avatarRes = await harness.client.uploadAvatar(
      {
        fileName: 'karim-mobile.png',
        mimeType: 'image/png',
        content: TINY_VALID_PNG_BYTES,
      },
      token,
    );
    expectApiStatus(avatarRes, 200, 'Scenario 8 multipart avatar upload');
    expect(avatarRes.data.avatar_path).toContain(emp.user.id);

    // Initial active check -> null activeEntry
    const initialActive = await harness.client.getActiveTimeEntry(token);
    expectApiStatus(initialActive, 200, 'Scenario 8 initial /time-entries/active');
    expect(initialActive.data.activeEntry).toBeNull();
    expect(initialActive.data.breakRules.length).toBeGreaterThanOrEqual(1);
    assertIsoUtcTimestamp(initialActive.data.serverTime, 'initial serverTime');

    // Clock in and restore active session (simulating app reopen)
    const clockInRes = await harness.client.clockIn(token);
    expectApiStatus(clockInRes, 201, 'Scenario 8 clockIn');
    const entry1Id = clockInRes.data.data.id;

    const restoredActive = await harness.client.getActiveTimeEntry(token);
    expectApiStatus(restoredActive, 200, 'Scenario 8 restored active');
    expect(restoredActive.data.activeEntry?.id).toBe(entry1Id);
    expect(restoredActive.data.activeEntry?.clock_in).toBe(clockInRes.data.data.clock_in);
    assertIsoUtcTimestamp(restoredActive.data.serverTime, 'restored serverTime');

    // Start break -> restore active state with open break -> end break -> clock out
    const brkStart = await harness.client.startBreak(entry1Id, token);
    expectApiStatus(brkStart, 201, 'Scenario 8 startBreak');

    const activeDuringBreak = await harness.client.getActiveTimeEntry(token);
    expectApiStatus(activeDuringBreak, 200, 'Scenario 8 active during break');
    const openBreaks = (activeDuringBreak.data.activeEntry?.breaks ?? []).filter(
      (b) => b.end_at === null,
    );
    expect(openBreaks.length).toBe(1);
    expect(requireItem(openBreaks, 0, 'openBreak').id).toBe(brkStart.data.data.id);

    const brkEnd = await harness.client.endBreak(brkStart.data.data.id, token);
    expectApiStatus(brkEnd, 200, 'Scenario 8 endBreak');
    const clockOutRes = await harness.client.clockOut(token);
    expectApiStatus(clockOutRes, 200, 'Scenario 8 clockOut #1');

    // Create 2 more historical entries in the same Cairo week to test pagination across day & week views
    const todayCairo = toCairoDateKey(Date.now());
    const dayOffsets = [-1, -2];
    for (const offset of dayOffsets) {
      const c = await harness.client.clockIn(token);
      expectApiStatus(c, 201, `Scenario 8 clockIn offset ${offset}`);
      const o = await harness.client.clockOut(token);
      expectApiStatus(o, 200, `Scenario 8 clockOut offset ${offset}`);

      const dayKey = addCairoDays(todayCairo, offset);
      const corr = await harness.client.correctTimeEntry(
        c.data.data.id,
        {
          clock_in: cairoLocalToUtcIso(dayKey, 9, 0),
          clock_out: cairoLocalToUtcIso(dayKey, 13, 0),
          correction_note: `Mobile history entry ${dayKey}`,
        },
        admin.accessToken,
      );
      expectApiStatus(corr, 200, `Scenario 8 correct offset ${offset}`);
    }

    const fromWeek = addCairoDays(todayCairo, -3);
    const toWeek = addCairoDays(todayCairo, 1);

    const dayViewPage = await harness.client.getMyTimeEntries(
      { view: 'day', from: todayCairo, to: todayCairo, page: 1, limit: 2 },
      token,
    );
    assertPaginationEnvelope(dayViewPage, 1, 2);
    expect(dayViewPage.data.data.every((e) => e.user_id === emp.user.id)).toBe(true);

    const weekPage1 = await harness.client.getMyTimeEntries(
      { view: 'week', from: fromWeek, to: toWeek, page: 1, limit: 2 },
      token,
    );
    assertPaginationEnvelope(weekPage1, 1, 2);
    expect(weekPage1.data.pagination.total).toBe(3);
    expect(weekPage1.data.pagination.totalPages).toBe(2);
    expect(weekPage1.data.data.length).toBe(2);

    const weekPage2 = await harness.client.getMyTimeEntries(
      { view: 'week', from: fromWeek, to: toWeek, page: 2, limit: 2 },
      token,
    );
    assertPaginationEnvelope(weekPage2, 2, 2);
    expect(weekPage2.data.data.length).toBe(1);

    const page1Ids = new Set(weekPage1.data.data.map((e) => e.id));
    const page2Item = requireItem(weekPage2.data.data, 0, 'weekPage2[0]');
    expect(page1Ids.has(page2Item.id)).toBe(false);
  });
});

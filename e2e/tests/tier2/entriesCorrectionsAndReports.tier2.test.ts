import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertCsvFormulaSafe,
  assertErrorEnvelope,
  assertIsoUtcTimestamp,
  assertPaginationEnvelope,
  parseCsv,
} from '../../src/assertions.js';
import {
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
  type E2EHarness,
} from '../../src/harness.js';
import type { ReportPeriod, TimeEntryStatus } from '../../src/types.js';

describe('Tier 2 — A9 & A10: Time Entries, Corrections, Cairo TZ, Overtime & CSV Security', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  async function createClosedEntry(token: string) {
    const inRes = await harness.client.clockIn(token);
    expect(inRes.status).toBe(201);
    const outRes = await harness.client.clockOut(token);
    expect(outRes.status).toBe(200);
    return outRes.data.data;
  }

  it('[A9-T2-01] rejects time-entry correction without a non-empty correction_note', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    const missingNoteRes = await harness.client.correctTimeEntry(
      entry.id,
      { clock_in: entry.clock_in } as unknown as { correction_note: string },
      admin.accessToken,
    );
    assertErrorEnvelope(missingNoteRes, [400, 422]);

    const emptyNoteRes = await harness.client.correctTimeEntry(
      entry.id,
      { correction_note: '' },
      admin.accessToken,
    );
    assertErrorEnvelope(emptyNoteRes, [400, 422]);

    const whitespaceNoteRes = await harness.client.correctTimeEntry(
      entry.id,
      { correction_note: '   \t  ' },
      admin.accessToken,
    );
    assertErrorEnvelope(whitespaceNoteRes, [400, 422]);
  });

  it('[A9-T2-02] rejects correction with invalid chronology (clock_out <= clock_in)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    const equalRes = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: '2026-01-20T09:00:00.000Z',
        clock_out: '2026-01-20T09:00:00.000Z',
        correction_note: 'Equal timestamps check',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(equalRes, [400, 422]);

    const reversedRes = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: '2026-01-20T10:00:00.000Z',
        clock_out: '2026-01-20T09:00:00.000Z',
        correction_note: 'Reversed timestamps check',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(reversedRes, [400, 422]);
  });

  it('[A9-T2-03] rejects correction for unknown entry ID (404) and malformed timestamps', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    const unknownRes = await harness.client.correctTimeEntry(
      '00000000-0000-4000-8000-000000000999',
      { correction_note: 'Unknown entry check' },
      admin.accessToken,
    );
    assertErrorEnvelope(unknownRes, 404);

    const malformedRes = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: 'not-a-timestamp',
        correction_note: 'Malformed timestamp check',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(malformedRes, [400, 422]);
  });

  it('[A9-T2-04] blocks employee from correcting or approving even their own time entry (403)', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    const selfCorrectRes = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_out: new Date(Date.now() + 3_600_000).toISOString(),
        correction_note: 'Employee self-edit attempt',
      },
      emp.accessToken,
    );
    assertErrorEnvelope(selfCorrectRes, 403);

    const selfApproveRes = await harness.client.approveTimeEntry(entry.id, emp.accessToken);
    assertErrorEnvelope(selfApproveRes, 403);
  });

  it('[A9-T2-05] blocks approving an open time entry (clock_out === null)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const inRes = await harness.client.clockIn(emp.accessToken);
    expect(inRes.status).toBe(201);
    const openEntryId = inRes.data.data.id;

    const approveOpenRes = await harness.client.approveTimeEntry(openEntryId, admin.accessToken);
    assertErrorEnvelope(approveOpenRes, [409, 400, 422]);

    const activeRes = await harness.client.getActiveTimeEntry(emp.accessToken);
    expect(activeRes.status).toBe(200);
    expect(activeRes.data.activeEntry?.status).toBe('pending');
  });

  it('[A9-T2-06] preserves corrected_by, correction_note, and corrected_at after subsequent approval', async () => {
    const { admin, manager } = await ensureAuthUsers(harness.client, harness.config, {
      includeManager: true,
    });
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    const note = 'Fixed missed out punch after shift';
    const correctedRes = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: '2026-01-12T07:00:00.000Z',
        clock_out: '2026-01-12T11:00:00.000Z',
        correction_note: note,
      },
      admin.accessToken,
    );
    expect(correctedRes.status).toBe(200);
    expect(correctedRes.data.data.status).toBe('corrected');
    expect(correctedRes.data.data.corrected_by).toBe(admin.user.id);
    expect(correctedRes.data.data.correction_note).toBe(note);
    assertIsoUtcTimestamp(correctedRes.data.data.corrected_at, 'corrected_at');

    const approverToken = manager?.accessToken ?? admin.accessToken;
    const approverId = manager?.user.id ?? admin.user.id;

    const approvedRes = await harness.client.approveTimeEntry(entry.id, approverToken);
    expect(approvedRes.status).toBe(200);
    const finalEntry = approvedRes.data.data;
    expect(finalEntry.status).toBe('approved');
    expect(finalEntry.approved_by).toBe(approverId);
    assertIsoUtcTimestamp(finalEntry.approved_at, 'approved_at');
    expect(finalEntry.corrected_by).toBe(admin.user.id);
    expect(finalEntry.correction_note).toBe(note);
    assertIsoUtcTimestamp(finalEntry.corrected_at, 'corrected_at preserved');
  });

  it('[A9-T2-07] validates pagination boundaries on BOTH /time-entries/my and /time-entries, invalid filters, and isolation', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const empA = await registerUniqueEmployee(harness.client);
    const empB = await registerUniqueEmployee(harness.client);

    await createClosedEntry(empA.accessToken);
    await createClosedEntry(empA.accessToken);
    const empBEntry = await createClosedEntry(empB.accessToken);

    // /time-entries/my invalid & boundary pagination
    assertErrorEnvelope(
      await harness.client.getMyTimeEntries({ page: 0 }, empA.accessToken),
      [400, 422],
    );
    assertErrorEnvelope(
      await harness.client.getMyTimeEntries({ limit: 0 }, empA.accessToken),
      [400, 422],
    );

    const myPage1Res = await harness.client.getMyTimeEntries(
      { page: 1, limit: 1 },
      empA.accessToken,
    );
    const myPage1 = assertPaginationEnvelope(myPage1Res, 1, 1);
    expect(myPage1.data).toHaveLength(1);
    expect(myPage1.pagination.total).toBe(2);
    expect(myPage1.pagination.totalPages).toBe(2);

    const myPageOorRes = await harness.client.getMyTimeEntries(
      { page: 9999, limit: 10 },
      empA.accessToken,
    );
    const myPageOor = assertPaginationEnvelope(myPageOorRes, 9999, 10);
    expect(myPageOor.data).toHaveLength(0);
    expect(myPageOor.pagination.total).toBe(2);

    const myAllRes = await harness.client.getMyTimeEntries({ page: 1, limit: 20 }, empA.accessToken);
    const myAll = assertPaginationEnvelope(myAllRes, 1, 20);
    expect(
      myAll.data.every((item) => (item as { user_id: string }).user_id === empA.user.id),
    ).toBe(true);
    expect(myAll.data.some((item) => (item as { id: string }).id === empBEntry.id)).toBe(false);

    // /time-entries (admin) invalid & boundary pagination
    assertErrorEnvelope(
      await harness.client.getTimeEntries({ page: 0 }, admin.accessToken),
      [400, 422],
    );
    assertErrorEnvelope(
      await harness.client.getTimeEntries({ limit: 0 }, admin.accessToken),
      [400, 422],
    );
    assertErrorEnvelope(
      await harness.client.getTimeEntries(
        { status: 'bogus' as TimeEntryStatus },
        admin.accessToken,
      ),
      [400, 422],
    );

    const adminPage1Res = await harness.client.getTimeEntries(
      { userId: empA.user.id, page: 1, limit: 1 },
      admin.accessToken,
    );
    const adminPage1 = assertPaginationEnvelope(adminPage1Res, 1, 1);
    expect(adminPage1.data).toHaveLength(1);
    expect(adminPage1.pagination.total).toBe(2);
    expect(adminPage1.pagination.totalPages).toBe(2);

    const adminPageOorRes = await harness.client.getTimeEntries(
      { userId: empA.user.id, page: 9999, limit: 10 },
      admin.accessToken,
    );
    const adminPageOor = assertPaginationEnvelope(adminPageOorRes, 9999, 10);
    expect(adminPageOor.data).toHaveLength(0);
    expect(adminPageOor.pagination.total).toBe(2);
  });

  it('[A10-T2-08] splits Africa/Cairo winter EET (UTC+2) midnight boundary (21:59:59Z vs 22:00:00Z)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const e1 = await createClosedEntry(emp.accessToken);
    const e2 = await createClosedEntry(emp.accessToken);

    const c1 = await harness.client.correctTimeEntry(
      e1.id,
      {
        clock_in: '2026-01-15T20:59:59.000Z',
        clock_out: '2026-01-15T21:59:59.000Z',
        correction_note: 'Cairo EET before midnight',
      },
      admin.accessToken,
    );
    expect(c1.status).toBe(200);

    const c2 = await harness.client.correctTimeEntry(
      e2.id,
      {
        clock_in: '2026-01-15T22:00:00.000Z',
        clock_out: '2026-01-15T23:00:00.000Z',
        correction_note: 'Cairo EET at midnight',
      },
      admin.accessToken,
    );
    expect(c2.status).toBe(200);

    const summaryRes = await harness.client.getReportSummary(
      {
        period: 'day',
        from: '2026-01-15',
        to: '2026-01-16',
        userId: emp.user.id,
      },
      admin.accessToken,
    );
    expect(summaryRes.status).toBe(200);
    const day15 = summaryRes.data.buckets.find((b) => b.key === '2026-01-15');
    const day16 = summaryRes.data.buckets.find((b) => b.key === '2026-01-16');
    expect(day15?.netMinutes).toBe(60);
    expect(day15?.entryCount).toBe(1);
    expect(day16?.netMinutes).toBe(60);
    expect(day16?.entryCount).toBe(1);
  });

  it('[A10-T2-09] splits Africa/Cairo summer EEST (UTC+3 DST) midnight boundary (20:59:59Z vs 21:00:00Z)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const e1 = await createClosedEntry(emp.accessToken);
    const e2 = await createClosedEntry(emp.accessToken);

    const c1 = await harness.client.correctTimeEntry(
      e1.id,
      {
        clock_in: '2026-07-15T19:59:59.000Z',
        clock_out: '2026-07-15T20:59:59.000Z',
        correction_note: 'Cairo EEST before midnight',
      },
      admin.accessToken,
    );
    expect(c1.status).toBe(200);

    const c2 = await harness.client.correctTimeEntry(
      e2.id,
      {
        clock_in: '2026-07-15T21:00:00.000Z',
        clock_out: '2026-07-15T22:00:00.000Z',
        correction_note: 'Cairo EEST at midnight',
      },
      admin.accessToken,
    );
    expect(c2.status).toBe(200);

    const summaryRes = await harness.client.getReportSummary(
      {
        period: 'day',
        from: '2026-07-15',
        to: '2026-07-16',
        userId: emp.user.id,
      },
      admin.accessToken,
    );
    expect(summaryRes.status).toBe(200);
    const day15 = summaryRes.data.buckets.find((b) => b.key === '2026-07-15');
    const day16 = summaryRes.data.buckets.find((b) => b.key === '2026-07-16');
    expect(day15?.netMinutes).toBe(60);
    expect(day15?.entryCount).toBe(1);
    expect(day16?.netMinutes).toBe(60);
    expect(day16?.entryCount).toBe(1);
  });

  it('[A10-T2-10] handles overnight shifts spanning Cairo midnight without negative duration', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const entry = await createClosedEntry(emp.accessToken);

    // 22:00 Cairo (20:00Z) to 06:00 Cairo next day (04:00Z) = 480m
    const corrected = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: '2026-02-10T20:00:00.000Z',
        clock_out: '2026-02-11T04:00:00.000Z',
        correction_note: 'Overnight shift across Cairo midnight',
      },
      admin.accessToken,
    );
    expect(corrected.status).toBe(200);
    expect(corrected.data.data.metrics.gross_minutes).toBe(480);
    expect(corrected.data.data.metrics.net_minutes).toBe(480);
    expect(corrected.data.data.metrics.overtime_minutes).toBe(0);
  });

  it('[A10-T2-11] enforces 480m vs 481m unscheduled overtime boundary and prevents weekly overtime double-counting', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    // Part (a): 480m vs 481m unscheduled entry boundary
    const boundaryEntry = await createClosedEntry(emp.accessToken);
    const res480 = await harness.client.correctTimeEntry(
      boundaryEntry.id,
      {
        clock_in: '2026-03-01T07:00:00.000Z',
        clock_out: '2026-03-01T15:00:00.000Z',
        correction_note: 'Exact 480m unscheduled boundary',
      },
      admin.accessToken,
    );
    expect(res480.status).toBe(200);
    expect(res480.data.data.metrics.net_minutes).toBe(480);
    expect(res480.data.data.metrics.overtime_minutes).toBe(0);

    const res481 = await harness.client.correctTimeEntry(
      boundaryEntry.id,
      {
        clock_in: '2026-03-01T07:00:00.000Z',
        clock_out: '2026-03-01T15:01:00.000Z',
        correction_note: 'Exact 481m unscheduled boundary',
      },
      admin.accessToken,
    );
    expect(res481.status).toBe(200);
    expect(res481.data.data.metrics.net_minutes).toBe(481);
    expect(res481.data.data.metrics.overtime_minutes).toBe(1);

    // Part (b): 2 entries in a separate week (2026-03-09 and 2026-03-10) of 1320m (22h) each = 2640m total vs 2400m weekly target
    const w1 = await createClosedEntry(emp.accessToken);
    const w2 = await createClosedEntry(emp.accessToken);

    const cw1 = await harness.client.correctTimeEntry(
      w1.id,
      {
        clock_in: '2026-03-09T00:00:00.000Z',
        clock_out: '2026-03-09T22:00:00.000Z',
        correction_note: 'Weekly OT part 1 (22h)',
      },
      admin.accessToken,
    );
    expect(cw1.status).toBe(200);

    const cw2 = await harness.client.correctTimeEntry(
      w2.id,
      {
        clock_in: '2026-03-10T00:00:00.000Z',
        clock_out: '2026-03-10T22:00:00.000Z',
        correction_note: 'Weekly OT part 2 (22h)',
      },
      admin.accessToken,
    );
    expect(cw2.status).toBe(200);

    const weekReport = await harness.client.getReportSummary(
      {
        period: 'week',
        from: '2026-03-08',
        to: '2026-03-14',
        userId: emp.user.id,
      },
      admin.accessToken,
    );
    expect(weekReport.status).toBe(200);
    expect(weekReport.data.totals.totalNetMinutes).toBe(2640);
    const reportedWeeklyOt =
      weekReport.data.totals.weeklyOvertimeMinutes ?? weekReport.data.totals.totalOvertimeMinutes;
    expect(reportedWeeklyOt).toBe(240);
  });

  it('[A10-T2-12] enforces late arrival boundary (59s => 0m late vs 60s => 1m late)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const shiftStartMs = Date.now() - 5 * 60_000;
    const shiftEndMs = shiftStartMs + 480 * 60_000;
    const shiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: new Date(shiftStartMs).toISOString(),
        planned_end: new Date(shiftEndMs).toISOString(),
        location: 'Late Boundary Site',
      },
      admin.accessToken,
    );
    expect(shiftRes.status).toBe(201);

    const entry = await createClosedEntry(emp.accessToken);
    expect(entry.shift_id).toBe(shiftRes.data.data.id);

    const at59s = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: new Date(shiftStartMs + 59_000).toISOString(),
        clock_out: new Date(shiftEndMs).toISOString(),
        correction_note: '59 seconds after shift start',
      },
      admin.accessToken,
    );
    expect(at59s.status).toBe(200);
    expect(at59s.data.data.metrics.late_minutes).toBe(0);

    const at60s = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: new Date(shiftStartMs + 60_000).toISOString(),
        clock_out: new Date(shiftEndMs).toISOString(),
        correction_note: '60 seconds after shift start',
      },
      admin.accessToken,
    );
    expect(at60s.status).toBe(200);
    expect(at60s.data.data.metrics.late_minutes).toBe(1);
  });

  it('[A10-T2-13] rejects invalid report query parameters and returns zeroed totals for empty ranges', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);

    const badPeriod = await harness.client.getReportSummary(
      { period: 'year' as ReportPeriod },
      admin.accessToken,
    );
    assertErrorEnvelope(badPeriod, [400, 422]);

    const reversedRange = await harness.client.getReportSummary(
      { period: 'day', from: '2026-04-10', to: '2026-04-01' },
      admin.accessToken,
    );
    assertErrorEnvelope(reversedRange, [400, 422]);

    const emptyRange = await harness.client.getReportSummary(
      { period: 'day', from: '2099-01-01', to: '2099-01-07' },
      admin.accessToken,
    );
    expect(emptyRange.status).toBe(200);
    expect(emptyRange.data.totals.entryCount).toBe(0);
    expect(emptyRange.data.totals.totalNetMinutes).toBe(0);
    expect(emptyRange.data.totals.totalBreakMinutes).toBe(0);
  });

  it('[A10-T2-14] neutralizes all 6 CSV formula-injection prefixes (=, +, -, @, \\t, \\r)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);

    const payloads = [
      "=cmd|'/C calc'!A0",
      '+1+1',
      '-2+3',
      '@SUM(A1)',
      '\t=1',
      '\r=1',
    ] as const;

    const placedPayloads: string[] = [];

    for (let idx = 0; idx < payloads.length; idx += 1) {
      const payload = payloads[idx]!;
      const email = `e2e.csv.inj.${idx}.${Date.now()}.${Math.random().toString(36).slice(2, 7)}@example.com`;
      const regRes = await harness.client.register({
        name: payload,
        email,
        password: 'Password123!',
      });

      let token: string;
      let usedFallbackNote = false;

      if (regRes.status === 201) {
        token =
          regRes.data.accessToken ??
          (await harness.client.login({ email, password: 'Password123!' })).data.accessToken;
      } else {
        // If registration rejects control chars (\t or \r) in name, register clean name and inject via correction_note
        assertErrorEnvelope(regRes, [400, 422]);
        const safeEmp = await registerUniqueEmployee(harness.client, {
          name: `FormulaFallback ${idx}`,
        });
        token = safeEmp.accessToken;
        usedFallbackNote = true;
      }

      const entry = await createClosedEntry(token);
      const corrected = await harness.client.correctTimeEntry(
        entry.id,
        {
          clock_in: '2025-11-10T08:00:00.000Z',
          clock_out: '2025-11-10T10:00:00.000Z',
          correction_note: usedFallbackNote ? payload : `Formula check ${idx}`,
        },
        admin.accessToken,
      );
      expect(corrected.status).toBe(200);
      placedPayloads.push(payload);
    }

    const csvRes = await harness.client.exportReport(
      {
        period: 'day',
        from: '2025-11-10',
        to: '2025-11-10',
        format: 'csv',
      },
      admin.accessToken,
      { Accept: 'text/csv' },
    );
    expect(csvRes.status).toBe(200);
    const contentType = (csvRes.headers.get('content-type') ?? '').toLowerCase();
    expect(contentType).toContain('text/csv');

    const rows = assertCsvFormulaSafe(csvRes.rawText);
    const parsedRows = parseCsv(csvRes.rawText);
    expect(parsedRows.length).toBeGreaterThan(1);
    expect(rows.length).toBe(parsedRows.length);

    const flatCells = parsedRows.flat();
    for (const payload of placedPayloads.slice(0, 4)) {
      // First 4 (=, +, -, @) are standard printable names and must appear neutralized with leading '
      expect(flatCells.some((cell) => cell === `'${payload}`)).toBe(true);
    }
  });

  it('[A10-T2-15] preserves RFC-4180 CSV quoting and enforces download endpoint security', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const specialEmp = await registerUniqueEmployee(harness.client, {
      name: 'Doe, "Bob"',
    });

    const entry = await createClosedEntry(specialEmp.accessToken);
    const corrected = await harness.client.correctTimeEntry(
      entry.id,
      {
        clock_in: '2025-11-11T08:00:00.000Z',
        clock_out: '2025-11-11T10:00:00.000Z',
        correction_note: 'Quoting check',
      },
      admin.accessToken,
    );
    expect(corrected.status).toBe(200);

    const exportJsonRes = await harness.client.exportReport(
      {
        period: 'day',
        from: '2025-11-11',
        to: '2025-11-11',
        userId: specialEmp.user.id,
        format: 'json',
      },
      admin.accessToken,
    );
    expect(exportJsonRes.status).toBe(200);
    expect(typeof exportJsonRes.data).toBe('object');
    if (typeof exportJsonRes.data === 'string') {
      throw new Error('Expected JSON ExportJsonResponse for format=json.');
    }
    const exportMeta = exportJsonRes.data;
    expect(exportMeta.storagePath.length).toBeGreaterThan(0);

    const downloadTarget = exportMeta.downloadUrl || exportMeta.storagePath;
    const downloadedCsvRes = await harness.client.downloadExport(downloadTarget, admin.accessToken);
    expect(downloadedCsvRes.status).toBe(200);
    const downloadedRows = assertCsvFormulaSafe(downloadedCsvRes.rawText);
    expect(downloadedRows.flat()).toContain('Doe, "Bob"');

    // Employee must be blocked (403) from downloading exports
    const empDownloadRes = await harness.client.downloadExport(
      exportMeta.storagePath,
      specialEmp.accessToken,
    );
    assertErrorEnvelope(empDownloadRes, 403);

    // Unauthenticated download must be blocked (401)
    const unauthDownloadRes = await harness.client.downloadExport(exportMeta.storagePath);
    assertErrorEnvelope(unauthDownloadRes, 401);

    // Path traversal attempt must be rejected
    const traversalRes = await harness.client.downloadExport(
      '../../etc/passwd',
      admin.accessToken,
    );
    assertErrorEnvelope(traversalRes, [400, 403, 404]);
  });
});

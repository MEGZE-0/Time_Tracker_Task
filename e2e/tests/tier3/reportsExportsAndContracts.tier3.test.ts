import fs from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertCsvFormulaSafe,
  assertErrorEnvelope,
  assertIsoUtcTimestamp,
  assertPaginationEnvelope,
  parseCsv,
  toCairoDateKey,
} from '../../src/assertions.js';
import {
  type E2EHarness,
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
} from '../../src/harness.js';
import {
  checkDashboardContracts,
  checkMobileContracts,
  checkRepoLayout,
  checkSupabaseMigrations,
} from '../../src/workspaceChecks.js';
import type { ExportJsonResponse } from '../../src/types.js';
import {
  addCairoDays,
  buildSameCairoDayShift,
  cairoLocalToUtcIso,
  expectApiStatus,
  requireItem,
} from './_helpers.js';

describe('Tier 3: Reports, Exports & Cross-Layer Contracts', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('T3-REC-01: corrected + approved entries (late + overtime) reflect accurately in /reports/summary (day/week/month) and /dashboard/summary', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const beforeDash = await harness.client.getDashboardSummary(admin.accessToken);
    expectApiStatus(beforeDash, 200, 'dashboard before');

    const nowMs = Date.now();
    const todayCairo = toCairoDateKey(nowMs);
    const shiftWin = buildSameCairoDayShift(nowMs, -30, 480);

    const shiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: shiftWin.planned_start,
        planned_end: shiftWin.planned_end,
        location: 'Report Verification Site',
      },
      admin.accessToken,
    );
    expectApiStatus(shiftRes, 201, 'createShift');

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn');
    const entryId = clockInRes.data.data.id;
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut');

    // Correct to 25m late and 540m net (60m shift overtime) on the shift's Cairo date
    const plannedStartMs = Date.parse(shiftWin.planned_start);
    const correctedInIso = new Date(plannedStartMs + 25 * 60_000).toISOString();
    const correctedOutIso = new Date(plannedStartMs + 565 * 60_000).toISOString();

    const correctRes = await harness.client.correctTimeEntry(
      entryId,
      {
        clock_in: correctedInIso,
        clock_out: correctedOutIso,
        correction_note: 'Verified 9h shift with 25m late start',
      },
      admin.accessToken,
    );
    expectApiStatus(correctRes, 200, 'correctTimeEntry');
    const approveRes = await harness.client.approveTimeEntry(entryId, admin.accessToken);
    expectApiStatus(approveRes, 200, 'approveTimeEntry');

    const from = addCairoDays(todayCairo, -1);
    const to = addCairoDays(todayCairo, 1);

    for (const period of ['day', 'week', 'month'] as const) {
      const repRes = await harness.client.getReportSummary(
        { period, from, to, userId: emp.user.id },
        admin.accessToken,
      );
      expectApiStatus(repRes, 200, `getReportSummary period=${period}`);
      expect(repRes.data.period).toBe(period);
      expect(repRes.data.totals.totalNetMinutes).toBe(540);
      expect(repRes.data.totals.totalBreakMinutes).toBe(0);
      expect(repRes.data.totals.totalLateMinutes).toBe(25);
      expect(repRes.data.totals.entryCount).toBe(1);
      expect(repRes.data.totals.missingBreakCount).toBe(1);
      expect(repRes.data.byEmployee.length).toBe(1);
      expect(requireItem(repRes.data.byEmployee, 0, 'byEmployee').userId).toBe(emp.user.id);
    }

    const afterDash = await harness.client.getDashboardSummary(admin.accessToken);
    expectApiStatus(afterDash, 200, 'dashboard after');
    expect(afterDash.data.kpis.weeklyHours).toBeGreaterThanOrEqual(beforeDash.data.kpis.weeklyHours);
    expect(afterDash.data.recentActivity.some((e) => e.id === entryId)).toBe(true);
    expect(afterDash.data.complianceWarnings.some((w) => w.entryId === entryId)).toBe(true);
  });

  it('T3-REC-02: user-filtered report (?userId=) vs unfiltered report totals consistency', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp1 = await registerUniqueEmployee(harness.client);
    const emp2 = await registerUniqueEmployee(harness.client);

    // Fixed Cairo calendar day in January to isolate cleanly from unrelated dates
    const targetDay = '2026-01-14';
    const in1 = cairoLocalToUtcIso(targetDay, 9, 0);
    const out1 = cairoLocalToUtcIso(targetDay, 14, 0); // 300m
    const in2 = cairoLocalToUtcIso(targetDay, 10, 0);
    const out2 = cairoLocalToUtcIso(targetDay, 15, 30); // 330m

    const c1 = await harness.client.clockIn(emp1.accessToken);
    expectApiStatus(c1, 201, 'emp1 clockIn');
    const o1 = await harness.client.clockOut(emp1.accessToken);
    expectApiStatus(o1, 200, 'emp1 clockOut');
    const corr1 = await harness.client.correctTimeEntry(
      c1.data.data.id,
      { clock_in: in1, clock_out: out1, correction_note: 'Seed test day emp1' },
      admin.accessToken,
    );
    expectApiStatus(corr1, 200, 'emp1 correct');

    const c2 = await harness.client.clockIn(emp2.accessToken);
    expectApiStatus(c2, 201, 'emp2 clockIn');
    const o2 = await harness.client.clockOut(emp2.accessToken);
    expectApiStatus(o2, 200, 'emp2 clockOut');
    const corr2 = await harness.client.correctTimeEntry(
      c2.data.data.id,
      { clock_in: in2, clock_out: out2, correction_note: 'Seed test day emp2' },
      admin.accessToken,
    );
    expectApiStatus(corr2, 200, 'emp2 correct');

    const [rep1, rep2, repAll] = await Promise.all([
      harness.client.getReportSummary(
        { period: 'day', from: targetDay, to: targetDay, userId: emp1.user.id },
        admin.accessToken,
      ),
      harness.client.getReportSummary(
        { period: 'day', from: targetDay, to: targetDay, userId: emp2.user.id },
        admin.accessToken,
      ),
      harness.client.getReportSummary(
        { period: 'day', from: targetDay, to: targetDay },
        admin.accessToken,
      ),
    ]);

    expectApiStatus(rep1, 200, 'filtered rep1');
    expectApiStatus(rep2, 200, 'filtered rep2');
    expectApiStatus(repAll, 200, 'unfiltered repAll');

    expect(rep1.data.byEmployee.length).toBe(1);
    const row1 = requireItem(rep1.data.byEmployee, 0, 'rep1.byEmployee');
    expect(rep1.data.totals.totalNetMinutes).toBe(row1.netMinutes);
    expect(rep1.data.totals.totalNetMinutes).toBe(300);

    expect(rep2.data.byEmployee.length).toBe(1);
    const row2 = requireItem(rep2.data.byEmployee, 0, 'rep2.byEmployee');
    expect(rep2.data.totals.totalNetMinutes).toBe(row2.netMinutes);
    expect(rep2.data.totals.totalNetMinutes).toBe(330);

    const sumByEmpNet = repAll.data.byEmployee.reduce((acc, row) => acc + row.netMinutes, 0);
    expect(repAll.data.totals.totalNetMinutes).toBe(sumByEmpNet);
    expect(repAll.data.totals.totalNetMinutes).toBeGreaterThanOrEqual(
      rep1.data.totals.totalNetMinutes + rep2.data.totals.totalNetMinutes,
    );
    expect(repAll.data.byEmployee.some((r) => r.userId === emp1.user.id)).toBe(true);
    expect(repAll.data.byEmployee.some((r) => r.userId === emp2.user.id)).toBe(true);
  });

  it('T3-REC-03: /reports/export JSON metadata + downloadExport() returns formula-sanitized CSV matching filtered report rows', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client, {
      name: '=SUM(1,1) Injection User',
    });

    const targetDay = '2026-01-15';
    const c = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(c, 201, 'clockIn');
    const o = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(o, 200, 'clockOut');
    const corr = await harness.client.correctTimeEntry(
      c.data.data.id,
      {
        clock_in: cairoLocalToUtcIso(targetDay, 9, 0),
        clock_out: cairoLocalToUtcIso(targetDay, 13, 0),
        correction_note: "+cmd|' /C calc'!A0",
      },
      admin.accessToken,
    );
    expectApiStatus(corr, 200, 'correctTimeEntry with formula note');

    const exportRes = await harness.client.exportReport(
      { period: 'day', from: targetDay, to: targetDay, userId: emp.user.id, format: 'json' },
      admin.accessToken,
    );
    expectApiStatus(exportRes, 200, 'exportReport json');
    const meta = exportRes.data as ExportJsonResponse;
    expect(typeof meta.fileName).toBe('string');
    expect(meta.fileName.endsWith('.csv')).toBe(true);
    expect(typeof meta.storagePath).toBe('string');
    expect(meta.storagePath.length).toBeGreaterThan(0);
    expect(typeof meta.downloadUrl).toBe('string');
    expect(meta.downloadUrl.length).toBeGreaterThan(0);

    const downloadRes = await harness.client.downloadExport(meta.downloadUrl, admin.accessToken);
    expectApiStatus(downloadRes, 200, 'downloadExport');
    const csvRows = assertCsvFormulaSafe(downloadRes.rawText);
    expect(csvRows.length).toBeGreaterThanOrEqual(2);

    const flatCells = csvRows.flat();
    expect(flatCells.some((cell) => cell.includes("'=SUM(1,1)"))).toBe(true);
    expect(flatCells.some((cell) => cell.includes('240') || cell.includes('4.00'))).toBe(true);
  });

  it('T3-REC-04: direct CSV download (?format=csv&download=1) parity & 403 employee block on reports/export/download', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const targetDay = '2026-01-16';

    const c = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(c, 201, 'clockIn');
    const o = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(o, 200, 'clockOut');
    const corr = await harness.client.correctTimeEntry(
      c.data.data.id,
      {
        clock_in: cairoLocalToUtcIso(targetDay, 8, 30),
        clock_out: cairoLocalToUtcIso(targetDay, 12, 30),
        correction_note: 'Direct CSV parity check',
      },
      admin.accessToken,
    );
    expectApiStatus(corr, 200, 'correctTimeEntry');

    const jsonMetaRes = await harness.client.exportReport(
      { period: 'day', from: targetDay, to: targetDay, userId: emp.user.id, format: 'json' },
      admin.accessToken,
    );
    expectApiStatus(jsonMetaRes, 200, 'exportReport json');
    const meta = jsonMetaRes.data as ExportJsonResponse;

    const directCsvRes = await harness.client.exportReport(
      { period: 'day', from: targetDay, to: targetDay, userId: emp.user.id, format: 'csv', download: 1 },
      admin.accessToken,
      { Accept: 'text/csv' },
    );
    expectApiStatus(directCsvRes, 200, 'exportReport direct CSV');
    const contentType = directCsvRes.headers.get('content-type') ?? '';
    expect(contentType.toLowerCase()).toContain('text/csv');

    const storedCsvRes = await harness.client.downloadExport(meta.storagePath, admin.accessToken);
    expectApiStatus(storedCsvRes, 200, 'downloadExport via storagePath');

    const directRows = parseCsv(directCsvRes.rawText);
    const storedRows = parseCsv(storedCsvRes.rawText);
    assertCsvFormulaSafe(directCsvRes.rawText);
    assertCsvFormulaSafe(storedCsvRes.rawText);
    expect(directRows.length).toBe(storedRows.length);
    expect(requireItem(directRows, 0, 'directRows header')).toEqual(
      requireItem(storedRows, 0, 'storedRows header'),
    );

    // Employee must receive 403 across all report/export/download endpoints
    const [empSummary, empExport, empDownload] = await Promise.all([
      harness.client.getReportSummary({ period: 'day', from: targetDay, to: targetDay }, emp.accessToken),
      harness.client.exportReport({ period: 'day', from: targetDay, to: targetDay }, emp.accessToken),
      harness.client.downloadExport(meta.storagePath, emp.accessToken),
    ]);
    assertErrorEnvelope(empSummary, 403);
    assertErrorEnvelope(empExport, 403);
    assertErrorEnvelope(empDownload, 403);
  });

  it('T3-REC-05: cross-layer contract consistency: repo layout, Supabase SQL migrations & backend DTO fields align', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    checkRepoLayout(harness.config.repoRoot);
    const { migrationFiles } = checkSupabaseMigrations(harness.config.repoRoot);
    const sqlCorpus = migrationFiles.map((f) => fs.readFileSync(f, 'utf8')).join('\n');

    for (const columnName of [
      'weekly_target_hours',
      'avatar_path',
      'planned_start',
      'planned_end',
      'shift_id',
      'correction_note',
      'corrected_by',
      'approved_by',
      'min_work_minutes',
      'required_break_minutes',
    ]) {
      expect(sqlCorpus).toMatch(new RegExp(`\\b${columnName}\\b`, 'i'));
    }

    const [meRes, rulesRes] = await Promise.all([
      harness.client.me(emp.accessToken),
      harness.client.getBreakRules(admin.accessToken),
    ]);
    expectApiStatus(meRes, 200, 'me DTO check');
    expectApiStatus(rulesRes, 200, 'breakRules DTO check');

    expect(typeof meRes.data.user.weekly_target_hours).toBe('number');
    expect('avatar_path' in meRes.data.user).toBe(true);
    const rule = requireItem(rulesRes.data.data, 0, 'breakRules[0]');
    expect(rule.min_work_minutes).toBe(360);
    expect(rule.required_break_minutes).toBe(30);
    expect(path.isAbsolute(requireItem(migrationFiles, 0, 'migrationFiles[0]'))).toBe(true);
  });

  it('T3-REC-06: cross-layer frontend contracts (dashboard + mobile) and OpenAPI /docs/json route parity', async () => {
    const dashResult = checkDashboardContracts(harness.config.repoRoot);
    const mobileResult = checkMobileContracts(harness.config.repoRoot);
    expect(dashResult.sourceFiles.length).toBeGreaterThan(0);
    expect(mobileResult.sourceFiles.length).toBeGreaterThan(0);

    const openApiRes = await harness.client.request<{ paths?: Record<string, unknown> }>(
      'GET',
      '/docs/json',
    );
    expectApiStatus(openApiRes, 200, 'GET /docs/json OpenAPI spec');
    const pathsObj = openApiRes.data.paths ?? {};
    const pathKeys = Object.keys(pathsObj);

    for (const expectedPath of [
      '/health',
      '/auth/login',
      '/shifts',
      '/time-entries/clock-in',
      '/reports/summary',
      '/reports/export',
    ]) {
      expect(
        pathKeys.some((p) => p === expectedPath || p.startsWith(expectedPath)),
        `OpenAPI /docs/json missing route matching ${expectedPath}; got: ${pathKeys.join(', ')}`,
      ).toBe(true);
    }
  });

  it('T3-REC-07: /health Africa/Cairo timezone, ISO-UTC timestamps & pagination envelopes across list endpoints', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const healthRes = await harness.client.health();
    expectApiStatus(healthRes, 200, 'GET /health');
    expect(healthRes.data.status).toBe('ok');
    expect(healthRes.data.timezone).toBe(harness.config.businessTimezone);
    assertIsoUtcTimestamp(healthRes.data.timestamp, 'health.timestamp');

    const c = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(c, 201, 'clockIn');
    const o = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(o, 200, 'clockOut');
    assertIsoUtcTimestamp(o.data.data.clock_in, 'clock_in');
    assertIsoUtcTimestamp(o.data.data.clock_out, 'clock_out');

    const [shiftsPage, myEntriesPage, adminEntriesPage] = await Promise.all([
      harness.client.getShifts({ page: 1, limit: 5 }, admin.accessToken),
      harness.client.getMyTimeEntries({ page: 1, limit: 5 }, emp.accessToken),
      harness.client.getTimeEntries({ page: 1, limit: 5, userId: emp.user.id }, admin.accessToken),
    ]);

    assertPaginationEnvelope(shiftsPage, 1, 5);
    assertPaginationEnvelope(myEntriesPage, 1, 5);
    assertPaginationEnvelope(adminEntriesPage, 1, 5);
  });
});

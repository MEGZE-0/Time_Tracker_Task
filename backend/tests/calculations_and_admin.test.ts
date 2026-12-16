import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { buildCsv } from '../src/lib/csv.js';
import { computeEntryMetrics } from '../src/lib/metrics.js';
import { MemoryRepo } from '../src/repositories/memory.js';

describe('Business Calculations, Corrections, Approvals, Shifts & Reports', () => {
  it('computes net working minutes, 6h/30m break compliance, late arrival, overtime, and overnight shifts', () => {
    const rule = {
      id: 'rule-1',
      min_work_minutes: 360,
      required_break_minutes: 30,
      is_active: true,
    };

    // Overnight shift: 22:00 UTC to 07:00 UTC (9h = 540m), clocked in 22:15 (15m late), 20m break (<30m required)
    const metrics = computeEntryMetrics({
      clockIn: '2026-12-15T22:15:00.000Z',
      clockOut: '2026-12-16T07:35:00.000Z', // 560m gross
      nowIso: '2026-12-16T07:35:00.000Z',
      breaks: [{ start_at: '2026-12-16T02:00:00.000Z', end_at: '2026-12-16T02:20:00.000Z' }],
      shift: {
        planned_start: '2026-12-15T22:00:00.000Z',
        planned_end: '2026-12-16T06:00:00.000Z', // 480m planned
      },
      breakRules: [rule],
    });

    expect(metrics.gross_minutes).toBe(560);
    expect(metrics.break_minutes).toBe(20);
    // Untaken break minutes are NEVER deducted
    expect(metrics.net_minutes).toBe(540);
    expect(metrics.late_minutes).toBe(15);
    expect(metrics.overtime_minutes).toBe(60);
    expect(metrics.required_break_minutes).toBe(30);
    expect(metrics.break_compliant).toBe(false);
    expect(metrics.break_warning).toContain('30 minutes');
  });

  it('neutralizes CSV spreadsheet formula injection', () => {
    const csv = buildCsv([
      ['Name', 'Note'],
      ['=CMD()', '+1234'],
      ['-malicious', '@SUM(A1:A2)'],
    ]);
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'+1234");
    expect(csv).toContain("'-malicious");
    expect(csv).toContain("'@SUM(A1:A2)");
  });

  it('supports admin shift CRUD, entry correction (note required), approval, and CSV export', async () => {
    const repo = new MemoryRepo({ seed: true });
    const app = await buildApp({ mode: 'memory', repo });

    const adminLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'admin@orderking.local', password: 'Admin1234!' },
    });
    const adminToken = adminLogin.json().accessToken as string;

    const empLogin = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'employee1@orderking.local', password: 'Employee1234!' },
    });
    const empToken = empLogin.json().accessToken as string;
    const empId = empLogin.json().user.id as string;

    // Create & cancel a shift
    const shiftCreate = await app.inject({
      method: 'POST',
      url: '/shifts',
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        user_id: empId,
        planned_start: '2026-12-20T07:00:00.000Z',
        planned_end: '2026-12-20T15:00:00.000Z',
        location: 'Cairo HQ',
      },
    });
    expect(shiftCreate.statusCode).toBe(201);
    const shiftId = shiftCreate.json().data.id as string;

    const shiftCancel = await app.inject({
      method: 'PATCH',
      url: `/shifts/${shiftId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: { status: 'cancelled' },
    });
    expect(shiftCancel.statusCode).toBe(200);
    expect(shiftCancel.json().data.status).toBe('cancelled');

    // Employee clocks in -> cannot approve open entry (409)
    const ci = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-in',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(ci.statusCode).toBe(201);
    const entryId = ci.json().data.id as string;

    const approveOpen = await app.inject({
      method: 'PATCH',
      url: `/time-entries/${entryId}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(approveOpen.statusCode).toBe(409);

    // Clock out
    const co = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-out',
      headers: { authorization: `Bearer ${empToken}` },
    });
    expect(co.statusCode).toBe(200);

    // Correction without note -> 400
    const badCorrect = await app.inject({
      method: 'PATCH',
      url: `/time-entries/${entryId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        clock_out: new Date(Date.now() + 3600_000).toISOString(),
        correction_note: '   ',
      },
    });
    expect(badCorrect.statusCode).toBe(400);

    // Valid correction
    const goodCorrect = await app.inject({
      method: 'PATCH',
      url: `/time-entries/${entryId}`,
      headers: { authorization: `Bearer ${adminToken}` },
      payload: {
        clock_out: new Date(Date.now() + 3600_000).toISOString(),
        correction_note: 'Adjusted for verified overtime',
      },
    });
    expect(goodCorrect.statusCode).toBe(200);
    expect(goodCorrect.json().data.status).toBe('corrected');
    expect(goodCorrect.json().data.correction_note).toBe('Adjusted for verified overtime');

    // Approve corrected entry -> preserves correction_note
    const approveRes = await app.inject({
      method: 'PATCH',
      url: `/time-entries/${entryId}/approve`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(approveRes.statusCode).toBe(200);
    expect(approveRes.json().data.status).toBe('approved');
    expect(approveRes.json().data.correction_note).toBe('Adjusted for verified overtime');

    // Dashboard KPIs & Reports & CSV export + download
    const dashRes = await app.inject({
      method: 'GET',
      url: '/dashboard/summary',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(dashRes.statusCode).toBe(200);
    expect(typeof dashRes.json().kpis.weeklyHours).toBe('number');

    const reportRes = await app.inject({
      method: 'GET',
      url: '/reports/summary?period=week',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(reportRes.statusCode).toBe(200);
    expect(reportRes.json().byEmployee.length).toBeGreaterThan(0);

    const exportRes = await app.inject({
      method: 'GET',
      url: '/reports/export?period=week',
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(exportRes.statusCode).toBe(200);
    const storagePath = exportRes.json().storagePath as string;

    const dlRes = await app.inject({
      method: 'GET',
      url: `/reports/export/download?path=${encodeURIComponent(storagePath)}`,
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(dlRes.statusCode).toBe(200);
    expect(dlRes.headers['content-type']).toContain('text/csv');

    await app.close();
  });
});

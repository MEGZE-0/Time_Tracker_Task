import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertErrorEnvelope, assertPaginationEnvelope } from '../../src/assertions.js';
import {
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
  type E2EHarness,
} from '../../src/harness.js';

describe('Tier 2 — A6: Shifts CRUD & Cancellation Boundary Cases', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('[A6-T2-01] rejects shift creation when planned_end <= planned_start', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const start = new Date(Date.now() + 86_400_000).toISOString();
    const earlier = new Date(Date.now() + 82_800_000).toISOString();

    const equalRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: start,
        location: 'Cairo HQ',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(equalRes, [400, 422]);

    const reversedRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: earlier,
        location: 'Cairo HQ',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(reversedRes, [400, 422]);
  });

  it('[A6-T2-02] rejects shift creation with blank location, invalid timestamps, or unknown user_id', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const start = new Date(Date.now() + 86_400_000).toISOString();
    const end = new Date(Date.now() + 115_200_000).toISOString();

    const blankLocationRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: end,
        location: '   ',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(blankLocationRes, [400, 422]);

    const badTimestampRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: 'not-a-date',
        planned_end: end,
        location: 'Alexandria Branch',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(badTimestampRes, [400, 422]);

    const unknownUserRes = await harness.client.createShift(
      {
        user_id: '00000000-0000-4000-8000-000000000999',
        planned_start: start,
        planned_end: end,
        location: 'Alexandria Branch',
      },
      admin.accessToken,
    );
    assertErrorEnvelope(unknownUserRes, [400, 404, 422]);
  });

  it('[A6-T2-03] blocks employee from listing all shifts, creating shifts, or updating shifts (403)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const start = new Date(Date.now() + 86_400_000).toISOString();
    const end = new Date(Date.now() + 115_200_000).toISOString();
    const created = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: end,
        location: 'Giza Hub',
      },
      admin.accessToken,
    );
    expect(created.status).toBe(201);
    const shiftId = created.data.data.id;

    assertErrorEnvelope(await harness.client.getShifts({}, emp.accessToken), 403);
    assertErrorEnvelope(
      await harness.client.createShift(
        {
          user_id: emp.user.id,
          planned_start: start,
          planned_end: end,
          location: 'Self Assigned',
        },
        emp.accessToken,
      ),
      403,
    );
    assertErrorEnvelope(
      await harness.client.updateShift(shiftId, { location: 'Self Edited' }, emp.accessToken),
      403,
    );
  });

  it('[A6-T2-04] rejects PATCH /shifts/:id for unknown ID, invalid status, or inverted interval', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const unknownIdRes = await harness.client.updateShift(
      '00000000-0000-4000-8000-000000000999',
      { location: 'Ghost Site' },
      admin.accessToken,
    );
    assertErrorEnvelope(unknownIdRes, 404);

    const start = new Date(Date.now() + 86_400_000).toISOString();
    const end = new Date(Date.now() + 115_200_000).toISOString();
    const created = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: end,
        location: 'Main Office',
      },
      admin.accessToken,
    );
    expect(created.status).toBe(201);
    const shiftId = created.data.data.id;

    const invalidStatusRes = await harness.client.updateShift(
      shiftId,
      { status: 'completed' },
      admin.accessToken,
    );
    assertErrorEnvelope(invalidStatusRes, [400, 422]);

    const beforeStart = new Date(Date.now() + 82_800_000).toISOString();
    const invertedRes = await harness.client.updateShift(
      shiftId,
      { planned_end: beforeStart },
      admin.accessToken,
    );
    assertErrorEnvelope(invertedRes, [400, 422]);
  });

  it('[A6-T2-05] excludes cancelled shifts from scheduled filter and clock-in linkage, and isolates GET /shifts/my', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const empA = await registerUniqueEmployee(harness.client);
    const empB = await registerUniqueEmployee(harness.client);

    const now = Date.now();
    const activeStart = new Date(now - 10 * 60_000).toISOString();
    const activeEnd = new Date(now + 470 * 60_000).toISOString();

    const createRes = await harness.client.createShift(
      {
        user_id: empA.user.id,
        planned_start: activeStart,
        planned_end: activeEnd,
        location: 'Cancelled Today Shift',
      },
      admin.accessToken,
    );
    expect(createRes.status).toBe(201);
    const shiftId = createRes.data.data.id;

    const cancelRes = await harness.client.updateShift(
      shiftId,
      { status: 'cancelled' },
      admin.accessToken,
    );
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.data.data.status).toBe('cancelled');

    const cancelledList = await harness.client.getShifts(
      { userId: empA.user.id, status: 'cancelled' },
      admin.accessToken,
    );
    const cancelledPage = assertPaginationEnvelope(cancelledList);
    expect(cancelledPage.data.some((s) => (s as { id: string }).id === shiftId)).toBe(true);

    const scheduledList = await harness.client.getShifts(
      { userId: empA.user.id, status: 'scheduled' },
      admin.accessToken,
    );
    const scheduledPage = assertPaginationEnvelope(scheduledList);
    expect(scheduledPage.data.some((s) => (s as { id: string }).id === shiftId)).toBe(false);

    // Cancelled shift must NOT be linked when Emp A clocks in today
    const clockInRes = await harness.client.clockIn(empA.accessToken);
    expect(clockInRes.status).toBe(201);
    expect(clockInRes.data.data.shift_id).toBeNull();
    expect(clockInRes.data.data.metrics.late_minutes).toBe(0);
    const clockOutRes = await harness.client.clockOut(empA.accessToken);
    expect(clockOutRes.status).toBe(200);

    // Emp B's /shifts/my must contain zero shifts belonging to Emp A
    const empBShiftsRes = await harness.client.getMyShifts({}, empB.accessToken);
    expect(empBShiftsRes.status).toBe(200);
    expect(empBShiftsRes.data.data.every((s) => s.user_id === empB.user.id)).toBe(true);
    expect(empBShiftsRes.data.data.some((s) => s.id === shiftId)).toBe(false);
  });

  it('[A6-T2-06] validates shift pagination boundaries (page=1&limit=1, page=9999, page=0, limit=0) and from/to window', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const baseMs = Date.now() + 3 * 86_400_000;
    const shift1Res = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: new Date(baseMs).toISOString(),
        planned_end: new Date(baseMs + 8 * 3_600_000).toISOString(),
        location: 'Shift One',
      },
      admin.accessToken,
    );
    expect(shift1Res.status).toBe(201);

    const shift2StartMs = baseMs + 20 * 86_400_000;
    const shift2Res = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: new Date(shift2StartMs).toISOString(),
        planned_end: new Date(shift2StartMs + 8 * 3_600_000).toISOString(),
        location: 'Distant Shift Two',
      },
      admin.accessToken,
    );
    expect(shift2Res.status).toBe(201);
    const shift2Id = shift2Res.data.data.id;

    // page=1, limit=1 with >= 2 shifts
    const page1Res = await harness.client.getShifts(
      { userId: emp.user.id, page: 1, limit: 1 },
      admin.accessToken,
    );
    const page1 = assertPaginationEnvelope(page1Res, 1, 1);
    expect(page1.data).toHaveLength(1);
    expect(page1.pagination.total).toBeGreaterThanOrEqual(2);
    expect(page1.pagination.totalPages).toBeGreaterThanOrEqual(2);

    // Out-of-range page=9999 returns empty data with accurate total >= 2
    const outOfRangeRes = await harness.client.getShifts(
      { userId: emp.user.id, page: 9999, limit: 10 },
      admin.accessToken,
    );
    const outOfRange = assertPaginationEnvelope(outOfRangeRes, 9999, 10);
    expect(outOfRange.data).toHaveLength(0);
    expect(outOfRange.pagination.total).toBeGreaterThanOrEqual(2);

    // Invalid page=0 and limit=0 rejected
    assertErrorEnvelope(await harness.client.getShifts({ page: 0 }, admin.accessToken), [400, 422]);
    assertErrorEnvelope(await harness.client.getShifts({ limit: 0 }, admin.accessToken), [400, 422]);

    // Tight from/to excludes the distant shift
    const tightFrom = new Date(baseMs - 3_600_000).toISOString();
    const tightTo = new Date(baseMs + 12 * 3_600_000).toISOString();
    const myShiftsRes = await harness.client.getMyShifts(
      { from: tightFrom, to: tightTo },
      emp.accessToken,
    );
    expect(myShiftsRes.status).toBe(200);
    expect(myShiftsRes.data.data.some((s) => s.id === shift1Res.data.data.id)).toBe(true);
    expect(myShiftsRes.data.data.some((s) => s.id === shift2Id)).toBe(false);
  });
});

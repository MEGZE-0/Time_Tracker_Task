import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertErrorEnvelope,
  assertIsoUtcTimestamp,
  toCairoDateKey,
} from '../../src/assertions.js';
import {
  type E2EHarness,
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
} from '../../src/harness.js';
import {
  TINY_VALID_PNG_BASE64,
  TINY_VALID_PNG_BYTES,
  addCairoDays,
  buildSameCairoDayShift,
  expectApiStatus,
  requireItem,
} from './_helpers.js';

describe('Tier 3: Auth, Shifts & Clock Pairwise', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('T3-ASC-01: register -> login -> admin schedules shift -> employee /shifts/my -> clock-in links shift_id & /time-entries/active matches', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const loginRes = await harness.client.login(emp.credentials);
    expectApiStatus(loginRes, 200, 'employee login');
    const empToken = loginRes.data.accessToken;
    expect(loginRes.data.user.id).toBe(emp.user.id);
    expect(loginRes.data.user.role).toBe('employee');

    const nowMs = Date.now();
    const { planned_start, planned_end, cairoDateKey } = buildSameCairoDayShift(nowMs, 15, 480);

    const createShiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start,
        planned_end,
        location: 'Cairo HQ - Floor 2',
      },
      admin.accessToken,
    );
    expectApiStatus(createShiftRes, 201, 'admin createShift');
    const createdShift = createShiftRes.data.data;
    expect(createdShift.user_id).toBe(emp.user.id);
    expect(createdShift.status).toBe('scheduled');

    const myShiftsRes = await harness.client.getMyShifts(
      {
        from: addCairoDays(cairoDateKey, -1),
        to: addCairoDays(cairoDateKey, 2),
      },
      empToken,
    );
    expectApiStatus(myShiftsRes, 200, 'employee getMyShifts');
    const listedShift = myShiftsRes.data.data.find((s) => s.id === createdShift.id);
    expect(listedShift).toBeDefined();
    expect(listedShift?.location).toBe('Cairo HQ - Floor 2');

    const clockInRes = await harness.client.clockIn(empToken);
    expectApiStatus(clockInRes, 201, 'employee clockIn');
    const entry = clockInRes.data.data;
    expect(entry.user_id).toBe(emp.user.id);
    expect(entry.shift_id).toBe(createdShift.id);
    expect(entry.clock_out).toBeNull();
    assertIsoUtcTimestamp(entry.clock_in, 'clock_in');

    const activeRes = await harness.client.getActiveTimeEntry(empToken);
    expectApiStatus(activeRes, 200, 'employee getActiveTimeEntry');
    expect(activeRes.data.activeEntry?.id).toBe(entry.id);
    expect(activeRes.data.activeEntry?.shift_id).toBe(createdShift.id);
    expect(activeRes.data.todayShift?.id).toBe(createdShift.id);
    expect(activeRes.data.breakRules.length).toBeGreaterThanOrEqual(1);
    assertIsoUtcTimestamp(activeRes.data.serverTime, 'serverTime');

    const clockOutRes = await harness.client.clockOut(empToken);
    expectApiStatus(clockOutRes, 200, 'employee clockOut cleanup');
  });

  it('T3-ASC-02: admin updates shift planned_start earlier before clock-in -> late_minutes reflects updated planned_start', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const nowMs = Date.now();
    const initialWindow = buildSameCairoDayShift(nowMs, 30, 480);

    const createRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: initialWindow.planned_start,
        planned_end: initialWindow.planned_end,
        location: 'Nasr City Branch',
      },
      admin.accessToken,
    );
    expectApiStatus(createRes, 201, 'createShift');
    const shift = createRes.data.data;

    // Move planned_start earlier on the same Cairo day (25m before now, or Cairo 00:00 if near midnight)
    const earlierWindow = buildSameCairoDayShift(nowMs, -25, 480);
    const updateRes = await harness.client.updateShift(
      shift.id,
      {
        planned_start: earlierWindow.planned_start,
        planned_end: earlierWindow.planned_end,
      },
      admin.accessToken,
    );
    expectApiStatus(updateRes, 200, 'updateShift earlier');

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn after shift moved earlier');
    const entry = clockInRes.data.data;
    expect(entry.shift_id).toBe(shift.id);

    const expectedLateMin = Math.max(
      0,
      Math.floor((Date.parse(entry.clock_in) - Date.parse(earlierWindow.planned_start)) / 60_000),
    );
    expect(entry.metrics.late_minutes).toBe(expectedLateMin);

    // Unless executed during the very first 59s after Cairo midnight, late_minutes will be >= 1 (typically 25)
    const diffSinceMidnightMin = Math.floor(
      (Date.parse(entry.clock_in) - Date.parse(earlierWindow.planned_start)) / 60_000,
    );
    if (diffSinceMidnightMin >= 1) {
      expect(entry.metrics.late_minutes).toBeGreaterThanOrEqual(1);
    }

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut cleanup');
  });

  it('T3-ASC-03: admin updates shift planned_start later (on-time) before clock-in -> late_minutes === 0', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const nowMs = Date.now();
    const pastWindow = buildSameCairoDayShift(nowMs, -30, 480);

    const createRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: pastWindow.planned_start,
        planned_end: pastWindow.planned_end,
        location: 'Maadi Office',
      },
      admin.accessToken,
    );
    expectApiStatus(createRes, 201, 'createShift');
    const shift = createRes.data.data;

    // Push planned_start into the future (on the same Cairo day)
    const laterWindow = buildSameCairoDayShift(nowMs, 45, 480);
    const updateRes = await harness.client.updateShift(
      shift.id,
      {
        planned_start: laterWindow.planned_start,
        planned_end: laterWindow.planned_end,
      },
      admin.accessToken,
    );
    expectApiStatus(updateRes, 200, 'updateShift later');
    expect(updateRes.data.data.planned_start).toBe(laterWindow.planned_start);

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn on time');
    const entry = clockInRes.data.data;
    expect(entry.shift_id).toBe(shift.id);
    expect(entry.metrics.late_minutes).toBe(0);

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut cleanup');
  });

  it('T3-ASC-04: admin cancels shift -> employee /shifts/my reflects cancelled -> clocks in unscheduled (shift_id: null, late_minutes: 0)', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);
    const nowMs = Date.now();
    const shiftWindow = buildSameCairoDayShift(nowMs, -15, 480);

    const createRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: shiftWindow.planned_start,
        planned_end: shiftWindow.planned_end,
        location: 'Dokki Hub',
      },
      admin.accessToken,
    );
    expectApiStatus(createRes, 201, 'createShift');
    const shiftId = createRes.data.data.id;

    const cancelRes = await harness.client.updateShift(
      shiftId,
      { status: 'cancelled' },
      admin.accessToken,
    );
    expectApiStatus(cancelRes, 200, 'cancel shift');
    expect(cancelRes.data.data.status).toBe('cancelled');

    const myShiftsRes = await harness.client.getMyShifts(
      {
        from: addCairoDays(shiftWindow.cairoDateKey, -1),
        to: addCairoDays(shiftWindow.cairoDateKey, 2),
      },
      emp.accessToken,
    );
    expectApiStatus(myShiftsRes, 200, 'getMyShifts after cancellation');
    const cancelled = myShiftsRes.data.data.find((s) => s.id === shiftId);
    expect(cancelled).toBeDefined();
    expect(cancelled?.status).toBe('cancelled');

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expectApiStatus(clockInRes, 201, 'clockIn with cancelled shift');
    expect(clockInRes.data.data.shift_id).toBeNull();
    expect(clockInRes.data.data.metrics.late_minutes).toBe(0);

    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expectApiStatus(clockOutRes, 200, 'clockOut cleanup');
  });

  it('T3-ASC-05: two employees with overlapping shifts -> clock-in links strictly to own shift_id and isolates /time-entries/my & /shifts/my', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const empA = await registerUniqueEmployee(harness.client);
    const empB = await registerUniqueEmployee(harness.client);

    const nowMs = Date.now();
    const windowSame = buildSameCairoDayShift(nowMs, 10, 480);

    const shiftARes = await harness.client.createShift(
      {
        user_id: empA.user.id,
        planned_start: windowSame.planned_start,
        planned_end: windowSame.planned_end,
        location: 'Site Alpha',
      },
      admin.accessToken,
    );
    expectApiStatus(shiftARes, 201, 'createShift empA');
    const shiftA = shiftARes.data.data;

    const shiftBRes = await harness.client.createShift(
      {
        user_id: empB.user.id,
        planned_start: windowSame.planned_start,
        planned_end: windowSame.planned_end,
        location: 'Site Beta',
      },
      admin.accessToken,
    );
    expectApiStatus(shiftBRes, 201, 'createShift empB');
    const shiftB = shiftBRes.data.data;

    const [clockInA, clockInB] = await Promise.all([
      harness.client.clockIn(empA.accessToken),
      harness.client.clockIn(empB.accessToken),
    ]);
    expectApiStatus(clockInA, 201, 'clockIn empA');
    expectApiStatus(clockInB, 201, 'clockIn empB');

    expect(clockInA.data.data.user_id).toBe(empA.user.id);
    expect(clockInA.data.data.shift_id).toBe(shiftA.id);
    expect(clockInB.data.data.user_id).toBe(empB.user.id);
    expect(clockInB.data.data.shift_id).toBe(shiftB.id);

    const [myShiftsA, myShiftsB, myEntriesA, myEntriesB] = await Promise.all([
      harness.client.getMyShifts(
        {
          from: addCairoDays(windowSame.cairoDateKey, -1),
          to: addCairoDays(windowSame.cairoDateKey, 2),
        },
        empA.accessToken,
      ),
      harness.client.getMyShifts(
        {
          from: addCairoDays(windowSame.cairoDateKey, -1),
          to: addCairoDays(windowSame.cairoDateKey, 2),
        },
        empB.accessToken,
      ),
      harness.client.getMyTimeEntries({ page: 1, limit: 20 }, empA.accessToken),
      harness.client.getMyTimeEntries({ page: 1, limit: 20 }, empB.accessToken),
    ]);

    expectApiStatus(myShiftsA, 200, 'getMyShifts A');
    expectApiStatus(myShiftsB, 200, 'getMyShifts B');
    expectApiStatus(myEntriesA, 200, 'getMyTimeEntries A');
    expectApiStatus(myEntriesB, 200, 'getMyTimeEntries B');

    expect(myShiftsA.data.data.some((s) => s.id === shiftA.id)).toBe(true);
    expect(myShiftsA.data.data.some((s) => s.id === shiftB.id)).toBe(false);
    expect(myShiftsB.data.data.some((s) => s.id === shiftB.id)).toBe(true);
    expect(myShiftsB.data.data.some((s) => s.id === shiftA.id)).toBe(false);

    expect(myEntriesA.data.data.every((e) => e.user_id === empA.user.id)).toBe(true);
    expect(myEntriesB.data.data.every((e) => e.user_id === empB.user.id)).toBe(true);

    await Promise.all([
      harness.client.clockOut(empA.accessToken),
      harness.client.clockOut(empB.accessToken),
    ]);
  });

  it('T3-ASC-06: avatar upload via JSON base64 -> /auth/me & /employees reflect updated avatar_path & non-null signed avatar_url', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const uploadRes = await harness.client.uploadAvatar(
      {
        fileName: 'profile.png',
        mimeType: 'image/png',
        base64Data: TINY_VALID_PNG_BASE64,
      },
      emp.accessToken,
    );
    expectApiStatus(uploadRes, 200, 'uploadAvatar JSON base64');
    expect(uploadRes.data.avatar_path).toContain(emp.user.id);
    expect(uploadRes.data.avatar_url.length).toBeGreaterThan(0);
    expect(uploadRes.data.user.avatar_path).toBe(uploadRes.data.avatar_path);

    const meRes = await harness.client.me(emp.accessToken);
    expectApiStatus(meRes, 200, 'me after JSON avatar upload');
    expect(meRes.data.user.avatar_path).toBe(uploadRes.data.avatar_path);
    expect(meRes.data.user.avatar_url).toBeTruthy();

    const employeesRes = await harness.client.getEmployees(admin.accessToken);
    expectApiStatus(employeesRes, 200, 'getEmployees after JSON avatar upload');
    const empRow = employeesRes.data.data.find((u) => u.id === emp.user.id);
    expect(empRow).toBeDefined();
    expect(empRow?.avatar_path).toBe(uploadRes.data.avatar_path);
    expect(empRow?.avatar_url).toBeTruthy();
  });

  it('T3-ASC-07: avatar upload via multipart FormData -> /auth/me & /employees reflect updated avatar_path & signed avatar_url', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const uploadRes = await harness.client.uploadAvatar(
      {
        fileName: 'avatar-multipart.png',
        mimeType: 'image/png',
        content: TINY_VALID_PNG_BYTES,
      },
      emp.accessToken,
    );
    expectApiStatus(uploadRes, 200, 'uploadAvatar multipart FormData');
    expect(uploadRes.data.avatar_path).toContain(emp.user.id);
    expect(uploadRes.data.avatar_url.length).toBeGreaterThan(0);

    // Re-login to ensure persisted profile + signed URL generation across sessions
    const reloginRes = await harness.client.login(emp.credentials);
    expectApiStatus(reloginRes, 200, 'relogin after multipart avatar upload');
    const meRes = await harness.client.me(reloginRes.data.accessToken);
    expectApiStatus(meRes, 200, 'me after multipart avatar upload');
    expect(meRes.data.user.avatar_path).toBe(uploadRes.data.avatar_path);
    expect(meRes.data.user.avatar_url).toBeTruthy();

    const employeesRes = await harness.client.getEmployees(admin.accessToken);
    expectApiStatus(employeesRes, 200, 'getEmployees after multipart avatar upload');
    const matched = employeesRes.data.data.find((u) => u.id === emp.user.id);
    expect(matched?.avatar_path).toBe(uploadRes.data.avatar_path);
    expect(matched?.avatar_url).toBeTruthy();
  });

  it('T3-ASC-08: public registration blocks/ignores role injection & enforces 403 isolation on admin shift/employee endpoints', async () => {
    const suffix = `${Date.now()}.${Math.random().toString(16).slice(2, 8)}`;
    const email = `e2e.roleinj.${suffix}@example.com`;
    const password = 'Password123!';

    const regRes = await harness.client.register({
      name: 'Role Injection Attempt',
      email,
      password,
      role: 'admin',
    });

    let token: string;
    if (regRes.status === 201) {
      expect(regRes.data.user.role).toBe('employee');
      if (regRes.data.accessToken) {
        token = regRes.data.accessToken;
      } else {
        const loginRes = await harness.client.login({ email, password });
        expectApiStatus(loginRes, 200, 'login after ignored role injection');
        token = loginRes.data.accessToken;
      }
    } else {
      assertErrorEnvelope(regRes, [400, 403, 422]);
      const normalEmp = await registerUniqueEmployee(harness.client);
      token = normalEmp.accessToken;
    }

    const meRes = await harness.client.me(token);
    expectApiStatus(meRes, 200, 'me verifies employee role');
    expect(meRes.data.user.role).toBe('employee');

    const todayKey = toCairoDateKey(Date.now());
    const [employeesRes, shiftsRes, createShiftRes] = await Promise.all([
      harness.client.getEmployees(token),
      harness.client.getShifts({ from: todayKey, to: todayKey }, token),
      harness.client.createShift(
        {
          user_id: meRes.data.user.id,
          planned_start: new Date(Date.now() + 3600_000).toISOString(),
          planned_end: new Date(Date.now() + 7200_000).toISOString(),
          location: 'Unauthorized Site',
        },
        token,
      ),
    ]);

    assertErrorEnvelope(employeesRes, 403);
    assertErrorEnvelope(shiftsRes, 403);
    assertErrorEnvelope(createShiftRes, 403);
    expect(requireItem([employeesRes.status, shiftsRes.status, createShiftRes.status], 0, 'status')).toBe(
      403,
    );
  });
});

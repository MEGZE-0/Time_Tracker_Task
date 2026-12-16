import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

async function loginAs(
  app: Awaited<ReturnType<typeof buildApp>>,
  email: string,
  password = 'Employee1234!',
): Promise<string> {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/login',
    payload: { email, password },
  });
  expect(res.statusCode).toBe(200);
  return res.json().accessToken as string;
}

describe('Attendance, Breaks & Isolation API', () => {
  it('enforces single open entry, concurrent clock-in guard, breaks lifecycle, and isolation', async () => {
    const app = await buildApp({ mode: 'memory', seedMemory: true });
    const emp1Token = await loginAs(app, 'employee1@orderking.local');
    const emp2Token = await loginAs(app, 'employee2@orderking.local');

    // Clock-out without an open entry -> 409
    const noOpenOut = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-out',
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(noOpenOut.statusCode).toBe(409);

    // Concurrent clock-in attempts -> exactly one 201 and one 409
    const [ci1, ci2] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/time-entries/clock-in',
        headers: { authorization: `Bearer ${emp1Token}` },
      }),
      app.inject({
        method: 'POST',
        url: '/time-entries/clock-in',
        headers: { authorization: `Bearer ${emp1Token}` },
      }),
    ]);
    const codes = [ci1.statusCode, ci2.statusCode].sort();
    expect(codes).toEqual([201, 409]);

    const entryId = (ci1.statusCode === 201 ? ci1.json() : ci2.json()).data.id as string;

    // Duplicate clock-in -> 409
    const dupCi = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-in',
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(dupCi.statusCode).toBe(409);

    // Employee 2 cannot start a break on Employee 1's entry -> 403
    const crossBreak = await app.inject({
      method: 'POST',
      url: `/time-entries/${entryId}/breaks`,
      headers: { authorization: `Bearer ${emp2Token}` },
    });
    expect(crossBreak.statusCode).toBe(403);

    // Start break 1
    const b1Start = await app.inject({
      method: 'POST',
      url: `/time-entries/${entryId}/breaks`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(b1Start.statusCode).toBe(201);
    const b1Id = b1Start.json().data.id as string;

    // Duplicate active break -> 409
    const dupBreak = await app.inject({
      method: 'POST',
      url: `/time-entries/${entryId}/breaks`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(dupBreak.statusCode).toBe(409);

    // Clock-out blocked while break is active -> 409
    const blockedOut = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-out',
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(blockedOut.statusCode).toBe(409);

    // Employee 2 cannot end Employee 1's break -> 403
    const crossEnd = await app.inject({
      method: 'PATCH',
      url: `/breaks/${b1Id}/end`,
      headers: { authorization: `Bearer ${emp2Token}` },
    });
    expect(crossEnd.statusCode).toBe(403);

    // End break 1
    const b1End = await app.inject({
      method: 'PATCH',
      url: `/breaks/${b1Id}/end`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(b1End.statusCode).toBe(200);

    // Start and end break 2 (multiple non-overlapping breaks supported)
    const b2Start = await app.inject({
      method: 'POST',
      url: `/time-entries/${entryId}/breaks`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(b2Start.statusCode).toBe(201);
    const b2Id = b2Start.json().data.id as string;

    const b2End = await app.inject({
      method: 'PATCH',
      url: `/breaks/${b2Id}/end`,
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(b2End.statusCode).toBe(200);

    // Clock-out succeeds and defaults to pending
    const outRes = await app.inject({
      method: 'POST',
      url: '/time-entries/clock-out',
      headers: { authorization: `Bearer ${emp1Token}` },
    });
    expect(outRes.statusCode).toBe(200);
    expect(outRes.json().data.status).toBe('pending');
    expect(outRes.json().data.breaks.length).toBe(2);

    await app.close();
  });
});

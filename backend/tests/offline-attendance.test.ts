import { randomUUID } from 'node:crypto';
import { expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

it('syncs device times in order and safely acknowledges retries', async () => {
  const app = await buildApp({ mode: 'memory' });
  try {
    const login = await app.inject({
      method: 'POST',
      url: '/auth/login',
      payload: { email: 'employee1@orderking.local', password: 'Employee1234!' },
    });
    const headers = { authorization: `Bearer ${login.json().accessToken}` };
    const entryId = randomUUID();
    const breakId = randomUUID();
    const earliest = Date.now() - 60_000;
    const actions = ['clock-in', 'start-break', 'end-break', 'clock-out'].map((kind, index) => ({
      id: randomUUID(), kind, entryId, occurredAt: new Date(earliest + index * 1000).toISOString(),
      ...(kind.endsWith('break') ? { breakId } : {}),
    }));

    for (const action of [...actions, ...actions]) {
      const reply = await app.inject({ method: 'POST', url: '/time-entries/offline-sync', headers, payload: action });
      expect(reply.statusCode, reply.body).toBe(200);
      expect(reply.json()).toEqual({ id: action.id });
    }
    const reply = await app.inject({ method: 'GET', url: '/time-entries/my', headers });
    const matching = reply.json().data.filter((entry: { id: string }) => entry.id === entryId);
    expect(matching).toHaveLength(1);
    expect(matching[0]).toMatchObject({
      clock_in: actions[0]!.occurredAt, clock_out: actions[3]!.occurredAt, status: 'pending',
      breaks: [{ id: breakId, start_at: actions[1]!.occurredAt, end_at: actions[2]!.occurredAt }],
    });
    const changed = await app.inject({
      method: 'POST',
      url: '/time-entries/offline-sync',
      headers,
      payload: { ...actions[0], occurredAt: new Date(earliest + 500).toISOString() },
    });
    expect(changed.statusCode).toBe(409);
  } finally {
    await app.close();
  }
});

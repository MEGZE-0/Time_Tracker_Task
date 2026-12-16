import { afterAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';

describe('Health & Error Envelope', async () => {
  const app = await buildApp({
    timezone: 'Africa/Cairo',
    mode: 'memory',
    logger: false,
  });

  afterAll(async () => {
    await app.close();
  });

  it('allows browser PATCH requests from the mobile web origin', async () => {
    const response = await app.inject({
      method: 'OPTIONS',
      url: '/breaks/example/end',
      headers: {
        origin: 'http://localhost:8081',
        'access-control-request-method': 'PATCH',
        'access-control-request-headers': 'authorization,content-type',
      },
    });

    expect(response.statusCode).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:8081');
    expect(response.headers['access-control-allow-methods']?.split(',').map((method) => method.trim()))
      .toContain('PATCH');
  });

  it('GET /health returns 200 with ok status, ISO timestamp, timezone, and mode', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/health',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json<{
      status: string;
      timestamp: string;
      timezone: string;
      mode: string;
    }>();
    expect(body.status).toBe('ok');
    expect(body.timezone).toBe('Africa/Cairo');
    expect(body.mode).toBe('memory');
    expect(() => new Date(body.timestamp).toISOString()).not.toThrow();
  });

  it('returns centralized 404 JSON error envelope for unknown routes', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/does-not-exist',
    });

    expect(response.statusCode).toBe(404);
    const body = response.json<{
      statusCode: number;
      error: string;
      message: string;
    }>();
    expect(body.statusCode).toBe(404);
    expect(body.error).toBe('Not Found');
    expect(body.message).toContain('/does-not-exist');
  });
});

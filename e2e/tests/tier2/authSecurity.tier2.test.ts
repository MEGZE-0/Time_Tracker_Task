import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertErrorEnvelope, decodeJwtPayload } from '../../src/assertions.js';
import {
  createE2EHarness,
  ensureAuthUsers,
  registerUniqueEmployee,
  type E2EHarness,
} from '../../src/harness.js';

function encodeBase64UrlJson(value: Record<string, unknown>): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

describe('Tier 2 — A4 & A5: Auth, Security, RBAC & Profile Avatar Negative Cases', () => {
  let harness: E2EHarness;

  beforeAll(async () => {
    harness = await createE2EHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('[A4-T2-01] rejects unauthenticated requests across protected endpoints with 401 envelope', async () => {
    const anon = harness.client.withToken(undefined);

    const responses = await Promise.all([
      anon.me(),
      anon.getMyShifts(),
      anon.getActiveTimeEntry(),
      anon.getMyTimeEntries(),
      anon.getBreakRules(),
      anon.getEmployees(),
      anon.getReportSummary({ period: 'day' }),
    ]);

    for (const res of responses) {
      assertErrorEnvelope(res, 401);
    }
  });

  it('[A4-T2-02] rejects malformed, non-Bearer, and empty Authorization headers with 401', async () => {
    const headersList: Array<Record<string, string>> = [
      { Authorization: 'Basic abc123' },
      { Authorization: 'Bearer ' },
      { Authorization: 'Bearer two.segments' },
      { Authorization: 'Bearer not-a-jwt' },
    ];

    for (const headers of headersList) {
      const res = await harness.client.request('GET', '/auth/me', { headers });
      assertErrorEnvelope(res, 401);
    }
  });

  it('[A4-T2-03] rejects JWT with tampered payload or tampered signature', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const parts = emp.accessToken.split('.');
    expect(parts.length).toBe(3);

    const headerSeg = parts[0];
    const sigSeg = parts[2];
    if (!headerSeg || !sigSeg) {
      throw new Error('Registered employee JWT did not contain expected header/signature segments.');
    }

    const decoded = decodeJwtPayload(emp.accessToken);
    const tamperedPayloadSeg = encodeBase64UrlJson({
      ...decoded,
      role: 'admin',
    });
    const payloadTamperedToken = `${headerSeg}.${tamperedPayloadSeg}.${sigSeg}`;

    const lastChar = sigSeg[sigSeg.length - 1] ?? 'a';
    const flippedChar = lastChar === 'a' ? 'b' : 'a';
    const tamperedSigSeg = `${sigSeg.slice(0, -1)}${flippedChar}`;
    const sigTamperedToken = `${headerSeg}.${parts[1] ?? ''}.${tamperedSigSeg}`;

    const payloadTamperRes = await harness.client.me(payloadTamperedToken);
    assertErrorEnvelope(payloadTamperRes, 401);

    const sigTamperRes = await harness.client.me(sigTamperedToken);
    assertErrorEnvelope(sigTamperRes, 401);
  });

  it('[A4-T2-04] rejects alg:none unsecured JWT and expired JWTs with 401', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const nowSec = Math.floor(Date.now() / 1000);

    const algNoneHeader = encodeBase64UrlJson({ alg: 'none', typ: 'JWT' });
    const elevatedPayload = encodeBase64UrlJson({
      sub: emp.user.id,
      email: emp.user.email,
      role: 'admin',
      iat: nowSec - 60,
      exp: nowSec + 3600,
    });

    const algNoneEmptySig = `${algNoneHeader}.${elevatedPayload}.`;
    const algNoneDummySig = `${algNoneHeader}.${elevatedPayload}.dummysig`;

    const decoded = decodeJwtPayload(emp.accessToken);
    const hsHeader = emp.accessToken.split('.')[0] ?? encodeBase64UrlJson({ alg: 'HS256', typ: 'JWT' });
    const hsSig = emp.accessToken.split('.')[2] ?? 'invalidsig';
    const expiredPayload = encodeBase64UrlJson({
      ...decoded,
      iat: nowSec - 7200,
      exp: nowSec - 3600,
    });
    const expiredToken = `${hsHeader}.${expiredPayload}.${hsSig}`;

    assertErrorEnvelope(await harness.client.me(algNoneEmptySig), 401);
    assertErrorEnvelope(await harness.client.me(algNoneDummySig), 401);
    assertErrorEnvelope(await harness.client.me(expiredToken), 401);

    if (harness.config.expiredJwt) {
      assertErrorEnvelope(await harness.client.me(harness.config.expiredJwt), 401);
    }
  });

  it('[A4-T2-05] returns centralized 404 JSON envelope for unknown routes and 400 for malformed JSON', async () => {
    const notFoundRes = await harness.client.request('GET', '/does-not-exist-tier2');
    const notFoundEnv = assertErrorEnvelope(notFoundRes, 404);
    expect(notFoundEnv.error).toBe('Not Found');

    const badJsonRes = await harness.client.request('POST', '/auth/login', {
      body: '{malformed-json',
    });
    assertErrorEnvelope(badJsonRes, 400);
  });

  it('[A4-T2-06] enforces strict 403 RBAC when employee calls all 10 admin/manager endpoints', async () => {
    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const emp = await registerUniqueEmployee(harness.client);

    const start = new Date(Date.now() + 3_600_000).toISOString();
    const end = new Date(Date.now() + 7_200_000).toISOString();
    const shiftRes = await harness.client.createShift(
      {
        user_id: emp.user.id,
        planned_start: start,
        planned_end: end,
        location: 'Tier2 RBAC Site',
      },
      admin.accessToken,
    );
    expect(shiftRes.status).toBe(201);
    const shiftId = shiftRes.data.data.id;

    const clockInRes = await harness.client.clockIn(emp.accessToken);
    expect(clockInRes.status).toBe(201);
    const clockOutRes = await harness.client.clockOut(emp.accessToken);
    expect(clockOutRes.status).toBe(200);
    const entryId = clockOutRes.data.data.id;

    const forbiddenResponses = await Promise.all([
      harness.client.getEmployees(emp.accessToken),
      harness.client.createShift(
        {
          user_id: emp.user.id,
          planned_start: start,
          planned_end: end,
          location: 'Unauthorized Shift',
        },
        emp.accessToken,
      ),
      harness.client.updateShift(shiftId, { location: 'Tampered Site' }, emp.accessToken),
      harness.client.getShifts({}, emp.accessToken),
      harness.client.getTimeEntries({}, emp.accessToken),
      harness.client.correctTimeEntry(
        entryId,
        { correction_note: 'Unauthorized self-correction' },
        emp.accessToken,
      ),
      harness.client.approveTimeEntry(entryId, emp.accessToken),
      harness.client.getDashboardSummary(emp.accessToken),
      harness.client.getReportSummary({ period: 'day' }, emp.accessToken),
      harness.client.exportReport({ period: 'day' }, emp.accessToken),
    ]);

    expect(forbiddenResponses).toHaveLength(10);
    for (const res of forbiddenResponses) {
      assertErrorEnvelope(res, 403);
    }
  });

  it('[A4-T2-07] enforces CORS origin allowlist, exposes Swagger /docs, and hides secrets in /employees', async () => {
    const allowedOriginRes = await harness.client.request('OPTIONS', '/health', {
      headers: {
        Origin: 'http://localhost:5173',
        'Access-Control-Request-Method': 'GET',
      },
    });
    expect([200, 204]).toContain(allowedOriginRes.status);
    const allowedHeader = allowedOriginRes.headers.get('access-control-allow-origin');
    expect(allowedHeader).toBe('http://localhost:5173');

    const evilOriginRes = await harness.client.request('OPTIONS', '/health', {
      headers: {
        Origin: 'http://evil.example.com',
        'Access-Control-Request-Method': 'GET',
      },
    });
    const evilHeader = evilOriginRes.headers.get('access-control-allow-origin');
    expect(evilHeader).not.toBe('http://evil.example.com');
    expect(evilHeader).not.toBe('*');

    const docsJsonRes = await harness.client.request('GET', '/docs/json');
    if (docsJsonRes.status === 404) {
      const docsHtmlRes = await harness.client.request('GET', '/docs');
      expect(docsHtmlRes.status).toBe(200);
    } else {
      expect(docsJsonRes.status).toBe(200);
    }

    const { admin } = await ensureAuthUsers(harness.client, harness.config);
    const employeesRes = await harness.client.getEmployees(admin.accessToken);
    expect(employeesRes.status).toBe(200);
    expect(Array.isArray(employeesRes.data.data)).toBe(true);
    for (const profile of employeesRes.data.data) {
      const record = profile as unknown as Record<string, unknown>;
      expect('password' in record).toBe(false);
      expect('password_hash' in record).toBe(false);
      expect('encrypted_password' in record).toBe(false);
    }
  });

  it('[A5-T2-08] blocks or ignores role elevation attempts on public POST /auth/register', async () => {
    for (const attemptedRole of ['admin', 'manager'] as const) {
      const uniqueEmail = `e2e.elevate.${attemptedRole}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}@example.com`;
      const regRes = await harness.client.register({
        name: `Elevation Attempt ${attemptedRole}`,
        email: uniqueEmail,
        password: 'Password123!',
        role: attemptedRole,
      });

      if (regRes.status === 201) {
        expect(regRes.data.user.role).toBe('employee');
        const token =
          regRes.data.accessToken ??
          (await harness.client.login({ email: uniqueEmail, password: 'Password123!' })).data.accessToken;
        expect(token).toBeTruthy();

        const meRes = await harness.client.me(token);
        expect(meRes.status).toBe(200);
        expect(meRes.data.user.role).toBe('employee');

        const adminAttempt = await harness.client.getEmployees(token);
        assertErrorEnvelope(adminAttempt, 403);
      } else {
        assertErrorEnvelope(regRes, [400, 403, 422]);
      }
    }
  });

  it('[A5-T2-09] rejects duplicate email registration including case-insensitive variant', async () => {
    const emp = await registerUniqueEmployee(harness.client);
    const sameEmailRes = await harness.client.register({
      name: 'Duplicate Exact',
      email: emp.credentials.email,
      password: 'Password123!',
    });
    assertErrorEnvelope(sameEmailRes, [409, 400, 422]);

    const upperEmailRes = await harness.client.register({
      name: 'Duplicate Upper',
      email: emp.credentials.email.toUpperCase(),
      password: 'Password123!',
    });
    assertErrorEnvelope(upperEmailRes, [409, 400, 422]);
  });

  it('[A5-T2-10] rejects invalid registration inputs (blank name, malformed email, weak password)', async () => {
    const badNameRes = await harness.client.register({
      name: '',
      email: `badname.${Date.now()}@example.com`,
      password: 'Password123!',
    });
    assertErrorEnvelope(badNameRes, [400, 422]);

    const badEmailRes = await harness.client.register({
      name: 'Valid Name',
      email: 'not-an-email',
      password: 'Password123!',
    });
    assertErrorEnvelope(badEmailRes, [400, 422]);

    const weakPasswordRes = await harness.client.register({
      name: 'Valid Name',
      email: `weakpw.${Date.now()}@example.com`,
      password: '12',
    });
    assertErrorEnvelope(weakPasswordRes, [400, 422]);
  });

  it('[A5-T2-11] rejects login with wrong password, unknown email, or missing fields without leaking tokens', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const wrongPwRes = await harness.client.login({
      email: emp.credentials.email,
      password: 'WrongPassword999!',
    });
    assertErrorEnvelope(wrongPwRes, 401);
    expect(wrongPwRes.rawText).not.toContain('accessToken');

    const unknownEmailRes = await harness.client.login({
      email: `unknown.${Date.now()}@example.com`,
      password: 'Password123!',
    });
    assertErrorEnvelope(unknownEmailRes, 401);
    expect(unknownEmailRes.rawText).not.toContain('accessToken');

    const missingPasswordRes = await harness.client.login({
      email: emp.credentials.email,
    });
    assertErrorEnvelope(missingPasswordRes, [400, 422]);
  });

  it('[A5-T2-12] handles POST /auth/forgot-password validation and anti-enumeration safely', async () => {
    const badEmailRes = await harness.client.forgotPassword({ email: 'bad-email-format' });
    assertErrorEnvelope(badEmailRes, [400, 422]);

    const nonExistentRes = await harness.client.forgotPassword({
      email: `nobody.tier2.${Date.now()}@example.com`,
    });
    expect(nonExistentRes.status).toBe(200);
    expect(typeof nonExistentRes.data.message).toBe('string');
    expect(nonExistentRes.data.message.trim().length).toBeGreaterThan(0);
  });

  it('[A5-T2-13] rejects avatar uploads with invalid MIME, >2MB payload, invalid base64, or missing auth', async () => {
    const emp = await registerUniqueEmployee(harness.client);

    const tinyPngBytes = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const tinyPngB64 = Buffer.from(tinyPngBytes).toString('base64');

    // Disallowed MIME types (base64 & multipart)
    for (const badMime of [
      { mime: 'application/x-msdownload', ext: 'exe' },
      { mime: 'text/plain', ext: 'txt' },
      { mime: 'image/svg+xml', ext: 'svg' },
      { mime: 'application/pdf', ext: 'pdf' },
    ]) {
      const b64Res = await harness.client.uploadAvatar(
        {
          fileName: `bad.${badMime.ext}`,
          mimeType: badMime.mime,
          base64Data: Buffer.from('not-an-image').toString('base64'),
        },
        emp.accessToken,
      );
      assertErrorEnvelope(b64Res, [400, 415, 422]);
    }

    // Oversized (> 2MB) PNG payload
    const oversizedBytes = new Uint8Array(2 * 1024 * 1024 + 64);
    oversizedBytes.set(tinyPngBytes, 0);

    const oversizedMultipartRes = await harness.client.uploadAvatar(
      {
        fileName: 'oversized.png',
        mimeType: 'image/png',
        content: oversizedBytes,
      },
      emp.accessToken,
    );
    assertErrorEnvelope(oversizedMultipartRes, [400, 413, 422]);

    const oversizedBase64Res = await harness.client.uploadAvatar(
      {
        fileName: 'oversized.png',
        mimeType: 'image/png',
        base64Data: Buffer.from(oversizedBytes).toString('base64'),
      },
      emp.accessToken,
    );
    assertErrorEnvelope(oversizedBase64Res, [400, 413, 422]);

    // Invalid base64 string
    const invalidBase64Res = await harness.client.uploadAvatar(
      {
        fileName: 'corrupt.png',
        mimeType: 'image/png',
        base64Data: '!!!not-valid-base64!!!',
      },
      emp.accessToken,
    );
    assertErrorEnvelope(invalidBase64Res, [400, 422]);

    // Unauthenticated upload
    const unauthRes = await harness.client.uploadAvatar({
      fileName: 'unauth.png',
      mimeType: 'image/png',
      base64Data: tinyPngB64,
    });
    assertErrorEnvelope(unauthRes, 401);
  });
});

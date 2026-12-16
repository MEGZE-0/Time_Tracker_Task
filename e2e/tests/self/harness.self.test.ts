import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assertCsvFormulaSafe,
  assertErrorEnvelope,
  assertIsoUtcTimestamp,
  assertPaginationEnvelope,
  decodeJwtPayload,
  isFormulaSafeCell,
  parseCsv,
  toCairoDateKey,
} from '../../src/assertions.js';
import { TimeTrackerClient } from '../../src/client.js';
import { loadE2EConfig, normalizeBaseUrl, parseEnvFile, resolveE2ERoot } from '../../src/config.js';
import { createE2EHarness } from '../../src/harness.js';
import {
  checkDashboardContracts,
  checkMobileContracts,
  checkRepoLayout,
  checkSupabaseMigrations,
} from '../../src/workspaceChecks.js';

interface EchoPayload {
  method: string;
  pathname: string;
  query: Record<string, string>;
  headers: Record<string, string | string[] | undefined>;
  bodyText: string;
}

function readRequestBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function makeTempDir(prefix: string): string {
  const e2eRoot = resolveE2ERoot();
  return fs.mkdtempSync(path.join(e2eRoot, `.tmp-self-test-${prefix}-`));
}

function writeFixtureFile(baseDir: string, relativePath: string, content: string): void {
  const target = path.join(baseDir, relativePath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content, 'utf8');
}

describe('E2E-M1 Self-Tests', () => {
  let primaryServer: http.Server;
  let primaryBaseUrl: string;
  let secondaryServer: http.Server;
  let secondaryBaseUrl: string;
  let healthShouldFail = false;

  beforeAll(async () => {
    primaryServer = http.createServer(async (req, res) => {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      const pathname = reqUrl.pathname;

      if (pathname === '/health') {
        if (healthShouldFail) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(
            JSON.stringify({
              statusCode: 503,
              error: 'Service Unavailable',
              message: 'Simulated probe failure',
            }),
          );
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            status: 'ok',
            timestamp: new Date().toISOString(),
            timezone: 'Africa/Cairo',
            mode: 'memory',
          }),
        );
        return;
      }

      if (pathname.startsWith('/status/')) {
        const code = Number(pathname.slice('/status/'.length)) || 500;
        res.writeHead(code, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            statusCode: code,
            error: 'Test Error',
            message: `Forced status ${code}`,
          }),
        );
        return;
      }

      if (pathname === '/csv') {
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8' });
        res.end('\uFEFFname,formula\r\n"Alice","\'=1+1"\r\n');
        return;
      }

      if (pathname === '/invalid-json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{not-valid-json');
        return;
      }

      const bodyBuffer = await readRequestBody(req);
      const query: Record<string, string> = {};
      for (const [k, v] of reqUrl.searchParams.entries()) {
        query[k] = v;
      }

      const payload: EchoPayload = {
        method: req.method ?? 'GET',
        pathname,
        query,
        headers: req.headers,
        bodyText: bodyBuffer.toString('utf8'),
      };

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(payload));
    });

    await new Promise<void>((resolve) => {
      primaryServer.listen(0, '127.0.0.1', () => resolve());
    });
    const primaryAddr = primaryServer.address() as AddressInfo;
    primaryBaseUrl = `http://127.0.0.1:${primaryAddr.port}`;

    secondaryServer = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          authorizationHeader: req.headers['authorization'] ?? null,
          url: req.url ?? '/',
        }),
      );
    });

    await new Promise<void>((resolve) => {
      secondaryServer.listen(0, '127.0.0.1', () => resolve());
    });
    const secondaryAddr = secondaryServer.address() as AddressInfo;
    secondaryBaseUrl = `http://127.0.0.1:${secondaryAddr.port}`;
  });

  afterAll(async () => {
    await Promise.all([
      new Promise<void>((resolve) => primaryServer.close(() => resolve())),
      new Promise<void>((resolve) => secondaryServer.close(() => resolve())),
    ]);
  });

  describe('config.ts', () => {
    it('parses .env content with BOM, CRLF, comments, export prefix, and quotes', () => {
      const parsed = parseEnvFile(
        [
          '\uFEFF# leading comment',
          'E2E_BASE_URL=http://127.0.0.1:3001/',
          'export BUSINESS_TIMEZONE="Africa/Cairo"',
          "E2E_ADMIN_PASSWORD='secret#value'",
          'EMPTY_VAR=',
        ].join('\r\n'),
      );

      expect(parsed['E2E_BASE_URL']).toBe('http://127.0.0.1:3001/');
      expect(parsed['BUSINESS_TIMEZONE']).toBe('Africa/Cairo');
      expect(parsed['E2E_ADMIN_PASSWORD']).toBe('secret#value');
      expect(parsed['EMPTY_VAR']).toBe('');
    });

    it('gives process/options env precedence over .env file and defaults', () => {
      const tmpDir = makeTempDir('config');
      try {
        const envPath = path.join(tmpDir, '.env');
        fs.writeFileSync(
          envPath,
          [
            'E2E_BASE_URL=http://127.0.0.1:4000///',
            'BUSINESS_TIMEZONE=UTC',
            'E2E_ADMIN_EMAIL=file-admin@example.com',
            'E2E_REQUEST_TIMEOUT_MS=8000',
          ].join('\n'),
          'utf8',
        );

        const fromFile = loadE2EConfig({ env: {}, envFilePath: envPath });
        expect(fromFile.baseUrl).toBe('http://127.0.0.1:4000');
        expect(fromFile.businessTimezone).toBe('UTC');
        expect(fromFile.adminCredentials.email).toBe('file-admin@example.com');
        expect(fromFile.requestTimeoutMs).toBe(8000);
        expect(fromFile.repoRoot).toBe(path.resolve(fromFile.e2eRoot, '..'));

        const overridden = loadE2EConfig({
          env: {
            E2E_BASE_URL: '   ',
            BUSINESS_TIMEZONE: 'Africa/Cairo',
            E2E_ADMIN_EMAIL: 'proc-admin@example.com',
            E2E_EXPIRED_JWT: 'expired.jwt.token',
          },
          envFilePath: envPath,
        });
        expect(overridden.baseUrl).toBeUndefined();
        expect(overridden.businessTimezone).toBe('Africa/Cairo');
        expect(overridden.adminCredentials.email).toBe('proc-admin@example.com');
        expect(overridden.expiredJwt).toBe('expired.jwt.token');
        expect(overridden.requestTimeoutMs).toBe(8000);
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true });
      }
    });

    it('normalizes baseUrl and rejects invalid E2E_REQUEST_TIMEOUT_MS', () => {
      expect(normalizeBaseUrl(undefined)).toBeUndefined();
      expect(normalizeBaseUrl('   ')).toBeUndefined();
      expect(normalizeBaseUrl('http://127.0.0.1:3001///')).toBe('http://127.0.0.1:3001');

      expect(() =>
        loadE2EConfig({
          env: { E2E_REQUEST_TIMEOUT_MS: 'not-a-number' },
          envFilePath: path.join(resolveE2ERoot(), '.nonexistent-env'),
        }),
      ).toThrow(/E2E_REQUEST_TIMEOUT_MS/);
    });
  });

  describe('client.ts (via pure node:http echo server)', () => {
    it('serializes query params skipping undefined, attaches bearer token, and omits Content-Type on bodyless POST', async () => {
      const client = new TimeTrackerClient(`${primaryBaseUrl}/`).withToken('tok-default');

      const getRes = await client.request<EchoPayload>('GET', '/echo/query', {
        query: { page: 2, filter: 'pending', omitted: undefined },
      });
      expect(getRes.status).toBe(200);
      expect(getRes.ok).toBe(true);
      expect(getRes.data.query).toEqual({ page: '2', filter: 'pending' });
      expect(getRes.data.headers['authorization']).toBe('Bearer tok-default');

      const postBodyless = await client.request<EchoPayload>('POST', '/echo/empty', {
        token: 'tok-override',
      });
      expect(postBodyless.status).toBe(200);
      expect(postBodyless.data.method).toBe('POST');
      expect(postBodyless.data.headers['authorization']).toBe('Bearer tok-override');
      expect(postBodyless.data.headers['content-type']).toBeUndefined();
      expect(postBodyless.data.bodyText).toBe('');
    });

    it('returns non-throwing ApiResponse for 4xx/5xx, CSV text, and malformed JSON', async () => {
      const client = new TimeTrackerClient(primaryBaseUrl);

      const errRes = await client.request('GET', '/status/409');
      expect(errRes.status).toBe(409);
      expect(errRes.ok).toBe(false);
      const envelope = assertErrorEnvelope(errRes, 409);
      expect(envelope.message).toContain('409');

      const csvRes = await client.request<string>('GET', '/csv');
      expect(csvRes.status).toBe(200);
      expect(typeof csvRes.data).toBe('string');
      expect(assertCsvFormulaSafe(csvRes.data)).toEqual([
        ['name', 'formula'],
        ['Alice', "'=1+1"],
      ]);

      const badJsonRes = await client.request<string>('GET', '/invalid-json');
      expect(badJsonRes.status).toBe(200);
      expect(badJsonRes.data).toBe('{not-valid-json');
      expect(badJsonRes.rawText).toBe('{not-valid-json');
    });

    it('supports both JSON base64 and multipart FormData uploads, plus same-origin vs cross-origin export download', async () => {
      const client = new TimeTrackerClient(primaryBaseUrl).withToken('tok-upload');

      const jsonRes = await client.uploadAvatar({
        fileName: 'avatar.png',
        mimeType: 'image/png',
        base64Data: Buffer.from('fake-png-bytes').toString('base64'),
      });
      const jsonEcho = jsonRes.data as unknown as EchoPayload;
      expect(jsonRes.status).toBe(200);
      expect(jsonEcho.pathname).toBe('/profile/avatar');
      expect(jsonEcho.headers['content-type']).toContain('application/json');
      expect(JSON.parse(jsonEcho.bodyText)).toMatchObject({ fileName: 'avatar.png' });

      const mpRes = await client.uploadAvatar({
        fileName: 'avatar.png',
        mimeType: 'image/png',
        content: new Uint8Array([137, 80, 78, 71]),
      });
      const mpEcho = mpRes.data as unknown as EchoPayload;
      expect(mpRes.status).toBe(200);
      expect(mpEcho.pathname).toBe('/profile/avatar');
      expect(String(mpEcho.headers['content-type'])).toContain('multipart/form-data; boundary=');
      expect(mpEcho.bodyText).toContain('filename="avatar.png"');

      const sameOriginDownload = await client.downloadExport('exports/test.csv');
      const sameOriginEcho = JSON.parse(sameOriginDownload.rawText) as EchoPayload;
      expect(sameOriginEcho.pathname).toBe('/reports/exports/download');
      expect(sameOriginEcho.query).toEqual({ path: 'exports/test.csv' });
      expect(sameOriginEcho.headers['authorization']).toBe('Bearer tok-upload');

      const crossOriginDownload = await client.downloadExport(`${secondaryBaseUrl}/signed/file.csv`);
      const crossOriginBody = JSON.parse(crossOriginDownload.rawText) as {
        authorizationHeader: string | null;
        url: string;
      };
      expect(crossOriginBody.url).toBe('/signed/file.csv');
      expect(crossOriginBody.authorizationHeader).toBeNull();
    });
  });

  describe('assertions.ts', () => {
    it('validates error and pagination envelopes strictly', () => {
      const validPaginated = {
        status: 200,
        ok: true,
        headers: new Headers(),
        rawText: '{}',
        data: {
          data: [{ id: '1' }, { id: '2' }],
          pagination: { page: 1, limit: 2, total: 5, totalPages: 3 },
        },
      };
      const parsed = assertPaginationEnvelope<{ id: string }>(validPaginated, 1, 2, (item) => {
        expect((item as { id: string }).id).toBeTypeOf('string');
      });
      expect(parsed.data).toHaveLength(2);

      const zeroPaginated = {
        status: 200,
        ok: true,
        headers: new Headers(),
        rawText: '{}',
        data: {
          data: [],
          pagination: { page: 1, limit: 20, total: 0, totalPages: 0 },
        },
      };
      expect(assertPaginationEnvelope(zeroPaginated, 1, 20).pagination.total).toBe(0);

      const badTotalPages = {
        status: 200,
        ok: true,
        headers: new Headers(),
        rawText: '{}',
        data: {
          data: [{ id: '1' }],
          pagination: { page: 1, limit: 2, total: 5, totalPages: 99 },
        },
      };
      expect(() => assertPaginationEnvelope(badTotalPages, 1, 2)).toThrow(/totalPages/);

      const mismatchedError = {
        status: 400,
        ok: false,
        headers: new Headers(),
        rawText: '{}',
        data: { statusCode: 401, error: 'Bad Request', message: 'Oops' },
      };
      expect(() => assertErrorEnvelope(mismatchedError, 400)).toThrow(/statusCode/);
    });

    it('validates ISO-8601 UTC timestamps and computes Africa/Cairo date keys across EET/EEST midnights', () => {
      expect(assertIsoUtcTimestamp('2026-01-15T22:00:00.000Z')).toBe('2026-01-15T22:00:00.000Z');
      expect(assertIsoUtcTimestamp('2026-01-15T22:00:00Z')).toBe('2026-01-15T22:00:00Z');
      expect(() => assertIsoUtcTimestamp('2026-01-15T22:00:00+02:00')).toThrow(/UTC/);
      expect(() => assertIsoUtcTimestamp('2026-02-30T10:00:00.000Z')).toThrow(/calendar/);

      // Winter EET (UTC+2)
      expect(toCairoDateKey('2026-01-15T21:59:59.000Z')).toBe('2026-01-15');
      expect(toCairoDateKey('2026-01-15T22:00:00.000Z')).toBe('2026-01-16');

      // Summer EEST (UTC+3 DST in Egypt)
      expect(toCairoDateKey('2026-07-15T20:59:59.000Z')).toBe('2026-07-15');
      expect(toCairoDateKey('2026-07-15T21:00:00.000Z')).toBe('2026-07-16');
    });

    it('parses RFC-4180 CSV with BOM/quotes/newlines and enforces formula-injection safety', () => {
      const csv = '\uFEFF"Employee","Note","Amount"\r\n"Doe, Jane","Line 1\n""Quoted""","\'=SUM(A1)"\r\n';
      expect(parseCsv(csv)).toEqual([
        ['Employee', 'Note', 'Amount'],
        ['Doe, Jane', 'Line 1\n"Quoted"', "'=SUM(A1)"],
      ]);

      expect(isFormulaSafeCell("'=1+1")).toBe(true);
      expect(isFormulaSafeCell("'+cmd")).toBe(true);
      expect(isFormulaSafeCell("'-10")).toBe(true);
      expect(isFormulaSafeCell("'@SUM")).toBe(true);
      expect(isFormulaSafeCell('Normal Name')).toBe(true);

      for (const prefix of ['=', '+', '-', '@', '\t', '\r']) {
        const unsafe = `header\n"${prefix}1+1"`;
        expect(() => assertCsvFormulaSafe(unsafe)).toThrow(/formula-injection/i);
      }

      expect(() => parseCsv('"unclosed')).toThrow(/Unterminated/);
    });

    it('decodes JWT payload without verification and rejects malformed tokens', () => {
      const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
      const payload = Buffer.from(
        JSON.stringify({ sub: 'user-1', role: 'employee', exp: 1800000000 }),
      ).toString('base64url');
      const token = `${header}.${payload}.sig`;

      expect(decodeJwtPayload<{ sub: string; role: string }>(token)).toEqual({
        sub: 'user-1',
        role: 'employee',
        exp: 1800000000,
      });

      expect(() => decodeJwtPayload('not-a-jwt')).toThrow(/3 segments/);
    });
  });

  describe('harness.ts', () => {
    it('throws descriptive error when E2E_BASE_URL is unset and backend/src/app.ts is missing', async () => {
      const tmpRepo = makeTempDir('missing-backend');
      try {
        const config = loadE2EConfig({
          env: {},
          envFilePath: path.join(tmpRepo, '.nonexistent-env'),
          repoRoot: tmpRepo,
        });
        await expect(createE2EHarness({ config })).rejects.toThrow(
          /E2E_BASE_URL is not set.*backend[\\/]src[\\/]app\.ts/,
        );
      } finally {
        fs.rmSync(tmpRepo, { recursive: true, force: true });
      }
    });

    it('connects in external mode when E2E_BASE_URL points to healthy server and fails cleanly on unhealthy /health', async () => {
      const harness = await createE2EHarness({ baseUrl: `${primaryBaseUrl}/` });
      expect(harness.mode).toBe('external');
      expect(harness.baseUrl).toBe(primaryBaseUrl);
      const healthRes = await harness.client.health();
      expect(healthRes.status).toBe(200);
      await harness.close();

      healthShouldFail = true;
      try {
        await expect(createE2EHarness({ baseUrl: primaryBaseUrl })).rejects.toThrow(/HTTP 503/);
      } finally {
        healthShouldFail = false;
      }
    });
  });

  describe('workspaceChecks.ts', () => {
    it('reports descriptive errors on empty directories and passes on valid structural fixtures', () => {
      const emptyDir = makeTempDir('ws-empty');
      try {
        expect(() => checkRepoLayout(emptyDir)).toThrow(/Missing deliverables/);
        expect(() => checkSupabaseMigrations(emptyDir)).toThrow(/Missing Supabase migrations/);
        expect(() => checkDashboardContracts(emptyDir)).toThrow(/Missing package\.json/);
        expect(() => checkMobileContracts(emptyDir)).toThrow(/Missing package\.json/);
      } finally {
        fs.rmSync(emptyDir, { recursive: true, force: true });
      }

      const validDir = makeTempDir('ws-valid');
      try {
        // Root files & docs
        for (const f of [
          '.gitignore',
          '.gitattributes',
          'README.md',
          'PROJECT_REQUIREMENTS.md',
          'IMPLEMENTATION_PLAN.md',
          'PROGRESS.md',
          'REQUIREMENTS_CHECKLIST.md',
          'ARCHITECTURE.md',
          'KNOWN_ISSUES.md',
          'TEST_RESULTS.md',
          'ARENA_AI_HANDOFF.md',
          'AI_CONTINUATION_PROMPT.md',
          'docs/API_REFERENCE.md',
          'docs/DATABASE_SCHEMA.md',
          'docs/BUSINESS_RULES.md',
          'docs/DEPLOYMENT.md',
          'docs/MANUAL_TESTING_CHECKLIST.md',
          'docs/WALKTHROUGH_VIDEO_SCRIPT.md',
          'docs/STRENGTH_SHOWCASE_SCRIPT.md',
          'docs/SUBMISSION_CHECKLIST.md',
        ]) {
          writeFixtureFile(validDir, f, '# fixture\n');
        }

        // Subprojects
        for (const sub of ['backend', 'dashboard', 'mobile']) {
          writeFixtureFile(validDir, `${sub}/package-lock.json`, '{}');
          writeFixtureFile(validDir, `${sub}/tsconfig.json`, '{"compilerOptions":{"strict":true}}');
          writeFixtureFile(validDir, `${sub}/.env.example`, 'PORT=3001\n');
          writeFixtureFile(validDir, `${sub}/README.md`, '# readme\n');
        }
        writeFixtureFile(validDir, 'backend/package.json', '{"name":"backend"}');
        writeFixtureFile(
          validDir,
          'dashboard/package.json',
          JSON.stringify({
            name: 'dashboard',
            dependencies: { react: '^19.0.0' },
            devDependencies: { vite: '^6.0.0', tailwindcss: '^4.0.0' },
          }),
        );
        writeFixtureFile(
          validDir,
          'dashboard/src/App.tsx',
          `export const routes = ['/dashboard/summary', '/time-entries', '/shifts', '/reports/summary', '/reports/export'];
           export const roleCheck = (r: string) => r === 'admin' || r === 'manager';
           export const noteField = 'correction_note';`,
        );
        writeFixtureFile(
          validDir,
          'mobile/package.json',
          JSON.stringify({
            name: 'mobile',
            dependencies: { expo: '^52.0.0', 'react-native': '0.76.0', 'expo-secure-store': '^14.0.0' },
          }),
        );
        writeFixtureFile(
          validDir,
          'mobile/src/App.tsx',
          `import * as SecureStore from 'expo-secure-store';
           export const tabs = ['Clock', 'Shifts', 'History', 'Profile'];
           export const endpoints = ['/auth/login', '/time-entries/clock-in', '/profile/avatar', 'weekly_target_hours'];
           export { SecureStore };`,
        );

        // Supabase migrations + seed
        writeFixtureFile(
          validDir,
          'supabase/migrations/0001_schema.sql',
          `CREATE TABLE profiles (id uuid primary key);
           CREATE TABLE shifts (id uuid primary key);
           CREATE TABLE time_entries (id uuid primary key, clock_out timestamptz);
           CREATE TABLE breaks (id uuid primary key, end_at timestamptz);
           CREATE TABLE break_rules (id uuid primary key, min_work_minutes int, required_break_minutes int);
           CREATE UNIQUE INDEX idx_open_entry ON time_entries(id) WHERE clock_out IS NULL;
           CREATE UNIQUE INDEX idx_open_break ON breaks(id) WHERE end_at IS NULL;
           -- auth.users trigger role = 'employee'
           INSERT INTO break_rules VALUES (gen_random_uuid(), 360, 30);
           ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
           CREATE POLICY p1 ON profiles FOR SELECT USING (true);
           -- buckets: avatars, exports`,
        );
        writeFixtureFile(validDir, 'supabase/seed/seed.ts', 'export const seed = true;\n');

        checkRepoLayout(validDir);
        const mig = checkSupabaseMigrations(validDir);
        expect(mig.migrationFiles).toHaveLength(1);
        const dash = checkDashboardContracts(validDir);
        expect(dash.sourceFiles).toHaveLength(1);
        const mob = checkMobileContracts(validDir);
        expect(mob.sourceFiles).toHaveLength(1);
      } finally {
        fs.rmSync(validDir, { recursive: true, force: true });
      }
    });
  });
});

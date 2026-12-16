import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { TimeTrackerClient } from './client.js';
import { type E2EConfig, getE2EConfig, normalizeBaseUrl } from './config.js';
import type { Credentials, Profile, Role } from './types.js';

export interface E2EHarness {
  mode: 'external' | 'memory';
  baseUrl: string;
  client: TimeTrackerClient;
  config: E2EConfig;
  close: () => Promise<void>;
}

export interface CreateHarnessOptions {
  baseUrl?: string | undefined;
  backendAppPath?: string | undefined;
  config?: E2EConfig | undefined;
}

export interface AuthSession {
  accessToken: string;
  user: Profile;
  credentials?: Credentials | undefined;
}

export interface UniqueEmployeeResult extends AuthSession {
  credentials: Credentials & { name: string };
}

export interface EnsureAuthUsersOptions {
  freshEmployee?: boolean | undefined;
  includeManager?: boolean | undefined;
}

export interface EnsureAuthUsersResult {
  admin: AuthSession;
  employee: AuthSession;
  manager?: AuthSession | undefined;
}

interface BackendAppInstance {
  listen: (opts: { port: number; host: string }) => Promise<string | void>;
  close: () => Promise<void>;
  server?: {
    address: () => string | AddressInfo | null;
  };
}

type BuildAppFn = (opts?: { mode?: 'memory' | 'supabase' }) => Promise<BackendAppInstance> | BackendAppInstance;

function normalizeListenAddress(listenResult: string | void, app: BackendAppInstance): string {
  if (typeof listenResult === 'string' && listenResult.startsWith('http')) {
    const parsed = new URL(listenResult);
    const host =
      parsed.hostname === '0.0.0.0' || parsed.hostname === '::' || parsed.hostname === '[::]'
        ? '127.0.0.1'
        : parsed.hostname;
    return `http://${host}:${parsed.port}`;
  }
  const addr = app.server?.address();
  if (addr && typeof addr === 'object' && typeof addr.port === 'number') {
    return `http://127.0.0.1:${addr.port}`;
  }
  if (typeof addr === 'string' && addr.startsWith('http')) {
    return addr.replace(/\/+$/, '');
  }
  throw new Error('Backend app started but did not expose a listening port on 127.0.0.1.');
}

function resolveBuildApp(mod: Record<string, unknown>, appPath: string): BuildAppFn {
  if (typeof mod['buildApp'] === 'function') {
    return mod['buildApp'] as BuildAppFn;
  }
  const defaultExport = mod['default'];
  if (typeof defaultExport === 'function') {
    return defaultExport as BuildAppFn;
  }
  if (
    typeof defaultExport === 'object' &&
    defaultExport !== null &&
    typeof (defaultExport as Record<string, unknown>)['buildApp'] === 'function'
  ) {
    return (defaultExport as Record<string, unknown>)['buildApp'] as BuildAppFn;
  }
  throw new Error(
    `Backend module "${appPath}" does not export a buildApp({ mode }) factory function.`,
  );
}

async function verifyHealthOrThrow(client: TimeTrackerClient, mode: 'external' | 'memory'): Promise<void> {
  let res;
  try {
    res = await client.health();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(
      `E2E harness failed health probe (mode=${mode}, url=${client.baseUrl}/health): ${msg}`,
    );
  }
  if (res.status !== 200) {
    throw new Error(
      `E2E harness health probe returned HTTP ${res.status} (expected 200) at ${client.baseUrl}/health: ${res.rawText}`,
    );
  }
}

export async function createE2EHarness(options?: CreateHarnessOptions): Promise<E2EHarness> {
  const config = options?.config ?? getE2EConfig();
  const explicitBaseUrl =
    options?.baseUrl !== undefined ? normalizeBaseUrl(options.baseUrl) : config.baseUrl;

  if (explicitBaseUrl) {
    const client = new TimeTrackerClient(explicitBaseUrl, {
      timeoutMs: config.requestTimeoutMs,
    });
    await verifyHealthOrThrow(client, 'external');
    return {
      mode: 'external',
      baseUrl: explicitBaseUrl,
      client,
      config,
      close: async () => {},
    };
  }

  const appPath =
    options?.backendAppPath ?? path.resolve(config.repoRoot, 'backend', 'src', 'app.ts');

  if (!fs.existsSync(appPath)) {
    throw new Error(
      `E2E harness cannot initialize: E2E_BASE_URL is not set and backend entry point was not found at "${appPath}". ` +
        `Either set E2E_BASE_URL to a running server URL or implement backend/src/app.ts exporting buildApp({ mode: 'memory' }).`,
    );
  }

  const hadStorageMode = 'STORAGE_MODE' in process.env;
  const prevStorageMode = process.env['STORAGE_MODE'];
  const hadBusinessTz = 'BUSINESS_TIMEZONE' in process.env;
  const prevBusinessTz = process.env['BUSINESS_TIMEZONE'];

  const restoreEnv = (): void => {
    if (hadStorageMode) {
      process.env['STORAGE_MODE'] = prevStorageMode;
    } else {
      delete process.env['STORAGE_MODE'];
    }
    if (hadBusinessTz) {
      process.env['BUSINESS_TIMEZONE'] = prevBusinessTz;
    } else {
      delete process.env['BUSINESS_TIMEZONE'];
    }
  };

  process.env['STORAGE_MODE'] = 'memory';
  if (!process.env['BUSINESS_TIMEZONE']) {
    process.env['BUSINESS_TIMEZONE'] = config.businessTimezone;
  }

  let app: BackendAppInstance | undefined;
  try {
    const moduleUrl = pathToFileURL(appPath).href;
    const mod = (await import(/* @vite-ignore */ moduleUrl)) as Record<string, unknown>;
    const buildApp = resolveBuildApp(mod, appPath);
    app = await buildApp({ mode: 'memory' });
    const listenResult = await app.listen({ port: 0, host: '127.0.0.1' });
    const baseUrl = normalizeListenAddress(listenResult, app);
    const client = new TimeTrackerClient(baseUrl, {
      timeoutMs: config.requestTimeoutMs,
    });
    await verifyHealthOrThrow(client, 'memory');

    const startedApp = app;
    let closed = false;
    return {
      mode: 'memory',
      baseUrl,
      client,
      config,
      close: async () => {
        if (closed) {
          return;
        }
        closed = true;
        try {
          await startedApp.close();
        } finally {
          restoreEnv();
        }
      },
    };
  } catch (err) {
    if (app) {
      try {
        await app.close();
      } catch {
        // Ignore secondary close failure during startup cleanup
      }
    }
    restoreEnv();
    throw err;
  }
}

export async function registerUniqueEmployee(
  client: TimeTrackerClient,
  overrides?: { name?: string | undefined; email?: string | undefined; password?: string | undefined },
): Promise<UniqueEmployeeResult> {
  const uniqueSuffix = `${Date.now()}.${randomUUID().slice(0, 8)}`;
  const name = overrides?.name ?? `E2E Employee ${uniqueSuffix}`;
  const email = overrides?.email ?? `e2e.emp.${uniqueSuffix}@example.com`;
  const password = overrides?.password ?? 'EmployeePass123!';

  const registerRes = await client.register({ name, email, password });
  if (registerRes.status !== 201) {
    throw new Error(
      `registerUniqueEmployee failed (${registerRes.status}) for ${email}: ${registerRes.rawText}`,
    );
  }

  let accessToken = registerRes.data.accessToken;
  let user = registerRes.data.user;

  if (!accessToken) {
    const loginRes = await client.login({ email, password });
    if (loginRes.status !== 200 || !loginRes.data.accessToken) {
      throw new Error(
        `registerUniqueEmployee could not obtain JWT via login (${loginRes.status}) for ${email}: ${loginRes.rawText}`,
      );
    }
    accessToken = loginRes.data.accessToken;
    user = loginRes.data.user;
  }

  return {
    accessToken,
    user,
    credentials: { name, email, password },
  };
}

export async function registerAndPromoteOrLogin(
  client: TimeTrackerClient,
  role: Role,
  credentials?: Credentials & { name?: string | undefined },
): Promise<AuthSession> {
  const config = getE2EConfig();
  const resolvedCreds: Credentials =
    credentials ??
    (role === 'admin'
      ? config.adminCredentials
      : role === 'manager'
        ? config.managerCredentials
        : config.employeeCredentials);

  if (role === 'employee') {
    const name = credentials?.name ?? 'E2E Employee';
    const regRes = await client.register({
      name,
      email: resolvedCreds.email,
      password: resolvedCreds.password,
    });
    if (regRes.status === 201) {
      if (regRes.data.accessToken) {
        return {
          accessToken: regRes.data.accessToken,
          user: regRes.data.user,
          credentials: resolvedCreds,
        };
      }
      const loginAfterReg = await client.login(resolvedCreds);
      if (loginAfterReg.status === 200 && loginAfterReg.data.accessToken) {
        return {
          accessToken: loginAfterReg.data.accessToken,
          user: loginAfterReg.data.user,
          credentials: resolvedCreds,
        };
      }
    }
    if (regRes.status !== 409 && regRes.status !== 400 && regRes.status !== 422) {
      throw new Error(
        `registerAndPromoteOrLogin('employee') failed to register ${resolvedCreds.email} (${regRes.status}): ${regRes.rawText}`,
      );
    }
    const loginRes = await client.login(resolvedCreds);
    if (loginRes.status !== 200 || !loginRes.data.accessToken) {
      throw new Error(
        `registerAndPromoteOrLogin('employee') failed to log in existing user ${resolvedCreds.email} (${loginRes.status}): ${loginRes.rawText}`,
      );
    }
    return {
      accessToken: loginRes.data.accessToken,
      user: loginRes.data.user,
      credentials: resolvedCreds,
    };
  }

  // Opaque-box tests cannot self-promote to admin/manager via public API; log in with seeded/configured credentials.
  const loginRes = await client.login(resolvedCreds);
  if (loginRes.status !== 200 || !loginRes.data.accessToken) {
    throw new Error(
      `Opaque-box E2E cannot self-promote to "${role}" via public registration. ` +
        `Seeded/configured "${role}" login failed for "${resolvedCreds.email}" (HTTP ${loginRes.status}): ${loginRes.rawText}. ` +
        `Check E2E_${role.toUpperCase()}_EMAIL / E2E_${role.toUpperCase()}_PASSWORD or backend seed data.`,
    );
  }
  if (loginRes.data.user.role !== role) {
    throw new Error(
      `Account "${resolvedCreds.email}" logged in successfully but has role "${loginRes.data.user.role}" instead of expected "${role}".`,
    );
  }
  return {
    accessToken: loginRes.data.accessToken,
    user: loginRes.data.user,
    credentials: resolvedCreds,
  };
}

export async function ensureAuthUsers(
  client: TimeTrackerClient,
  config?: E2EConfig,
  options?: EnsureAuthUsersOptions,
): Promise<EnsureAuthUsersResult> {
  const resolvedConfig = config ?? getE2EConfig();
  const admin = await registerAndPromoteOrLogin(client, 'admin', resolvedConfig.adminCredentials);
  const employee = options?.freshEmployee
    ? await registerUniqueEmployee(client)
    : await registerAndPromoteOrLogin(client, 'employee', resolvedConfig.employeeCredentials);

  if (options?.includeManager) {
    const manager = await registerAndPromoteOrLogin(
      client,
      'manager',
      resolvedConfig.managerCredentials,
    );
    return { admin, employee, manager };
  }

  return { admin, employee };
}

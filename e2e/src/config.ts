import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import type { Credentials } from './types.js';

export type { Credentials } from './types.js';

export interface E2EConfig {
  e2eRoot: string;
  repoRoot: string;
  baseUrl?: string | undefined;
  businessTimezone: string;
  adminCredentials: Credentials;
  managerCredentials: Credentials;
  employeeCredentials: Credentials;
  expiredJwt?: string | undefined;
  requestTimeoutMs: number;
}

export interface LoadConfigOptions {
  env?: NodeJS.ProcessEnv | undefined;
  envFilePath?: string | undefined;
  repoRoot?: string | undefined;
}

const DEFAULT_TIMEZONE = 'Africa/Cairo';
const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

const DEFAULT_ADMIN_CREDENTIALS: Credentials = {
  email: 'admin@orderking.local',
  password: 'Admin1234!',
};

const DEFAULT_MANAGER_CREDENTIALS: Credentials = {
  email: 'manager@orderking.local',
  password: 'Manager1234!',
};

const DEFAULT_EMPLOYEE_CREDENTIALS: Credentials = {
  email: 'employee1@orderking.local',
  password: 'Employee1234!',
};

export function resolveE2ERoot(): string {
  const currentFile = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(currentFile), '..');
}

export function normalizeBaseUrl(rawUrl: string | undefined): string | undefined {
  if (rawUrl === undefined) {
    return undefined;
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  return trimmed.replace(/\/+$/, '');
}

export function parseEnvFile(content: string): Record<string, string> {
  const normalized = content
    .replace(/^\uFEFF/, '')
    .replace(/^(\s*)export\s+([A-Za-z_][A-Za-z0-9_]*\s*=)/gm, '$1$2');
  const parsed = parseEnv(normalized);
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(parsed)) {
    if (typeof value === 'string') {
      result[key] = value;
    }
  }
  return result;
}

function readOptionalEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const raw = fs.readFileSync(filePath, 'utf8');
  return parseEnvFile(raw);
}

function resolveVar(
  key: string,
  procEnv: NodeJS.ProcessEnv,
  fileEnv: Record<string, string>,
): string | undefined {
  const fromProc = procEnv[key];
  if (fromProc !== undefined) {
    return fromProc;
  }
  return fileEnv[key];
}

function resolveNonEmpty(
  key: string,
  procEnv: NodeJS.ProcessEnv,
  fileEnv: Record<string, string>,
  fallback: string,
): string {
  const value = resolveVar(key, procEnv, fileEnv)?.trim();
  return value && value.length > 0 ? value : fallback;
}

function resolveOptionalNonEmpty(
  key: string,
  procEnv: NodeJS.ProcessEnv,
  fileEnv: Record<string, string>,
): string | undefined {
  const value = resolveVar(key, procEnv, fileEnv)?.trim();
  return value && value.length > 0 ? value : undefined;
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined) {
    return fallback;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return fallback;
  }
  const num = Number(trimmed);
  if (!Number.isInteger(num) || num <= 0) {
    throw new Error(`Invalid E2E_REQUEST_TIMEOUT_MS value "${raw}": expected a positive integer.`);
  }
  return num;
}

export function loadE2EConfig(options?: LoadConfigOptions): E2EConfig {
  const e2eRoot = resolveE2ERoot();
  const repoRoot = options?.repoRoot ? path.resolve(options.repoRoot) : path.resolve(e2eRoot, '..');
  const envFilePath = options?.envFilePath ?? path.join(e2eRoot, '.env');
  const procEnv = options?.env ?? process.env;
  const fileEnv = readOptionalEnvFile(envFilePath);

  const baseUrl = normalizeBaseUrl(resolveVar('E2E_BASE_URL', procEnv, fileEnv));
  const businessTimezone = resolveNonEmpty('BUSINESS_TIMEZONE', procEnv, fileEnv, DEFAULT_TIMEZONE);

  const adminCredentials: Credentials = {
    email: resolveNonEmpty('E2E_ADMIN_EMAIL', procEnv, fileEnv, DEFAULT_ADMIN_CREDENTIALS.email),
    password: resolveNonEmpty(
      'E2E_ADMIN_PASSWORD',
      procEnv,
      fileEnv,
      DEFAULT_ADMIN_CREDENTIALS.password,
    ),
  };

  const managerCredentials: Credentials = {
    email: resolveNonEmpty('E2E_MANAGER_EMAIL', procEnv, fileEnv, DEFAULT_MANAGER_CREDENTIALS.email),
    password: resolveNonEmpty(
      'E2E_MANAGER_PASSWORD',
      procEnv,
      fileEnv,
      DEFAULT_MANAGER_CREDENTIALS.password,
    ),
  };

  const employeeCredentials: Credentials = {
    email: resolveNonEmpty(
      'E2E_EMPLOYEE_EMAIL',
      procEnv,
      fileEnv,
      DEFAULT_EMPLOYEE_CREDENTIALS.email,
    ),
    password: resolveNonEmpty(
      'E2E_EMPLOYEE_PASSWORD',
      procEnv,
      fileEnv,
      DEFAULT_EMPLOYEE_CREDENTIALS.password,
    ),
  };

  const expiredJwt = resolveOptionalNonEmpty('E2E_EXPIRED_JWT', procEnv, fileEnv);
  const requestTimeoutMs = parsePositiveInt(
    resolveVar('E2E_REQUEST_TIMEOUT_MS', procEnv, fileEnv),
    DEFAULT_REQUEST_TIMEOUT_MS,
  );

  return {
    e2eRoot,
    repoRoot,
    baseUrl,
    businessTimezone,
    adminCredentials,
    managerCredentials,
    employeeCredentials,
    expiredJwt,
    requestTimeoutMs,
  };
}

export function getE2EConfig(): E2EConfig {
  return loadE2EConfig();
}

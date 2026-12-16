import { z } from 'zod';
import type { ServerMode } from '../domain/types.js';

export interface AppConfig {
  port: number;
  host: string;
  nodeEnv: string;
  logLevel: string;
  timezone: string;
  storageMode: ServerMode;
  corsOrigins: string[];
  authRateLimitMax: number;
  passwordResetRedirectUrl: string;
  supabaseUrl?: string | undefined;
  supabaseAnonKey?: string | undefined;
  supabaseServiceRoleKey?: string | undefined;
  supabaseJwtSecret?: string | undefined;
  supabaseAutoConfirmSignup: boolean;
}

export interface ConfigOverrides {
  mode?: ServerMode | undefined;
  timezone?: string | undefined;
  corsOrigins?: string[] | undefined;
}

const optionalString = z.string().trim().min(1).optional();

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().trim().min(1).default('0.0.0.0'),
  NODE_ENV: z.string().trim().min(1).default('development'),
  LOG_LEVEL: z.string().trim().min(1).default('info'),
  BUSINESS_TIMEZONE: z.string().trim().min(1).default('Africa/Cairo'),
  APP_TIMEZONE: optionalString,
  STORAGE_MODE: z.enum(['memory', 'supabase']).optional(),
  CORS_ALLOWED_ORIGINS: optionalString,
  CORS_ORIGINS: optionalString,
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).optional(),
  PASSWORD_RESET_REDIRECT_URL: z.string().trim().min(1).default('http://localhost:8081/reset-password'),
  SUPABASE_URL: optionalString,
  SUPABASE_ANON_KEY: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  SUPABASE_JWT_SECRET: optionalString,
  SUPABASE_AUTO_CONFIRM_SIGNUP: z.string().trim().optional(),
});

export const MEMORY_JWT_SECRET = 'memory-mode-time-tracker-signing-secret-change-me';

function validateTimezone(timeZone: string): void {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone }).format(new Date());
  } catch {
    throw new Error(`Invalid business time zone: "${timeZone}".`);
  }
}

function parseOrigins(raw: string | undefined): string[] {
  if (raw === undefined) {
    return [];
  }
  return raw
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value.length > 0);
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: ConfigOverrides = {},
): AppConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  const envData = parsed.data;

  const storageMode: ServerMode =
    overrides.mode ?? (envData.STORAGE_MODE === 'supabase' ? 'supabase' : 'memory');
  const timezone = overrides.timezone ?? envData.BUSINESS_TIMEZONE ?? envData.APP_TIMEZONE ?? 'Africa/Cairo';
  validateTimezone(timezone);

  const envOrigins = parseOrigins(envData.CORS_ALLOWED_ORIGINS ?? envData.CORS_ORIGINS);
  const defaultOrigins = [
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:8081',
    'http://127.0.0.1:8081',
  ];
  const corsOrigins =
    overrides.corsOrigins ?? (envOrigins.length > 0 ? envOrigins : defaultOrigins);

  if (storageMode === 'supabase') {
    const missing: string[] = [];
    if (!envData.SUPABASE_URL) missing.push('SUPABASE_URL');
    if (!envData.SUPABASE_ANON_KEY) missing.push('SUPABASE_ANON_KEY');
    if (!envData.SUPABASE_SERVICE_ROLE_KEY) missing.push('SUPABASE_SERVICE_ROLE_KEY');
    if (missing.length > 0) {
      throw new Error(
        `STORAGE_MODE=supabase requires environment variables: ${missing.join(', ')}.`,
      );
    }
    if (envData.NODE_ENV === 'production' && !envData.SUPABASE_JWT_SECRET) {
      throw new Error('Production Supabase mode requires SUPABASE_JWT_SECRET for JWT verification.');
    }
  }

  const jwtSecret =
    storageMode === 'supabase'
      ? envData.SUPABASE_JWT_SECRET
      : envData.SUPABASE_JWT_SECRET ?? MEMORY_JWT_SECRET;

  return {
    port: envData.PORT,
    host: envData.HOST,
    nodeEnv: envData.NODE_ENV,
    logLevel: envData.LOG_LEVEL,
    timezone,
    storageMode,
    corsOrigins,
    authRateLimitMax: envData.AUTH_RATE_LIMIT_MAX ?? (storageMode === 'memory' ? 100_000 : 20),
    passwordResetRedirectUrl: envData.PASSWORD_RESET_REDIRECT_URL,
    supabaseUrl: envData.SUPABASE_URL,
    supabaseAnonKey: envData.SUPABASE_ANON_KEY,
    supabaseServiceRoleKey: envData.SUPABASE_SERVICE_ROLE_KEY,
    supabaseJwtSecret: jwtSecret,
    supabaseAutoConfirmSignup: envData.SUPABASE_AUTO_CONFIRM_SIGNUP !== 'false',
  };
}

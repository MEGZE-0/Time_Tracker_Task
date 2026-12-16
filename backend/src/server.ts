import 'dotenv/config';
import { z } from 'zod';
import { buildApp } from './app.js';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('0.0.0.0'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BUSINESS_TIMEZONE: z.string().min(1).default('Africa/Cairo'),
  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:8081'),
  STORAGE_MODE: z.enum(['memory', 'supabase']).default('memory'),
});

async function start(): Promise<void> {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
    process.exit(1);
  }

  const env = parsed.data;
  const app = await buildApp({
    timezone: env.BUSINESS_TIMEZONE,
    mode: env.STORAGE_MODE,
    corsOrigins: env.CORS_ORIGINS.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    logger: env.NODE_ENV !== 'test',
  });

  try {
    await app.listen({ port: env.PORT, host: env.HOST });
  } catch (err) {
    app.log.error(err);
    process.exit(1);
  }
}

void start();

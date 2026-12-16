import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import swagger from '@fastify/swagger';
import Fastify, { type FastifyError, type FastifyInstance } from 'fastify';
import { createAuthGuards } from './auth/middleware.js';
import { TokenService } from './auth/tokens.js';
import { loadConfig } from './config/env.js';
import { HttpError } from './lib/errors.js';
import { MemoryRepo } from './repositories/memory.js';
import { SupabaseRepo } from './repositories/supabase.js';
import type { Repository } from './repositories/types.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerReportRoutes } from './routes/reports.js';
import { registerShiftRoutes } from './routes/shifts.js';
import { registerTimeEntryRoutes } from './routes/time-entries.js';

export interface BuildAppOptions {
  timezone?: string;
  mode?: 'supabase' | 'memory';
  corsOrigins?: string[];
  logger?: boolean;
  repo?: Repository;
  seedMemory?: boolean;
  swaggerUi?: boolean;
}

const HTTP_STATUS_NAMES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  409: 'Conflict',
  422: 'Unprocessable Entity',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
};

export async function buildApp(options: BuildAppOptions = {}): Promise<FastifyInstance> {
  const config = loadConfig(process.env, {
    mode: options.mode,
    timezone: options.timezone,
    corsOrigins: options.corsOrigins,
  });

  const repo: Repository =
    options.repo ??
    (config.storageMode === 'supabase'
      ? new SupabaseRepo({
          url: config.supabaseUrl!,
          anonKey: config.supabaseAnonKey!,
          serviceRoleKey: config.supabaseServiceRoleKey!,
          passwordResetRedirectUrl: config.passwordResetRedirectUrl,
          autoConfirmSignup: config.supabaseAutoConfirmSignup,
        })
      : new MemoryRepo({
          timezone: config.timezone,
          seed: options.seedMemory ?? true,
        }));

  const tokens = new TokenService(config);
  const guards = createAuthGuards(repo, tokens);

  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 4 * 1024 * 1024,
  });

  await app.register(cors, {
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PATCH'],
  });

  await app.register(multipart, {
    limits: {
      fileSize: 2 * 1024 * 1024,
      files: 1,
    },
  });

  await app.register(rateLimit, {
    global: false,
  });

  await app.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Time Tracker API',
        description: 'OrderKing Egypt Full-Stack Time Tracker REST API',
        version: '1.0.0',
      },
      components: {
        securitySchemes: {
          bearerAuth: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
      },
    },
  });

  if (options.swaggerUi === false) {
    app.get('/docs/json', () => app.swagger());
  } else {
    const { default: swaggerUi } = await import('@fastify/swagger-ui');
    await app.register(swaggerUi, { routePrefix: '/docs' });
  }

  app.setErrorHandler((error: FastifyError | HttpError, _request, reply) => {
    const statusCode =
      error instanceof HttpError
        ? error.statusCode
        : typeof error.statusCode === 'number' && error.statusCode >= 400
          ? error.statusCode
          : 500;
    const errorLabel = HTTP_STATUS_NAMES[statusCode] ?? 'Error';

    if (statusCode >= 500) {
      app.log.error(error);
    }

    return reply.status(statusCode).send({
      statusCode,
      error: errorLabel,
      message: statusCode >= 500 ? 'Internal server error' : error.message,
    });
  });

  app.setNotFoundHandler((request, reply) => {
    return reply.status(404).send({
      statusCode: 404,
      error: 'Not Found',
      message: `Route ${request.method}:${request.url} not found`,
    });
  });

  app.get(
    '/health',
    {
      schema: {
        description: 'Health check endpoint',
        tags: ['System'],
        response: {
          200: {
            type: 'object',
            properties: {
              status: { type: 'string' },
              timestamp: { type: 'string' },
              timezone: { type: 'string' },
              mode: { type: 'string', enum: ['supabase', 'memory'] },
            },
          },
        },
      },
    },
    async () => {
      return {
        status: 'ok',
        timestamp: new Date().toISOString(),
        timezone: config.timezone,
        mode: repo.mode,
      };
    },
  );

  registerAuthRoutes(app, repo, guards, tokens, config);
  registerProfileRoutes(app, repo, guards);
  registerShiftRoutes(app, repo, guards, config.timezone);
  registerTimeEntryRoutes(app, repo, guards, config.timezone);
  registerReportRoutes(app, repo, guards, config.timezone);

  return app;
}

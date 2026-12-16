import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AuthGuards } from '../auth/middleware.js';
import { getAuthUser } from '../auth/middleware.js';
import type { TokenService } from '../auth/tokens.js';
import type { AppConfig } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';
import { emailSchema, nameSchema, parseOrThrow, passwordSchema } from '../lib/validation.js';
import type { Repository } from '../repositories/types.js';

const registerBodySchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: passwordSchema,
});

const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string({ required_error: 'Password is required.' }).min(1, 'Password is required.'),
});

const forgotPasswordBodySchema = z.object({
  email: emailSchema,
});

export function registerAuthRoutes(
  app: FastifyInstance,
  repo: Repository,
  guards: AuthGuards,
  tokens: TokenService,
  config: AppConfig,
): void {
  const rateLimitConfig = {
    rateLimit: {
      max: config.authRateLimitMax,
      timeWindow: '1 minute',
    },
  };

  app.post('/auth/refresh', { config: rateLimitConfig }, async (request) => {
    const { refreshToken } = parseOrThrow(z.object({ refreshToken: z.string().min(1).max(2048) }), request.body);
    const result = await repo.refreshSession?.(refreshToken);
    if (!result?.session) throw unauthorized('Sign in again to sync your attendance.');
    return { ...result.session, user: result.profile };
  });

  app.post(
    '/auth/register',
    {
      config: rateLimitConfig,
      schema: {
        tags: ['Auth'],
        description: 'Register a new employee account (public signup always creates role=employee).',
      },
    },
    async (request, reply) => {
      const body = parseOrThrow(registerBodySchema, request.body);
      const result = await repo.registerAccount({
        name: body.name,
        email: body.email,
        password: body.password,
      });

      const session =
        result.session ??
        (repo.mode === 'memory'
          ? { ...(await tokens.issue(result.profile)), refreshToken: null }
          : null);

      return reply.status(201).send({
        accessToken: session?.accessToken ?? null,
        refreshToken: session?.refreshToken ?? null,
        expiresAt: session?.expiresAt ?? null,
        user: result.profile,
      });
    },
  );

  app.post(
    '/auth/login',
    {
      config: rateLimitConfig,
      schema: {
        tags: ['Auth'],
        description: 'Authenticate with email and password.',
      },
    },
    async (request) => {
      const body = parseOrThrow(loginBodySchema, request.body);
      const result = await repo.loginWithPassword(body.email, body.password);
      if (!result) {
        throw unauthorized('Invalid email or password.');
      }

      const session =
        result.session ??
        (repo.mode === 'memory'
          ? { ...(await tokens.issue(result.profile)), refreshToken: null }
          : null);
      if (!session) {
        throw unauthorized('Invalid email or password.');
      }

      return {
        accessToken: session.accessToken,
        refreshToken: session.refreshToken,
        expiresAt: session.expiresAt,
        user: result.profile,
      };
    },
  );

  app.post(
    '/auth/forgot-password',
    {
      config: rateLimitConfig,
      schema: {
        tags: ['Auth'],
        description: 'Request a Supabase password recovery email.',
      },
    },
    async (request) => {
      const body = parseOrThrow(forgotPasswordBodySchema, request.body);
      await repo.requestPasswordReset(body.email);
      return {
        message: 'If an account exists for this email, a password reset link has been sent.',
      };
    },
  );

  app.get(
    '/auth/me',
    {
      preHandler: guards.requireAuth,
      schema: {
        tags: ['Auth'],
        security: [{ bearerAuth: [] }],
        description: 'Get the authenticated user profile and role.',
      },
    },
    async (request) => {
      const user = getAuthUser(request);
      return { user };
    },
  );
}

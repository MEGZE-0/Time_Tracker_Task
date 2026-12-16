import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import type { Profile, Role } from '../domain/types.js';
import type { Repository } from '../repositories/types.js';
import { forbidden, unauthorized } from '../lib/errors.js';
import type { TokenService } from './tokens.js';

export interface AuthGuards {
  authenticate: preHandlerHookHandler;
  requireRoles: (...roles: Role[]) => preHandlerHookHandler;
  requireAdmin: preHandlerHookHandler[];
  requireAuth: preHandlerHookHandler[];
}

const BEARER_PATTERN = /^Bearer\s+([A-Za-z0-9\-_.~+/]+=*)$/i;

export function createAuthGuards(repo: Repository, tokens: TokenService): AuthGuards {
  const authenticate: preHandlerHookHandler = async (request: FastifyRequest, _reply: FastifyReply) => {
    const header = request.headers.authorization;
    if (typeof header !== 'string' || header.trim().length === 0) {
      throw unauthorized('Authentication required.');
    }
    const match = BEARER_PATTERN.exec(header.trim());
    const token = match?.[1];
    if (!token) {
      throw unauthorized('Authorization header must use the Bearer scheme.');
    }
    const verified = await tokens.verify(token);
    const profile = await repo.findProfileById(verified.sub);
    if (!profile) {
      throw unauthorized('Account no longer exists.');
    }
    request.authUser = profile;
  };

  const requireRoles = (...roles: Role[]): preHandlerHookHandler => {
    return async (request: FastifyRequest, _reply: FastifyReply) => {
      const user = request.authUser;
      if (!user) {
        throw unauthorized('Authentication required.');
      }
      if (!roles.includes(user.role)) {
        throw forbidden('You do not have permission to perform this action.');
      }
    };
  };

  return {
    authenticate,
    requireRoles,
    requireAdmin: [authenticate, requireRoles('admin', 'manager')],
    requireAuth: [authenticate],
  };
}

export function getAuthUser(request: FastifyRequest): Profile {
  if (!request.authUser) {
    throw unauthorized('Authentication required.');
  }
  return request.authUser;
}

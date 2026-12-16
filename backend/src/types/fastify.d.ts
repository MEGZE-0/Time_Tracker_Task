import type { Profile } from '../domain/types.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser: Profile | null;
  }
}

export {};

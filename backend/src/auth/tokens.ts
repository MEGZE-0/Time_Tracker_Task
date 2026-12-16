import { randomUUID } from 'node:crypto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  createRemoteJWKSet,
  decodeProtectedHeader,
  jwtVerify,
  SignJWT,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';
import type { Profile } from '../domain/types.js';
import type { AppConfig } from '../config/env.js';
import { MEMORY_JWT_SECRET } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';

export interface IssuedToken {
  accessToken: string;
  expiresAt: number;
}

export interface VerifiedToken {
  sub: string;
  exp: number;
  payload: JWTPayload;
}

const TOKEN_TTL_SECONDS = 3600;
const ASYMMETRIC_ALGORITHMS = ['ES256', 'RS256', 'EdDSA', 'PS256'] as const;

export class TokenService {
  private readonly hmacKey: Uint8Array | null;
  private readonly jwks: JWTVerifyGetKey | null;
  private readonly supabase: SupabaseClient | null;
  private readonly mode: 'memory' | 'supabase';

  public constructor(config: AppConfig) {
    const secret = config.supabaseJwtSecret ??
      (config.storageMode === 'memory' ? MEMORY_JWT_SECRET : undefined);
    this.hmacKey = secret ? new TextEncoder().encode(secret) : null;
    this.mode = config.storageMode;
    this.supabase = config.storageMode === 'supabase' && config.supabaseUrl && config.supabaseAnonKey
      ? createClient(config.supabaseUrl, config.supabaseAnonKey, {
        auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      })
      : null;
    this.jwks =
      config.storageMode === 'supabase' && config.supabaseUrl
        ? createRemoteJWKSet(new URL(`${config.supabaseUrl.replace(/\/+$/, '')}/auth/v1/.well-known/jwks.json`))
        : null;
  }

  /** Issues a signed HS256 JWT for the local in-memory identity provider. */
  public async issue(profile: Profile): Promise<IssuedToken> {
    if (this.mode !== 'memory' || !this.hmacKey) {
      throw new Error('Local access tokens can only be issued in memory mode.');
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresAt = nowSec + TOKEN_TTL_SECONDS;
    const accessToken = await new SignJWT({ email: profile.email, role: profile.role, type: 'access' })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(profile.id)
      .setIssuedAt(nowSec)
      .setExpirationTime(expiresAt)
      .setJti(randomUUID())
      .sign(this.hmacKey);
    return { accessToken, expiresAt };
  }

  public async verify(token: string): Promise<VerifiedToken> {
    const segments = token.split('.');
    if (segments.length !== 3 || segments.some((segment) => segment.length === 0)) {
      throw unauthorized('Invalid or expired access token.');
    }

    let alg: string;
    try {
      const header = decodeProtectedHeader(token);
      if (typeof header.alg !== 'string' || header.alg.toLowerCase() === 'none') {
        throw new Error('Unsupported algorithm');
      }
      alg = header.alg;
    } catch {
      throw unauthorized('Invalid or expired access token.');
    }

    try {
      let payload: JWTPayload;
      if (alg === 'HS256' && this.hmacKey) {
        const result = await jwtVerify(token, this.hmacKey, { algorithms: ['HS256'] });
        payload = result.payload;
      } else if (alg === 'HS256' && this.supabase) {
        const { data, error } = await this.supabase.auth.getClaims(token);
        if (error || !data?.claims) throw new Error('Supabase token verification failed');
        payload = data.claims;
      } else if (
        this.mode === 'supabase' &&
        this.jwks !== null &&
        (ASYMMETRIC_ALGORITHMS as readonly string[]).includes(alg)
      ) {
        const result = await jwtVerify(token, this.jwks, { algorithms: [...ASYMMETRIC_ALGORITHMS] });
        payload = result.payload;
      } else {
        throw new Error('Unsupported algorithm');
      }

      if (typeof payload.sub !== 'string' || payload.sub.length === 0) {
        throw new Error('Missing subject');
      }
      if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000)) {
        throw new Error('Token expired');
      }
      return { sub: payload.sub, exp: payload.exp, payload };
    } catch {
      throw unauthorized('Invalid or expired access token.');
    }
  }
}

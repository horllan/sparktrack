import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Logger,
  Injectable,
  Optional,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { JWTVerifyGetKey } from 'jose';
import { accessQueries, apiKeyQueries } from '@sparktrack/db';
import type { Kysely } from 'kysely';
import type { SparkTrackDatabase } from '@sparktrack/db';
import { KYSELY } from '../database/database.module';
import { UpstashRedisService } from '../cache/upstash-redis.service';
import {
  ALLOW_ENDED_SESSION,
  KEEP_ENDED_DAYS,
  PASSIVE_HEADER,
  SESSION_KEEPALIVE,
  SessionExpiredException,
  authTimeFromClaims,
  checkSession,
  pgSessionStore,
  sessionHeaderValues,
  sessionLimitsFromEnv,
  type SessionClaims,
  type SessionLimits,
  type SessionStore,
} from './sessions';

export type Role = 'LEARNER' | 'PARENT' | 'MENTOR' | 'SCHOOL_ADMIN' | 'ORG_PARTNER' | 'SUPER_ADMIN';
export interface AuthUser {
  id: string;
  role: Role;
  organisationId: string | null;
  apiKeyId?: string;
  apiKeyScopes?: string[];
}

export const IS_PUBLIC = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC, true);
export const ALLOW_UNPROVISIONED_LEARNER = 'allowUnprovisionedLearner';
export const AllowUnprovisionedLearner = () => SetMetadata(ALLOW_UNPROVISIONED_LEARNER, true);
export const ROLES_KEY = 'roles';
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);
export const SCOPES_KEY = 'apiKeyScopes';
export const Scopes = (...scopes: string[]) => SetMetadata(SCOPES_KEY, scopes);
export const CurrentUser = createParamDecorator((_d, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest().user);

/**
 * Global guard: verifies the Supabase access token (JWKS if SUPABASE_JWKS_URL is set, otherwise the HS256
 * secret), then resolves the caller from core.users. Deny-by-default; opt out with @Public().
 */
@Injectable()
export class AuthGuard implements CanActivate {
  private jwks: JWTVerifyGetKey | null = null;
  private cache = new Map<string, { user: AuthUser; exp: number }>();
  private sessions: { store: SessionStore; limits: SessionLimits } | null = null;
  private lastPrune = 0;
  private recentlyRevoked = new Set<string>();
  private readonly log = new Logger('AuthGuard');

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ConfigService) private readonly config: ConfigService,
    @Inject(KYSELY) private readonly db: Kysely<SparkTrackDatabase>,
    @Optional() @Inject(UpstashRedisService) private readonly redis?: UpstashRedisService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers['authorization'];
    const apiKeyHeader: string | undefined = req.headers['x-api-key'];
    const rawApiKey =
      typeof apiKeyHeader === 'string' && apiKeyHeader.startsWith('spk_live_')
        ? apiKeyHeader.trim()
        : header?.startsWith('Bearer spk_live_')
          ? header.slice(7).trim()
          : null;

    if (rawApiKey) {
      const verifiedKey = await apiKeyQueries.verifyKey(this.db, rawApiKey);
      if (!verifiedKey) throw new UnauthorizedException('Invalid or revoked API key');

      if (this.redis) {
        const rl = await this.redis.checkRateLimit(
          `sparktrack:rl:apikey:${verifiedKey.keyId}`,
          verifiedKey.rateLimitPerMinute,
          60,
        );
        if (!rl.allowed) {
          throw new HttpException(
            `API key rate limit exceeded (${verifiedKey.rateLimitPerMinute} req/min).`,
            HttpStatus.TOO_MANY_REQUESTS,
          );
        }
      }

      const requiredScopes = this.reflector.getAllAndOverride<string[]>(SCOPES_KEY, [
        ctx.getHandler(),
        ctx.getClass(),
      ]);
      if (requiredScopes?.length) {
        const hasAll = requiredScopes.every((s) => verifiedKey.scopes.includes(s));
        if (!hasAll) {
          throw new ForbiddenException(
            `API key missing required scope(s): ${requiredScopes.join(', ')}`,
          );
        }
      }

      const user: AuthUser = {
        id: verifiedKey.userId,
        role: verifiedKey.role as Role,
        organisationId: verifiedKey.organisationId,
        apiKeyId: verifiedKey.keyId,
        apiKeyScopes: verifiedKey.scopes,
      };
      req.user = user;
      const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
      if (roles?.length && !roles.includes(user.role) && user.role !== 'SUPER_ADMIN') throw new ForbiddenException();
      return true;
    }

    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException();
    const accessToken = header.slice(7);
    const claims = await this.verify(accessToken);
    const sub = claims.sub as string;

    const hit = this.cache.get(sub);
    let user = hit && hit.exp > Date.now() ? hit.user : null;
    if (!user) {
      const row = await accessQueries.userById(this.db, sub);
      if (!row) {
        const mayProvision = this.reflector.getAllAndOverride<boolean>(ALLOW_UNPROVISIONED_LEARNER, [ctx.getHandler(), ctx.getClass()]);
        if (!mayProvision) throw new UnauthorizedException();
        user = { id: sub, role: 'LEARNER', organisationId: null };
      } else {
        if (!row.is_active) throw new UnauthorizedException();
        user = { id: row.id, role: row.role as Role, organisationId: row.organisation_id };
        this.cache.set(sub, { user, exp: Date.now() + 2_000 });
      }
    }
    req.user = user;
    await this.enforceSession(ctx, req, accessToken, {
      sessionId: typeof claims.session_id === 'string' ? claims.session_id : null,
      userId: user.id,
      role: user.role,
      authTime: authTimeFromClaims(claims),
    });

    const roles = this.reflector.getAllAndOverride<Role[]>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.includes(user.role) && user.role !== 'SUPER_ADMIN') throw new ForbiddenException();
    return true;
  }

  /** Injected in tests; otherwise built from the database and SESSION_* config on first use. */
  useSessionStore(store: SessionStore, limits: SessionLimits) {
    this.sessions = { store, limits };
  }

  private sessionContext() {
    this.sessions ??= { store: pgSessionStore(this.db), limits: sessionLimitsFromEnv((k) => this.config.get(k)) };
    return this.sessions;
  }

  /**
   * Idle and absolute session limits (see sessions.ts). Sets x-session-idle-in / x-session-expires-in
   * so the web app can warn before the idle limit. Requests marked `x-session-passive: 1` (background
   * polling while nobody uses the page) do not count as activity.
   */
  private async enforceSession(ctx: ExecutionContext, req: any, accessToken: string, claims: SessionClaims) {
    req.sessionClaims = claims;
    if (this.reflector.getAllAndOverride<boolean>(ALLOW_ENDED_SESSION, [ctx.getHandler(), ctx.getClass()])) return;
    const { store, limits } = this.sessionContext();
    const keepalive = !!this.reflector.getAllAndOverride<boolean>(SESSION_KEEPALIVE, [ctx.getHandler(), ctx.getClass()]);
    const passive = !keepalive && req.headers?.[PASSIVE_HEADER] === '1';
    try {
      const info = await checkSession(store, limits, claims, { passive, force: keepalive });
      req.session = info;
      const res = ctx.switchToHttp().getResponse();
      for (const [k, v] of Object.entries(sessionHeaderValues(info))) {
        if (typeof res?.header === 'function') res.header(k, v);
        else if (typeof res?.setHeader === 'function') res.setHeader(k, v);
      }
    } catch (err) {
      if (!(err instanceof SessionExpiredException)) throw err;
      if (!limits.enforce) {
        this.log.warn(`session ${err.reason} not enforced (SESSION_ENFORCEMENT=off)`);
        return;
      }
      if ((err.reason === 'idle' || err.reason === 'absolute') && claims.sessionId) this.endSupabaseSession(claims.sessionId, accessToken);
      throw err;
    } finally {
      this.maybePrune(store);
    }
  }

  /** Best effort: also end the Supabase sign-in, so its refresh token cannot be used again. */
  private endSupabaseSession(sessionId: string, accessToken: string) {
    if (this.recentlyRevoked.has(sessionId)) return;
    if (this.recentlyRevoked.size > 1000) this.recentlyRevoked.clear();
    this.recentlyRevoked.add(sessionId);
    const url = this.config.get<string>('NEXT_PUBLIC_SUPABASE_URL')?.trim().replace(/\/+$/, '');
    const apikey = (this.config.get<string>('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY') ?? this.config.get<string>('NEXT_PUBLIC_SUPABASE_ANON_KEY'))?.trim();
    if (!url || !apikey || !/^https:\/\//.test(url)) return;
    fetch(`${url}/auth/v1/logout?scope=local`, {
      method: 'POST',
      headers: { apikey, authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => undefined);
  }

  /** Deletes session rows that ended long ago, at most once an hour per process. */
  private maybePrune(store: SessionStore) {
    const now = Date.now();
    if (now - this.lastPrune < 3600_000) return;
    this.lastPrune = now;
    store.prune(new Date(now - KEEP_ENDED_DAYS * 86400_000)).catch(() => undefined);
  }

  private async verify(token: string): Promise<Record<string, unknown> & { sub: string }> {
    try {
      const jwksUrl = this.config.get<string>('SUPABASE_JWKS_URL');
      const issuer = this.config.get<string>('SUPABASE_JWT_ISSUER');
      const opts = { audience: 'authenticated', ...(issuer ? { issuer } : {}) };
      if (jwksUrl) {
        this.jwks ??= createRemoteJWKSet(new URL(jwksUrl));
        const { payload } = await jwtVerify(token, this.jwks, opts);
        if (!payload.sub) throw new Error('no sub');
        return payload as Record<string, unknown> & { sub: string };
      }
      const secret = new TextEncoder().encode(this.config.getOrThrow<string>('SUPABASE_JWT_SECRET'));
      const { payload } = await jwtVerify(token, secret, { ...opts, algorithms: ['HS256'] });
      if (!payload.sub) throw new Error('no sub');
      return payload as Record<string, unknown> & { sub: string };
    } catch {
      throw new UnauthorizedException();
    }
  }
}

/** Object-level authorisation, delegated to the DB function that also backs RLS (single source of truth). */
@Injectable()
export class LearnerAccessService {
  constructor(@Inject(KYSELY) private readonly db: Kysely<SparkTrackDatabase>) {}
  async assertCanAccess(user: AuthUser, learnerId: string) {
    if (!(await accessQueries.canAccessLearner(this.db, user.id, learnerId))) throw new ForbiddenException();
  }
}

import { HttpException, HttpStatus, SetMetadata } from '@nestjs/common';
import { sql, type Kysely } from 'kysely';

/**
 * Session timeouts for Supabase sign-ins.
 *
 * Supabase keeps a browser signed in with refresh tokens until it signs out, so the API enforces
 * an idle (sliding) limit and an absolute limit itself, one `core.app_sessions` row per Supabase
 * sign-in (the access token's `session_id` claim). Refreshing the access token keeps the same
 * `session_id`, so neither limit can be escaped by refreshing.
 */

export interface SessionPolicy {
  idleSeconds: number;
  maxSeconds: number;
}
export interface SessionLimits {
  /** Staff: school admins, partners, mentors and platform admins. */
  staff: SessionPolicy;
  /** Learners and parents. */
  member: SessionPolicy;
  enforce: boolean;
  touchEverySeconds: number;
}

export const DEFAULT_SESSION_LIMITS: SessionLimits = {
  staff: { idleSeconds: 30 * 60, maxSeconds: 12 * 3600 },
  member: { idleSeconds: 60 * 60, maxSeconds: 24 * 3600 },
  enforce: true,
  touchEverySeconds: 30,
};

const STAFF_ROLES = new Set(['SCHOOL_ADMIN', 'ORG_PARTNER', 'SUPER_ADMIN', 'MENTOR']);
export const policyFor = (limits: SessionLimits, role: string): SessionPolicy =>
  STAFF_ROLES.has(role) ? limits.staff : limits.member;

function positive(raw: unknown, unit: number): number | null {
  const n = Number(raw);
  return raw !== undefined && raw !== null && raw !== '' && Number.isFinite(n) && n > 0 ? Math.round(n * unit) : null;
}

function policyFromEnv(get: (k: string) => unknown, prefix: string, fallback: SessionPolicy): SessionPolicy {
  const maxSeconds = positive(get(`${prefix}_MAX_HOURS`), 3600) ?? fallback.maxSeconds;
  const idleSeconds = Math.max(60, Math.min(positive(get(`${prefix}_IDLE_MINUTES`), 60) ?? fallback.idleSeconds, maxSeconds));
  return { idleSeconds, maxSeconds };
}

/**
 * SESSION_STAFF_IDLE_MINUTES / SESSION_STAFF_MAX_HOURS, SESSION_MEMBER_IDLE_MINUTES /
 * SESSION_MEMBER_MAX_HOURS. SESSION_ENFORCEMENT=off is an emergency switch (fix forward instead of
 * rolling back): sessions are still recorded but never refused.
 */
export function sessionLimitsFromEnv(get: (k: string) => unknown): SessionLimits {
  return {
    staff: policyFromEnv(get, 'SESSION_STAFF', DEFAULT_SESSION_LIMITS.staff),
    member: policyFromEnv(get, 'SESSION_MEMBER', DEFAULT_SESSION_LIMITS.member),
    enforce: String(get('SESSION_ENFORCEMENT') ?? '').trim().toLowerCase() !== 'off',
    touchEverySeconds: DEFAULT_SESSION_LIMITS.touchEverySeconds,
  };
}

export interface SessionRow {
  session_id: string;
  user_id: string;
  role: string;
  last_seen_at: Date;
  idle_seconds: number;
  expires_at: Date;
  revoked_at: Date | null;
}

export type SessionEndReason = 'idle' | 'absolute' | 'revoked' | 'missing' | 'mismatch';
export type SessionState =
  | { ok: true; idleEndsAt: number; expiresAt: number; needsTouch: boolean }
  | { ok: false; reason: SessionEndReason };

/** Pure: is this session row live at `nowMs`? */
export function sessionState(row: SessionRow | null | undefined, nowMs: number, touchEverySeconds = 30): SessionState {
  if (!row) return { ok: false, reason: 'missing' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };
  const expiresAt = new Date(row.expires_at).getTime();
  const lastSeen = new Date(row.last_seen_at).getTime();
  if (nowMs >= expiresAt) return { ok: false, reason: 'absolute' };
  const idleEndsAt = Math.min(lastSeen + row.idle_seconds * 1000, expiresAt);
  if (nowMs >= idleEndsAt) return { ok: false, reason: 'idle' };
  return { ok: true, idleEndsAt, expiresAt, needsTouch: nowMs - lastSeen >= touchEverySeconds * 1000 };
}

/** 401 with a machine-readable code the web app recognises. */
export class SessionExpiredException extends HttpException {
  constructor(readonly reason: SessionEndReason) {
    const ended = reason === 'revoked';
    super(
      {
        statusCode: 401,
        code: ended ? 'SESSION_ENDED' : 'SESSION_EXPIRED',
        reason,
        message: ended ? 'You signed out. Please sign in again.' : 'Your session expired, please sign in again.',
      },
      HttpStatus.UNAUTHORIZED,
    );
  }
}

export interface SessionStore {
  get(sessionId: string): Promise<SessionRow | null>;
  /** Inserts if absent; returns the row now stored (a concurrent insert wins). */
  create(row: SessionRow & { created_at: Date }): Promise<SessionRow>;
  touch(sessionId: string, at: Date): Promise<void>;
  revoke(sessionId: string, reason: string, at: Date): Promise<void>;
  revokeAllFor(userId: string, reason: string, at: Date): Promise<void>;
  prune(endedBefore: Date): Promise<number>;
}

export function pgSessionStore(db: Kysely<any>): SessionStore {
  const cols = sql`session_id, user_id, role, last_seen_at, idle_seconds, expires_at, revoked_at`;
  return {
    async get(id) {
      const r = await sql<SessionRow>`SELECT ${cols} FROM core.app_sessions WHERE session_id = ${id}::uuid`.execute(db);
      return r.rows[0] ?? null;
    },
    async create(row) {
      await sql`
        INSERT INTO core.app_sessions (session_id, user_id, role, created_at, last_seen_at, idle_seconds, expires_at)
        VALUES (${row.session_id}::uuid, ${row.user_id}::uuid, ${row.role}, ${row.created_at}, ${row.last_seen_at}, ${row.idle_seconds}, ${row.expires_at})
        ON CONFLICT (session_id) DO NOTHING`.execute(db);
      return (await this.get(row.session_id)) ?? row;
    },
    async touch(id, at) {
      await sql`UPDATE core.app_sessions SET last_seen_at = ${at} WHERE session_id = ${id}::uuid AND revoked_at IS NULL AND last_seen_at < ${at}`.execute(db);
    },
    async revoke(id, reason, at) {
      await sql`UPDATE core.app_sessions SET revoked_at = ${at}, revoked_reason = ${reason} WHERE session_id = ${id}::uuid AND revoked_at IS NULL`.execute(db);
    },
    async revokeAllFor(userId, reason, at) {
      await sql`UPDATE core.app_sessions SET revoked_at = ${at}, revoked_reason = ${reason} WHERE user_id = ${userId}::uuid AND revoked_at IS NULL`.execute(db);
    },
    async prune(before) {
      const r = await sql`DELETE FROM core.app_sessions WHERE expires_at < ${before}`.execute(db);
      return Number(r.numAffectedRows ?? 0);
    },
  };
}

export interface SessionClaims {
  sessionId: string | null;
  userId: string;
  role: string;
  /** When the person actually signed in (latest `amr` timestamp), in ms; the absolute limit counts from here. */
  authTime?: number | null;
}
export interface SessionInfo {
  sessionId: string;
  idleEndsAt: number;
  expiresAt: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Ended sessions are kept this long (a sign-in older than the absolute limit is refused anyway). */
export const KEEP_ENDED_DAYS = 30;

/** Latest authentication time from a Supabase access token's `amr` claim, in ms. */
export function authTimeFromClaims(payload: Record<string, unknown>): number | null {
  const amr = payload.amr;
  if (!Array.isArray(amr)) return null;
  let latest = 0;
  for (const m of amr) {
    const t = Number((m as { timestamp?: unknown })?.timestamp);
    if (Number.isFinite(t) && t > latest) latest = t;
  }
  return latest > 0 ? latest * 1000 : null;
}

/**
 * Checks (and, unless passive, records activity on) the session behind an access token.
 * `force` records activity even inside the 30-second write throttle (keepalive).
 */
export async function checkSession(
  store: SessionStore,
  limits: SessionLimits,
  claims: SessionClaims,
  opts: { passive?: boolean; force?: boolean; now?: number } = {},
): Promise<SessionInfo> {
  const now = opts.now ?? Date.now();
  if (!claims.sessionId || !UUID.test(claims.sessionId)) throw new SessionExpiredException('missing');
  let row = await store.get(claims.sessionId);
  if (!row) {
    // First time the API sees this sign-in: the absolute limit counts from the sign-in itself (so a
    // sign-in older than the limit is refused), the idle limit from now.
    const policy = policyFor(limits, claims.role);
    const start = claims.authTime && claims.authTime > 0 && claims.authTime <= now ? claims.authTime : now;
    row = await store.create({
      session_id: claims.sessionId,
      user_id: claims.userId,
      role: claims.role,
      created_at: new Date(start),
      last_seen_at: new Date(now),
      idle_seconds: policy.idleSeconds,
      expires_at: new Date(start + policy.maxSeconds * 1000),
      revoked_at: null,
    });
  }
  if (row.user_id !== claims.userId) throw new SessionExpiredException('mismatch');
  const state = sessionState(row, now, limits.touchEverySeconds);
  if (!state.ok) throw new SessionExpiredException(state.reason);
  if (!opts.passive && (state.needsTouch || opts.force)) {
    await store.touch(claims.sessionId, new Date(now));
    return { sessionId: claims.sessionId, idleEndsAt: Math.min(now + row.idle_seconds * 1000, state.expiresAt), expiresAt: state.expiresAt };
  }
  return { sessionId: claims.sessionId, idleEndsAt: state.idleEndsAt, expiresAt: state.expiresAt };
}

export const SESSION_HEADERS = { idleIn: 'x-session-idle-in', expiresIn: 'x-session-expires-in' } as const;
export const PASSIVE_HEADER = 'x-session-passive';

/** Seconds left, so a browser with a wrong clock still counts down correctly. */
export function sessionHeaderValues(info: SessionInfo, now = Date.now()): Record<string, string> {
  return {
    [SESSION_HEADERS.idleIn]: String(Math.max(0, Math.floor((info.idleEndsAt - now) / 1000))),
    [SESSION_HEADERS.expiresIn]: String(Math.max(0, Math.floor((info.expiresAt - now) / 1000))),
  };
}

/** Route may be reached with an ended session (sign-out must always work). */
export const ALLOW_ENDED_SESSION = 'allowEndedSession';
export const AllowEndedSession = () => SetMetadata(ALLOW_ENDED_SESSION, true);
/** Route reports session state without counting as activity. */
export const SESSION_KEEPALIVE = 'sessionKeepalive';
export const SessionKeepalive = () => SetMetadata(SESSION_KEEPALIVE, true);

import { describe, expect, it, vi, afterEach } from 'vitest';
import { Reflector } from '@nestjs/core';
import { SignJWT } from 'jose';
import type { ExecutionContext } from '@nestjs/common';
import { AuthGuard } from './auth.guard';
import {
  ALLOW_ENDED_SESSION,
  DEFAULT_SESSION_LIMITS,
  SESSION_KEEPALIVE,
  SessionExpiredException,
  authTimeFromClaims,
  checkSession,
  policyFor,
  sessionHeaderValues,
  sessionLimitsFromEnv,
  sessionState,
  type SessionRow,
  type SessionStore,
} from './sessions';

function memoryStore() {
  const rows = new Map<string, SessionRow & { created_at: Date }>();
  const store: SessionStore & { rows: typeof rows } = {
    rows,
    async get(id) { const r = rows.get(id); return r ? { ...r } : null; },
    async create(r) { if (!rows.has(r.session_id)) rows.set(r.session_id, { ...r }); return { ...rows.get(r.session_id)! }; },
    async touch(id, at) { const r = rows.get(id); if (r && !r.revoked_at && r.last_seen_at < at) r.last_seen_at = at; },
    async revoke(id, reason, at) { const r = rows.get(id); if (r && !r.revoked_at) { r.revoked_at = at; r.revoked_reason = reason; } },
    async revokeAllFor(userId, reason, at) { for (const r of rows.values()) if (r.user_id === userId && !r.revoked_at) { r.revoked_at = at; r.revoked_reason = reason; } },
    async replaceOthers(userId, keepId, startedBy, at) {
      let newer = 0;
      for (const r of rows.values()) {
        if (r.user_id !== userId || r.session_id === keepId || r.revoked_at) continue;
        if (r.created_at > startedBy) { if (r.expires_at > at) newer++; } else { r.revoked_at = at; r.revoked_reason = 'replaced'; }
      }
      return { newer };
    },
    async prune(before) { let n = 0; for (const [k, r] of rows) if (r.expires_at < before) { rows.delete(k); n++; } return n; },
  };
  return store;
}

const T0 = Date.parse('2026-12-05T08:00:00Z');
const SID = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const MIN = 60_000;
const HOUR = 60 * MIN;
const learner = { sessionId: SID, userId: USER, role: 'LEARNER' };
const admin = { sessionId: SID, userId: USER, role: 'SCHOOL_ADMIN' };
const L = DEFAULT_SESSION_LIMITS;

describe('session limits', () => {
  it('defaults: privileged 15 min / 4 h, mentors 20 min / 8 h, learners and parents 60 min / 24 h', () => {
    for (const r of ['SUPER_ADMIN', 'SCHOOL_ADMIN', 'ORG_PARTNER']) expect(policyFor(L, r)).toEqual({ idleSeconds: 900, maxSeconds: 14400 });
    expect(policyFor(L, 'MENTOR')).toEqual({ idleSeconds: 1200, maxSeconds: 28800 });
    expect(policyFor(L, 'PARENT')).toEqual({ idleSeconds: 3600, maxSeconds: 86400 });
    expect(policyFor(L, 'LEARNER')).toEqual({ idleSeconds: 3600, maxSeconds: 86400 });
  });
  it('reads env vars, ignores bad values, caps idle at the max and has an off switch', () => {
    const env: Record<string, string> = { SESSION_STAFF_IDLE_MINUTES: '15', SESSION_STAFF_MAX_HOURS: '8', SESSION_MEMBER_IDLE_MINUTES: 'x', SESSION_MEMBER_MAX_HOURS: '0' };
    const l = sessionLimitsFromEnv((k) => env[k]);
    expect(l.staff).toEqual({ idleSeconds: 900, maxSeconds: 28800 });
    expect(l.member).toEqual(L.member);
    expect(l.privileged).toEqual(L.privileged);
    expect(sessionLimitsFromEnv((k) => ({ SESSION_PRIVILEGED_IDLE_MINUTES: '10', SESSION_PRIVILEGED_MAX_HOURS: '2' } as Record<string, string>)[k]).privileged).toEqual({ idleSeconds: 600, maxSeconds: 7200 });
    expect(l.oneDevice).toBe(true);
    expect(sessionLimitsFromEnv((k) => (k === 'SESSION_ONE_DEVICE' ? 'off' : undefined)).oneDevice).toBe(false);
    expect(l.enforce).toBe(true);
    expect(sessionLimitsFromEnv((k) => ({ SESSION_STAFF_IDLE_MINUTES: '600', SESSION_STAFF_MAX_HOURS: '2' } as Record<string, string>)[k]).staff.idleSeconds).toBe(7200);
    expect(sessionLimitsFromEnv((k) => (k === 'SESSION_ENFORCEMENT' ? 'off' : undefined)).enforce).toBe(false);
  });
  it('reads the sign-in time from the amr claim', () => {
    expect(authTimeFromClaims({ amr: [{ method: 'password', timestamp: 1700000000 }, { method: 'otp', timestamp: 1700000100 }] })).toBe(1700000100_000);
    expect(authTimeFromClaims({})).toBeNull();
  });
});

describe('sessionState', () => {
  const row = (o: Partial<SessionRow> = {}): SessionRow => ({
    session_id: SID, user_id: USER, role: 'LEARNER', last_seen_at: new Date(T0), idle_seconds: 1800,
    expires_at: new Date(T0 + 10 * HOUR), revoked_at: null, ...o,
  });
  it('is live inside both limits and ends at either', () => {
    expect(sessionState(row(), T0 + MIN)).toMatchObject({ ok: true, idleEndsAt: T0 + 30 * MIN, needsTouch: true });
    expect(sessionState(row(), T0 + 30 * MIN)).toEqual({ ok: false, reason: 'idle' });
    expect(sessionState(row({ last_seen_at: new Date(T0 + 10 * HOUR - 1) }), T0 + 10 * HOUR)).toEqual({ ok: false, reason: 'absolute' });
    expect(sessionState(row({ revoked_at: new Date(T0) }), T0 + 1)).toEqual({ ok: false, reason: 'revoked' });
    expect(sessionState(null, T0)).toEqual({ ok: false, reason: 'missing' });
  });
});

describe('checkSession over time', () => {
  it('idle expiry: a school admin is signed out after 15 minutes without use', async () => {
    const store = memoryStore();
    await checkSession(store, L, admin, { now: T0 });
    await expect(checkSession(store, L, admin, { now: T0 + 14 * MIN, passive: true })).resolves.toBeTruthy();
    await expect(checkSession(store, L, admin, { now: T0 + 15 * MIN })).rejects.toMatchObject({ reason: 'idle' });
  });

  it('a 401 says SESSION_EXPIRED', async () => {
    const store = memoryStore();
    await checkSession(store, L, admin, { now: T0 });
    const err = await checkSession(store, L, admin, { now: T0 + HOUR }).catch((e) => e);
    expect(err).toBeInstanceOf(SessionExpiredException);
    expect(err.getStatus()).toBe(401);
    expect(err.getResponse()).toMatchObject({ code: 'SESSION_EXPIRED' });
  });

  it('keepalive extends the idle limit but never the absolute one', async () => {
    const store = memoryStore();
    const first = await checkSession(store, L, admin, { now: T0 });
    expect(first.expiresAt).toBe(T0 + 4 * HOUR);
    for (let t = 10 * MIN; t < 4 * HOUR; t += 10 * MIN) {
      const info = await checkSession(store, L, admin, { now: T0 + t, force: true });
      expect(info.expiresAt).toBe(T0 + 4 * HOUR);
      expect(info.idleEndsAt).toBe(Math.min(T0 + t + 15 * MIN, T0 + 4 * HOUR));
    }
    await expect(checkSession(store, L, admin, { now: T0 + 4 * HOUR, force: true })).rejects.toMatchObject({ reason: 'absolute' });
  });

  it('background polling (passive) does not count as activity', async () => {
    const store = memoryStore();
    await checkSession(store, L, learner, { now: T0 });
    for (let t = 10; t < 60; t += 10) await checkSession(store, L, learner, { now: T0 + t * MIN, passive: true });
    await expect(checkSession(store, L, learner, { now: T0 + 60 * MIN, passive: true })).rejects.toMatchObject({ reason: 'idle' });
  });

  it('writes activity at most every 30 seconds', async () => {
    const store = memoryStore();
    const touch = vi.spyOn(store, 'touch');
    await checkSession(store, L, learner, { now: T0 });
    await checkSession(store, L, learner, { now: T0 + 10_000 });
    expect(touch).not.toHaveBeenCalled();
    await checkSession(store, L, learner, { now: T0 + 31_000 });
    expect(touch).toHaveBeenCalledTimes(1);
  });

  it('counts the absolute limit from the sign-in itself', async () => {
    const store = memoryStore();
    const info = await checkSession(store, L, { ...learner, authTime: T0 - 20 * HOUR }, { now: T0 });
    expect(info.expiresAt).toBe(T0 + 4 * HOUR);
    const old = memoryStore();
    await expect(checkSession(old, L, { ...learner, authTime: T0 - 25 * HOUR }, { now: T0 })).rejects.toMatchObject({ reason: 'absolute' });
  });

  it('sign-out invalidates the session on the server', async () => {
    const store = memoryStore();
    await checkSession(store, L, learner, { now: T0 });
    await store.revoke(SID, 'sign_out', new Date(T0 + MIN));
    const err = await checkSession(store, L, learner, { now: T0 + 2 * MIN }).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'SESSION_ENDED' });
  });

  it('refuses tokens without a session id and sessions of another user', async () => {
    const store = memoryStore();
    await expect(checkSession(store, L, { ...learner, sessionId: null }, { now: T0 })).rejects.toMatchObject({ reason: 'missing' });
    await checkSession(store, L, learner, { now: T0 });
    await expect(checkSession(store, L, { ...learner, userId: '33333333-3333-4333-8333-333333333333' }, { now: T0 })).rejects.toMatchObject({ reason: 'mismatch' });
  });

  it('one sign-in at a time: a new sign-in signs out the older one with SESSION_REPLACED', async () => {
    const store = memoryStore();
    const SID2 = '44444444-4444-4444-8444-444444444444';
    await checkSession(store, L, { ...learner, authTime: T0 }, { now: T0 });
    await checkSession(store, L, { ...learner, sessionId: SID2, authTime: T0 + 5 * MIN }, { now: T0 + 5 * MIN });
    const err = await checkSession(store, L, learner, { now: T0 + 6 * MIN }).catch((e) => e);
    expect(err.getResponse()).toMatchObject({ code: 'SESSION_REPLACED', message: 'You were signed out because your account signed in on another device.' });
    await expect(checkSession(store, L, { ...learner, sessionId: SID2 }, { now: T0 + 6 * MIN })).resolves.toBeTruthy();
  });

  it('an older sign-in seen for the first time after a newer one is the one signed out', async () => {
    const store = memoryStore();
    const SID2 = '44444444-4444-4444-8444-444444444444';
    await checkSession(store, L, { ...learner, sessionId: SID2, authTime: T0 + 5 * MIN }, { now: T0 + 5 * MIN });
    await expect(checkSession(store, L, { ...learner, authTime: T0 }, { now: T0 + 6 * MIN })).rejects.toMatchObject({ reason: 'replaced' });
    await expect(checkSession(store, L, { ...learner, sessionId: SID2 }, { now: T0 + 7 * MIN })).resolves.toBeTruthy();
  });

  it('SESSION_ONE_DEVICE=off allows several sign-ins; other accounts are never affected', async () => {
    const store = memoryStore();
    const SID2 = '44444444-4444-4444-8444-444444444444';
    const off = { ...L, oneDevice: false };
    await checkSession(store, off, { ...learner, authTime: T0 }, { now: T0 });
    await checkSession(store, off, { ...learner, sessionId: SID2, authTime: T0 + MIN }, { now: T0 + MIN });
    await expect(checkSession(store, off, learner, { now: T0 + 2 * MIN })).resolves.toBeTruthy();
    const other = memoryStore();
    await checkSession(other, L, { ...learner, authTime: T0 }, { now: T0 });
    await checkSession(other, L, { ...learner, sessionId: SID2, userId: '33333333-3333-4333-8333-333333333333', authTime: T0 + MIN }, { now: T0 + MIN });
    await expect(checkSession(other, L, learner, { now: T0 + 2 * MIN })).resolves.toBeTruthy();
  });

  it('reports seconds left', () => {
    expect(sessionHeaderValues({ sessionId: SID, idleEndsAt: T0 + 90_000, expiresAt: T0 + 600_000 }, T0)).toEqual({ 'x-session-idle-in': '90', 'x-session-expires-in': '600' });
  });
});

describe('AuthGuard with sessions', () => {
  const SECRET = 's'.repeat(40);
  afterEach(() => vi.useRealTimers());

  async function token(claims: Record<string, unknown> = {}) {
    return new SignJWT({ session_id: SID, amr: [{ method: 'password', timestamp: Math.floor(Date.now() / 1000) }], ...claims })
      .setProtectedHeader({ alg: 'HS256' }).setSubject(USER).setAudience('authenticated').setIssuedAt().setExpirationTime('1h')
      .sign(new TextEncoder().encode(SECRET));
  }

  function setup(meta: Record<string, unknown> = {}, env: Record<string, string> = {}) {
    const reflector = { getAllAndOverride: (key: string) => meta[key] } as unknown as Reflector;
    const config = { get: (k: string) => ({ SUPABASE_JWT_SECRET: SECRET, ...env } as Record<string, string>)[k], getOrThrow: () => SECRET };
    const guard = new AuthGuard(reflector, config as never, {} as never);
    (guard as any).cache.set(USER, { user: { id: USER, role: 'SCHOOL_ADMIN', organisationId: null }, exp: Number.MAX_SAFE_INTEGER });
    const store = memoryStore();
    guard.useSessionStore(store, sessionLimitsFromEnv((k) => env[k]));
    return { guard, store };
  }

  function ctx(authorization: string, headers: Record<string, string> = {}) {
    const resHeaders: Record<string, string> = {};
    const req: any = { headers: { authorization, ...headers } };
    const c = {
      getHandler: () => null, getClass: () => null,
      switchToHttp: () => ({ getRequest: () => req, getResponse: () => ({ header: (k: string, v: string) => { resHeaders[k] = v; } }) }),
    } as unknown as ExecutionContext;
    return { c, req, resHeaders };
  }

  it('lets a live session through and reports the time left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { guard } = setup();
    const { c, resHeaders, req } = ctx(`Bearer ${await token()}`);
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(resHeaders['x-session-idle-in']).toBe('900');
    expect(req.session.sessionId).toBe(SID);
  });

  it('answers 401 SESSION_EXPIRED after 15 idle minutes (school admin), even with a fresh access token', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { guard } = setup();
    await guard.canActivate(ctx(`Bearer ${await token()}`).c);
    vi.setSystemTime(T0 + 16 * MIN);
    const err = await guard.canActivate(ctx(`Bearer ${await token({ amr: [{ method: 'password', timestamp: T0 / 1000 }] })}`).c).catch((e) => e);
    expect(err).toBeInstanceOf(SessionExpiredException);
  });

  it('sign-out still works after the session ended', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { guard } = setup({ [ALLOW_ENDED_SESSION]: true });
    const { c, req } = ctx(`Bearer ${await token()}`);
    await expect(guard.canActivate(c)).resolves.toBe(true);
    expect(req.sessionClaims).toMatchObject({ sessionId: SID, userId: USER });
  });

  it('keepalive counts as activity even when marked passive', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(T0);
    const { guard, store } = setup({ [SESSION_KEEPALIVE]: true });
    await guard.canActivate(ctx(`Bearer ${await token()}`).c);
    vi.setSystemTime(T0 + 10 * MIN);
    await guard.canActivate(ctx(`Bearer ${await token()}`, { 'x-session-passive': '1' }).c);
    expect(store.rows.get(SID)!.last_seen_at.getTime()).toBe(T0 + 10 * MIN);
  });

  it('refuses a token without a session id; SESSION_ENFORCEMENT=off only logs', async () => {
    const strict = setup();
    await expect(strict.guard.canActivate(ctx(`Bearer ${await token({ session_id: undefined })}`).c)).rejects.toBeInstanceOf(SessionExpiredException);
    const off = setup({}, { SESSION_ENFORCEMENT: 'off' });
    await expect(off.guard.canActivate(ctx(`Bearer ${await token({ session_id: undefined })}`).c)).resolves.toBe(true);
  });
});

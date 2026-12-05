import { describe, expect, it } from 'vitest';
import { countdown, isApiRequest, noticeFor, safeReturnPath, sessionPhase, spokenCountdown, timesFromHeaders } from '../session-timeout';

const now = 1_800_000_000_000;
const MIN = 60_000;

describe('session timeout (web)', () => {
  it('warns two minutes before the idle limit when the page is not being used', () => {
    expect(sessionPhase({ idleEndsAt: now + 2 * MIN, endsAt: now + 60 * MIN }, now, now - 10 * MIN)).toEqual({ phase: 'warn', msLeft: 2 * MIN });
    expect(sessionPhase({ idleEndsAt: now + 2 * MIN + 1000, endsAt: now + 60 * MIN }, now, now - 10 * MIN).phase).toBe('ok');
  });
  it('keeps someone who is using the page signed in quietly', () => {
    expect(sessionPhase({ idleEndsAt: now + MIN, endsAt: now + 60 * MIN }, now, now - 5000)).toEqual({ phase: 'ok', autoKeepalive: true });
  });
  it('near the absolute limit only offers to sign in again', () => {
    expect(sessionPhase({ idleEndsAt: now + MIN, endsAt: now + MIN }, now, now)).toEqual({ phase: 'final', msLeft: MIN });
  });
  it('warns five minutes before the absolute end, and keeps an active person signed in until then', () => {
    expect(sessionPhase({ idleEndsAt: now + 5 * MIN, endsAt: now + 5 * MIN }, now, now - 10 * MIN)).toEqual({ phase: 'final', msLeft: 5 * MIN });
    expect(sessionPhase({ idleEndsAt: now + 5 * MIN + 1000, endsAt: now + 5 * MIN + 1000 }, now, now - 10 * MIN).phase).toBe('ok');
    expect(sessionPhase({ idleEndsAt: now + 3 * MIN, endsAt: now + 4 * MIN }, now, now - 5000)).toEqual({ phase: 'final', msLeft: 4 * MIN, autoKeepalive: true });
    // idle and away, idle limit first: the ordinary idle warning
    expect(sessionPhase({ idleEndsAt: now + MIN, endsAt: now + 4 * MIN }, now, now - 10 * MIN)).toEqual({ phase: 'warn', msLeft: MIN });
  });
  it('explains why the person was signed out', () => {
    expect(noticeFor('SESSION_REPLACED')).toBe('You were signed out because your account signed in on another device.');
    expect(noticeFor('SESSION_EXPIRED')).toBe('Your session expired, please sign in again.');
    expect(noticeFor('SESSION_ENDED')).toMatch(/signed out/);
  });
  it('expires and says why', () => {
    expect(sessionPhase({ idleEndsAt: now, endsAt: now + MIN }, now, now)).toEqual({ phase: 'expired', reason: 'idle' });
    expect(sessionPhase({ idleEndsAt: now + MIN, endsAt: now }, now, now)).toEqual({ phase: 'expired', reason: 'absolute' });
  });
  it('reads seconds left from the API headers', () => {
    const h: Record<string, string> = { 'x-session-idle-in': '90', 'x-session-expires-in': '600' };
    expect(timesFromHeaders((n) => h[n] ?? null, now)).toEqual({ idleEndsAt: now + 90_000, endsAt: now + 600_000 });
    expect(timesFromHeaders(() => null, now)).toBeNull();
  });
  it('counts down and announces only now and then', () => {
    expect(countdown(65_000)).toBe('1:05');
    expect(spokenCountdown(60_000)).toBe('1 minute left before you are signed out.');
    expect(spokenCountdown(59_000)).toBeNull();
  });
  it('returns only to same-site pages after signing in again', () => {
    expect(safeReturnPath('/school/dashboard?tab=2')).toBe('/school/dashboard?tab=2');
    expect(safeReturnPath('https://evil.test/')).toBeNull();
    expect(safeReturnPath('//evil.test')).toBeNull();
    expect(safeReturnPath('/auth?mode=signin')).toBeNull();
  });
  it('only touches requests to the SparkTrack API', () => {
    expect(isApiRequest('https://api.sparktrack.africa/api/v1/auth/me', 'https://api.sparktrack.africa/api')).toBe(true);
    expect(isApiRequest('https://api.sparktrack.africa/apix', 'https://api.sparktrack.africa/api')).toBe(false);
    expect(isApiRequest('https://x.supabase.co/auth/v1/token', 'https://api.sparktrack.africa/api')).toBe(false);
  });
});

/**
 * Session timeout logic for the web app (no React here, so it can be tested on its own).
 *
 * The API enforces the limits (idle / absolute: 15 min / 4 h for admins and partners, 20 min / 8 h
 * for mentors, 60 min / 24 h for learners and parents) and reports the seconds left in
 * `x-session-idle-in` / `x-session-expires-in`. The page warns two minutes before the idle limit,
 * keeps someone who is actively using it signed in quietly, warns five minutes before the absolute
 * end (time to save), and when the session ends sends them to sign in again and back to the same page.
 * One sign-in at a time: signing in elsewhere ends this one (401 SESSION_REPLACED).
 */

const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();
export const API_URL = configuredApiUrl && !(process.env.NODE_ENV === 'production' && /localhost|127\.0\.0\.1/i.test(configuredApiUrl))
  ? configuredApiUrl.replace(/\/+$/, '')
  : process.env.NODE_ENV === 'production'
    ? 'https://api.sparktrack.africa/api'
    : 'http://localhost:4000/api';

export const WARN_MS = 2 * 60_000;
/** The "your sign-in is ending" warning comes this long before the absolute limit (time to save). */
export const FINAL_WARN_MS = 5 * 60_000;
/** Someone who used the page this recently counts as active. */
export const ACTIVE_MS = 60_000;
/** Active users are kept signed in when the idle limit is this close. */
export const AUTO_KEEPALIVE_MS = 5 * 60_000;
export const NOTICE_KEY = 'st_session_notice';
export const RETURN_KEY = 'st_return_to';
export const CHANNEL = 'st-core-session';
export const EXPIRED_TEXT = 'Your session expired, please sign in again.';
export const REPLACED_TEXT = 'You were signed out because your account signed in on another device.';
export const ENDED_TEXT = 'You were signed out. Please sign in again.';

/** The sign-in page's message for a 401 code from the API. */
export function noticeFor(code: string | null | undefined): string {
  return code === 'SESSION_REPLACED' ? REPLACED_TEXT : code === 'SESSION_ENDED' ? ENDED_TEXT : EXPIRED_TEXT;
}

export interface SessionTimes {
  /** ms timestamps on this browser's clock */
  idleEndsAt: number;
  endsAt: number;
}

export type SessionPhase =
  | { phase: 'ok'; autoKeepalive?: boolean }
  | { phase: 'warn'; msLeft: number }
  | { phase: 'final'; msLeft: number; autoKeepalive?: boolean }
  | { phase: 'expired'; reason: 'idle' | 'absolute' };

/** What the page should do at `now`, given the session times and the last user activity. */
export function sessionPhase(s: SessionTimes, now: number, lastActivity: number): SessionPhase {
  if (now >= s.endsAt) return { phase: 'expired', reason: 'absolute' };
  if (now >= s.idleEndsAt) return { phase: 'expired', reason: 'idle' };
  const absoluteLeft = s.endsAt - now;
  const idleLeft = s.idleEndsAt - now;
  const active = now - lastActivity < ACTIVE_MS;
  const keepAlive = active && idleLeft <= AUTO_KEEPALIVE_MS && absoluteLeft > idleLeft;
  // Near the absolute end nothing can extend the session: say so early enough to save work. (An idle
  // person whose idle limit comes first gets the ordinary idle warning instead.)
  if (absoluteLeft <= FINAL_WARN_MS && !(!active && idleLeft <= WARN_MS && idleLeft + 1000 < absoluteLeft)) {
    return keepAlive ? { phase: 'final', msLeft: absoluteLeft, autoKeepalive: true } : { phase: 'final', msLeft: absoluteLeft };
  }
  if (keepAlive) return { phase: 'ok', autoKeepalive: true };
  if (idleLeft <= WARN_MS) return { phase: 'warn', msLeft: idleLeft };
  return { phase: 'ok' };
}

/** Session times from the API's response headers (seconds left, so the browser clock doesn't matter). */
export function timesFromHeaders(get: (name: string) => string | null, now: number): SessionTimes | null {
  const idle = Number(get('x-session-idle-in'));
  const abs = Number(get('x-session-expires-in'));
  if (!get('x-session-idle-in') || !Number.isFinite(idle) || !Number.isFinite(abs)) return null;
  return { idleEndsAt: now + idle * 1000, endsAt: now + abs * 1000 };
}

export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Screen-reader announcement at whole minutes and the last 30/10 seconds only (not every tick). */
export function spokenCountdown(ms: number): string | null {
  const s = Math.max(0, Math.ceil(ms / 1000));
  if (s === 300) return '5 minutes left before you are signed out.';
  if (s === 120) return '2 minutes left before you are signed out.';
  if (s === 60) return '1 minute left before you are signed out.';
  if (s === 30 || s === 10) return `${s} seconds left before you are signed out.`;
  return null;
}

/** Only same-site paths (never another site, never the sign-in page itself). */
export function safeReturnPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string' || raw.length > 500) return null;
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.startsWith('/\\')) return null;
  if (/^\/auth(\/|\?|$)/.test(raw)) return null;
  return raw;
}

/** Is this a request to the SparkTrack API carrying a user's sign-in? */
export function isApiRequest(url: string, apiUrl = API_URL): boolean {
  return url === apiUrl || url.startsWith(`${apiUrl}/`) || url.startsWith(`${apiUrl}?`);
}

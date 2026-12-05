'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { createClient } from '../lib/supabase/client';
import {
  ACTIVE_MS,
  API_URL,
  CHANNEL,
  NOTICE_KEY,
  RETURN_KEY,
  countdown,
  isApiRequest,
  noticeFor,
  safeReturnPath,
  sessionPhase,
  spokenCountdown,
  timesFromHeaders,
  type SessionPhase,
  type SessionTimes,
} from '../lib/session-timeout';

const TIMES_EVENT = 'st-session-times';
const EXPIRED_EVENT = 'st-session-expired';
let lastActivity = Date.now();
let fetchWrapped = false;

/**
 * Every page calls the API with `fetch` and a Supabase bearer token. Rather than change each call,
 * the browser's fetch is wrapped once, for API requests with a user's token only:
 *   - background calls while nobody has used the page for a minute say `x-session-passive: 1`, so
 *     polling does not keep an unattended session alive;
 *   - the seconds-left headers update the countdown;
 *   - a 401 SESSION_EXPIRED / SESSION_ENDED / SESSION_REPLACED ends the session in the page.
 */
function wrapFetch() {
  if (fetchWrapped || typeof window === 'undefined') return;
  fetchWrapped = true;
  const original = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!isApiRequest(url)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const auth = headers.get('authorization') ?? '';
    if (!auth.startsWith('Bearer ') || auth.startsWith('Bearer spk_')) return original(input, init);
    const sessionRoute = url.includes('/v1/auth/session/');
    if (!sessionRoute && Date.now() - lastActivity >= ACTIVE_MS) headers.set('x-session-passive', '1');
    const res = await original(input, { ...init, headers });
    const times = timesFromHeaders((n) => res.headers.get(n), Date.now());
    if (times) {
      window.dispatchEvent(new CustomEvent<SessionTimes>(TIMES_EVENT, { detail: times }));
    } else if (res.status === 401 && !url.includes('/v1/auth/session/logout')) {
      const body = (await res.clone().json().catch(() => ({}))) as { code?: string };
      if (body.code === 'SESSION_EXPIRED' || body.code === 'SESSION_ENDED' || body.code === 'SESSION_REPLACED') {
        window.dispatchEvent(new CustomEvent(EXPIRED_EVENT, { detail: body.code }));
      }
    }
    return res;
  };
}

async function accessToken(): Promise<string | null> {
  try {
    const { data } = await createClient().auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

function post(channel: BroadcastChannel | null, msg: unknown) {
  try { channel?.postMessage(msg); } catch { /* closed */ }
}

/**
 * Signs out on the server (this sign-in only) and in this browser. Used by the navbar's "Sign out"
 * and the timeout dialog.
 */
export async function endSession() {
  const token = await accessToken();
  if (token) {
    await fetch(`${API_URL}/v1/auth/session/logout`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  }
  await createClient().auth.signOut({ scope: 'local' }).catch(() => null);
  if (typeof BroadcastChannel !== 'undefined') {
    const ch = new BroadcastChannel(CHANNEL);
    post(ch, { type: 'signed-out' });
    ch.close();
  }
}

/** Shows the sign-in notice once (after a session ran out). */
export function takeSessionNotice(): string | null {
  try {
    const n = sessionStorage.getItem(NOTICE_KEY);
    if (n) sessionStorage.removeItem(NOTICE_KEY);
    return n;
  } catch {
    return null;
  }
}

/** The page to go back to after signing in again. */
export function takeReturnPath(): string | null {
  try {
    const p = sessionStorage.getItem(RETURN_KEY);
    if (p) sessionStorage.removeItem(RETURN_KEY);
    return safeReturnPath(p);
  } catch {
    return null;
  }
}

/** Timeout warning, "Stay signed in", cross-tab sync and re-login. Mounted once, in Providers. */
export function SessionGuard() {
  const router = useRouter();
  const pathname = usePathname();
  const [signedIn, setSignedIn] = useState(false);
  const [phase, setPhase] = useState<SessionPhase>({ phase: 'ok' });
  const [announce, setAnnounce] = useState('');
  // "Keep working" hides the end-of-sign-in warning until the last minute (time to save first).
  const [finalHiddenAbove, setFinalHiddenAbove] = useState<number | null>(null);
  const times = useRef<SessionTimes | null>(null);
  const channel = useRef<BroadcastChannel | null>(null);
  const keepaliveBusy = useRef(false);
  const ending = useRef(false);
  const stayRef = useRef<HTMLButtonElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const goToSignIn = useCallback((notice: string | null) => {
    try {
      if (notice) sessionStorage.setItem(NOTICE_KEY, notice);
      const here = safeReturnPath(window.location.pathname + window.location.search);
      if (here) sessionStorage.setItem(RETURN_KEY, here);
    } catch { /* storage blocked */ }
    times.current = null;
    setPhase({ phase: 'ok' });
    setSignedIn(false);
    router.push('/auth?mode=signin');
  }, [router]);

  /** The session ended (here, on the server, or in another tab): clear this browser and re-login. */
  const expire = useCallback(async (fromOtherTab = false, code?: string) => {
    if (ending.current) return;
    ending.current = true;
    if (!fromOtherTab) post(channel.current, { type: 'expired', code });
    await createClient().auth.signOut({ scope: 'local' }).catch(() => null);
    setFinalHiddenAbove(null);
    goToSignIn(noticeFor(code));
    ending.current = false;
  }, [goToSignIn]);

  const signOutNow = useCallback(async (returnHere = false) => {
    ending.current = true;
    if (returnHere) {
      try {
        const here = safeReturnPath(window.location.pathname + window.location.search);
        if (here) sessionStorage.setItem(RETURN_KEY, here);
      } catch { /* storage blocked */ }
    }
    await endSession();
    setFinalHiddenAbove(null);
    times.current = null;
    setPhase({ phase: 'ok' });
    setSignedIn(false);
    ending.current = false;
    router.push('/auth?mode=signin');
  }, [router]);

  const keepalive = useCallback(async () => {
    if (keepaliveBusy.current) return;
    keepaliveBusy.current = true;
    try {
      const token = await accessToken();
      if (!token) return;
      await fetch(`${API_URL}/v1/auth/session/keepalive`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
    } catch {
      /* offline: try again on the next tick */
    } finally {
      keepaliveBusy.current = false;
    }
  }, []);

  // Fetch wrapper, activity tracking, sign-in state and cross-tab messages.
  useEffect(() => {
    wrapFetch();
    const onActivity = () => { lastActivity = Date.now(); };
    const events = ['pointerdown', 'keydown', 'touchstart', 'scroll'] as const;
    events.forEach((e) => window.addEventListener(e, onActivity, { passive: true, capture: true }));

    const onTimes = (e: Event) => {
      const t = (e as CustomEvent<SessionTimes>).detail;
      times.current = t;
      post(channel.current, { type: 'times', times: t });
    };
    const onExpired = (e: Event) => { void expire(false, (e as CustomEvent<string>).detail); };
    window.addEventListener(TIMES_EVENT, onTimes);
    window.addEventListener(EXPIRED_EVENT, onExpired);

    if (typeof BroadcastChannel !== 'undefined') {
      channel.current = new BroadcastChannel(CHANNEL);
      channel.current.onmessage = (m: MessageEvent<{ type: string; times?: SessionTimes; code?: string }>) => {
        if (m.data?.type === 'times' && m.data.times) times.current = m.data.times;
        else if (m.data?.type === 'expired') void expire(true, m.data.code);
        else if (m.data?.type === 'signed-out') { times.current = null; setSignedIn(false); setPhase({ phase: 'ok' }); }
      };
    }

    let supabase: ReturnType<typeof createClient> | null = null;
    try { supabase = createClient(); } catch { /* not configured (local preview) */ }
    supabase?.auth.getSession().then(({ data }) => setSignedIn(!!data.session)).catch(() => null);
    const sub = supabase?.auth.onAuthStateChange((_event, session) => setSignedIn(!!session));

    return () => {
      events.forEach((e) => window.removeEventListener(e, onActivity, { capture: true }));
      window.removeEventListener(TIMES_EVENT, onTimes);
      window.removeEventListener(EXPIRED_EVENT, onExpired);
      channel.current?.close();
      channel.current = null;
      sub?.data.subscription.unsubscribe();
    };
  }, [expire]);

  // Once signed in, ask the API how long the session has left (without counting as activity).
  useEffect(() => {
    if (!signedIn) return;
    let cancelled = false;
    void (async () => {
      const token = await accessToken();
      if (!token || cancelled) return;
      await fetch(`${API_URL}/v1/auth/session`, { headers: { Authorization: `Bearer ${token}`, 'x-session-passive': '1' } }).catch(() => null);
    })();
    return () => { cancelled = true; };
  }, [signedIn, pathname]);

  // Every second: keep active users signed in, warn idle ones, end the session at the limit.
  useEffect(() => {
    if (!signedIn) return;
    const id = window.setInterval(() => {
      const t = times.current;
      if (!t) return;
      const p = sessionPhase(t, Date.now(), lastActivity);
      if (p.phase === 'expired') { void expire(); return; }
      if ((p.phase === 'ok' || p.phase === 'final') && p.autoKeepalive) void keepalive();
      setPhase((prev) => (prev.phase === p.phase && !('msLeft' in p) ? prev : p));
      if ('msLeft' in p) {
        const spoken = spokenCountdown(p.msLeft);
        if (spoken) setAnnounce(spoken);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [signedIn, expire, keepalive]);

  const hidden = phase.phase === 'final' && finalHiddenAbove !== null && phase.msLeft > finalHiddenAbove;
  const open = signedIn && !hidden && (phase.phase === 'warn' || phase.phase === 'final');
  const canKeepWorking = phase.phase === 'final' && phase.msLeft > 60_000;
  const keepWorking = useCallback(() => { lastActivity = Date.now(); setFinalHiddenAbove(60_000); }, []);

  // Focus the main action when the dialog opens; keep Tab inside it; Escape = stay signed in.
  useEffect(() => {
    if (!open) return;
    const previous = document.activeElement as HTMLElement | null;
    stayRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase.phase === 'warn') { e.preventDefault(); lastActivity = Date.now(); void keepalive(); }
      if (e.key === 'Escape' && canKeepWorking) { e.preventDefault(); keepWorking(); }
      if (e.key !== 'Tab' || !dialogRef.current) return;
      const items = Array.from(dialogRef.current.querySelectorAll<HTMLElement>('button'));
      if (!items.length) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, [open, phase.phase, keepalive, canKeepWorking, keepWorking]);

  if (!open) return null;
  const final = phase.phase === 'final';
  const msLeft = 'msLeft' in phase ? phase.msLeft : 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/50 p-4">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="session-timeout-title"
        aria-describedby="session-timeout-desc"
        className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl"
      >
        <h2 id="session-timeout-title" className="text-lg font-bold text-slate-900">
          {final ? 'Your sign-in is about to end' : 'Are you still there?'}
        </h2>
        <p id="session-timeout-desc" className="mt-2 text-sm text-slate-700">
          {final
            ? 'For your security, each sign-in lasts a limited time. Save your work; you will need to sign in again in'
            : 'For your security you will be signed out soon because the page has not been used. Time left:'}
        </p>
        <p className="mt-3 text-3xl font-extrabold tabular-nums text-slate-900" aria-hidden="true">{countdown(msLeft)}</p>
        <p className="sr-only" aria-live="polite">{announce}</p>
        <div className="mt-5 flex flex-wrap gap-3">
          {final && canKeepWorking ? (
            <button
              ref={stayRef}
              type="button"
              onClick={keepWorking}
              className="rounded-xl bg-spark-600 px-4 py-2 text-sm font-semibold text-white hover:bg-spark-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-spark-500 focus-visible:ring-offset-2"
            >
              Keep working (I&apos;ll save now)
            </button>
          ) : null}
          {final ? (
            <button
              ref={canKeepWorking ? undefined : stayRef}
              type="button"
              onClick={() => { void signOutNow(true); }}
              className={canKeepWorking
                ? 'rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-spark-500 focus-visible:ring-offset-2'
                : 'rounded-xl bg-spark-600 px-4 py-2 text-sm font-semibold text-white hover:bg-spark-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-spark-500 focus-visible:ring-offset-2'}
            >
              Sign in again now
            </button>
          ) : (
            <button
              ref={stayRef}
              type="button"
              onClick={() => { lastActivity = Date.now(); void keepalive(); }}
              className="rounded-xl bg-spark-600 px-4 py-2 text-sm font-semibold text-white hover:bg-spark-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-spark-500 focus-visible:ring-offset-2"
            >
              Stay signed in
            </button>
          )}
          <button
            type="button"
            onClick={() => { void signOutNow(); }}
            className="rounded-xl border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-spark-500 focus-visible:ring-offset-2"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}

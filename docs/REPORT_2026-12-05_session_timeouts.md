# Session timeouts and re-login: SparkTrack core (2026-12-05)

- **Branch:** `ws/session`, from `master` (1636c73). This repo has no `ws/security`.
- **Status:** **not merged and not deployed.**
- **Before deploying:** migration `0016_app_sessions.sql` goes in first.

## Round 2 (owner's decisions, 5 Dec)

- **Deploy branch checked.** `render.yaml` sets no branch, so Render builds the default branch, **`master`** (also what `design-console`'s CLAUDE.md says). `vercel.json` sets none either: Vercel builds production from `master` and only previews for other branches. The GitHub deploy workflows are manual (`workflow_dispatch`). So `ws/session` on `master` is the right base and was **not rebased**. `pilot-hardening` and `design-console` are unmerged and were left alone. Pushing `ws/session` deploys nothing (at most a Vercel preview).
- **Limits by how much an account can do:**
  - privileged (`SUPER_ADMIN`, `SCHOOL_ADMIN`, `ORG_PARTNER`): **15 min** without use, **4 h** at most;
  - mentors: **20 min / 8 h**;
  - learners and parents: **60 min / 24 h**.
  Active people are kept signed in quietly (keepalive), so the short idle limits only end sessions that were left alone.
- **One sign-in at a time.** The first time the API sees a new Supabase sign-in, it ends the account's older sign-ins. The old device's next request gets 401 `SESSION_REPLACED`, and its sign-in page says "You were signed out because your account signed in on another device." If an old sign-in calls for the first time after a newer one is already live, the old one is the one ended. Tabs of one browser share one sign-in, so they are not affected. `SESSION_ONE_DEVICE=off` turns this off.
- **Warning before the absolute end, 5 minutes ahead,** with **Keep working (I'll save now)** (hides the dialog until the last minute) and **Sign in again now**. Escape = keep working.
- No new migration: 0016 already has `revoked_reason` and `created_at`.

## What was there before

- The web app (Next.js on Vercel) signs in with **Supabase Auth**. It calls the NestJS API (Render) with the Supabase access token as `Authorization: Bearer`.
- Supabase keeps a browser signed in with refresh tokens until it signs out. The free plan has no inactivity limit and no maximum session length. So a session lasted **indefinitely**, including on shared school computers.
- The navbar's "Sign out" signed out **every device** (Supabase's default global scope), and the API never knew about it.

## What changed

### API (`apps/api-core`)

- **Migration `packages/db/migrations/0016_app_sessions.sql`.** Adds `core.app_sessions`, with one row per Supabase sign-in, keyed by the access token's `session_id` claim. Each row holds:
  - `last_seen_at` and `idle_seconds` (the idle limit);
  - `expires_at` (the absolute limit);
  - `revoked_at` (sign-out).

  RLS is on, and `anon` and `authenticated` have no access.
- **`src/common/auth/sessions.ts`.** Holds:
  - the limits, read from environment variables;
  - the pure `sessionState` check;
  - the Postgres store;
  - `checkSession`;
  - `SessionExpiredException` (a **401** with `code: SESSION_EXPIRED`, or `SESSION_ENDED` after sign-out).
- **The global `AuthGuard`** now checks the session on every user request after the JWT and user checks.
  - Refreshing the access token keeps the same `session_id`, so neither limit can be escaped by refreshing.
  - The absolute limit counts from the actual sign-in time (the token's `amr` timestamp). A sign-in older than the limit is refused even on first sight.
  - Activity is written at most every 30 s. `x-session-passive: 1` requests (background polling) don't count.
  - Tokens without a `session_id` are refused.
  - When the idle or absolute limit is hit, the API also ends that Supabase sign-in (`/auth/v1/logout?scope=local`, best effort), so its refresh token can't be reused.
  - Ended rows are deleted after 30 days, at most once an hour.
  - Partner API keys (`spk_live_…`) are machine credentials and are unaffected.
- **New routes (`src/common/auth/session.controller.ts`):**
  - `GET /api/v1/auth/session`: time left.
  - `POST /api/v1/auth/session/keepalive`: "Stay signed in". It extends only the idle limit.
  - `POST /api/v1/auth/session/logout`: ends this sign-in on the server. It works even after the session expired.
- **Every user response** carries `x-session-idle-in` and `x-session-expires-in` (seconds left). CORS exposes them.
- **Kill switch.** `SESSION_ENFORCEMENT=off` stops refusing ended sessions; they are only logged. It lets you fix forward without a rollback.
- **Unchanged:** the existing rate limits (the global per-IP limit, per-API-key limits, and the sign-in and bootstrap lockouts).

### Web (`apps/web-platform`)

- **`src/components/session-guard.tsx`** is mounted once in `Providers`.
  - The dashboards call the API with plain `fetch` in many places. Rather than change each one, the guard wraps `fetch` once, **only for requests to the SparkTrack API that carry a user token**. For those it:
    - adds `x-session-passive` when nobody has used the page for a minute;
    - reads the time-left headers;
    - treats a 401 `SESSION_EXPIRED` or `SESSION_ENDED` as the end of the session.
  - **Warning dialog.** It opens 2 minutes before the idle limit, with a countdown, **Stay signed in** and **Sign out**. It is an accessible `alertdialog`: focus moves in and is trapped there, Escape means stay, and it is announced at 2 min, 1 min, 30 s and 10 s.
  - **Active users** (used the page in the last minute) are kept signed in quietly.
  - **Near the absolute end**, the dialog offers only "Sign in again".
  - **Tabs stay in step** through a `BroadcastChannel` (`st-core-session`).
  - **On expiry:**
    - the Supabase sign-in is ended for this browser;
    - `/auth?mode=signin` shows "Your session expired, please sign in again.";
    - after signing in, the person returns to the page they were on (same-site paths only).
- **Navbar "Sign out"** now ends the session on the API and only **this** sign-in (`scope: 'local'`), not every device. It also tells other tabs.
- **`src/lib/session-timeout.ts`** holds the pure logic. `vitest` was added as a dev dependency with a `test` script.

### Exams

SparkTrack core has no timed exams. Timed exams run in PrepTest, which exempts in-progress attempts. Nothing here can cut off an exam.

## Timeout values

| Who | Idle | Absolute | Env vars (Render) |
|---|---|---|---|
| Privileged: super admins, school admins, partners | 15 min | 4 h | `SESSION_PRIVILEGED_IDLE_MINUTES`, `SESSION_PRIVILEGED_MAX_HOURS` |
| Staff: mentors | 20 min | 8 h | `SESSION_STAFF_IDLE_MINUTES`, `SESSION_STAFF_MAX_HOURS` |
| Learners and parents | 60 min | 24 h | `SESSION_MEMBER_IDLE_MINUTES`, `SESSION_MEMBER_MAX_HOURS` |
| One sign-in at a time | | | `SESSION_ONE_DEVICE=off` to allow several |
| Emergency switch | | | `SESSION_ENFORCEMENT=off` |

Values that aren't valid fall back to the defaults. The idle limit is never longer than the absolute one, and never shorter than 1 min.

## Tests

- **Round 2:** 21 API tests (new: the three tiers and their env vars, one sign-in at a time with `SESSION_REPLACED`, an older sign-in seen late is the one ended, `SESSION_ONE_DEVICE=off` and other accounts unaffected) and 10 web tests (new: the 5-minute final warning with quiet keepalive, the sign-out messages). Results: api-core **11 files, 60 passed, 1 skipped**; web session tests **10 passed**; typecheck and lint clean for both (0 errors; the same 4 `any` warnings); `next build` OK.
- **API (round 1):** `src/common/auth/sessions.spec.ts` (18 tests):
  - limits and env parsing;
  - idle expiry and the 401 code;
  - keepalive extends the idle limit but not the absolute one;
  - passive requests don't count;
  - the 30-second write throttle;
  - the absolute limit counts from the sign-in;
  - logout invalidates;
  - a token without a session id, or with another user's session, is refused;
  - the guard end to end with signed JWTs: a live session, expiry with a fresh token, sign-out after expiry, keepalive, and the kill switch.

  Full api-core suite: **11 files, 57 passed, 1 skipped**. `tsc --noEmit` is clean. ESLint shows 0 errors (4 `any` warnings).
- **Web:** `src/lib/__tests__/session-timeout.test.ts` (8 tests): the warning phase, quiet keepalive, the final phase, expiry, header parsing, the countdown and announcements, safe return paths, and API-only matching.
- **Build:** `turbo run build` for web-platform and api-core and their packages: 6 of 6 tasks succeeded.

## Before deploying (owner approval)

1. Back up the database (Supabase → Database → Backups, or `pg_dump`).
2. Apply the migration: `pnpm --filter @sparktrack/db migrate` with the production `DIRECT_DATABASE_URL`. It is 0016; production is at 0015.
3. Optionally set the env vars above on Render. The defaults apply when they are unset.
4. On Render, check that `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (or `_ANON_KEY`) are set on api-core. They are needed for the server-side Supabase sign-out on expiry; without them that step is skipped and the browser still signs out.
5. Deploy api-core (Render), then web-platform (Vercel). Signed-in users keep working: their first request opens a session row whose absolute limit counts from their original sign-in. Anyone signed in more than 24 h ago (8 h for mentors, 4 h for admins and partners) is asked to sign in again.

## Open questions

- **Production branch:** answered in round 2 (`master`). If the Render or Vercel dashboard has been set to another branch by hand, tell me and I will rebase.
- **Shared logins.** If anyone shares one account between two devices (a school admin on a laptop and a phone), one sign-in at a time will sign the other out. That is intended; `SESSION_ONE_DEVICE=off` undoes it.
- **Supabase Pro.** The same limits could also be set in Supabase itself (Auth → Sessions: time-box and inactivity timeout). They would be a second layer, not a replacement.

# Pilot Readiness Report — SparkTrack core (sparktrack monorepo)

- **Date:** 2026-12-01
- **Branch:** `pilot-hardening` (local only — not pushed, not deployed)
- **Scope:** `apps/api-core` (NestJS + Fastify on Render free tier), `packages/db` (Supabase Postgres), CI workflows. `apps/web-platform` (Vercel) reviewed for context only — no changes.
- **Companion reports:** `sparktrack-training/docs/PILOT_READINESS_REPORT.md`, `sparktrack-training-admin/docs/PILOT_READINESS_REPORT.md`.

## Findings (before this branch)

| # | Severity | Finding |
|---|----------|---------|
| S1 | High | Swagger UI + full OpenAPI document served at `/docs` in production — maps every endpoint for an attacker. |
| S2 | High | `@Public() POST /api/auth/admin/register-operator` creates a SUPER_ADMIN when given `ADMIN_REGISTRATION_SECRET`. Secret comparison was already constant-time (`timingSafeEqual`, min length 32 ✓), but the only rate limit was a per-**email** Upstash bucket (attacker rotates emails) that **fails open** when Upstash is not configured/unreachable. |
| S3 | Medium | Fastify has no `trustProxy`; behind Render's proxy `request.ip` is the proxy, so the global 300 req/min "per-IP" limit is effectively shared by all clients. |
| S4 | Medium | No restorable backups on Supabase Free; no documented restore path. |
| S5 | Medium | Render free instance sleeps after 15 min idle → ~50 s cold start; partner syncs from the training dashboard time out. |
| S6 | Medium | Partner rubrics are always sealed as mentor-verified (1.5× weight) — no way to tell a human-observed rubric from an AI-generated one. |

## Change log

| Step | Change | Files | Commit | Status |
|------|--------|-------|--------|--------|
| 5b | Swagger `/docs` disabled when `NODE_ENV=production` unless `ENABLE_API_DOCS=true`. `register-operator` gets a strict per-IP route limit (`@RouteConfig` → `@fastify/rate-limit`, **5/hour/IP**) plus a **global** Upstash bucket (20/hour) alongside the per-email one. Opt-in `TRUST_PROXY=<hops>` so per-IP limits see real client IPs on Render. | `apps/api-core/src/main.ts`, `src/common/runtime-flags.ts` (+spec), `src/platform-modules/auth/auth.module.ts`, `auth-platform.service.ts` | `61e7a0c` | Done |
| 5c | Free backup strategy: weekly encrypted `pg_dump` workflow (inactive until secrets are added) + runbook incl. D1 Time Travel / export. | `.github/workflows/db-backup.yml` (new), `docs/BACKUP_RUNBOOK.md` (new) | `61e7a0c` | Done |
| 6 | Partner rubric payload accepts `verifierKind: HUMAN \| AI_AGENT \| AUTOMATED` (default `HUMAN` → backwards compatible). Non-human rubrics are sealed **without** a mentor verifier: skill weight 1.0× instead of the 1.5× mentor-verified multiplier, and they appear in the existing mentor verification queue (`mentor_verifier_id IS NULL`). `verifier_kind` is stored in the sealed artifact payload for audit. Smallest safe change — no DB migration. | `apps/api-core/src/platform-modules/partner/partner.module.ts`, `partner.service.ts`, `src/intelligence-core/evidence-engine/evidence-engine.service.ts`, `partner-rubric-verifier.spec.ts` (new) | `aaea8dd` | Done |

## Human vs AI mentor (recommendation)

For the pilot: **AI as copilot, human as verifier.** The training dashboard drafts rubrics with an AI model from name-free aggregates; a human trainer edits/approves; SparkTrack weights human-verified evidence higher and keeps AI-only/automated evidence visibly unverified. Track the agreement rate (dashboard `/admin/api/stats → aiRubric`) during the pilot before letting any AI output count without review. Guardian consent text for AI processing is in the dashboard repo's report.

## Keep-warm (free tier)

The training dashboard Worker now has a Cron Trigger (`*/10 * * * *`) that calls `GET /api/health` on this API, keeping the Render free instance awake. Render's free allowance is **750 instance-hours/month per workspace**; one always-on service uses ≈720–744 h, so **keep-warm only this one service** — a second always-awake free service would exhaust the allowance and both would be suspended until the next month. `/api/health` should stay cheap (it is public and now hit 4,300×/month).

## Validation

Run locally on 2026-12-01.

| Command | Result |
|---------|--------|
| `pnpm -w turbo run lint typecheck test build --filter=@sparktrack-app/api-core...` | ✅ 12/12 tasks successful (api-core: 45 tests passed, 1 skipped; lint clean; one pre-existing lint *warning* in `packages/db` `_omit`) |
| `npx tsc --noEmit` (api-core) | ✅ |

Not covered: the `db-backup.yml` workflow can only run on GitHub once the secrets exist; the per-route rate limit was verified by type-check and config, not by a live request burst.

## Needs the owner before deploy

- [ ] Render env: confirm `NODE_ENV=production` (Swagger then disappears). Set `ENABLE_API_DOCS=true` only temporarily if you need the docs.
- [ ] Render env: after deploy, check logs for a request's `remoteAddress`; if it is a private/proxy IP, set `TRUST_PROXY=1` and redeploy.
- [ ] Make sure Upstash (`UPSTASH_REDIS_REST_URL`/`TOKEN`) is configured in production — the email/global operator buckets fail open without it (the new per-IP route limit does not depend on Upstash).
- [ ] Consider removing `ADMIN_REGISTRATION_SECRET` from Render entirely once your operator accounts exist — the endpoint then can't create admins at all.
- [ ] Backups: add `SUPABASE_BACKUP_DATABASE_URL` (session pooler URL) and `BACKUP_ENCRYPTION_PASSPHRASE` repo secrets, run the workflow once, and do one restore drill (see `docs/BACKUP_RUNBOOK.md`).

## Deployment log — 2026-12-01

The owner asked to run the pre-deploy checklist and push.

| Time (UTC) | Action | Result |
|------------|--------|--------|
| 08:35 | `wrangler d1 export spark-track-dashboard --remote` → `C:\Users\makan\sparktrack-backups\d1-backup-20261201T083510Z.sql` (outside every repo) | ✅ 11 KB, 12 tables |
| 08:37 | Applied `migrations/0006_rate_limits.sql`, `0007_sync_retries.sql`, `0008_ai_rubric_drafts.sql` to remote D1 (`wrangler d1 execute --remote --file`) | ✅ checked by schema query: `rate_limits`, `rubric_drafts`, retry columns and verifier columns all present |
| 08:39 | `wrangler secret list` on both Workers (names only) | Dashboard had **no `SESSION_SECRET`** (the live code was signing learner logins with the public fallback) and **no `WHATSAPP_TOKEN`**; a secret **named** with what looks like a Meta access token exists (a token pasted as the name). Training site has `ADMIN_KEY` and `PAYSTACK_SECRET_KEY`. |
| 08:40 | Generated `SESSION_SECRET` (32 random bytes, saved to `C:\Users\makan\sparktrack-backups\SESSION_SECRET.txt`) and set it on `spark-track-dashboard` via stdin | ✅ live now; existing learner sessions must log in again |
| 08:40 | Generated a new `ADMIN_KEY` → `C:\Users\makan\sparktrack-backups\ADMIN_KEY.txt` | Saved only. Not set yet: it can only be set after the dashboard deploy |
| 08:41 | `wrangler deploy` (dashboard) | ⛔ **Not run.** This machine's permission policy blocked the deploy; it needs the owner |
| 08:42 | Status-code checks of the **current live** (pre-deploy) sites, response bodies not read | Training `/admin/` → 200 and **`/admin/api/list` → 200 with no auth (Cloudflare Access is NOT active; registrations are publicly readable)**; `/api/seats` 200; dashboard `/admin/api/stats` without key → 401; dashboard login with a bogus code → 401 |
| 08:45 | Render CLI / GitHub CLI | Not installed on this machine, so the Render env check and the GitHub backup secrets were skipped |
| 08:46 | `git push -u origin pilot-hardening` (all three repos) | see below |

### Still needed from the owner (in this order)

1. **Urgent:** deploy both Workers so the training site's `/admin/api/*` requires auth. Until then the registrations are publicly readable:
   ```powershell
   cd C:\Users\makan\Dev\sparktrack-training-admin; npx wrangler deploy
   Get-Content C:\Users\makan\sparktrack-backups\ADMIN_KEY.txt -Raw | npx wrangler secret put ADMIN_KEY
   cd ..\sparktrack-training; Get-Content C:\Users\makan\sparktrack-backups\ADMIN_KEY.txt -Raw | npx wrangler secret put ADMIN_KEY
   npx wrangler deploy
   ```
   Then check that `https://spark-track.makanjuolafunmibi.workers.dev/admin/api/list` returns 401.
2. Turn on Cloudflare Access for `spark-track.makanjuolafunmibi.workers.dev/admin/*` (Zero Trust → Access → Applications), or rely on the admin key prompt.
3. Rotate the WhatsApp token in Meta, delete the misnamed secret in Cloudflare (Workers → spark-track-dashboard → Settings → Variables and Secrets), then run `npx wrangler secret put WHATSAPP_TOKEN`.
4. Move the three key files in `C:\Users\makan\sparktrack-backups\` into a password manager, then delete the plain-text copies. Keep the D1 backup somewhere private and encrypted.
5. Render: `render.yaml` sets `NODE_ENV=production` and declares the Upstash vars (check they have values in the dashboard). No branch is set, so Render deploys from the default branch `master`. The SparkTrack core changes go live only after `pilot-hardening` is merged into `master`.
6. GitHub repo secrets for backups (`SUPABASE_BACKUP_DATABASE_URL`, `BACKUP_ENCRYPTION_PASSPHRASE`) and one practice restore.
7. AI drafting: consent wording first, then the `AI_RUBRIC_API_KEY` secret (optional).

### Deployment — 2026-12-01 08:49–08:55 UTC (owner approved the deploy)

| Action | Result |
|--------|--------|
| `wrangler deploy` spark-track-dashboard (branch `pilot-hardening`) | ✅ version `6a6933d9-d4d7-4e30-82c9-86d8966abde8`, cron `*/10 * * * *` registered |
| New `ADMIN_KEY` set as a secret on spark-track-dashboard (from `C:\Users\makan\sparktrack-backups\ADMIN_KEY.txt`, via stdin) | ✅ |
| `wrangler deploy` spark-track (branch `pilot-hardening`) | ✅ version `8b8d3620-c698-4578-86f4-7ed097c114fd` |
| Same `ADMIN_KEY` set on spark-track | ✅ (the first attempt before the deploy was refused by Cloudflare; succeeded after the deploy) |

Live checks (status codes only, no PII fetched):

| Check | Result |
|-------|--------|
| training `/admin/api/list` with no key / wrong key | ✅ 401 / 401 (was **200 publicly** before) |
| training `POST /admin/api/mark-paid` with no key | ✅ 401 |
| training `/`, `/admin/`, `/api/seats`, quiz page | ✅ 200 |
| live `quiz-sync.js` posts answers | ✅ |
| training `POST /api/quiz-submit` with a bogus code | ✅ 401 |
| dashboard bogus login | ✅ 401 |
| dashboard `/admin/api/stats` with no key | ✅ 401 |
| dashboard preflight from an unknown origin | ✅ 403 |
| dashboard `/admin/api/provision` with the new key and an empty body | ✅ 400 (key accepted, validation error as expected) |

No rollback needed. Cloudflare Access is still **not** active on `/admin/*`; the admin pages now ask for the admin key. Remaining owner actions are unchanged from the list above, except item 1 (deploy), which is done.

## Security finding — demo account passwords in the browser bundle (2026-12-01)

| # | Severity | Finding |
|---|----------|---------|
| S7 | **Critical** | `apps/web-platform/src/lib/demo-case-studies.ts` exported `DEMO_ACCOUNTS` with **plain-text passwords for five accounts, including `SUPER_ADMIN`** (`admin@sparktrack.africa`). The `/demo` page signed in with them client-side, so they ship in the public JS bundle. The file is on `master` (since `da08658`, 2026-11-08), which Vercel deploys. `packages/db/src/seed.ts` held the same password in source. |

**Verification status.** Confirmed in source and on `master`. I could not check the live bundle: the production web URL isn't recorded in the repo (`sparktrack.vercel.app` returns "deployment unavailable"; `sparktrack.africa` doesn't resolve). I did **not** try signing in to production with the demo password; signing in with credentials is something the owner must do. Assume it's exposed if the production Supabase project was ever seeded with `packages/db/src/seed.ts`.

**Code fix (branch `design-console`, not deployed):**
- `DEMO_ACCOUNTS` replaced by `DEMO_ROLE_TOURS`: no emails, no passwords.
- The demo's "Open Role Workspaces" sign-in becomes **"Tour Each Role"**. It switches the interactive demo to that persona using sample data only, with no authentication on the demo page. Checked locally: the Parent tour button opens the Parent step.
- `seed.ts` now reads `SEED_DEMO_PASSWORD` (16+ chars) from the environment and refuses to run without it. The startup log prints no passwords.

**Containment options (owner decision, in Supabase → Authentication → Users for the production project):**
1. **Fastest, recommended now:** for each `*@sparktrack.africa` demo user (student, guardian, mentor, school, **admin**), *reset the password* to a random value nobody knows, or *delete* the user if it isn't needed. Do `admin@sparktrack.africa` first.
2. Or demote it: set `core.users.role` for the admin demo user from `SUPER_ADMIN` to a non-privileged role (e.g. `LEARNER`) and keep the account for demos.
3. Then deploy the fixed web build (merge `design-console`, or cherry-pick commit "security(demo)…" onto `master`) so the old passwords stop shipping in the bundle.
4. Review Supabase auth logs for sign-ins to these accounts since 2026-11-08, and the operator audit trail (`governance` activity log) for actions by the admin demo user.
5. The password remains in git history; treat it as permanently public (rotation, not history rewriting, is what matters).

## Design upgrade — SparkTrack Console (branch `design-console`)

| Step | Change | Files | Status |
|------|--------|-------|--------|
| D1 | **Console design system and app layout** for every logged-in workspace (admin, school, mentor, parent dashboard, student dashboard), in the style of security vendor portals: fixed left sidebar grouped by Monitor / Programmes / Intelligence; collapsible sidebar; sticky top bar with breadcrumb; **⌘K / Ctrl+K command menu** (`/` also opens it); dark/light toggle saved per role (operator roles default **dark**, family/learner default **light**); online/offline indicator; account menu. Public pages keep the friendly marketing look. Dark mode works by remapping Tailwind colour tokens under `[data-console-theme="dark"]`, so existing pages adapt without a rewrite. Fixed a global CSS bug where `button { font: inherit }` (unlayered) overrode every text-size utility on buttons. | `components/console/*` (new), `components/site-chrome.tsx` (new), `app/layout.tsx`, `app/globals.css`, `packages/ui/src/index.ts` (icons) | Done |
| D2 | **Admin dashboard rebuilt on the console**: tabs are now URL-driven (`?tab=`), so sidebar links, deep links and Back all work. New Operations overview: KPI tiles (active cohorts, learners enrolled vs seats, partners, open tickets), sortable/filterable cohort table with status chips and seat-fill bars, platform health panel (API, DB, cache, ledger integrity, API keys), support queue preview and quick actions. All existing admin workflows (cohorts, enrolment, partners, skills, tickets, system health) are kept and themed. | `app/(admin)/admin/dashboard/page.tsx`, `admin-overview.tsx` (new) | Done |

Screenshots (local build, synthetic/empty data) in `docs/screenshots/`: `before-landing.jpg`, `before-admin.jpg`, `console-admin-overview-dark.jpg`, `console-admin-cohorts-dark.jpg`, `console-command-palette.jpg`, `console-school-dark.jpg`, `console-mentor-dark.jpg`, `console-student-light.jpg`.

Validation: `tsc --noEmit` ✅, `next lint` ✅ (no warnings).
| D3 | **School, mentor, parent and student dashboards on the console.** School and mentor get a console page header with action buttons and KPI tiles (learners, guardian-consent coverage, verified evidence, active cohorts / review queue, strengths selected, quality rating). Parent and student keep their warm hero in light mode, made more compact. | `(school)/…/page.tsx`, `(mentor)/…/page.tsx`, `(parent)/…/page.tsx`, `(student)/…/page.tsx` | Done |
| D4 | **Guided demo tour.** A sticky tour bar on `/demo` with clickable step progress, Back/Next, ←/→ keys, optional auto-play (12 s per step, off for reduced-motion users), "Share step" (copies a link that opens that exact case and role), and a call to action on the last step ("Start a learner profile", "Bring it to your school"). The URL now carries `?case=&role=` so every step is linkable. | `components/demo-tour-bar.tsx` (new), `app/demo/page.tsx` | Done |

More screenshots: `console-parent-light.jpg`, `demo-tour-step1.jpg`, `demo-tour-final-cta.jpg`.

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

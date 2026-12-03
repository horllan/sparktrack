# SparkTrack core: working notes for Claude sessions

SparkTrack is the evidence and progress platform: learners, guardians, mentors, schools and
operators, with a skills ledger. It is a pnpm + Turbo monorepo.

- `apps/api-core`: NestJS + Fastify API. Hosted on **Render free tier** as service `sparktrack-api-core` (`render.yaml`, Docker), health at `/api/health`.
- `apps/web-platform`: Next.js web app, hosted on **Vercel**. The production URL is not recorded in the repo; ask the owner.
- `packages/db` (Supabase Postgres: schema, migrations, seed), plus `contracts`, `sdk`, `ui`, `offline-sync`, `tsconfig`.

## How it connects to the other projects

- **sparktrack-training** (repo `spark-track`, Worker `spark-track`, https://spark-track.makanjuolafunmibi.workers.dev): the Spark Track bootcamp site (registration, quizzes, AI trainer page).
- **sparktrack-training-admin** (repo `spark-track-dashboard`, Worker `spark-track-dashboard`, https://spark-track-dashboard.makanjuolafunmibi.workers.dev): the training admin and learner dashboard. It syncs learners, quiz results and rubrics into this API's **partner gateway** (`SPARKTRACK_API_URL` + `SPARKTRACK_API_KEY`), and its 10-minute cron pings `/api/health` to keep Render awake.
- **preptest** (https://preptest.makanjuolafunmibi.workers.dev): exams. Its results reach SparkTrack through the training dashboard, by CSV or a signed webhook.
- **Evidence weighting:** partner rubrics carry `verifierKind` (`HUMAN` | `AI_AGENT` | `AUTOMATED`). Only human-verified evidence gets the 1.5× mentor weight. For the pilot, AI is the copilot and a human is the verifier.

## Branches (as of 2026-12-03)

- **`master`** is what Render deploys (no branch is set in `render.yaml`, so it uses the default branch). Production deploys run through `.github/workflows/deploy-production.yml`, which is `workflow_dispatch` only and asks you to confirm staging.
- **`pilot-hardening`** (5 commits ahead, pushed, **not merged**):
  - Swagger off in production;
  - per-IP and global limits on `register-operator`;
  - `trustProxy`;
  - backups workflow and runbook;
  - `verifierKind` on rubrics.
- **`design-console`** (9 commits ahead, pushed, **not merged**, includes `pilot-hardening`):
  - Console design system and admin console with URL-driven tabs;
  - console views for school, mentor, parent and student;
  - **removes the demo passwords from the web bundle** (`DEMO_ACCOUNTS`). This is urgent; see the open actions.
- Don't push to `master` or merge without the owner's say-so: it changes production.

## Run, test, deploy

```
pnpm install
pnpm -w turbo run lint typecheck test build --filter=@sparktrack-app/api-core...
pnpm --filter @sparktrack/db migrate          # needs DATABASE_URL
pnpm stage:up / stage:down                    # local staging (docker compose)
```

Seeding needs `SEED_DEMO_PASSWORD` (16+ characters) and refuses to run without it. Deploys happen by merging to `master` (Render) and through the Vercel project for the web app, only with the owner's approval.

## House rules

- No load tests against production. Never use a host's "rollback" buttons: fix forward with a new commit or deploy.
- Secrets only through the host's secret store (Render env, Vercel env, GitHub repo secrets, `wrangler secret put` for Workers). Never in code, commits, logs or chat.
- **Children's data:**
  - no names, contacts or IDs go to any AI provider; send minimised aggregates only;
  - AI output is a draft that a human approves;
  - prefer AI providers that don't train on API data.
- Any AI action is preview + confirm only, never automatic.
- **With every change:**
  - add or adjust tests;
  - update `docs/PILOT_READINESS_REPORT.md` (or a dated report);
  - add before/after screenshots for visual changes in `docs/screenshots/`.
- Ask the owner before any production change outside an approved deploy flow (DB migrations, env changes, merges to `master`).
- Commit trailer:
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <session link>
  ```

## Open owner actions

Details are in `docs/PILOT_READINESS_REPORT.md`.

1. **Demo passwords (critical).** Reset or remove the `*@sparktrack.africa` demo users in Supabase (the admin first), review their sign-ins, then ship `design-console` (or cherry-pick the security commit) to `master`.
2. **Render settings:**
   - check that `NODE_ENV=production` and the Upstash variables are set;
   - set `TRUST_PROXY=1` if the logs show proxy IPs;
   - consider removing `ADMIN_REGISTRATION_SECRET` once operator accounts exist.
3. **Merge `pilot-hardening`** (or `design-console`) into `master` when ready.
4. **Backups.** Add the GitHub secrets `SUPABASE_BACKUP_DATABASE_URL` and `BACKUP_ENCRYPTION_PASSPHRASE`, then do one restore drill (`docs/BACKUP_RUNBOOK.md`).

## Key docs

`docs/PILOT_READINESS_REPORT.md`, `docs/SECURITY_AND_DEPLOYMENT_READINESS.md`, `docs/BACKUP_RUNBOOK.md`, `docs/SPARKTRACK_MASTER_BLUEPRINT_V2.md`, `docs/PROJECT_WORKFLOW_AND_REDESIGN_REVIEW.md`, and `docs/screenshots/`.

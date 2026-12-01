# Backup & Restore Runbook (free tiers)

_Last updated: 2026-12-01_

SparkTrack stores learner data (including minors' data) in two places:

| Store | Used by | Free-tier native backups | What we add |
|-------|---------|--------------------------|-------------|
| Supabase Postgres | `apps/api-core` (Render) | **None you can restore yourself** on the Free plan (daily backups / PITR are paid). | Weekly encrypted `pg_dump` via GitHub Actions (`.github/workflows/db-backup.yml`). |
| Cloudflare D1 `spark-track-dashboard` | training dashboard Worker | **Time Travel**: restore to any minute in the last 7 days (Free plan). | Monthly / pre-migration `wrangler d1 export`. |
| Cloudflare KV (`KV_BINDING`) | registrations (`reg:*`) | None. | Covered indirectly: every provisioned registration is copied into D1 `students`. Optional manual export below. |

## 1. Supabase Postgres — weekly encrypted dump

The workflow runs every Sunday 02:17 UTC (and on demand via **Actions → Weekly Supabase Backup → Run workflow**). It dumps the application schemas (`core`, `evidence`, `intelligence`, `governance`, `analytics`, `public`, `auth`), encrypts the dump with AES-256 (GPG symmetric), and uploads it as a workflow artifact kept for **35 days** (≈5 weekly backups). The repository must stay **private**.

### One-time setup (owner)

1. In Supabase → Project → **Connect** → copy the **Session pooler** connection string (port 5432, `postgres.<project-ref>` user). Do **not** use the direct `db.<ref>.supabase.co` host: on the free plan it is IPv6-only and GitHub runners are IPv4.
   - Prefer a dedicated read-only role for backups if you create one; otherwise the `postgres` user works.
2. GitHub → repo → Settings → Secrets and variables → Actions → **New repository secret**:
   - `SUPABASE_BACKUP_DATABASE_URL` = the pooler connection string (with password).
   - `BACKUP_ENCRYPTION_PASSPHRASE` = a long random value (`openssl rand -base64 48`). **Store it in your password manager** — without it the backups are useless.
3. Run the workflow once manually and check the artifact appears.

Until both secrets exist, the job logs a notice and exits successfully without doing anything.

### Restore (drill this once before the pilot)

```bash
# 1. Download the artifact zip from the workflow run and unzip it
sha256sum -c sparktrack-<STAMP>.sha256
gpg --decrypt --output sparktrack.dump sparktrack-<STAMP>.dump.gpg

# 2. Inspect
pg_restore --list sparktrack.dump | head

# 3. Restore into a NEW Supabase project (or a local Postgres 17) — never straight over prod
pg_restore --no-owner --no-privileges --dbname "$TARGET_DATABASE_URL" \
  --schema=core --schema=evidence --schema=intelligence --schema=governance --schema=analytics \
  sparktrack.dump
```

Notes:
- `auth` is included so user ids line up with `core.users`; restoring `auth` into a fresh Supabase project needs care (it already has its own `auth` schema). Usually restore the app schemas first and re-create operators.
- Extensions (`pgvector`, `pgcrypto`) must be enabled on the target before restoring.
- Delete local decrypted dumps when done — they contain children's personal data.

## 2. Cloudflare D1 (`spark-track-dashboard`)

**Time Travel** (built in, free, 7-day window) is the first line of defence:

```bash
cd sparktrack-training-admin
npx wrangler d1 time-travel info spark-track-dashboard                  # current bookmark
npx wrangler d1 time-travel restore spark-track-dashboard --timestamp=2026-12-01T07:00:00Z
```

Restoring overwrites the database in place (it can itself be undone with the bookmark it prints).

**Before every remote migration** and monthly, take an export you keep outside Cloudflare:

```bash
npx wrangler d1 export spark-track-dashboard --remote --output=backups/d1-$(date -u +%Y%m%d).sql
```

Keep these files out of git (`backups/` should be git-ignored) and encrypted at rest (they contain PII).

## 3. Cloudflare KV registrations (optional)

```bash
cd sparktrack-training
npx wrangler kv key list --binding KV_BINDING --remote > backups/kv-keys.json
# then `wrangler kv key get` per key, or script it — only needed if D1 is also lost.
```

## 4. What is *not* covered

- Supabase Storage / Cloudflare R2 objects (evidence files) — not backed up by these jobs.
- Render service config and secrets — keep a copy of env var **names** in `docs/`, values in your password manager.

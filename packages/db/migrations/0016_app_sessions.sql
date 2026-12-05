-- Session timeouts for SparkTrack sign-ins (2026-12-05).
--
-- Supabase Auth keeps a user signed in with refresh tokens until they sign out. On the free plan it
-- has no inactivity or maximum-length limits, so the API enforces them itself, one row per Supabase
-- sign-in (the JWT's `session_id` claim):
--   * idle (sliding) limit: no real use for `idle_seconds` ends the session;
--   * absolute limit: `expires_at`, never extended;
--   * sign-out / revocation: `revoked_at`.
-- Rows are written only by the API (service connection); browsers have no access.
CREATE TABLE IF NOT EXISTS core.app_sessions (
  session_id UUID PRIMARY KEY,
  user_id UUID NOT NULL,
  role TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  idle_seconds INT NOT NULL CHECK (idle_seconds BETWEEN 60 AND 604800),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT CHECK (revoked_reason IS NULL OR length(revoked_reason) <= 40)
);

CREATE INDEX IF NOT EXISTS idx_app_sessions_user ON core.app_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_app_sessions_expires ON core.app_sessions (expires_at);

ALTER TABLE core.app_sessions ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON core.app_sessions FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON core.app_sessions FROM authenticated';
  END IF;
END $$;

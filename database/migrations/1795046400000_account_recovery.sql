-- Up Migration
CREATE TABLE app.password_reset_tokens (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  used_at timestamptz
);
CREATE INDEX password_reset_tokens_expiry_idx ON app.password_reset_tokens (expires_at);
CREATE INDEX password_reset_tokens_unused_idx ON app.password_reset_tokens (user_id) WHERE used_at IS NULL;

CREATE TABLE app.email_jobs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('welcome', 'account_access', 'password_reset')),
  encrypted_payload bytea,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending', 'sending', 'accepted', 'failed', 'unknown', 'expired', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_until timestamptz,
  CHECK (state <> 'pending' OR attempts < 3),
  CHECK ((encrypted_payload IS NOT NULL) = (state IN ('pending', 'sending'))),
  CHECK ((lease_until IS NOT NULL) = (state = 'sending'))
);
CREATE INDEX email_jobs_ready_idx ON app.email_jobs (next_attempt_at, id) WHERE state = 'pending';
CREATE INDEX email_jobs_expiry_idx ON app.email_jobs (expires_at, id) WHERE state = 'pending';
CREATE INDEX email_jobs_lease_idx ON app.email_jobs (lease_until, id) WHERE state = 'sending';
CREATE INDEX email_jobs_owner_idx ON app.email_jobs (user_id);

REVOKE ALL ON app.password_reset_tokens, app.email_jobs FROM PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.password_reset_tokens, app.email_jobs TO task_app_runtime;

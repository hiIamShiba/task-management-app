-- Up Migration
CREATE TABLE app.verification_accounts (
  user_id uuid PRIMARY KEY REFERENCES app.users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  consumed_at timestamptz
);
CREATE INDEX verification_accounts_expiry_idx ON app.verification_accounts (expires_at, user_id);
GRANT SELECT, UPDATE (consumed_at) ON app.verification_accounts TO task_app_runtime;

CREATE FUNCTION app.provision_verification_account(account_id uuid, mailbox text, credential_hash text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF mailbox !~ ('^[^@]+[+]release-' || account_id::text || '@[^@]+$') THEN
    RAISE EXCEPTION 'Invalid verification account alias';
  END IF;
  INSERT INTO app.users (id, email, password_hash, display_name, locale, timezone)
    VALUES (account_id, mailbox, credential_hash, 'Release verification', 'en', 'UTC');
  INSERT INTO app.verification_accounts (user_id, expires_at)
    VALUES (account_id, clock_timestamp() + interval '15 minutes');
  UPDATE app.notification_preferences SET daily_summary_enabled = false WHERE user_id = account_id;
END $$;

CREATE FUNCTION app.cleanup_verification_account(account_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.verification_accounts WHERE user_id = account_id) THEN
    RETURN NOT EXISTS (SELECT 1 FROM app.users WHERE id = account_id);
  END IF;
  -- The first signed 64 bits of SHA-256 match ownerLockKey in the application.
  PERFORM pg_advisory_xact_lock(
    ('x' || left(encode(sha256(convert_to('task-app:owner:' || account_id::text, 'UTF8')), 'hex'), 16))::bit(64)::bigint
  );
  IF EXISTS (SELECT 1 FROM app.verification_accounts WHERE user_id = account_id) THEN
    DELETE FROM app.audit_events WHERE actor_user_id = account_id;
    DELETE FROM app.users WHERE id = account_id;
  END IF;
  RETURN NOT EXISTS (SELECT 1 FROM app.users WHERE id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.audit_events WHERE actor_user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.task_lists WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.tasks WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.auth_sessions WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.password_reset_tokens WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.email_jobs WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.notification_jobs WHERE user_id = account_id)
    AND NOT EXISTS (SELECT 1 FROM app.digest_plans WHERE user_id = account_id);
END $$;

CREATE FUNCTION app.expired_verification_accounts()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT user_id FROM app.verification_accounts WHERE expires_at <= statement_timestamp()
    ORDER BY expires_at, user_id
$$;

REVOKE EXECUTE ON FUNCTION
  app.provision_verification_account(uuid, text, text),
  app.cleanup_verification_account(uuid),
  app.expired_verification_accounts() FROM PUBLIC;

DO $$
BEGIN
  IF to_regrole('task_app_verifier') IS NOT NULL THEN
    GRANT USAGE ON SCHEMA app TO task_app_verifier;
    GRANT EXECUTE ON FUNCTION
      app.provision_verification_account(uuid, text, text),
      app.cleanup_verification_account(uuid),
      app.expired_verification_accounts()
      TO task_app_verifier;
  END IF;
END $$;

-- Down Migration
DROP FUNCTION app.expired_verification_accounts();
DROP FUNCTION app.cleanup_verification_account(uuid);
DROP FUNCTION app.provision_verification_account(uuid, text, text);
DROP TABLE app.verification_accounts;

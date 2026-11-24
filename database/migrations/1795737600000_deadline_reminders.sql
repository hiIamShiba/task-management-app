-- Up Migration
ALTER TABLE app.tasks ADD COLUMN reminder_offsets_minutes integer[] NOT NULL DEFAULT '{}'
  CHECK (app.valid_schedule_set(reminder_offsets_minutes, ARRAY[0,15,30,60,120,1440])
    AND (cardinality(reminder_offsets_minutes) = 0 OR due_time IS NOT NULL));

CREATE OR REPLACE FUNCTION app.protect_task_schedule() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW.scheduled_local_date, NEW.scheduled_due_boundary_utc, NEW.scheduled_timezone)
    IS DISTINCT FROM (OLD.scheduled_local_date, OLD.scheduled_due_boundary_utc, OLD.scheduled_timezone) THEN
    RAISE EXCEPTION 'immutable occurrence calendar' USING ERRCODE = '23514';
  END IF;
  IF (NEW.due_date, NEW.due_time, NEW.due_timezone, NEW.due_at_utc, NEW.reminder_offsets_minutes, NEW.status = 'completed')
    IS DISTINCT FROM (OLD.due_date, OLD.due_time, OLD.due_timezone, OLD.due_at_utc, OLD.reminder_offsets_minutes, OLD.status = 'completed') THEN
    NEW.schedule_revision := OLD.schedule_revision + 1;
  END IF;
  RETURN NEW;
END $$;

-- Tombstones retain delivery history without retaining the endpoint or keys.
ALTER TABLE app.push_subscriptions ALTER COLUMN encrypted_subscription DROP NOT NULL;
UPDATE app.push_subscriptions SET encrypted_subscription = NULL WHERE revoked_at IS NOT NULL;
ALTER TABLE app.push_subscriptions ADD CONSTRAINT push_subscription_key_state
  CHECK ((revoked_at IS NULL) = (encrypted_subscription IS NOT NULL));
CREATE INDEX push_subscriptions_rotate_idx
  ON app.push_subscriptions (encryption_key_version, id) WHERE revoked_at IS NULL;

-- Down Migration
DROP INDEX app.push_subscriptions_rotate_idx;
ALTER TABLE app.push_subscriptions DROP CONSTRAINT push_subscription_key_state;
-- Revoked ciphertext was erased. Preserve tombstones with an unusable placeholder.
UPDATE app.push_subscriptions SET encrypted_subscription = decode(repeat('00', 29), 'hex')
  WHERE revoked_at IS NOT NULL AND encrypted_subscription IS NULL;
ALTER TABLE app.push_subscriptions ALTER COLUMN encrypted_subscription SET NOT NULL;
CREATE OR REPLACE FUNCTION app.protect_task_schedule() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW.scheduled_local_date, NEW.scheduled_due_boundary_utc, NEW.scheduled_timezone)
    IS DISTINCT FROM (OLD.scheduled_local_date, OLD.scheduled_due_boundary_utc, OLD.scheduled_timezone) THEN
    RAISE EXCEPTION 'immutable occurrence calendar' USING ERRCODE = '23514';
  END IF;
  IF (NEW.due_date, NEW.due_time, NEW.due_timezone, NEW.due_at_utc)
    IS DISTINCT FROM (OLD.due_date, OLD.due_time, OLD.due_timezone, OLD.due_at_utc) THEN
    NEW.schedule_revision := OLD.schedule_revision + 1;
  END IF;
  RETURN NEW;
END $$;
ALTER TABLE app.tasks DROP COLUMN reminder_offsets_minutes;

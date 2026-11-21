-- Up Migration
CREATE FUNCTION app.valid_schedule_set(values_to_check integer[], permitted integer[])
RETURNS boolean LANGUAGE sql IMMUTABLE STRICT SET search_path = pg_catalog AS $$
  SELECT coalesce(array_ndims(values_to_check), 1) = 1 AND values_to_check <@ permitted
    AND cardinality(values_to_check) = (SELECT count(DISTINCT n) FROM unnest(values_to_check) AS n)
$$;

CREATE TABLE app.recurrence_series (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  list_id uuid NOT NULL,
  template_title text NOT NULL CHECK (char_length(template_title) BETWEEN 1 AND 200 AND template_title = btrim(template_title)),
  template_description text CHECK (char_length(template_description) <= 10000),
  template_priority text NOT NULL DEFAULT 'medium' CHECK (template_priority IN ('low', 'medium', 'high', 'urgent')),
  template_due_time time(0) CHECK (extract(second FROM template_due_time) = 0 AND template_due_time < '24:00'),
  template_reminder_offsets integer[] NOT NULL DEFAULT '{}' CHECK (
    app.valid_schedule_set(template_reminder_offsets, ARRAY[0,15,30,60,120,1440])
    AND (cardinality(template_reminder_offsets) = 0 OR template_due_time IS NOT NULL)),
  timezone text NOT NULL CHECK (app.valid_timezone(timezone)),
  frequency text NOT NULL,
  interval_weeks integer,
  weekdays integer[],
  month_days integer[],
  missing_day_policy text CHECK (missing_day_policy IN ('skip_month', 'use_last_day')),
  start_date date NOT NULL CHECK (isfinite(start_date)),
  anchor_week_start date,
  schedule_revision integer NOT NULL DEFAULT 1 CHECK (schedule_revision >= 1),
  last_generated_slot date CHECK (isfinite(last_generated_slot)),
  last_generated_due_boundary_utc timestamptz CHECK (isfinite(last_generated_due_boundary_utc)),
  next_evaluation_at_utc timestamptz CHECK (isfinite(next_evaluation_at_utc)),
  cancelled_at timestamptz CHECK (isfinite(cancelled_at)),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE (id, user_id, list_id),
  FOREIGN KEY (list_id,user_id) REFERENCES app.task_lists (id,user_id) ON DELETE CASCADE,
  CHECK (num_nonnulls(last_generated_slot,last_generated_due_boundary_utc) IN (0,2)),
  CHECK (cancelled_at IS NULL OR next_evaluation_at_utc IS NULL),
  CHECK (
    (frequency = 'weekly' AND interval_weeks IS NOT NULL AND interval_weeks BETWEEN 1 AND 3
      AND weekdays IS NOT NULL AND cardinality(weekdays) > 0
      AND app.valid_schedule_set(weekdays, ARRAY[1,2,3,4,5,6,7])
      AND extract(isodow FROM start_date)::integer = ANY(weekdays)
      AND anchor_week_start IS NOT NULL
      AND anchor_week_start = start_date - (extract(isodow FROM start_date)::integer - 1)
      AND month_days IS NULL AND missing_day_policy IS NULL)
    OR
    (frequency = 'monthly' AND weekdays IS NULL AND interval_weeks IS NULL AND anchor_week_start IS NULL
      AND month_days IS NOT NULL AND cardinality(month_days) > 0
      AND app.valid_schedule_set(month_days, '{1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31}')
      AND (NOT (month_days && ARRAY[29,30,31]) OR missing_day_policy IS NOT NULL))
  )
);
CREATE INDEX recurrence_series_list_idx ON app.recurrence_series (list_id,user_id);
CREATE INDEX recurrence_series_next_idx ON app.recurrence_series (next_evaluation_at_utc,id)
  WHERE cancelled_at IS NULL AND next_evaluation_at_utc IS NOT NULL;
CREATE TRIGGER recurrence_series_touch BEFORE UPDATE ON app.recurrence_series
  FOR EACH ROW EXECUTE FUNCTION app.touch_resource();
CREATE TRIGGER recurrence_series_identity BEFORE UPDATE ON app.recurrence_series
  FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();

ALTER TABLE app.tasks ADD COLUMN series_id uuid,
  ADD CONSTRAINT tasks_owned_series_fkey FOREIGN KEY (series_id,user_id,list_id)
    REFERENCES app.recurrence_series (id,user_id,list_id) ON DELETE SET NULL (series_id),
  ADD CHECK (series_id IS NULL OR (parent_task_id IS NULL AND scheduled_local_date IS NOT NULL));
CREATE INDEX tasks_series_idx ON app.tasks (series_id,user_id,list_id) WHERE series_id IS NOT NULL;
CREATE UNIQUE INDEX tasks_current_series_slot_idx ON app.tasks (series_id,scheduled_local_date) WHERE series_id IS NOT NULL;

CREATE TABLE app.recurrence_template_subtasks (
  id uuid PRIMARY KEY,
  series_id uuid NOT NULL,
  user_id uuid NOT NULL,
  list_id uuid NOT NULL,
  parent_template_id uuid CHECK (parent_template_id IS DISTINCT FROM id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200 AND title = btrim(title)),
  description text CHECK (char_length(description) <= 10000),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  position integer NOT NULL CHECK (position >= 0),
  UNIQUE (id,series_id),
  UNIQUE NULLS NOT DISTINCT (series_id,parent_template_id,position),
  FOREIGN KEY (series_id,user_id,list_id) REFERENCES app.recurrence_series (id,user_id,list_id) ON DELETE CASCADE,
  FOREIGN KEY (parent_template_id,series_id) REFERENCES app.recurrence_template_subtasks (id,series_id) ON DELETE CASCADE
);

CREATE TABLE app.recurrence_slots (
  series_id uuid NOT NULL,
  user_id uuid NOT NULL,
  list_id uuid NOT NULL,
  scheduled_local_date date NOT NULL CHECK (isfinite(scheduled_local_date)),
  scheduled_due_boundary_utc timestamptz NOT NULL CHECK (isfinite(scheduled_due_boundary_utc)),
  schedule_revision integer NOT NULL CHECK (schedule_revision >= 1),
  task_id uuid UNIQUE,
  deleted_at timestamptz CHECK (isfinite(deleted_at)),
  PRIMARY KEY (series_id,scheduled_local_date),
  FOREIGN KEY (series_id,user_id,list_id) REFERENCES app.recurrence_series (id,user_id,list_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id,user_id,list_id) REFERENCES app.tasks (id,user_id,list_id) ON DELETE SET NULL (task_id),
  CHECK (task_id IS NULL OR deleted_at IS NULL)
);
CREATE FUNCTION app.protect_recurrence_slot() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF (NEW.series_id, NEW.user_id, NEW.list_id, NEW.scheduled_local_date, NEW.scheduled_due_boundary_utc, NEW.schedule_revision)
      IS DISTINCT FROM (OLD.series_id, OLD.user_id, OLD.list_id, OLD.scheduled_local_date, OLD.scheduled_due_boundary_utc, OLD.schedule_revision)
      OR (OLD.deleted_at IS NOT NULL AND NEW IS DISTINCT FROM OLD)
      OR (OLD.task_id IS NOT NULL AND NEW.task_id IS NOT NULL AND NEW.task_id <> OLD.task_id) THEN
    RAISE EXCEPTION 'immutable recurrence slot' USING ERRCODE = '23514';
  END IF;
  IF OLD.task_id IS NOT NULL AND NEW.task_id IS NULL THEN
    NEW.deleted_at := transaction_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER recurrence_slots_protect BEFORE UPDATE ON app.recurrence_slots
  FOR EACH ROW EXECUTE FUNCTION app.protect_recurrence_slot();

CREATE TABLE app.task_reminders (
  id uuid PRIMARY KEY,
  task_id uuid NOT NULL,
  user_id uuid NOT NULL,
  offset_minutes integer NOT NULL CHECK (offset_minutes IN (0,15,30,60,120,1440)),
  fire_at_utc timestamptz NOT NULL CHECK (isfinite(fire_at_utc)),
  schedule_revision integer NOT NULL CHECK (schedule_revision >= 1),
  cancelled_at timestamptz CHECK (isfinite(cancelled_at)),
  UNIQUE (task_id,offset_minutes,schedule_revision),
  UNIQUE (id,task_id,user_id,schedule_revision),
  FOREIGN KEY (task_id,user_id) REFERENCES app.tasks (id,user_id) ON DELETE CASCADE
);

ALTER TABLE app.notification_preferences ADD COLUMN daily_summary_push_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE app.push_subscriptions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  endpoint_hash text NOT NULL UNIQUE CHECK (endpoint_hash ~ '^[0-9a-f]{64}$'),
  encrypted_subscription bytea NOT NULL CHECK (octet_length(encrypted_subscription) > 28),
  encryption_key_version integer NOT NULL CHECK (encryption_key_version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  last_used_at timestamptz CHECK (isfinite(last_used_at)),
  revoked_at timestamptz CHECK (isfinite(revoked_at)),
  UNIQUE (id,user_id)
);
CREATE INDEX push_subscriptions_owner_idx ON app.push_subscriptions (user_id,id);
CREATE TRIGGER push_subscriptions_identity BEFORE UPDATE ON app.push_subscriptions
  FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();

CREATE TABLE app.notification_jobs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  list_id uuid,
  task_id uuid,
  series_id uuid,
  reminder_id uuid,
  kind text NOT NULL,
  local_date date CHECK (isfinite(local_date)),
  schedule_revision integer NOT NULL CHECK (schedule_revision >= 1),
  scheduled_for_utc timestamptz NOT NULL CHECK (isfinite(scheduled_for_utc)),
  next_attempt_at timestamptz NOT NULL CHECK (isfinite(next_attempt_at)),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','sent','failed','cancelled','unknown')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  lease_token uuid,
  lease_until timestamptz CHECK (isfinite(lease_until)),
  devices_selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE (id,user_id),
  UNIQUE (id,user_id,lease_token),
  UNIQUE (reminder_id),
  FOREIGN KEY (list_id,user_id) REFERENCES app.task_lists (id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id,user_id,list_id) REFERENCES app.tasks (id,user_id,list_id) ON DELETE CASCADE ON UPDATE CASCADE,
  FOREIGN KEY (series_id,user_id,list_id) REFERENCES app.recurrence_series (id,user_id,list_id) ON DELETE CASCADE,
  FOREIGN KEY (reminder_id,task_id,user_id,schedule_revision)
    REFERENCES app.task_reminders (id,task_id,user_id,schedule_revision) ON DELETE CASCADE,
  CHECK ((status = 'processing' AND num_nonnulls(lease_token,lease_until) = 2)
      OR (status <> 'processing' AND num_nonnulls(lease_token,lease_until) = 0)),
  CHECK (
    (kind = 'recurrence' AND series_id IS NOT NULL AND list_id IS NOT NULL AND num_nonnulls(task_id,reminder_id,local_date) = 0)
    OR (kind = 'due' AND num_nonnulls(list_id,task_id,reminder_id) = 3 AND series_id IS NULL AND local_date IS NULL)
    OR (kind = 'digest' AND local_date IS NOT NULL AND num_nonnulls(list_id,task_id,series_id,reminder_id) = 0)
  )
);
CREATE UNIQUE INDEX notification_jobs_digest_key ON app.notification_jobs (user_id,local_date) WHERE kind = 'digest';
CREATE UNIQUE INDEX notification_jobs_series_revision_key ON app.notification_jobs (series_id,schedule_revision) WHERE kind = 'recurrence';
CREATE INDEX notification_jobs_ready_idx ON app.notification_jobs (kind,next_attempt_at,scheduled_for_utc,id) WHERE status = 'pending';
CREATE INDEX notification_jobs_lease_idx ON app.notification_jobs (kind,lease_until,id) WHERE status = 'processing';
CREATE INDEX notification_jobs_list_idx ON app.notification_jobs (list_id,user_id,id);
CREATE INDEX notification_jobs_task_idx ON app.notification_jobs (task_id,user_id,id) WHERE task_id IS NOT NULL;
CREATE TRIGGER notification_jobs_identity BEFORE UPDATE ON app.notification_jobs
  FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();

CREATE TABLE app.notification_deliveries (
  job_id uuid NOT NULL,
  subscription_id uuid NOT NULL,
  user_id uuid NOT NULL,
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','accepted','failed','cancelled','unknown')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT statement_timestamp() CHECK (isfinite(next_attempt_at)),
  accepted_at timestamptz CHECK (isfinite(accepted_at)),
  PRIMARY KEY (job_id,subscription_id),
  UNIQUE (job_id,subscription_id,user_id),
  FOREIGN KEY (job_id,user_id) REFERENCES app.notification_jobs (id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (subscription_id,user_id) REFERENCES app.push_subscriptions (id,user_id) ON DELETE CASCADE,
  CHECK ((state = 'accepted') = (accepted_at IS NOT NULL))
);
CREATE INDEX notification_deliveries_subscription_idx ON app.notification_deliveries (subscription_id,user_id);

-- An expired lease cannot prove that a disconnected worker has stopped sending.
CREATE TABLE app.notification_handoffs (
  user_id uuid PRIMARY KEY,
  job_id uuid NOT NULL UNIQUE,
  subscription_id uuid NOT NULL,
  lease_token uuid NOT NULL UNIQUE,
  worker_id uuid NOT NULL,
  started_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  FOREIGN KEY (job_id,user_id,lease_token)
    REFERENCES app.notification_jobs (id,user_id,lease_token) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY (job_id,subscription_id,user_id)
    REFERENCES app.notification_deliveries (job_id,subscription_id,user_id) ON DELETE RESTRICT
);

CREATE TABLE app.in_app_notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL,
  job_id uuid NOT NULL UNIQUE,
  list_id uuid,
  task_id uuid,
  kind text NOT NULL CHECK (kind IN ('due','digest')),
  message_key text NOT NULL CHECK (char_length(message_key) BETWEEN 1 AND 200),
  parameters jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(parameters) = 'object'),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  read_at timestamptz CHECK (isfinite(read_at)),
  FOREIGN KEY (job_id,user_id) REFERENCES app.notification_jobs (id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (list_id,user_id) REFERENCES app.task_lists (id,user_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id,user_id,list_id) REFERENCES app.tasks (id,user_id,list_id) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (task_id IS NULL OR list_id IS NOT NULL)
);
CREATE INDEX in_app_notifications_owner_idx ON app.in_app_notifications (user_id,created_at DESC,id DESC);
CREATE INDEX in_app_notifications_list_idx ON app.in_app_notifications (list_id,user_id);
CREATE INDEX in_app_notifications_task_idx ON app.in_app_notifications (task_id,user_id) WHERE task_id IS NOT NULL;

REVOKE EXECUTE ON FUNCTION app.valid_schedule_set(integer[],integer[]), app.protect_recurrence_slot() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.valid_schedule_set(integer[],integer[]), app.protect_recurrence_slot() TO task_app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.recurrence_series, app.recurrence_template_subtasks, app.recurrence_slots,
  app.task_reminders, app.push_subscriptions, app.notification_jobs, app.notification_deliveries, app.notification_handoffs,
  app.in_app_notifications TO task_app_runtime;

-- Down Migration
DROP TABLE app.in_app_notifications, app.notification_handoffs, app.notification_deliveries, app.notification_jobs,
  app.push_subscriptions, app.task_reminders, app.recurrence_slots, app.recurrence_template_subtasks;
ALTER TABLE app.notification_preferences DROP COLUMN daily_summary_push_enabled;
ALTER TABLE app.tasks DROP COLUMN series_id;
DROP TABLE app.recurrence_series;
DROP FUNCTION app.protect_recurrence_slot(), app.valid_schedule_set(integer[],integer[]);

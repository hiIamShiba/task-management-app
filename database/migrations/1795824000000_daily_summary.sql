-- Up Migration
CREATE TABLE app.digest_plans (
  user_id uuid PRIMARY KEY REFERENCES app.users ON DELETE CASCADE,
  next_plan_at timestamptz NOT NULL DEFAULT '-infinity'
);
CREATE INDEX digest_plans_ready_idx ON app.digest_plans (next_plan_at, user_id);
INSERT INTO app.digest_plans (user_id) SELECT user_id FROM app.notification_preferences;

CREATE FUNCTION app.initialize_digest_plan() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.digest_plans (user_id) VALUES (NEW.user_id);
  RETURN NEW;
END $$;
CREATE TRIGGER preferences_initialize_digest AFTER INSERT ON app.notification_preferences
  FOR EACH ROW EXECUTE FUNCTION app.initialize_digest_plan();

ALTER TABLE app.notification_jobs ADD COLUMN digest_expires_at timestamptz
  CHECK (digest_expires_at IS NULL OR (kind = 'digest' AND isfinite(digest_expires_at)
    AND scheduled_for_utc < digest_expires_at));

ALTER TABLE app.in_app_notifications ADD CONSTRAINT in_app_notifications_owner_key UNIQUE (id, user_id);
CREATE TABLE app.digest_tasks (
  notification_id uuid NOT NULL,
  user_id uuid NOT NULL,
  task_id uuid NOT NULL,
  PRIMARY KEY (notification_id, task_id),
  FOREIGN KEY (notification_id, user_id) REFERENCES app.in_app_notifications (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (task_id, user_id) REFERENCES app.tasks (id, user_id) ON DELETE CASCADE
);
CREATE INDEX digest_tasks_task_idx ON app.digest_tasks (task_id, user_id);
REVOKE EXECUTE ON FUNCTION app.initialize_digest_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.initialize_digest_plan() TO task_app_runtime;
GRANT SELECT, INSERT, UPDATE ON app.digest_plans TO task_app_runtime;
GRANT SELECT, INSERT ON app.digest_tasks TO task_app_runtime;

-- Down Migration
DROP TABLE app.digest_tasks;
ALTER TABLE app.in_app_notifications DROP CONSTRAINT in_app_notifications_owner_key;
ALTER TABLE app.notification_jobs DROP COLUMN digest_expires_at;
DROP TRIGGER preferences_initialize_digest ON app.notification_preferences;
DROP FUNCTION app.initialize_digest_plan();
DROP TABLE app.digest_plans;

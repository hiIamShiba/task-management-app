-- Up Migration
ALTER TABLE app.tasks
  ADD COLUMN scheduled_local_date date CHECK (isfinite(scheduled_local_date)),
  ADD COLUMN scheduled_due_boundary_utc timestamptz CHECK (isfinite(scheduled_due_boundary_utc)),
  ADD COLUMN scheduled_timezone text CHECK (app.valid_timezone(scheduled_timezone)),
  ADD COLUMN schedule_revision integer NOT NULL DEFAULT 1 CHECK (schedule_revision >= 1),
  ADD CONSTRAINT tasks_occurrence_calendar CHECK
    (num_nonnulls(scheduled_local_date, scheduled_due_boundary_utc, scheduled_timezone) IN (0, 3));

CREATE FUNCTION app.protect_task_schedule() RETURNS trigger LANGUAGE plpgsql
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
CREATE TRIGGER tasks_schedule BEFORE UPDATE ON app.tasks FOR EACH ROW EXECUTE FUNCTION app.protect_task_schedule();

-- Date-only boundaries are resolved on read. Invalidate dependent work atomically
-- with the zone change, including for tasks created before this migration.
CREATE FUNCTION app.replan_profile_zone() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  UPDATE app.tasks SET schedule_revision = schedule_revision + 1
    WHERE user_id = NEW.id AND due_date IS NOT NULL AND due_time IS NULL AND scheduled_local_date IS NULL;
  UPDATE app.notification_preferences SET schedule_revision = schedule_revision + 1 WHERE user_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER users_replan_timezone AFTER UPDATE OF timezone ON app.users FOR EACH ROW
  WHEN (NEW.timezone IS DISTINCT FROM OLD.timezone) EXECUTE FUNCTION app.replan_profile_zone();
REVOKE EXECUTE ON FUNCTION app.protect_task_schedule(), app.replan_profile_zone() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.protect_task_schedule(), app.replan_profile_zone() TO task_app_runtime;

-- Down Migration
DROP TRIGGER users_replan_timezone ON app.users;
DROP FUNCTION app.replan_profile_zone();
DROP TRIGGER tasks_schedule ON app.tasks;
DROP FUNCTION app.protect_task_schedule();
ALTER TABLE app.tasks DROP COLUMN schedule_revision, DROP COLUMN scheduled_local_date,
  DROP COLUMN scheduled_due_boundary_utc, DROP COLUMN scheduled_timezone;

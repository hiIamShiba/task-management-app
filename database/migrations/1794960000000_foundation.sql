-- Up Migration
CREATE FUNCTION app.valid_timezone(zone text) RETURNS boolean
LANGUAGE sql STABLE STRICT SET search_path = pg_catalog
AS $$ SELECT EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = zone) $$;

CREATE TABLE app.users (
  id uuid PRIMARY KEY,
  email text NOT NULL UNIQUE CHECK (email = lower(btrim(email)) AND length(email) BETWEEN 3 AND 320 AND position('@' in email) > 1),
  password_hash text NOT NULL CHECK (length(password_hash) BETWEEN 1 AND 1024),
  display_name text NOT NULL CHECK (display_name = btrim(display_name) AND length(display_name) BETWEEN 1 AND 80),
  locale text NOT NULL DEFAULT 'vi' CHECK (locale IN ('vi', 'en')),
  timezone text NOT NULL DEFAULT 'Asia/Ho_Chi_Minh' CHECK (app.valid_timezone(timezone)),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);

CREATE TABLE app.auth_sessions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  csrf_hash text NOT NULL CHECK (csrf_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at)),
  last_seen_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  revoked_at timestamptz,
  CHECK (expires_at > created_at AND last_seen_at >= created_at)
);
CREATE INDEX auth_sessions_user_idx ON app.auth_sessions (user_id);
CREATE INDEX auth_sessions_expiry_idx ON app.auth_sessions (expires_at);

CREATE TABLE app.task_lists (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  name text NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 200),
  is_system boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE (id, user_id)
);
CREATE UNIQUE INDEX task_lists_one_inbox_idx ON app.task_lists (user_id) WHERE is_system;

CREATE TABLE app.tasks (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES app.users ON DELETE CASCADE,
  list_id uuid NOT NULL,
  parent_task_id uuid,
  title text NOT NULL CHECK (title = btrim(title) AND length(title) BETWEEN 1 AND 200),
  description text CHECK (length(description) <= 10000),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'completed')),
  due_date date CHECK (isfinite(due_date)),
  due_time time(0) CHECK (extract(second FROM due_time) = 0),
  due_timezone text CHECK (app.valid_timezone(due_timezone)),
  due_at_utc timestamptz CHECK (isfinite(due_at_utc)),
  completed_at timestamptz CHECK (isfinite(completed_at)),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  UNIQUE (id, user_id),
  UNIQUE (id, user_id, list_id),
  FOREIGN KEY (list_id, user_id) REFERENCES app.task_lists (id, user_id) ON DELETE CASCADE,
  FOREIGN KEY (parent_task_id, user_id, list_id) REFERENCES app.tasks (id, user_id, list_id)
    ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
  CHECK (parent_task_id IS DISTINCT FROM id),
  CHECK ((status = 'completed') = (completed_at IS NOT NULL)),
  CHECK (
    (due_date IS NULL AND due_time IS NULL AND due_timezone IS NULL AND due_at_utc IS NULL)
    OR (due_date IS NOT NULL AND due_time IS NULL AND due_timezone IS NULL AND due_at_utc IS NULL)
    OR (due_date IS NOT NULL AND due_time IS NOT NULL AND due_timezone IS NOT NULL AND due_at_utc IS NOT NULL)
  )
);
CREATE INDEX tasks_owner_status_due_idx ON app.tasks (user_id, status, due_date, id);
CREATE INDEX tasks_list_idx ON app.tasks (list_id, user_id);
CREATE INDEX tasks_parent_idx ON app.tasks (parent_task_id, user_id, list_id);

CREATE TABLE app.notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES app.users ON DELETE CASCADE,
  daily_summary_enabled boolean NOT NULL DEFAULT true,
  daily_summary_local_time time(0) NOT NULL DEFAULT '06:00' CHECK (extract(second FROM daily_summary_local_time) = 0),
  schedule_revision integer NOT NULL DEFAULT 1 CHECK (schedule_revision >= 1),
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT transaction_timestamp()
);

CREATE TABLE app.audit_events (
  id uuid PRIMARY KEY,
  request_id uuid NOT NULL,
  actor_user_id uuid,
  event_code text NOT NULL CHECK (event_code IN ('TASK_TITLE_CHANGED')),
  resource_type text NOT NULL CHECK (resource_type IN ('task')),
  resource_id uuid NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT transaction_timestamp(),
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'failure'))
);
CREATE INDEX audit_events_request_idx ON app.audit_events (request_id);

CREATE TABLE app.auth_rate_limit_buckets (
  bucket_hash text NOT NULL CHECK (bucket_hash ~ '^[0-9a-f]{64}$'),
  window_start timestamptz NOT NULL CHECK (isfinite(window_start)),
  attempt_count integer NOT NULL DEFAULT 1 CHECK (attempt_count >= 1),
  expires_at timestamptz NOT NULL CHECK (isfinite(expires_at) AND expires_at > window_start),
  PRIMARY KEY (bucket_hash, window_start)
);
CREATE INDEX auth_rate_limit_expiry_idx ON app.auth_rate_limit_buckets (expires_at);

CREATE FUNCTION app.touch_resource() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  NEW.version := OLD.version + 1;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := transaction_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER users_touch BEFORE UPDATE ON app.users FOR EACH ROW EXECUTE FUNCTION app.touch_resource();
CREATE TRIGGER lists_touch BEFORE UPDATE ON app.task_lists FOR EACH ROW EXECUTE FUNCTION app.touch_resource();
CREATE TRIGGER tasks_touch BEFORE UPDATE ON app.tasks FOR EACH ROW EXECUTE FUNCTION app.touch_resource();
CREATE TRIGGER preferences_touch BEFORE UPDATE ON app.notification_preferences FOR EACH ROW EXECUTE FUNCTION app.touch_resource();

CREATE FUNCTION app.immutable_identity() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'immutable identity' USING ERRCODE = '23514';
  END IF;
  IF TG_TABLE_NAME <> 'users' THEN
    IF NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'immutable owner' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER users_identity BEFORE UPDATE ON app.users FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();
CREATE TRIGGER lists_identity BEFORE UPDATE ON app.task_lists FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();
CREATE TRIGGER tasks_identity BEFORE UPDATE ON app.tasks FOR EACH ROW EXECUTE FUNCTION app.immutable_identity();

CREATE FUNCTION app.protect_inbox() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.is_system AND EXISTS (SELECT 1 FROM app.users WHERE id = OLD.user_id) THEN
      RAISE EXCEPTION 'protected inbox' USING ERRCODE = '23514';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD.is_system IS DISTINCT FROM NEW.is_system OR (OLD.is_system AND NEW.name IS DISTINCT FROM OLD.name) THEN
    RAISE EXCEPTION 'protected inbox' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lists_protect_inbox BEFORE DELETE OR UPDATE ON app.task_lists FOR EACH ROW EXECUTE FUNCTION app.protect_inbox();

-- Exactly one Inbox/default preference is created atomically, including direct SQL inserts.
CREATE FUNCTION app.initialize_owner() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  INSERT INTO app.task_lists (id, user_id, name, is_system) VALUES (gen_random_uuid(), NEW.id, 'Inbox', true);
  INSERT INTO app.notification_preferences (user_id) VALUES (NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER users_initialize AFTER INSERT ON app.users FOR EACH ROW EXECUTE FUNCTION app.initialize_owner();

CREATE FUNCTION app.touch_membership_lists() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
DECLARE affected uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN affected := ARRAY[NEW.list_id];
  ELSIF TG_OP = 'DELETE' THEN affected := ARRAY[OLD.list_id];
  ELSIF NEW.list_id IS DISTINCT FROM OLD.list_id THEN affected := ARRAY[OLD.list_id, NEW.list_id];
  ELSE RETURN NEW;
  END IF;
  -- Services acquire owner lock first; sorted row locks also keep this trigger deterministic.
  PERFORM id FROM app.task_lists WHERE id = ANY(affected) ORDER BY id FOR UPDATE;
  UPDATE app.task_lists SET version = version + 1 WHERE id = ANY(affected);
  RETURN NULL;
END $$;
CREATE TRIGGER tasks_membership AFTER INSERT OR DELETE OR UPDATE OF list_id ON app.tasks
FOR EACH ROW EXECUTE FUNCTION app.touch_membership_lists();

REVOKE ALL ON ALL TABLES IN SCHEMA app FROM PUBLIC;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA app FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO task_app_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.users, app.auth_sessions, app.task_lists, app.tasks,
  app.notification_preferences, app.auth_rate_limit_buckets TO task_app_runtime;
GRANT INSERT, SELECT ON app.audit_events TO task_app_runtime;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO task_app_runtime;

-- Up Migration
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_event_code_check;
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_resource_type_check;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_kind_check CHECK (
  (resource_type = 'task' AND event_code IN ('TASK_TITLE_CHANGED', 'TASK_DELETED'))
  OR (resource_type = 'list' AND event_code = 'LIST_DELETED')
);

CREATE INDEX tasks_owner_created_idx ON app.tasks (user_id, created_at DESC, id DESC);
CREATE INDEX tasks_list_created_idx ON app.tasks (user_id, list_id, created_at DESC, id DESC);

-- A task's ETag also represents the membership of its deletion subtree.
CREATE FUNCTION app.touch_task_ancestors() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
DECLARE previous_parent uuid;
DECLARE next_parent uuid;
DECLARE owner uuid;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    previous_parent := OLD.parent_task_id;
    owner := OLD.user_id;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    next_parent := NEW.parent_task_id;
    owner := NEW.user_id;
  END IF;
  IF previous_parent IS NOT DISTINCT FROM next_parent THEN RETURN NULL; END IF;

  WITH RECURSIVE ancestors(id, parent_task_id) AS (
    SELECT id, parent_task_id FROM app.tasks
    WHERE user_id = owner AND id IN (previous_parent, next_parent)
    UNION
    SELECT t.id, t.parent_task_id FROM app.tasks t JOIN ancestors a ON a.parent_task_id = t.id
    WHERE t.user_id = owner
  )
  UPDATE app.tasks SET version = version + 1
  WHERE user_id = owner AND id IN (SELECT id FROM ancestors);
  RETURN NULL;
END $$;
REVOKE EXECUTE ON FUNCTION app.touch_task_ancestors() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.touch_task_ancestors() TO task_app_runtime;
CREATE TRIGGER tasks_touch_ancestors AFTER INSERT OR DELETE OR UPDATE OF parent_task_id
ON app.tasks FOR EACH ROW EXECUTE FUNCTION app.touch_task_ancestors();

-- Down Migration
DROP TRIGGER tasks_touch_ancestors ON app.tasks;
DROP FUNCTION app.touch_task_ancestors();
DROP INDEX app.tasks_list_created_idx;
DROP INDEX app.tasks_owner_created_idx;
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_kind_check;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_event_code_check
  CHECK (event_code IN ('TASK_TITLE_CHANGED')) NOT VALID;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_resource_type_check
  CHECK (resource_type IN ('task')) NOT VALID;

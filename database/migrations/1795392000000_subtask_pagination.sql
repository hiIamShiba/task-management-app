-- Up Migration
CREATE INDEX tasks_parent_created_idx
  ON app.tasks (user_id, parent_task_id, created_at DESC, id DESC)
  WHERE parent_task_id IS NOT NULL;

-- Down Migration
DROP INDEX app.tasks_parent_created_idx;

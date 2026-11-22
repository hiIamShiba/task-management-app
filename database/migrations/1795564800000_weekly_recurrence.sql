-- Up Migration
-- Preserve the original Monday anchor when a rule edit removes the starting weekday.
ALTER TABLE app.recurrence_series DROP CONSTRAINT recurrence_series_check3;
ALTER TABLE app.recurrence_series ADD CONSTRAINT recurrence_series_rule_check CHECK (
  (frequency = 'weekly' AND interval_weeks IS NOT NULL AND interval_weeks BETWEEN 1 AND 3
    AND weekdays IS NOT NULL AND cardinality(weekdays) > 0
    AND app.valid_schedule_set(weekdays, ARRAY[1,2,3,4,5,6,7])
    AND anchor_week_start IS NOT NULL
    AND anchor_week_start = start_date - (extract(isodow FROM start_date)::integer - 1)
    AND month_days IS NULL AND missing_day_policy IS NULL)
  OR
  (frequency = 'monthly' AND weekdays IS NULL AND interval_weeks IS NULL AND anchor_week_start IS NULL
    AND month_days IS NOT NULL AND cardinality(month_days) > 0
    AND app.valid_schedule_set(month_days, '{1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31}')
    AND (NOT (month_days && ARRAY[29,30,31]) OR missing_day_policy IS NOT NULL))
);

CREATE FUNCTION app.require_recurrence_start_match() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.frequency = 'weekly' AND NOT (extract(isodow FROM NEW.start_date)::integer = ANY(NEW.weekdays)) THEN
    RAISE EXCEPTION 'weekly start must match a selected weekday' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER recurrence_series_start_match BEFORE INSERT OR UPDATE OF start_date ON app.recurrence_series
  FOR EACH ROW EXECUTE FUNCTION app.require_recurrence_start_match();
REVOKE EXECUTE ON FUNCTION app.require_recurrence_start_match() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.require_recurrence_start_match() TO task_app_runtime;

ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_kind_check;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_kind_check CHECK (
  (resource_type = 'task' AND event_code IN ('TASK_TITLE_CHANGED', 'TASK_DELETED'))
  OR (resource_type = 'list' AND event_code = 'LIST_DELETED')
  OR (resource_type = 'series' AND event_code = 'SERIES_DELETED')
);

-- Down Migration
ALTER TABLE app.audit_events DROP CONSTRAINT audit_events_kind_check;
ALTER TABLE app.audit_events ADD CONSTRAINT audit_events_kind_check CHECK (
  (resource_type = 'task' AND event_code IN ('TASK_TITLE_CHANGED', 'TASK_DELETED'))
  OR (resource_type = 'list' AND event_code = 'LIST_DELETED')
) NOT VALID;
DROP TRIGGER recurrence_series_start_match ON app.recurrence_series;
DROP FUNCTION app.require_recurrence_start_match();
ALTER TABLE app.recurrence_series DROP CONSTRAINT recurrence_series_rule_check;
ALTER TABLE app.recurrence_series ADD CONSTRAINT recurrence_series_check3 CHECK (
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
) NOT VALID;

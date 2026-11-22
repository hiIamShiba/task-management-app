-- Up Migration
CREATE OR REPLACE FUNCTION app.require_recurrence_start_match() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
DECLARE
  last_day integer;
BEGIN
  IF NEW.frequency = 'weekly' AND NOT (extract(isodow FROM NEW.start_date)::integer = ANY(NEW.weekdays)) THEN
    RAISE EXCEPTION 'weekly start must match a selected weekday' USING ERRCODE = '23514';
  ELSIF NEW.frequency = 'monthly' THEN
    last_day := extract(day FROM (date_trunc('month', NEW.start_date::timestamp) + interval '1 month - 1 day'));
    IF NOT EXISTS (
      SELECT FROM unnest(NEW.month_days) AS selected(day)
      WHERE (CASE WHEN NEW.missing_day_policy = 'use_last_day' THEN least(selected.day, last_day)
                  ELSE selected.day END) = extract(day FROM NEW.start_date)
    ) THEN
      RAISE EXCEPTION 'monthly start must match an effective selected date' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

-- Down Migration
CREATE OR REPLACE FUNCTION app.require_recurrence_start_match() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog AS $$
BEGIN
  IF NEW.frequency = 'weekly' AND NOT (extract(isodow FROM NEW.start_date)::integer = ANY(NEW.weekdays)) THEN
    RAISE EXCEPTION 'weekly start must match a selected weekday' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

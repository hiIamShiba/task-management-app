-- Up Migration
-- Reset intake can insert and discard an unowned job within one transaction.
ALTER TABLE app.email_jobs ALTER CONSTRAINT email_jobs_user_id_fkey
  DEFERRABLE INITIALLY IMMEDIATE;

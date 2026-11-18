import "server-only";
import type { Pool } from "pg";
import type { Mail } from "../ports.ts";
import { decryptMail, type MailKind } from "./outbox.ts";
import { renderMail } from "./templates.ts";

type ClaimedMail = {
  id: string;
  kind: MailKind;
  encrypted_payload: Buffer;
  expires_at: Date;
  attempts: number;
};

const retrySeconds = [60, 300];

async function reconcile(db: Pool) {
  await db.query(`
    WITH stale AS (
      SELECT id FROM app.email_jobs
      WHERE (state = 'pending' AND expires_at <= statement_timestamp())
         OR (state = 'sending' AND (lease_until <= statement_timestamp() OR expires_at <= statement_timestamp()))
      ORDER BY expires_at, id LIMIT 100 FOR UPDATE SKIP LOCKED
    )
    UPDATE app.email_jobs AS job
    SET state = CASE job.state WHEN 'sending' THEN 'unknown' ELSE 'expired' END,
        encrypted_payload = NULL, lease_until = NULL
    FROM stale WHERE job.id = stale.id`);
  await db.query(`
    DELETE FROM app.password_reset_tokens WHERE id IN (
      SELECT id FROM app.password_reset_tokens WHERE expires_at <= statement_timestamp()
      ORDER BY expires_at LIMIT 100 FOR UPDATE SKIP LOCKED
    )`);
}

async function claim(db: Pool) {
  const {
    rows: [job],
  } = await db.query<ClaimedMail>(`
    WITH ready AS (
      SELECT id FROM app.email_jobs WHERE state = 'pending'
        AND next_attempt_at <= statement_timestamp() AND expires_at > statement_timestamp()
      ORDER BY next_attempt_at, id LIMIT 1 FOR UPDATE SKIP LOCKED
    )
    UPDATE app.email_jobs AS job
    SET state = 'sending', attempts = attempts + 1, lease_until = clock_timestamp() + interval '30 seconds'
    FROM ready WHERE job.id = ready.id
    RETURNING job.id, job.kind, job.encrypted_payload, job.expires_at, job.attempts`);
  return job;
}

async function deliver(
  job: ClaimedMail,
  key: Buffer,
  origin: string,
  mail: Mail,
) {
  let message;
  try {
    message = renderMail(origin, job, decryptMail(key, job));
  } catch {
    return "failed";
  }
  const remaining = job.expires_at.getTime() - Date.now();
  if (remaining <= 0) return "expired";
  const signal = AbortSignal.timeout(Math.min(remaining, 10_000));
  const timeout = new Promise<"unknown">((resolve) =>
    signal.addEventListener("abort", () => resolve("unknown"), { once: true }),
  );
  try {
    const result = await Promise.race([
      mail.send(message, signal).then(({ state }) => state),
      timeout,
    ]);
    return result === "rejected" ? "failed" : result;
  } catch {
    return "unknown";
  }
}

export async function dispatchAccountMail(
  db: Pool,
  key: Buffer,
  origin: string,
  mail: Mail,
  stopping: AbortSignal,
): Promise<number> {
  await reconcile(db);
  let processed = 0;
  for (; processed < 25 && !stopping.aborted; processed++) {
    const job = await claim(db);
    if (!job) break;
    const outcome = await deliver(job, key, origin, mail);
    const delay =
      outcome === "retryable" ? retrySeconds[job.attempts - 1] : undefined;
    const terminal =
      outcome === "retryable"
        ? delay === undefined
          ? "failed"
          : "expired"
        : outcome;
    await db.query(
      `WITH retry AS (
        SELECT statement_timestamp() + $4::int * interval '1 second' AS next
      )
      UPDATE app.email_jobs
      SET state = CASE WHEN retry.next < expires_at THEN 'pending' ELSE $3 END,
          encrypted_payload = CASE WHEN retry.next < expires_at THEN encrypted_payload END,
          next_attempt_at = COALESCE(retry.next, next_attempt_at), lease_until = NULL
      FROM retry WHERE id = $1 AND state = 'sending' AND attempts = $2`,
      [job.id, job.attempts, terminal, delay ?? null],
    );
  }
  return processed;
}

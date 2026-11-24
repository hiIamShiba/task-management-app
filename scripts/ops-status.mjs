import pg from "pg";

const strict = process.argv.includes("--strict");
const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const pool = new pg.Pool({
  connectionString: databaseUrl,
  max: 2,
  connectionTimeoutMillis: 5_000,
  statement_timeout: 10_000,
});
pool.on("error", () =>
  console.error(JSON.stringify({ code: "OPS_DB_IDLE_CONNECTION_ERROR" })),
);

try {
  const [emailStats, jobStats, handoffStats, pushStats] = await Promise.all([
    pool.query(`
      SELECT state, count(*)::int AS count,
        CASE WHEN state = 'pending'
          THEN EXTRACT(EPOCH FROM (now() - min(next_attempt_at)))::int
        END AS oldest_pending_sec
      FROM app.email_jobs
      GROUP BY state
      ORDER BY state
    `),
    pool.query(`
      SELECT kind, status, count(*)::int AS count,
        CASE WHEN status = 'pending'
          THEN EXTRACT(EPOCH FROM (now() - min(next_attempt_at)))::int
        END AS oldest_due_sec
      FROM app.notification_jobs
      GROUP BY kind, status
      ORDER BY kind, status
    `),
    pool.query(`
      SELECT count(*)::int AS active_guards,
        EXTRACT(EPOCH FROM (now() - min(started_at)))::int AS oldest_guard_sec
      FROM app.notification_handoffs
    `),
    pool.query(`
      SELECT encryption_key_version, count(*)::int AS active_subscriptions
      FROM app.push_subscriptions
      WHERE revoked_at IS NULL
      GROUP BY encryption_key_version
      ORDER BY encryption_key_version
    `),
  ]);

  const emailPending = emailStats.rows.find((r) => r.state === "pending");
  const pendingJobs = jobStats.rows.filter((r) => r.status === "pending");
  const oldestPendingJobSec = pendingJobs.reduce(
    (max, r) => Math.max(max, r.oldest_due_sec ?? 0),
    0,
  );
  const handoff = handoffStats.rows[0] ?? {
    active_guards: 0,
    oldest_guard_sec: null,
  };

  const alerts = [];
  if (emailPending && (emailPending.oldest_pending_sec ?? 0) > 300) {
    alerts.push("EMAIL_QUEUE_AGE_EXCEEDED");
  }
  if (pendingJobs.length > 0 && oldestPendingJobSec > 300) {
    alerts.push("NOTIFICATION_QUEUE_AGE_EXCEEDED");
  }
  if (
    (handoff.active_guards ?? 0) > 0 &&
    (handoff.oldest_guard_sec ?? 0) > 120
  ) {
    alerts.push("STALE_NOTIFICATION_HANDOFF_GUARD");
  }

  console.log(
    JSON.stringify(
      {
        checked_at: new Date().toISOString(),
        email_jobs: emailStats.rows,
        notification_jobs: jobStats.rows,
        notification_handoffs: handoff,
        push_subscriptions_by_key_version: pushStats.rows,
        alerts,
      },
      null,
      2,
    ),
  );

  if (strict && alerts.length > 0) {
    process.exitCode = 2;
  }
} finally {
  await pool.end();
}

import "server-only";
import type { PoolClient } from "pg";
import { catalogs } from "../../messages/catalog.ts";
import { formatDateTime, formatMessage } from "../../messages/format.ts";
import type { Locale } from "../../messages/locale.ts";
import type { EligibleJob } from "../automation/queue.ts";
import type { PushContent } from "../ports.ts";

export async function prepareDeadlinePush(
  client: PoolClient,
  job: EligibleJob,
): Promise<PushContent> {
  const {
    rows: [task],
  } = await client.query<{
    id: string;
    title: string;
    due_at_utc: Date;
    due_timezone: string;
    locale: Locale;
    expires_at: Date;
  }>(
    `SELECT t.id, t.title, t.due_at_utc, t.due_timezone, u.locale,
      t.due_at_utc + CASE r.offset_minutes WHEN 0 THEN interval '5 seconds' ELSE interval '0' END AS expires_at
     FROM app.tasks t JOIN app.users u ON u.id = t.user_id
     JOIN app.notification_jobs j ON j.task_id = t.id AND j.user_id = t.user_id
     JOIN app.task_reminders r ON r.id = j.reminder_id AND r.user_id = t.user_id
     WHERE j.user_id = $1 AND j.id = $2 AND j.lease_token = $3`,
    [job.user_id, job.id, job.lease_token],
  );
  if (!task) throw new Error("Deadline notification scope missing");
  const parameters = {
    title: task.title,
    time: formatDateTime(task.locale, task.due_at_utc, task.due_timezone),
  };
  const messages = catalogs[task.locale];
  return {
    messageKey: "push.dueBody",
    parameters,
    notification: {
      title: messages["push.dueTitle"],
      body: formatMessage(messages, task.locale, "push.dueBody", parameters),
      path: `/app/tasks/${task.id}`,
      expiresAt: task.expires_at.toISOString(),
    },
  };
}

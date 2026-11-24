import Link from "next/link";
import type {
  NotificationDetailsQuery,
  NotificationSummary,
} from "@/contracts/notifications";
import { catalogs } from "@/messages/catalog";
import {
  formatCalendarDate,
  formatDateTime,
  formatMessage,
} from "@/messages/format";
import type { Locale } from "@/messages/locale";
import { summaryPageSize } from "@/server/services/notifications";
import { MarkNotificationRead } from "./mark-notification-read";

export function NotificationSummaryCard({
  item,
  locale,
  query = {},
}: {
  item: NotificationSummary;
  locale: Locale;
  query?: NotificationDetailsQuery;
}) {
  const copy = catalogs[locale];
  const path = `/app/notifications/${item.id}`;
  return (
    <article className="summary-card" aria-labelledby={`summary-${item.id}`}>
      <header className="summary-header">
        <div>
          <h2 className="summary-heading" id={`summary-${item.id}`}>
            {copy["summary.title"]}
          </h2>
          <time dateTime={item.local_date}>
            {formatCalendarDate(locale, item.local_date)}
          </time>
        </div>
        <MarkNotificationRead id={item.id} read={item.read_at !== null} />
      </header>
      <div className="summary-groups">
        {(["today", "this_week"] as const).map((name) => {
          const { total, tasks } = item[name];
          const label =
            copy[name === "today" ? "summary.today" : "summary.thisWeek"];
          const expanded = query.group === name;
          const page = query.page ?? 1;
          const groupHref = (number: number) =>
            `${path}?group=${name}&page=${number}#${name}`;
          const headingId = `${name}-${item.id}`;
          return (
            <section
              key={name}
              id={expanded ? name : undefined}
              className="summary-group"
              aria-labelledby={headingId}
            >
              <div className="summary-header">
                <h3 id={headingId}>{label}</h3>
                <p className="muted">
                  {formatMessage(copy, locale, "summary.total", {
                    count: total,
                  })}
                </p>
              </div>
              {tasks.length ? (
                <ul className="summary-tasks">
                  {tasks.map((task) => (
                    <li key={task.id}>
                      <Link href={`/app/tasks/${task.id}`} prefetch={false}>
                        <span>{task.title}</span>
                        <small>
                          {task.due_time
                            ? formatDateTime(
                                locale,
                                new Date(
                                  `${task.due_date}T${task.due_time}:00Z`,
                                ),
                                "UTC",
                              )
                            : formatCalendarDate(locale, task.due_date)}
                          {" · "}
                          {copy[`priority.${task.priority}`]}
                        </small>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : total === 0 ? (
                <p className="muted">{copy["summary.emptyGroup"]}</p>
              ) : null}
              {expanded ? (
                <div className="summary-actions">
                  {page > 1 && (
                    <Link
                      className="button"
                      href={groupHref(page - 1)}
                      prefetch={false}
                    >
                      {copy["summary.previousTasks"]}
                    </Link>
                  )}
                  {page * summaryPageSize < total && (
                    <Link
                      className="button"
                      href={groupHref(page + 1)}
                      prefetch={false}
                    >
                      {copy["summary.nextTasks"]}
                    </Link>
                  )}
                </div>
              ) : (
                total > tasks.length && (
                  <Link
                    className="button"
                    href={groupHref(1)}
                    prefetch={false}
                    aria-label={formatMessage(
                      copy,
                      locale,
                      "summary.viewGroup",
                      { group: label },
                    )}
                  >
                    {copy["common.viewAll"]}
                  </Link>
                )
              )}
            </section>
          );
        })}
      </div>
    </article>
  );
}

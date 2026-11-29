import { notFound } from "next/navigation";
import { Workspace } from "@/components/account/workspace";
import { idSchema } from "@/contracts/resources";
import { ApiError } from "@/server/api/errors";
import { requirePageSession } from "@/server/auth/page-session";
import {
  loadTaskWorkspace,
  type WorkspaceKind,
} from "@/server/services/workspace";
import { systemClock } from "@/server/ports";
import { calendar } from "@/server/calendar";
import { TaskBoard } from "./task-board";
import { listHref } from "./task-copy";

function missingResource(error: unknown): never {
  if (error instanceof ApiError && error.code === "NOT_FOUND") notFound();
  throw error;
}

export async function TaskWorkspace({
  kind,
  id,
  params = {},
}: {
  kind: WorkspaceKind;
  id?: string;
  params?: Record<string, string | string[] | undefined>;
}) {
  const { user } = await requirePageSession(
    id ? `/app/${kind}/${id}` : `/app/${kind}`,
  );
  const parsed = id === undefined ? undefined : idSchema.safeParse(id);
  if (parsed && !parsed.success) notFound();

  const asOf = systemClock.now();
  const { lists, list, details, filters, query, page, failure } =
    await loadTaskWorkspace(user.id, kind, id, params, asOf).catch(
      missingResource,
    );
  const href = list ? listHref(list) : `/app/${kind}`;
  const todayDate =
    kind === "today" || kind === "upcoming"
      ? calendar.localDate(asOf.toISOString(), user.timezone)
      : undefined;
  const nextLocalDate =
    todayDate && calendar.endOfDate(todayDate, user.timezone);
  return (
    <Workspace
      user={user}
      view={list ? (list.is_system ? "inbox" : list.id) : kind}
      lists={lists}
    >
      <TaskBoard
        ownerId={user.id}
        key={`${user.id}:${href}:${details?.task.id ?? ""}`}
        href={href}
        list={list}
        lists={lists}
        timezone={user.timezone}
        asOf={asOf.getTime()}
        todayDate={todayDate}
        nextLocalDate={nextLocalDate ? Date.parse(nextLocalDate) : undefined}
        initialPage={
          page && {
            items: page.items.map(
              ({
                id,
                list_id,
                parent_task_id,
                title,
                priority,
                status,
                version,
                due_date,
                due_timezone,
                due_at_utc,
                due_boundary_utc,
              }) => ({
                id,
                list_id,
                parent_title: page.parent_titles?.[parent_task_id ?? ""],
                title,
                priority,
                status,
                version,
                due_date,
                due_timezone,
                due_at_utc,
                due_boundary_utc,
              }),
            ),
            next_cursor: page.next_cursor,
            total_count: page.total_count ?? 0,
          }
        }
        filters={filters}
        query={query}
        failure={failure}
        initialDetails={details}
      />
    </Workspace>
  );
}

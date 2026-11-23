import Link from "next/link";
import { accountTitle } from "@/components/account/account-page";
import { NotificationSummaryCard } from "@/components/account/notification-summary";
import { Workspace } from "@/components/account/workspace";
import { catalogs } from "@/messages/catalog";
import { ApiError } from "@/server/api/errors";
import { requirePageSession } from "@/server/auth/page-session";
import { getPool } from "@/server/db/pool";
import { createNotificationService } from "@/server/services/notifications";

const path = "/app/notifications";
export const generateMetadata = () => accountTitle("nav.notifications");

export default async function NotificationsPage({
  searchParams,
}: PageProps<"/app/notifications">) {
  const { user } = await requirePageSession(path);
  const { cursor } = await searchParams;
  const service = createNotificationService(await getPool());
  const page = Array.isArray(cursor)
    ? null
    : await service
        .list(user.id, { limit: 10, cursor })
        .catch((error: unknown) => {
          if (error instanceof ApiError && error.code === "VALIDATION_ERROR")
            return null;
          throw error;
        });
  const copy = catalogs[user.locale];
  return (
    <Workspace user={user} view="notifications">
      <div className="notifications-center">
        <header className="summary-header">
          <h1>{copy["nav.notifications"]}</h1>
          <Link className="button" href="/app/settings/notifications">
            {copy["notifications.settings"]}
          </Link>
        </header>
        {page === null ? (
          <p role="alert" className="workspace-empty">
            {copy["error.validation"]}
          </p>
        ) : page.items.length === 0 ? (
          <p className="workspace-empty">{copy["empty.notifications"]}</p>
        ) : (
          page.items.map((item) => (
            <NotificationSummaryCard
              key={item.id}
              item={item}
              locale={user.locale}
            />
          ))
        )}
        <div className="summary-actions">
          {cursor !== undefined && (
            <Link className="button" href={path}>
              {copy["notifications.latest"]}
            </Link>
          )}
          {page?.next_cursor && (
            <Link
              className="button"
              prefetch={false}
              href={{ pathname: path, query: { cursor: page.next_cursor } }}
            >
              {copy["notifications.older"]}
            </Link>
          )}
        </div>
      </div>
    </Workspace>
  );
}

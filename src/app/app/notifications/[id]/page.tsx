import Link from "next/link";
import { notFound } from "next/navigation";
import { accountTitle } from "@/components/account/account-page";
import { NotificationSummaryCard } from "@/components/account/notification-summary";
import { Workspace } from "@/components/account/workspace";
import { notificationDetailsQuerySchema } from "@/contracts/notifications";
import { idSchema } from "@/contracts/resources";
import { catalogs } from "@/messages/catalog";
import { ApiError } from "@/server/api/errors";
import { requirePageSession } from "@/server/auth/page-session";
import { getPool } from "@/server/db/pool";
import { createNotificationService } from "@/server/services/notifications";

export const generateMetadata = () => accountTitle("summary.title");

export default async function NotificationPage({
  params,
  searchParams,
}: PageProps<"/app/notifications/[id]">) {
  const id = idSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const { user } = await requirePageSession(`/app/notifications/${id.data}`);
  const query = notificationDetailsQuerySchema.safeParse(await searchParams);
  const service = createNotificationService(await getPool());
  const item = await service
    .get(user.id, id.data, query.success ? query.data : {})
    .catch((error: unknown) => {
      if (error instanceof ApiError && error.code === "NOT_FOUND") notFound();
      throw error;
    });
  const copy = catalogs[user.locale];
  return (
    <Workspace user={user} view="notifications">
      <div className="notifications-center">
        <header className="summary-header">
          <h1>{copy["nav.notifications"]}</h1>
          <Link className="button" href="/app/notifications">
            {copy["common.back"]}
          </Link>
        </header>
        <NotificationSummaryCard
          item={item}
          locale={user.locale}
          query={query.success ? query.data : undefined}
        />
      </div>
    </Workspace>
  );
}

import Link from "next/link";
import { accountTitle } from "@/components/account/account-page";
import { BrowserPush } from "@/components/account/browser-push";
import { NotificationPreferencesForm } from "@/components/account/notification-preferences";
import { Workspace } from "@/components/account/workspace";
import { catalogs } from "@/messages/catalog";
import { requirePageSession } from "@/server/auth/page-session";
import { getPool } from "@/server/db/pool";
import { createNotificationService } from "@/server/services/notifications";

export const generateMetadata = () => accountTitle("notifications.settings");

export default async function NotificationSettingsPage() {
  const { user } = await requirePageSession("/app/settings/notifications");
  const preferences = await createNotificationService(
    await getPool(),
  ).preferences(user.id);
  const copy = catalogs[user.locale];
  return (
    <Workspace user={user} view="notification-settings">
      <div className="notifications-center">
        <header className="summary-header">
          <h1>{copy["notifications.settings"]}</h1>
          <Link className="button" href="/app/notifications">
            {copy["nav.notifications"]}
          </Link>
        </header>
        <div>
          <NotificationPreferencesForm
            key={user.id}
            preferences={preferences}
          />
          <BrowserPush key={user.id} owner={user.id} />
        </div>
      </div>
    </Workspace>
  );
}

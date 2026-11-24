import Link from "next/link";
import { accountTitle } from "@/components/account/account-page";
import { ProfileForm } from "@/components/account/profile-form";
import { BrowserPush } from "@/components/account/browser-push";
import { Workspace } from "@/components/account/workspace";
import { catalogs } from "@/messages/catalog";
import { requirePageSession } from "@/server/auth/page-session";

export const generateMetadata = () => accountTitle("nav.profile");

export default async function ProfilePage() {
  const { user } = await requirePageSession("/app/settings/profile");
  return (
    <Workspace user={user} view="profile">
      <h1>{catalogs[user.locale]["nav.profile"]}</h1>
      <ProfileForm user={user} />
      <BrowserPush key={user.id} owner={user.id} />
      <Link
        className="button notification-settings-link"
        href="/app/settings/notifications"
      >
        {catalogs[user.locale]["notifications.settings"]}
      </Link>
    </Workspace>
  );
}

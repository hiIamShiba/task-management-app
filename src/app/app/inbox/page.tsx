import { accountTitle } from "@/components/account/account-page";
import { Workspace } from "@/components/account/workspace";
import { Icon } from "@/components/shell/icon";
import { catalogs } from "@/messages/catalog";
import { requirePageSession } from "@/server/auth/page-session";

export const generateMetadata = () => accountTitle("nav.inbox");

export default async function InboxPage() {
  const { user } = await requirePageSession("/app/inbox");
  const copy = catalogs[user.locale];
  return (
    <Workspace user={user} view="inbox">
      <h1>{copy["nav.inbox"]}</h1>
      <div className="workspace-empty">
        <span className="row-mark">
          <Icon name="inbox" />
        </span>
        <p>{copy["empty.inbox"]}</p>
      </div>
    </Workspace>
  );
}

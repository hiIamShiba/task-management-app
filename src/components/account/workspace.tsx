import Link from "next/link";
import { Icon } from "@/components/shell/icon";
import type { Account } from "@/contracts/auth";
import { catalogs } from "@/messages/catalog";
import { LogoutButton } from "./logout-button";

export function Workspace({
  user,
  view,
  children,
}: {
  user: Account;
  view: "inbox" | "profile";
  children: React.ReactNode;
}) {
  const copy = catalogs[user.locale];
  return (
    <div className="workspace-layout">
      <a className="skip-link" href="#main-content">
        {copy["a11y.skipContent"]}
      </a>
      <header className="shell-header account-header">
        <div className="brand">
          <span className="brand-mark">
            <Icon name="brand" />
          </span>
          {copy["app.name"]}
        </div>
        <LogoutButton />
      </header>
      <div className="workspace-grid">
        <nav
          className="workspace-nav"
          aria-label={copy["workspace.navigation"]}
        >
          <Link
            href="/app/inbox"
            prefetch={false}
            aria-current={view === "inbox" ? "page" : undefined}
          >
            <Icon name="inbox" />
            {copy["nav.inbox"]}
          </Link>
          <Link
            href="/app/settings/profile"
            prefetch={false}
            aria-current={view === "profile" ? "page" : undefined}
          >
            <Icon name="settings" />
            {copy["nav.settings"]}
          </Link>
        </nav>
        <main id="main-content" tabIndex={-1} className="workspace-content">
          {children}
        </main>
      </div>
    </div>
  );
}

import Link from "next/link";
import { Icon } from "@/components/shell/icon";
import { CreateListButton } from "@/components/tasks/list-controls";
import { listHref } from "@/components/tasks/task-copy";
import type { Account } from "@/contracts/auth";
import type { CountedList } from "@/contracts/resources";
import { catalogs } from "@/messages/catalog";
import { loadWorkspaceLists } from "@/server/services/workspace";
import { WorkspaceDrawer } from "./workspace-drawer";
import { LogoutButton } from "./logout-button";

export async function Workspace({
  user,
  view,
  lists,
  children,
}: {
  user: Account;
  view: string;
  lists?: CountedList[];
  children: React.ReactNode;
}) {
  const copy = catalogs[user.locale];
  const items = lists ?? (await loadWorkspaceLists(user.id));
  const navigation = (
    <nav className="workspace-nav" aria-label={copy["workspace.navigation"]}>
      {(
        [
          "inbox",
          "today",
          "upcoming",
          "completed",
          "dashboard",
          "notifications",
        ] as const
      ).map((item) => (
        <Link
          key={item}
          href={`/app/${item}`}
          prefetch={false}
          aria-current={view === item ? "page" : undefined}
        >
          <Icon name={item} />
          {copy[`nav.${item}`]}
        </Link>
      ))}
      <Link
        href="/app/settings/profile"
        prefetch={false}
        aria-current={view === "profile" ? "page" : undefined}
      >
        <Icon name="settings" />
        {copy["nav.settings"]}
      </Link>
      <div className="workspace-list-nav">
        <div className="workspace-list-nav-heading">
          <h2>{copy["nav.lists"]}</h2>
          <CreateListButton />
        </div>
        <ul>
          {items
            .filter((list) => !list.is_system)
            .map((list) => (
              <li key={list.id}>
                <Link
                  href={listHref(list)}
                  prefetch={false}
                  aria-current={view === list.id ? "page" : undefined}
                >
                  <Icon name="lists" />
                  <span>{list.name}</span>
                </Link>
              </li>
            ))}
        </ul>
      </div>
    </nav>
  );
  return (
    <div className="workspace-layout">
      <a className="skip-link" href="#main-content" tabIndex={0}>
        {copy["a11y.skipContent"]}
      </a>
      <header className="shell-header account-header">
        <div className="brand">
          <WorkspaceDrawer key={view}>{navigation}</WorkspaceDrawer>
          <span className="brand-mark">
            <Icon name="brand" />
          </span>
          {copy["app.name"]}
        </div>
        <LogoutButton />
      </header>
      <div className="workspace-grid">
        {navigation}
        <main id="main-content" tabIndex={-1} className="workspace-content">
          {children}
        </main>
      </div>
    </div>
  );
}

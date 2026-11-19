import Link from "next/link";
import { catalogs } from "@/messages/catalog";
import { getRequestLocale } from "@/server/locale";

export default async function WorkspaceNotFound() {
  const copy = catalogs[await getRequestLocale()];
  return (
    <main className="workspace-content">
      <h1>{copy["error.notFound"]}</h1>
      <Link href="/app/inbox" className="button">
        {copy["nav.inbox"]}
      </Link>
    </main>
  );
}

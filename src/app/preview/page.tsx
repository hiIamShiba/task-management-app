import { PreviewShell } from "@/components/shell/preview-shell";
import { getPreviewView } from "@/components/shell/preview-views";
import { catalogs } from "@/messages/catalog";
import { getPageSession } from "@/server/auth/page-session";
import { getRequestLocale } from "@/server/locale";

export async function generateMetadata() {
  return { title: catalogs[await getRequestLocale()]["shell.preview"] };
}

export default async function PreviewPage({
  searchParams,
}: PageProps<"/preview">) {
  const [params, session] = await Promise.all([searchParams, getPageSession()]);
  return (
    <PreviewShell
      view={getPreviewView(params.view)}
      signedIn={Boolean(session)}
    />
  );
}

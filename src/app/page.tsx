import { PreviewShell } from "@/components/shell/preview-shell";
import { getPreviewView } from "@/components/shell/preview-views";

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const view = getPreviewView((await searchParams).view);
  return <PreviewShell view={view} />;
}

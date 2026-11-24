import { notFound, redirect } from "next/navigation";
import { requirePageSession } from "@/server/auth/page-session";

export default async function ProtectedPath({
  params,
}: PageProps<"/app/[...path]">) {
  const path = `/app/${(await params).path.join("/")}`;
  await requirePageSession(path);
  if (path === "/app/settings") redirect("/app/settings/profile");
  if (path === "/app/settings/language")
    redirect("/app/settings/profile#profile-locale");
  notFound();
}

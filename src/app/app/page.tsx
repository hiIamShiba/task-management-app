import { redirect } from "next/navigation";
import { requirePageSession } from "@/server/auth/page-session";

export default async function AppPage() {
  await requirePageSession("/app");
  redirect("/app/inbox");
}

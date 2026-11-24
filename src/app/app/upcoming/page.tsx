import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.upcoming");

export default async function UpcomingPage({
  searchParams,
}: PageProps<"/app/upcoming">) {
  return <TaskWorkspace kind="upcoming" params={await searchParams} />;
}

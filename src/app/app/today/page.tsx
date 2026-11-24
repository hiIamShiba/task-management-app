import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.today");

export default async function TodayPage({
  searchParams,
}: PageProps<"/app/today">) {
  return <TaskWorkspace kind="today" params={await searchParams} />;
}

import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.completed");

export default async function CompletedPage({
  searchParams,
}: PageProps<"/app/completed">) {
  return <TaskWorkspace kind="completed" params={await searchParams} />;
}

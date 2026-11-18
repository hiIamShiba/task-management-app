import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("task.details");

export default async function TaskPage({
  params,
}: PageProps<"/app/tasks/[id]">) {
  return <TaskWorkspace kind="tasks" id={(await params).id} />;
}

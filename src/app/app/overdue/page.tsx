import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.overdue");

export default async function OverduePage({
  searchParams,
}: PageProps<"/app/overdue">) {
  return <TaskWorkspace kind="overdue" params={await searchParams} />;
}

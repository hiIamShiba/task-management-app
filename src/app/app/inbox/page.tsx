import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.inbox");

export default async function InboxPage({
  searchParams,
}: PageProps<"/app/inbox">) {
  return (
    <TaskWorkspace
      kind="inbox"
      completed={(await searchParams).status === "completed"}
    />
  );
}

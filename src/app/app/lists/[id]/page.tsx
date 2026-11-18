import { accountTitle } from "@/components/account/account-page";
import { TaskWorkspace } from "@/components/tasks/task-workspace";

export const generateMetadata = () => accountTitle("nav.lists");

export default async function ListPage({
  params,
  searchParams,
}: PageProps<"/app/lists/[id]">) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return (
    <TaskWorkspace
      kind="lists"
      id={id}
      completed={query.status === "completed"}
    />
  );
}

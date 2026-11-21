import { accountTitle } from "@/components/account/account-page";
import { Workspace } from "@/components/account/workspace";
import { Dashboard } from "@/components/tasks/dashboard";
import { dashboardQuerySchema } from "@/contracts/resources";
import { ApiError } from "@/server/api/errors";
import { requirePageSession } from "@/server/auth/page-session";
import { getPool } from "@/server/db/pool";
import { createTaskService } from "@/server/services/tasks";
import { loadWorkspaceLists } from "@/server/services/workspace";

export const generateMetadata = () => accountTitle("nav.dashboard");

async function loadCounts(
  owner: string,
  filters: ReturnType<typeof dashboardQuerySchema.safeParse>,
) {
  if (!filters.success) return { failure: "validation" as const };
  try {
    return {
      counts: await createTaskService(await getPool()).dashboard(
        owner,
        filters.data,
      ),
    };
  } catch (error) {
    return {
      failure:
        error instanceof ApiError && error.code === "NOT_FOUND"
          ? ("validation" as const)
          : ("load" as const),
    };
  }
}

export default async function DashboardPage({
  searchParams,
}: PageProps<"/app/dashboard">) {
  const [{ user }, params] = await Promise.all([
    requirePageSession("/app/dashboard"),
    searchParams,
  ]);
  const parsed = dashboardQuerySchema.safeParse(params);
  const [lists, { counts, failure }] = await Promise.all([
    loadWorkspaceLists(user.id),
    loadCounts(user.id, parsed),
  ]);
  const filters = { status: "all" as const, ...parsed.data };
  if (filters.list_id) {
    filters.list_id = lists.find(
      ({ id }) => id === filters.list_id?.toLowerCase(),
    )?.id;
  }
  return (
    <Workspace user={user} view="dashboard" lists={lists}>
      <Dashboard
        lists={lists}
        filters={filters}
        counts={counts}
        failure={failure}
      />
    </Workspace>
  );
}

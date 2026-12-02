"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Feedback } from "@/components/shell/feedback";
import { Icon, type IconName } from "@/components/shell/icon";
import type {
  CountedList,
  DashboardCounts,
  DashboardQuery,
} from "@/contracts/resources";
import { useLanguage } from "@/messages/provider";
import { taskQueryParams } from "./task-copy";
import { TaskFilterForm } from "./task-filters";

const icons = {
  active: "task",
  completed: "completed",
  overdue: "upcoming",
} satisfies Record<keyof DashboardCounts, IconName>;
const metrics = ["active", "completed", "overdue"] as const;

function filteredHref(path: string, filters: DashboardQuery) {
  const query = taskQueryParams({
    ...filters,
    status: filters.status === "all" ? undefined : filters.status,
  }).toString();
  return query ? `${path}?${query}` : path;
}

export function Dashboard({
  counts,
  failure,
  filters,
  lists,
}: {
  counts?: DashboardCounts;
  failure?: "validation" | "load";
  filters: DashboardQuery;
  lists: CountedList[];
}) {
  const { locale, t } = useLanguage();
  const router = useRouter();
  const [pending, startNavigation] = useTransition();
  const number = new Intl.NumberFormat(locale);

  function applyFilters(filters: DashboardQuery) {
    startNavigation(() =>
      router.push(filteredHref("/app/dashboard", filters), {
        scroll: false,
      }),
    );
  }

  return (
    <div className="workspace-dashboard">
      <h1>{t("nav.dashboard")}</h1>
      <TaskFilterForm
        filters={filters}
        lists={lists}
        showSort={false}
        invalidFilters={failure === "validation"}
        pending={pending}
        onApply={applyFilters}
        onClear={() => applyFilters({})}
      />
      {pending && <Feedback state={{ kind: "loading" }} />}
      {failure === "load" && !pending && (
        <Feedback
          state={{
            kind: "error",
            recover: () => startNavigation(() => router.refresh()),
          }}
        />
      )}
      {failure === "validation" && !pending && (
        <p className="feedback feedback--error" role="alert">
          {t("search.invalidFilters")}
        </p>
      )}
      <div aria-live="polite" aria-busy={pending || undefined}>
        {counts && (
          <dl className="dashboard-counts">
            {metrics.map((metric) => (
              <div
                key={metric}
                className="dashboard-count relative"
                data-metric={metric}
              >
                <dt>
                  <Icon name={icons[metric]} />
                  {metric === "overdue" ? (
                    <Link
                      href={filteredHref("/app/overdue", filters)}
                      prefetch={false}
                      className="underline underline-offset-4 after:absolute after:inset-0"
                      aria-describedby="overdue-count"
                    >
                      {t("dashboard.overdue")}
                    </Link>
                  ) : (
                    t(`dashboard.${metric}`)
                  )}
                </dt>
                <dd id={metric === "overdue" ? "overdue-count" : undefined}>
                  {number.format(counts[metric])}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </div>
  );
}

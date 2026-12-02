import { randomUUID } from "node:crypto";
import { expect, test } from "../support/browser-test";
import { Temporal } from "temporal-polyfill";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import account from "../../src/messages/auth.json" with { type: "json" };
import { formatCalendarDate } from "../../src/messages/format";
import resources from "../../src/messages/tasks.json" with { type: "json" };

const timezone = "Asia/Ho_Chi_Minh";

for (const locale of ["vi", "en"] as const) {
  test(`${locale} dashboard follows capture, organization, completion, deletion, and saved settings`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(75_000);
    const t = { ...baseline[locale], ...resources[locale], ...account[locale] };
    const switched = locale === "vi" ? "en" : "vi";
    const email = `${randomUUID()}@example.test`;
    const password = "Dashboard browser verification password";
    const title = "Review milestone notes";
    const listName = "Launch prep";
    const csrf = await (await page.request.get("/api/v1/auth/csrf")).json();
    expect(
      (
        await page.request.post("/api/v1/auth/register", {
          headers: {
            Origin: baseURL!,
            "X-CSRF-Token": String(csrf.csrf_token),
          },
          data: {
            email,
            password,
            display_name: "Dashboard Owner",
            locale,
            timezone,
          },
        })
      ).status(),
    ).toBe(202);

    async function signIn(language: "vi" | "en") {
      const copy = baseline[language];
      await page.goto("/app/dashboard");
      await expect(page).toHaveURL(/\/login\?returnTo=%2Fapp%2Fdashboard$/);
      await page.getByLabel(copy["auth.email"]).fill(email);
      await page.getByLabel(copy["auth.password"]).fill(password);
      await page
        .getByRole("button", { name: copy["auth.login"], exact: true })
        .click();
      await expect(page).toHaveURL(/\/app\/dashboard$/);
    }

    const main = page.getByRole("main");
    async function navigate(label: string) {
      if (isMobile)
        await page.getByRole("button", { name: t["nav.menu"] }).click();
      await page
        .getByRole("navigation", { name: t["workspace.navigation"] })
        .getByRole("link", { name: label, exact: true })
        .click();
    }

    async function counts(active: number, completed: number, overdue: number) {
      for (const [metric, count] of Object.entries({
        active,
        completed,
        overdue,
      })) {
        await expect(main.locator(`[data-metric="${metric}"] dd`)).toHaveText(
          String(count),
        );
      }
    }

    await page.goto("/app/today");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Fapp%2Ftoday$/);
    await signIn("vi");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(
      main.getByRole("heading", { name: t["nav.dashboard"] }),
    ).toBeVisible();
    await expect(
      main.getByText(t["dashboard.overdue"], { exact: true }),
    ).toBeVisible();
    await counts(0, 0, 0);
    await page.goto("/app/dashboard?date_to=invalid");
    await expect(main.getByRole("alert")).toHaveText(
      t["search.invalidFilters"],
    );
    await main.getByRole("button", { name: t["search.clear"] }).click();
    await counts(0, 0, 0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    await navigate(t["nav.inbox"]);
    await main.locator(".workspace-quick-launcher").click();
    const quick = main.getByLabel(t["task.title"], { exact: true });
    await quick.fill(title);
    await quick.press("Enter");
    const row = main.getByRole("link").filter({ hasText: title });
    await expect(row).toBeVisible();

    if (isMobile)
      await page.getByRole("button", { name: t["nav.menu"] }).click();
    await page
      .getByRole("button", { name: t["list.create"], exact: true })
      .click();
    const create = page.getByRole("dialog", { name: t["list.create"] });
    await create.getByLabel(t["list.name"]).fill(listName);
    await create.getByRole("button", { name: t["list.create"] }).click();
    await expect(main.getByRole("heading", { name: listName })).toBeVisible();
    const listId = page.url().split("/").at(-1)!;

    await navigate(t["nav.inbox"]);
    await row.click();
    const editor = page.getByRole("dialog", { name: t["task.details"] });
    await editor
      .getByLabel(t["task.list"], { exact: true })
      .selectOption(listId);
    const yesterday = Temporal.Now.plainDateISO(timezone)
      .subtract({ days: 1 })
      .toString();
    await editor.getByLabel(t["task.dueDate"], { exact: true }).fill(yesterday);
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(editor).toHaveCount(0);
    await navigate(t["nav.dashboard"]);
    await counts(1, 0, 1);

    const filterTrigger = main.locator(".workspace-filter-trigger");
    await expect(filterTrigger).toContainText(t["filter.none"]);
    await expect(filterTrigger).not.toHaveAttribute("aria-haspopup");
    await filterTrigger.click();
    const filterForm = main.locator(".workspace-filter-panel");
    await expect(filterForm).toBeVisible();
    await filterForm
      .getByLabel(t["task.list"], { exact: true })
      .selectOption(listId);
    await filterForm
      .getByLabel(t["task.status"], { exact: true })
      .selectOption("todo");
    await filterForm
      .getByLabel(t["task.priority"], { exact: true })
      .selectOption("medium");
    await filterForm
      .getByLabel(t["search.dateFrom"], { exact: true })
      .fill(yesterday);
    await filterForm
      .getByLabel(t["search.dateTo"], { exact: true })
      .fill(yesterday);
    await filterForm.getByRole("button", { name: t["search.apply"] }).click();
    const applied = new URLSearchParams({
      date_from: yesterday,
      date_to: yesterday,
      list_id: listId,
      priority: "medium",
      status: "todo",
    });
    await expect(page).toHaveURL(`/app/dashboard?${applied}`);
    await expect(filterTrigger).not.toContainText(t["filter.none"]);
    await expect(filterTrigger).toContainText(listName);
    await expect(filterTrigger).toContainText(
      formatCalendarDate(locale, yesterday),
    );
    await expect(filterTrigger).not.toContainText(yesterday);
    await page.reload();
    await filterTrigger.click();
    await expect(
      filterForm.getByLabel(t["task.list"], { exact: true }),
    ).toHaveValue(listId);
    await filterTrigger.click();
    await counts(1, 0, 1);

    const overdue = main.getByRole("link", { name: t["dashboard.overdue"] });
    await expect(overdue).toHaveAccessibleDescription("1");
    await overdue.click();
    await expect(page).toHaveURL(`/app/overdue?${applied}`);
    await expect(
      main.getByRole("heading", { name: t["dashboard.overdue"] }),
    ).toBeVisible();
    await expect(main.locator(".workspace-task-rows > li")).toHaveCount(1);
    await expect(row).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(`/app/dashboard?${applied}`);
    await counts(1, 0, 1);
    await filterTrigger.click();
    await expect(
      filterForm.getByLabel(t["task.list"], { exact: true }),
    ).toHaveValue(listId);
    await expect(
      filterForm.getByLabel(t["task.status"], { exact: true }),
    ).toHaveValue("todo");
    await expect(
      filterForm.getByLabel(t["task.priority"], { exact: true }),
    ).toHaveValue("medium");
    await expect(
      filterForm.getByLabel(t["search.dateFrom"], { exact: true }),
    ).toHaveValue(yesterday);
    await expect(
      filterForm.getByLabel(t["search.dateTo"], { exact: true }),
    ).toHaveValue(yesterday);
    await filterTrigger.click();

    await navigate(listName);
    await main
      .getByRole("button", {
        name: t["task.completeNamed"].replace("{title}", title),
      })
      .click();
    await expect(row).toHaveCount(0);
    await navigate(t["nav.dashboard"]);
    await counts(0, 1, 0);

    await navigate(listName);
    await main
      .getByRole("button", { name: t["list.delete"], exact: true })
      .click();
    await page
      .getByRole("dialog", { name: t["list.deleteTitle"] })
      .getByRole("button", { name: t["list.delete"], exact: true })
      .click();
    await expect(page).toHaveURL(/\/app\/inbox$/);
    await navigate(t["nav.dashboard"]);
    await counts(0, 0, 0);

    await page.goto("/app/settings/language");
    await expect(page).toHaveURL(/\/app\/settings\/profile#profile-locale$/);
    await main.getByLabel(t["profile.displayName"]).fill("Updated Owner");
    await main.getByLabel(t["profile.timezone"]).fill("Europe/Paris");
    await main.getByLabel(t["nav.language"]).selectOption(switched);
    await main.getByRole("button", { name: t["common.save"] }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", switched);
    const switchedCopy = baseline[switched];
    await expect(main.getByRole("status")).toHaveText(
      switchedCopy["profile.saved"],
    );
    await page.reload();
    await expect(
      main.getByLabel(switchedCopy["profile.displayName"]),
    ).toHaveValue("Updated Owner");
    await expect(main.getByLabel(switchedCopy["profile.timezone"])).toHaveValue(
      "Europe/Paris",
    );
    await page
      .getByRole("button", { name: switchedCopy["auth.logout"] })
      .click();
    await expect(page).toHaveURL(/\/login$/);
    await signIn(switched);
    await expect(page.locator("html")).toHaveAttribute("lang", switched);
    await expect(
      main.getByRole("heading", { name: switchedCopy["nav.dashboard"] }),
    ).toBeVisible();
  });
}

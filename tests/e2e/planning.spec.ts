import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "../support/browser-test";
import { Temporal } from "temporal-polyfill";
import {
  countedListSchema,
  taskSchema,
  type TaskCreate,
} from "../../src/contracts/resources";
import { catalogs } from "../../src/messages/catalog";
import { formatMessage } from "../../src/messages/format";

const timezone = "Asia/Ho_Chi_Minh";

async function signIn(page: Page, baseURL: string, locale: "vi" | "en") {
  const email = `${randomUUID()}@example.test`;
  const password = "Planning browser verification password";
  async function headers() {
    const response = await page.request.get("/api/v1/auth/csrf");
    expect(response.status()).toBe(200);
    const { csrf_token } = await response.json();
    return { Origin: baseURL, "X-CSRF-Token": String(csrf_token) };
  }
  expect(
    (
      await page.request.post("/api/v1/auth/register", {
        headers: await headers(),
        data: {
          email,
          password,
          display_name: "Planning Owner",
          locale,
          timezone,
        },
      })
    ).status(),
  ).toBe(202);
  expect(
    (
      await page.request.post("/api/v1/auth/login", {
        headers: await headers(),
        data: { email, password },
      })
    ).status(),
  ).toBe(200);
  return headers();
}

async function task(
  page: Page,
  headers: Record<string, string>,
  data: TaskCreate,
) {
  const response = await page.request.post("/api/v1/tasks", { headers, data });
  expect(response.status()).toBe(201);
  return taskSchema.parse(await response.json());
}

for (const locale of ["vi", "en"] as const) {
  const t = catalogs[locale];

  test(`${locale} creates tasks from list and planning views with their own defaults`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(60_000);
    const headers = await signIn(page, baseURL!, locale);
    const list = countedListSchema.parse(
      await (
        await page.request.post("/api/v1/lists", {
          headers,
          data: { name: "Launch list" },
        })
      ).json(),
    );
    const listPath = `/app/lists/${list.id}`;
    const main = page.getByRole("main");
    const quick = main.getByLabel(t["task.title"], { exact: true });
    const rows = main.locator(".workspace-task-rows").getByRole("link");
    const create = main.getByRole("button", {
      name: t["task.create"],
      exact: true,
    });
    const editor = page.getByRole("dialog", { name: t["task.create"] });
    const titleField = editor.getByLabel(t["task.title"], { exact: true });
    const listField = editor.getByLabel(t["task.list"], { exact: true });
    const dueDate = editor.getByLabel(t["task.dueDate"], { exact: true });
    const dueTime = editor.getByLabel(t["task.dueTime"], { exact: true });
    const submit = editor.getByRole("button", { name: t["task.create"] });
    const createdNotice = (title: string, destination: string) =>
      main.getByRole("status").filter({
        hasText: formatMessage(t, locale, "task.createdIn", {
          title,
          list: destination,
        }),
      });
    const today = Temporal.Now.plainDateISO(timezone);
    const future = today.add({ days: 2 }).toString();

    await page.goto("/app/inbox");
    const launcher = main.locator(".workspace-quick-launcher");
    await expect(launcher).toHaveAccessibleName(
      formatMessage(t, locale, "task.quickAddTo", { list: t["nav.inbox"] }),
    );
    await expect(quick).toBeHidden();
    await expect(
      main.getByRole("button", { name: t["repeat.createSeries"] }),
    ).toHaveCount(0);
    await create.click();
    await expect(editor).toBeVisible();
    await expect(titleField).toBeFocused();
    await expect(
      editor.getByLabel(t["repeat.label"], { exact: true }),
    ).toHaveValue("none");
    const inboxId = await listField.inputValue();
    await expect(listField.locator("option:checked")).toHaveText(
      t["nav.inbox"],
    );
    await expect(dueDate).toHaveValue("");
    await expect(dueTime).toBeDisabled();
    await expect(editor.getByLabel(t["task.priority"])).toHaveValue("medium");
    await expect(editor.getByLabel(t["task.status"])).toHaveValue("todo");
    await page.keyboard.press("Escape");
    await expect(create).toBeFocused();

    await page.goto(`${listPath}?sort=created_at&order=asc`);
    await expect(main.getByText(t["empty.list"])).toBeVisible();
    const quickTitles = ["Charlie", "Alpha", "Bravo"];
    await launcher.focus();
    await launcher.press("Enter");
    await expect(quick).toBeFocused();
    await quick.fill("Unfinished title");
    await quick.press("Escape");
    await expect(launcher).toBeFocused();
    await launcher.press("Enter");
    await expect(quick).toHaveValue("Unfinished title");
    await quick.fill("");
    for (const title of quickTitles) {
      await page.keyboard.type(title);
      await page.keyboard.press("Enter");
      await expect(quick).toHaveValue("");
      await expect(quick).toBeFocused();
      await expect(rows.filter({ hasText: title })).toBeVisible();
    }
    await expect(
      main.locator(".workspace-task-rows + .workspace-quick-task"),
    ).toBeVisible();
    await create.click();
    if (isMobile) expect((await editor.boundingBox())?.width).toBe(360);
    await expect(listField).toHaveValue(list.id);
    await expect(dueDate).toHaveValue("");
    await titleField.fill("Delta");
    await dueDate.fill(future);
    await dueTime.fill("15:30");
    await editor
      .getByRole("checkbox", { name: t["reminder.before15m"] })
      .check();
    await submit.click();
    await expect(editor).toBeHidden();
    await expect(rows).toHaveCount(4);
    await expect(createdNotice("Delta", list.name)).toBeVisible();
    await page.reload();
    await expect(rows.locator(".row-title")).toHaveText([
      ...quickTitles,
      "Delta",
    ]);
    const pageResponse = await page.request.get(
      `/api/v1/tasks?list_id=${list.id}`,
    );
    expect(pageResponse.status()).toBe(200);
    const items = (await pageResponse.json()).items.map((item: unknown) =>
      taskSchema.parse(item),
    );
    for (const title of quickTitles)
      expect(items).toContainEqual(
        expect.objectContaining({
          title,
          list_id: list.id,
          status: "todo",
          priority: "medium",
          due_date: null,
          due_time: null,
          reminder_offsets_minutes: [],
        }),
      );
    expect(items).toContainEqual(
      expect.objectContaining({
        title: "Delta",
        list_id: list.id,
        due_date: future,
        due_time: "15:30",
        due_timezone: timezone,
        reminder_offsets_minutes: [15],
      }),
    );

    await page.goto(`${listPath}?priority=urgent`);
    if (isMobile) await launcher.tap();
    else await launcher.click();
    await quick.fill("Hidden quick task");
    await quick.press("Enter");
    await expect(rows).toHaveCount(0);
    await expect(createdNotice("Hidden quick task", list.name)).toBeVisible();
    const open = main.getByRole("link", { name: t["task.openCreated"] });
    await open.click();
    const details = page.getByRole("dialog", { name: t["task.details"] });
    await expect(
      details.getByLabel(t["task.title"], { exact: true }),
    ).toHaveValue("Hidden quick task");
    await expect(
      details.getByLabel(t["task.priority"], { exact: true }),
    ).toHaveValue("medium");

    await page.goto("/app/today");
    await expect(launcher).toHaveCount(0);
    await create.click();
    await expect(listField).toHaveValue(inboxId);
    await expect(dueDate).toHaveValue(today.toString());
    await titleField.fill("Created for Today");
    await submit.click();
    await expect(editor).toBeHidden();
    await expect(
      rows.filter({ hasText: "Created for Today" }).locator("time"),
    ).toHaveAttribute("datetime", today.toString());
    await expect(
      createdNotice("Created for Today", t["nav.inbox"]),
    ).toBeVisible();

    await page.goto(`/app/upcoming?list_id=${list.id}`);
    await expect(launcher).toHaveCount(0);
    await create.click();
    await expect(listField).toHaveValue(inboxId);
    await expect(dueDate).toHaveValue("");
    await expect(dueDate).toHaveAccessibleDescription(
      t["task.upcomingDateHint"],
    );
    await titleField.fill("Hidden full task");
    await dueDate.fill(future);
    await submit.click();
    await expect(editor).toBeHidden();
    await expect(rows.filter({ hasText: "Hidden full task" })).toHaveCount(0);
    await expect(
      createdNotice("Hidden full task", t["nav.inbox"]),
    ).toBeVisible();
    await open.click();
    await expect(
      details.getByLabel(t["task.title"], { exact: true }),
    ).toHaveValue("Hidden full task");
    await expect(
      details.getByLabel(t["task.list"], { exact: true }),
    ).toHaveValue(inboxId);

    await page.goto("/app/completed");
    await expect(create).toHaveCount(0);
    await expect(launcher).toHaveCount(0);
  });

  test(`${locale} plans across lists, completes and reopens, and guards stale task links`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(45_000);
    const headers = await signIn(page, baseURL!, locale);
    const today = Temporal.Now.plainDateISO(timezone);
    const list = countedListSchema.parse(
      await (
        await page.request.post("/api/v1/lists", {
          headers,
          data: { name: "Launch planning" },
        })
      ).json(),
    );
    const current = await task(page, headers, {
      title: "Today from Inbox",
      due_date: today.toString(),
    });
    const currentList = await task(page, headers, {
      title: "Today from another list",
      list_id: list.id,
      due_date: today.toString(),
    });
    const later = await task(page, headers, {
      title: "Later from another list",
      list_id: list.id,
      due_date: today.add({ days: 1 }).toString(),
    });
    const undated = await task(page, headers, { title: "Unscheduled Inbox" });
    const older = await task(page, headers, {
      title: "Overdue Inbox",
      due_date: today.subtract({ days: 1 }).toString(),
    });
    const child = taskSchema.parse(
      await (
        await page.request.post(`/api/v1/tasks/${current.id}/subtasks`, {
          headers,
          data: { title: "Unscheduled child" },
        })
      ).json(),
    );

    const main = page.getByRole("main");
    const row = (title: string) =>
      main
        .locator(".workspace-task-row")
        .getByRole("link")
        .filter({
          has: page
            .locator(".row-title")
            .and(page.getByText(title, { exact: true })),
        });
    async function navigate(
      view: "today" | "upcoming" | "completed" | "inbox",
    ) {
      if (isMobile)
        await page.getByRole("button", { name: t["nav.menu"] }).click();
      const navigation = isMobile
        ? page.getByRole("dialog", { name: t["nav.menu"] })
        : page.getByRole("navigation", { name: t["workspace.navigation"] });
      await navigation
        .getByRole("link", { name: t[`nav.${view}`], exact: true })
        .click();
      await expect(
        main.getByRole("heading", { name: t[`nav.${view}`], level: 1 }),
      ).toBeVisible();
    }

    await page.goto("/app/today");
    await expect(
      main.getByRole("heading", { name: t["nav.today"], level: 1 }),
    ).toBeVisible();
    await expect(row(current.title)).toBeVisible();
    await expect(row(currentList.title)).toContainText(list.name);
    for (const hidden of [later, older, undated, child])
      await expect(row(hidden.title)).toHaveCount(0);
    await navigate("upcoming");
    await expect(row(later.title)).toBeVisible();
    await expect(row(current.title)).toHaveCount(0);
    await navigate("completed");
    await expect(main.getByText(t["empty.completed"])).toBeVisible();
    await navigate("inbox");
    await expect(row(current.title)).toBeVisible();
    await expect(row(undated.title)).toBeVisible();
    await expect(row(older.title)).toBeVisible();
    await expect(row(currentList.title)).toHaveCount(0);
    await navigate("today");

    await main
      .getByRole("button", {
        name: t["task.completeNamed"].replace("{title}", current.title),
      })
      .click();
    const confirmation = page.getByRole("dialog", {
      name: t["task.completeSubtreeTitle"],
    });
    await expect(
      confirmation.getByText(t["task.completeChildren"]),
    ).toBeVisible();
    await confirmation
      .getByRole("button", { name: t["task.complete"], exact: true })
      .click();
    await expect(row(current.title)).toHaveCount(0);
    await navigate("completed");
    await expect(row(current.title)).toBeVisible();
    await expect(row(child.title)).toBeVisible();
    await main
      .getByRole("button", {
        name: t["task.reopenNamed"].replace("{title}", current.title),
      })
      .click();
    await expect(row(current.title)).toHaveCount(0);
    await expect(row(child.title)).toBeVisible();
    await navigate("today");
    await expect(row(current.title)).toBeVisible();

    const taskPath = `/app/tasks/${later.id}`;
    await page.goto(taskPath);
    await expect(
      page
        .getByRole("dialog", { name: t["task.details"] })
        .getByRole("textbox", {
          name: t["task.title"],
          exact: true,
        }),
    ).toHaveValue(later.title);
    const listPath = "/app/upcoming";
    await page.goto(listPath);
    await expect(row(later.title)).toBeVisible();
    const deleted = await page.request.delete(`/api/v1/tasks/${later.id}`, {
      headers: { ...headers, "If-Match": `"${later.version}"` },
    });
    expect(deleted.status()).toBe(204);
    await row(later.title).click();
    await expect(main.getByRole("alert")).toContainText(t["error.notFound"]);
    await main.getByRole("button", { name: t["common.reload"] }).click();
    await expect(main.getByText(t["empty.upcoming"])).toBeVisible();
    await page.goto(taskPath);
    await expect(
      page.getByRole("heading", { name: t["error.notFound"] }),
    ).toBeVisible();

    const session = (await page.context().cookies()).find(
      ({ name }) => name === "task_session_dev",
    );
    expect(session).toBeDefined();
    expect(
      (await page.request.post("/api/v1/auth/logout", { headers })).status(),
    ).toBe(204);
    await page.context().addCookies([session!]);
    const returnPath = `/app/tasks/${current.id}`;
    await page.goto(returnPath);
    await expect(page).toHaveURL(/\/login\?/);
    const loginParams = new URL(page.url()).searchParams;
    expect(loginParams.get("returnTo")).toBe(returnPath);
    expect(loginParams.get("expired")).toBe("1");
  });

  test(`${locale} combines filters, pages explicitly, and retries without losing the query`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(60_000);
    const headers = await signIn(page, baseURL!, locale);
    const date = Temporal.Now.plainDateISO(timezone).toString();
    const list = countedListSchema.parse(
      await (
        await page.request.post("/api/v1/lists", {
          headers,
          data: { name: "Filtered work" },
        })
      ).json(),
    );
    const query = {
      description: "find this 100%_",
      due_date: date,
      status: "in_progress",
      priority: "urgent",
      list_id: list.id,
    } as const;
    for (let offset = 0; offset < 52; offset += 8) {
      const count = Math.min(8, 52 - offset);
      await Promise.all(
        Array.from({ length: count }, (_, i) =>
          task(page, headers, {
            ...query,
            title: `Batch task ${offset + i + 1}`,
          }),
        ),
      );
    }
    await task(page, headers, {
      ...query,
      title: "Another list",
      list_id: undefined,
    });
    await task(page, headers, {
      ...query,
      title: "Another priority",
      priority: "low",
    });
    await task(page, headers, {
      ...query,
      title: "Another status",
      status: "todo",
    });
    await task(page, headers, {
      ...query,
      title: "Another search",
      description: "find this 100xy",
    });

    await page.goto("/app/today");
    const main = page.getByRole("main");
    const filterTrigger = main.locator(".workspace-filter-trigger");
    await expect(filterTrigger).toContainText(t["filter.none"]);
    await expect(filterTrigger).not.toHaveAttribute("aria-haspopup");
    const form = main.locator(".workspace-filter-panel");
    const listFilter = form.getByLabel(t["task.list"], { exact: true });
    const status = form.getByLabel(t["task.status"], { exact: true });
    const priority = form.getByLabel(t["task.priority"], { exact: true });
    const dateFrom = form.getByLabel(t["search.dateFrom"], { exact: true });
    const dateTo = form.getByLabel(t["search.dateTo"], { exact: true });
    const sort = form.getByLabel(t["search.sort"], { exact: true });
    await filterTrigger.click();
    await expect(filterTrigger).toHaveAttribute("aria-expanded", "true");
    await expect(form).toBeVisible();
    await priority.focus();
    await expect(priority).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await expect(filterTrigger).toBeFocused();
    await filterTrigger.click();
    await expect(form).toBeVisible();
    const createButton = main.getByRole("button", { name: t["task.create"] });
    await createButton.focus();
    await expect(createButton).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(form).toBeHidden();
    await expect(createButton).toBeFocused();
    await filterTrigger.click();
    await expect(form).toBeVisible();
    await listFilter.selectOption(list.id);
    await status.selectOption("in_progress");
    await priority.selectOption("urgent");
    await dateFrom.fill(date);
    await dateTo.fill(date);
    await sort.selectOption("priority");
    await form.getByRole("button", { name: t["search.apply"] }).click();
    await expect(
      main.getByText(t["search.results"].replace("{count}", "53")),
    ).toBeVisible();
    await expect(filterTrigger).not.toContainText(t["filter.none"]);
    const rows = main.locator(".workspace-task-rows").getByRole("link");
    await expect(rows).toHaveCount(50);
    await expect(main.getByText("Another priority")).toHaveCount(0);
    const filteredURL = page.url();
    expect(new URL(filteredURL).searchParams.get("list_id")).toBe(list.id);
    if (isMobile) {
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }

    const release = Promise.withResolvers<void>();
    let attempts = 0;
    const filterRoute = "**/api/v1/tasks?**";
    await page.route(filterRoute, async (route) => {
      attempts++;
      if (attempts > 1) return route.continue();
      await release.promise;
      await route.fulfill({
        status: 503,
        json: {
          error: {
            code: "INTERNAL_ERROR",
            message_key: "error.generic",
            params: {},
            fields: {},
          },
          request_id: randomUUID(),
        },
      });
    });
    try {
      await main.getByRole("button", { name: t["common.loadMore"] }).click();
      await expect(
        main.getByRole("status").filter({ hasText: t["common.loading"] }),
      ).toBeVisible();
    } finally {
      release.resolve();
    }
    await expect(main.getByRole("alert")).toContainText(t["error.generic"]);
    await expect(rows).toHaveCount(50);
    await filterTrigger.click();
    await expect(listFilter).toHaveValue(list.id);
    await expect(status).toHaveValue("in_progress");
    await expect(priority).toHaveValue("urgent");
    await expect(dateFrom).toHaveValue(date);
    await expect(dateTo).toHaveValue(date);
    await expect(sort).toHaveValue("priority");
    await main.getByRole("button", { name: t["common.retry"] }).click();
    await expect(rows).toHaveCount(53);
    expect(
      new Set(
        await rows.evaluateAll((links) =>
          links.map((link) => link.getAttribute("href")),
        ),
      ).size,
    ).toBe(53);
    await expect(page).toHaveURL(filteredURL);
    await page.unroute(filterRoute);

    await page.reload();
    await filterTrigger.click();
    await expect(listFilter).toHaveValue(list.id);
    await expect(rows).toHaveCount(50);
    await priority.selectOption("medium");
    await form.getByRole("button", { name: t["search.apply"] }).click();
    await expect(main.getByText(t["empty.search"])).toBeVisible();
    await main.locator(".workspace-filter-clear").click();
    await expect(filterTrigger).toContainText(t["filter.none"]);
    await expect(
      main.getByText(t["search.results"].replace("{count}", "56")),
    ).toBeVisible();
    await expect(page).toHaveURL("/app/today");

    await page.goto("/app/today?search=FIND%20THIS%20100%25_");
    await expect(filterTrigger).not.toContainText(t["filter.none"]);
    await expect(filterTrigger).toContainText(
      `${t["search.label"]}: FIND THIS 100%_`,
    );
    await filterTrigger.click();
    await priority.selectOption("urgent");
    await form.getByRole("button", { name: t["search.apply"] }).click();
    await expect
      .poll(() => new URL(page.url()).searchParams.get("search"))
      .toBe("FIND THIS 100%_");
    await expect
      .poll(() => new URL(page.url()).searchParams.get("priority"))
      .toBe("urgent");
    await expect(filterTrigger).toContainText(
      `${t["search.label"]}: FIND THIS 100%_`,
    );
    await expect(filterTrigger).toContainText(
      `${t["task.priority"]}: ${t["priority.urgent"]}`,
    );
    await expect(
      main.getByText(t["search.results"].replace("{count}", "54")),
    ).toBeVisible();
    await expect(main.locator(".workspace-filter-clear")).toBeVisible();
    await main.locator(".workspace-filter-clear").click();
    await expect(page).toHaveURL("/app/today");
    await expect(filterTrigger).toContainText(t["filter.none"]);
    await expect(
      main.getByText(t["search.results"].replace("{count}", "56")),
    ).toBeVisible();

    await page.goto(`/app/lists/${list.id}`);
    await expect(rows).toHaveCount(50);
    await main.getByRole("button", { name: t["common.loadMore"] }).click();
    await expect(rows).toHaveCount(55);
    const quick = main.getByLabel(t["task.title"], { exact: true });
    await main.locator(".workspace-quick-launcher").click();
    await quick.fill("Added to a paginated list");
    await quick.press("Enter");
    await expect(rows.first()).toContainText("Added to a paginated list");
    await expect(quick).toBeFocused();
  });
}

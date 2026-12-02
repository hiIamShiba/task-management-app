import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "../support/browser-test";
import { catalogs } from "../../src/messages/catalog";
import { taskSchema } from "../../src/contracts/resources";

async function setupCreator(page: Page, baseURL: string, locale: "en" | "vi") {
  const csrf = async () => ({
    Origin: baseURL!,
    "X-CSRF-Token": (await (await page.request.get("/api/v1/auth/csrf")).json())
      .csrf_token,
  });
  const credentials = {
    email: `${randomUUID()}@example.test`,
    password: "Full task creation test password",
  };
  const registration = await page.request.post("/api/v1/auth/register", {
    headers: await csrf(),
    data: {
      ...credentials,
      display_name: "Task creator",
      locale,
      timezone: "Asia/Ho_Chi_Minh",
    },
  });
  expect(registration.status()).toBe(202);
  expect(
    (
      await page.request.post("/api/v1/auth/login", {
        headers: await csrf(),
        data: credentials,
      })
    ).status(),
  ).toBe(200);
  const listResponse = await page.request.post("/api/v1/lists", {
    headers: await csrf(),
    data: { name: "Planning" },
  });
  expect(listResponse.status()).toBe(201);
  const list = await listResponse.json();
  return { csrf, credentials, list };
}

for (const locale of ["en", "vi"] as const) {
  test(`${locale} preserves the full task draft through dismissal and a failed save`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(45_000);
    const t = catalogs[locale];
    const { list } = await setupCreator(page, baseURL!, locale);
    await page.goto("/app/inbox");
    const trigger = page.getByRole("button", {
      name: t["task.create"],
      exact: true,
    });
    const panel = page.getByRole("dialog", { name: t["task.create"] });
    const title = panel.getByLabel(t["task.title"], { exact: true });
    const submit = panel.getByRole("button", {
      name: t["task.create"],
      exact: true,
    });
    let posts = 0;
    page.on("request", (request) => {
      if (
        new URL(request.url()).pathname === "/api/v1/tasks" &&
        request.method() === "POST"
      )
        posts++;
    });
    await trigger.click();
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await title.fill("discard me");
    const back = panel.getByRole("button", { name: t["common.back"] });
    await back.click();
    await page.getByRole("button", { name: t["task.keepEditing"] }).click();
    await expect(back).toBeFocused();
    await expect(title).toHaveValue("discard me");
    await panel.getByRole("button", { name: t["common.cancel"] }).click();
    await page.getByRole("button", { name: t["task.discardDraft"] }).click();
    await expect(trigger).toBeFocused();
    expect(posts).toBe(0);
    await trigger.click();
    await title.fill("   ");
    await submit.click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await title.fill("📋".repeat(201));
    await submit.click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await title.fill("Release notes");
    const description = panel.getByLabel(t["task.description"]);
    await description.fill("é".repeat(10_001));
    await submit.click();
    await expect(description).toBeFocused();
    await expect(description).toHaveAttribute("aria-invalid", "true");
    await description.fill("Review the release notes");
    await panel
      .getByLabel(t["task.list"], { exact: true })
      .selectOption(list.id);
    await panel.getByLabel(t["task.priority"]).selectOption("high");
    await panel.getByLabel(t["task.status"]).selectOption("in_progress");
    const time = panel.getByLabel(t["task.dueTime"]);
    const date = panel.getByLabel(t["task.dueDate"]);
    await expect(time).toBeDisabled();
    await date.fill("2099-12-03");
    await time.fill("09:30");
    const reminder = panel.getByLabel(t["reminder.before15m"]);
    await reminder.check();
    await date.fill("");
    await expect(time).toBeDisabled();
    await expect(panel.getByText(t["reminder.cleared"])).toBeVisible();
    await date.fill("2099-12-03");
    await time.fill("09:30");
    await expect(reminder).not.toBeChecked();
    await reminder.check();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: t["task.keepEditing"] }).click();
    await expect(reminder).toBeChecked();
    await expect(time).toHaveValue("09:30");
    await page.route("**/api/v1/tasks", async (route) => {
      await route.fulfill({
        status: 422,
        json: {
          request_id: randomUUID(),
          error: {
            code: "VALIDATION_ERROR",
            message_key: "error.validation",
            params: {},
            fields: {
              due_time: { message_key: "error.invalidField", params: {} },
            },
          },
        },
      });
    });
    await submit.click();
    await expect(time).toHaveAttribute("aria-invalid", "true");
    await expect(time).toBeFocused();
    await expect(reminder).toBeChecked();
    await page.unroute("**/api/v1/tasks");
    const release = Promise.withResolvers<void>();
    await page.route("**/api/v1/tasks", async (route) => {
      await release.promise;
      await route.fulfill({
        status: 500,
        json: {
          request_id: randomUUID(),
          error: {
            code: "INTERNAL_ERROR",
            message_key: "error.generic",
            params: {},
            fields: {},
          },
        },
      });
    });
    try {
      await submit.click();
      await expect(
        panel.getByRole("button", { name: t["common.saving"] }),
      ).toBeDisabled();
      await panel.locator("form").evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
      });
    } finally {
      release.resolve();
    }
    await expect(panel.getByRole("alert")).toHaveText(t["error.generic"]);
    expect(posts).toBe(2);
    await expect(title).toHaveValue("Release notes");
    await expect(reminder).toBeChecked();
    await page.unroute("**/api/v1/tasks");
    const response = page.waitForResponse(
      (res) =>
        new URL(res.url()).pathname === "/api/v1/tasks" &&
        res.request().method() === "POST",
    );
    await submit.click();
    const saved = taskSchema.parse(await (await response).json());
    await expect(panel).toBeHidden();
    await page.reload();
    const details = await (
      await page.request.get(`/api/v1/tasks/${saved.id}`)
    ).json();
    expect(details.task).toMatchObject({
      title: "Release notes",
      description: "Review the release notes",
      list_id: list.id,
      priority: "high",
      status: "in_progress",
      due_date: "2099-12-03",
      due_time: "09:30",
      due_timezone: "Asia/Ho_Chi_Minh",
      reminder_offsets_minutes: [15],
    });
    expect(posts).toBe(3);
  });
}

test("session expiry restores only the same owner's creation drafts", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const other = await setupCreator(page, baseURL!, "en");
  const { credentials, list } = await setupCreator(page, baseURL!, "en");
  const t = catalogs.en;
  const panel = page.getByRole("dialog", { name: t["task.create"] });
  const trigger = page.getByRole("button", {
    name: t["task.create"],
    exact: true,
  });
  const submit = panel.getByRole("button", { name: t["task.create"] });
  const quick = page.locator(".workspace-quick-task input");
  async function login(account: typeof credentials) {
    await expect(page).toHaveURL(/\/login\?/);
    await page.locator("input[name=email]").fill(account.email);
    await page.locator("input[name=password]").fill(account.password);
    await page.locator(".account-form button[type=submit]").click();
    await expect(page).toHaveURL(/\/app\/inbox$/);
  }
  const fields = [
    [t["task.title"], "Recovered full task"],
    [t["task.description"], "Private notes"],
    [t["task.list"], list.id],
    [t["task.priority"], "high"],
    [t["task.status"], "in_progress"],
    [t["task.dueDate"], "2099-12-03"],
    [t["task.dueTime"], "09:30"],
  ] as const;
  await page.goto("/app/inbox");
  await trigger.click();
  for (const [label, value] of fields) {
    const field = panel.getByLabel(label, { exact: true });
    if (
      [t["task.list"], t["task.priority"], t["task.status"]].some(
        (item) => item === label,
      )
    )
      await field.selectOption(value);
    else await field.fill(value);
  }
  const reminder = panel.getByLabel(t["reminder.before15m"]);
  await reminder.check();
  const repeat = panel.getByLabel(t["repeat.label"], { exact: true });
  await repeat.selectOption("monthly");
  const day = panel.getByRole("checkbox", { name: "3", exact: true });
  await day.check();
  await panel.getByRole("button", { name: t["task.addSubtask"] }).click();
  const subtask = panel.getByLabel(t["task.subtaskTitle"]);
  await subtask.fill("Recovered template item");
  await page.context().clearCookies();
  await submit.click();
  await login(credentials);
  await expect(repeat).toHaveValue("monthly");
  await expect(day).toBeChecked();
  await expect(subtask).toHaveValue("Recovered template item");
  await expect(reminder).toBeChecked();
  await repeat.selectOption("none");
  for (const [label, value] of fields)
    await expect(panel.getByLabel(label, { exact: true })).toHaveValue(value);
  await expect(reminder).toBeChecked();
  await submit.click();
  await expect(panel).toBeHidden();
  await page.locator(".workspace-quick-launcher").click();
  await quick.fill("Recovered quick task");
  await page.context().clearCookies();
  await quick.press("Enter");
  await login(credentials);
  await expect(quick).toHaveValue("Recovered quick task");
  await quick.press("Enter");
  await expect(quick).toHaveValue("");
  const collection = await (await page.request.get("/api/v1/tasks")).json();
  expect(
    collection.items.map((task: { title: string }) => task.title).sort(),
  ).toEqual(["Recovered full task", "Recovered quick task"]);
  await quick.fill("For the original owner only");
  await page.context().clearCookies();
  await quick.press("Enter");
  await login(other.credentials);
  await expect(quick).toBeHidden();
  await page.locator(".workspace-quick-launcher").click();
  await expect(quick).toBeEditable();
  await expect(quick).toHaveValue("");
  await expect(panel).toBeHidden();
  expect(
    await page.evaluate(() => Object.values(sessionStorage)),
  ).not.toContainEqual(expect.stringContaining("For the original owner only"));
});

test("creation feedback stays in view on a full results page", async ({
  page,
  baseURL,
}) => {
  test.setTimeout(60_000);
  const { csrf } = await setupCreator(page, baseURL!, "en");
  const headers = await csrf();
  for (let i = 0; i < 50; i++)
    expect(
      (
        await page.request.post("/api/v1/tasks", {
          headers,
          data: { title: `Seed ${i}`, priority: "high" },
        })
      ).status(),
    ).toBe(201);
  await page.goto("/app/inbox?priority=high");
  await expect(page.locator(".workspace-task-row")).toHaveCount(50);
  const t = catalogs.en;
  const trigger = page
    .locator(".workspace-task-heading")
    .getByRole("button", { name: t["task.create"] });
  const panel = page.getByRole("dialog", { name: t["task.create"] });
  const feedback = page.locator(".workspace-create-feedback");
  for (const priority of ["high", "low"]) {
    await trigger.click();
    await panel
      .getByLabel(t["task.title"], { exact: true })
      .fill(`Created ${priority}`);
    await panel.getByLabel(t["task.priority"]).selectOption(priority);
    await panel.getByRole("button", { name: t["task.create"] }).click();
    await expect(trigger).toBeFocused();
    await expect(feedback).toContainText(`Created ${priority}`);
    await expect(feedback).toContainText(t["nav.inbox"]);
    await expect(feedback).toBeInViewport({ ratio: 1 });
  }
  const open = feedback.getByRole("link", { name: t["task.openCreated"] });
  await expect(open).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(open).toBeFocused();
  const quick = page.locator(".workspace-quick-task input");
  await page.locator(".workspace-quick-launcher").click();
  await quick.fill("Quick confirmation");
  await quick.press("Enter");
  await expect(quick).toBeFocused();
  await expect(
    page.locator(".workspace-quick-task + .workspace-create-feedback"),
  ).toContainText("Quick confirmation");
});

test("create and edit enforce the same Unicode description boundary", async ({
  page,
  baseURL,
}) => {
  await setupCreator(page, baseURL!, "en");
  const t = catalogs.en;
  await page.goto("/app/inbox");
  await page
    .getByRole("button", { name: t["task.create"], exact: true })
    .click();
  const panel = page.getByRole("dialog");
  await panel
    .getByLabel(t["task.title"], { exact: true })
    .fill("Unicode boundary");
  for (const mode of ["create", "edit"]) {
    if (mode === "edit")
      await page.getByRole("link", { name: /Unicode boundary/ }).click();
    const field = panel.getByLabel(t["task.description"]);
    const button = panel.getByRole("button", {
      name: mode === "create" ? t["task.create"] : t["common.save"],
      exact: true,
    });
    const valid = (mode === "create" ? "📋" : "🚀").repeat(10_000);
    await field.fill(valid + "a");
    await button.click();
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await expect(field).toBeFocused();
    await field.fill(valid);
    const saved = page.waitForResponse(
      (res) =>
        res.request().method() === (mode === "create" ? "POST" : "PATCH") &&
        /\/api\/v1\/tasks(?:\/[^/]+)?$/.test(res.url()),
    );
    await button.click();
    expect((await saved).ok()).toBe(true);
    await expect(panel).toBeHidden();
    const tasks = await (await page.request.get("/api/v1/tasks")).json();
    expect(tasks.items[0].description).toBe(valid);
  }
});

test("clicking outside the Create Task menu exits cleanly or prompts to discard edits", async ({
  page,
  baseURL,
  isMobile,
}) => {
  test.skip(isMobile, "Desktop backdrop is exposed beside the editor sheet");
  await setupCreator(page, baseURL!, "en");
  const t = catalogs.en;
  await page.goto("/app/inbox");

  const trigger = page.getByRole("button", {
    name: t["task.create"],
    exact: true,
  });
  const panel = page.getByRole("dialog", { name: t["task.create"] });

  await trigger.click();
  await expect(panel).toBeVisible();
  const box = await panel.boundingBox();
  expect(box).not.toBeNull();
  const backdropX = Math.max(8, box!.x - 24);
  const backdropY = box!.y + 40;

  await page.mouse.click(backdropX, backdropY);
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  const title = panel.getByLabel(t["task.title"], { exact: true });
  await title.fill("Draft task");
  const titleBox = await title.boundingBox();
  expect(titleBox).not.toBeNull();

  await page.mouse.move(titleBox!.x + 12, titleBox!.y + 12);
  await page.mouse.down();
  await page.mouse.move(backdropX, backdropY);
  await page.mouse.up();
  await expect(panel).toBeVisible();

  await page.mouse.click(backdropX, backdropY);
  const discardDialog = page.getByRole("dialog", {
    name: t["task.discardTitle"],
  });
  await expect(discardDialog).toBeVisible();
  await discardDialog
    .getByRole("button", { name: t["task.discardDraft"] })
    .click();
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

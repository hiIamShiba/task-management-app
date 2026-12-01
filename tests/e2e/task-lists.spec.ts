import { randomUUID } from "node:crypto";
import { expect, test } from "../support/browser-test";
import { Temporal } from "temporal-polyfill";
import account from "../../src/messages/auth.json" with { type: "json" };
import { catalogs } from "../../src/messages/catalog";

for (const locale of ["vi", "en"] as const) {
  test(`${locale} Inbox, task editing, and versioned list deletion`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(45_000);
    const t = catalogs[locale];
    const title = "<b>Prepare launch notes</b>";
    const createdNotice = (value: string) =>
      page.getByRole("status").filter({
        hasText: t["task.createdIn"]
          .replace("{title}", value)
          .replace("{list}", t["nav.inbox"]),
      });
    const email = `${randomUUID()}@example.test`;
    const password = "Browser task verification password";
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const origin = { Origin: baseURL! };
    const csrf = async () => ({
      ...origin,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token as string,
    });

    const registered = await page.request.post("/api/v1/auth/register", {
      headers: await csrf(),
      data: {
        email,
        password,
        display_name: "Casey Nguyễn",
        locale,
        timezone: "Asia/Ho_Chi_Minh",
      },
    });
    expect(registered.status()).toBe(202);
    expect(
      (
        await page.request.post("/api/v1/auth/login", {
          headers: await csrf(),
          data: { email, password },
        })
      ).status(),
    ).toBe(200);
    await page.clock.install();
    await page.goto("/app/inbox");
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    await expect(
      page.getByRole("heading", { name: t["nav.inbox"], level: 1 }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: t["list.delete"], exact: true }),
    ).toHaveCount(0);

    const quickTitle = page.getByLabel(t["task.title"], { exact: true });
    const quickForm = page.locator(".workspace-quick-task");
    await page.locator(".workspace-quick-launcher").click();
    const add = quickForm.getByRole("button", {
      name: t["task.quickSave"],
      exact: true,
    });
    await quickTitle.fill("   ");
    await add.click();
    await expect(
      page.getByText(t["validation.titleRequired"], { exact: true }),
    ).toBeVisible();
    await quickTitle.fill("🧾".repeat(201));
    await add.click();
    await expect(quickTitle).toHaveAttribute("aria-invalid", "true");
    await quickTitle.fill(`  ${title}  `);
    const release = Promise.withResolvers<void>();
    let submissions = 0;
    await page.route("**/api/v1/tasks", async (route) => {
      submissions++;
      await release.promise;
      await route.fulfill({
        status: 500,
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
      await add.click();
      await expect(add).toBeDisabled();
      await quickTitle.press("Enter");
    } finally {
      release.resolve();
    }
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      t["error.generic"],
    );
    await expect(quickTitle).toHaveValue(`  ${title}  `);
    await expect(createdNotice(title)).toHaveCount(0);
    expect(submissions).toBe(1);
    await page.unroute("**/api/v1/tasks");
    await add.click();
    const row = page.getByRole("link").filter({ hasText: title });
    await expect(row).toBeVisible();
    await expect(row.locator("b")).toHaveCount(0);
    const inbox = await (
      await page.request.get("/api/v1/tasks?view=inbox")
    ).json();
    const task = inbox.items[0];
    expect(task).toMatchObject({ title, priority: "medium", status: "todo" });
    await expect(createdNotice(title)).toBeVisible();
    await expect(quickTitle).toBeFocused();
    await page.clock.fastForward(3_000);
    await quickTitle.fill("Second task");
    await quickTitle.press("Enter");
    await expect(
      page.getByRole("link").filter({ hasText: "Second task" }),
    ).toBeVisible();
    await page.clock.fastForward(2_500);
    await expect(createdNotice("Second task")).toBeVisible();
    await page.clock.fastForward(3_000);
    await expect(createdNotice("Second task")).toHaveCount(0);
    await page.reload();
    await expect(row).toBeVisible();

    const menu = page.getByRole("button", { name: t["nav.menu"] });
    const drawer = page.getByRole("dialog", { name: t["nav.menu"] });
    if (isMobile) {
      const close = drawer.getByRole("button", { name: t["common.close"] });
      await menu.click();
      await expect(close).toBeFocused();
      await expect(
        drawer.getByRole("link", { name: t["nav.inbox"] }),
      ).toHaveAttribute("aria-current", "page");
      await close.press("Shift+Tab");
      await expect(
        drawer.getByRole("button", { name: t["list.create"] }),
      ).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(menu).toBeFocused();
      await menu.click();
      await close.click();
      await expect(menu).toBeFocused();
      await menu.click();
    }
    await page.getByRole("button", { name: t["list.create"] }).click();
    const create = page.getByRole("dialog", { name: t["list.create"] });
    if (isMobile) {
      await page.keyboard.press("Escape");
      await expect(create).toBeHidden();
      const trigger = drawer.getByRole("button", { name: t["list.create"] });
      await expect(trigger).toBeFocused();
      await trigger.click();
    }
    await create.getByLabel(t["list.name"]).fill("Launch");
    await create.getByRole("button", { name: t["list.create"] }).click();
    await expect(
      page.getByRole("heading", { name: "Launch", level: 1 }),
    ).toBeVisible();
    const listId = page.url().split("/").at(-1)!;
    await page.getByRole("button", { name: t["list.rename"] }).click();
    const rename = page.getByRole("dialog", { name: t["list.rename"] });
    await rename.getByLabel(t["list.name"]).fill("Planning");
    await rename.getByRole("button", { name: t["common.save"] }).click();
    await expect(
      page.getByRole("heading", { name: "Planning", level: 1 }),
    ).toBeVisible();
    const listRenamed = page
      .getByRole("status")
      .filter({ hasText: t["list.renamed"] });
    await expect(listRenamed).toBeVisible();
    await page
      .locator(".toast-region")
      .getByRole("button", { name: t["common.close"] })
      .click();
    await expect(listRenamed).toHaveCount(0);
    if (isMobile) {
      await menu.click();
      await expect(
        drawer.getByRole("link", { name: "Planning" }),
      ).toHaveAttribute("aria-current", "page");
    }
    await page.getByRole("link", { name: t["nav.inbox"] }).click();

    await row.click();
    const editor = page.getByRole("dialog", { name: t["task.details"] });
    await expect(
      editor.getByRole("heading", { name: t["task.details"] }),
    ).toBeFocused();
    if (isMobile) {
      const box = await editor.boundingBox();
      expect(box?.width).toBe(360);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    }
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(editor).toHaveCount(0);
    await expect(row).toBeFocused();
    expect(
      (await page.request.get(`/api/v1/tasks/${task.id}`)).headers().etag,
    ).toBe('"1"');
    await row.click();
    await editor.getByLabel(t["task.description"]).fill("Unsaved notes");
    await editor.getByRole("button", { name: t["common.back"] }).click();
    const discard = page.getByRole("dialog", { name: t["task.discardTitle"] });
    await expect(
      discard.getByRole("button", { name: t["common.cancel"] }),
    ).toBeFocused();
    await discard.getByRole("button", { name: t["common.cancel"] }).click();
    await expect(editor.getByLabel(t["task.description"])).toHaveValue(
      "Unsaved notes",
    );

    const editedElsewhere = await page.request.patch(
      `/api/v1/tasks/${task.id}`,
      {
        headers: { ...(await csrf()), "If-Match": '"1"' },
        data: { title: "Launch notes" },
      },
    );
    expect(editedElsewhere.status()).toBe(200);
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(editor.getByRole("alert")).toContainText(
      t["error.versionConflict"],
    );
    await expect(editor.getByLabel(t["task.description"])).toHaveValue(
      "Unsaved notes",
    );
    await editor.getByRole("button", { name: t["common.reload"] }).click();
    await expect(
      editor.getByLabel(t["task.title"], { exact: true }),
    ).toHaveValue("Launch notes");
    await editor.getByLabel(t["task.description"]).fill("Saved notes");
    await editor
      .getByLabel(t["task.list"], { exact: true })
      .selectOption(listId);
    await editor.getByLabel(t["task.priority"]).selectOption("urgent");
    await editor.getByLabel(t["task.status"]).selectOption("completed");
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(editor).toHaveCount(0);
    if (isMobile) await menu.click();
    await page.getByRole("link", { name: "Planning", exact: true }).click();
    await page
      .getByRole("main")
      .getByRole("link", { name: t["status.completed"], exact: true })
      .click();
    await expect(page.locator(".workspace-quick-launcher")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: t["task.create"], exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link").filter({ hasText: "Launch notes" }),
    ).toBeVisible();
    await page.getByRole("button", { name: t["task.reopen"] }).click();
    await expect(
      page.getByRole("link").filter({ hasText: "Launch notes" }),
    ).toHaveCount(0);

    await page.goto(`/app/tasks/${task.id}`);
    await expect(editor.getByLabel(t["task.description"])).toHaveValue(
      "Saved notes",
    );
    await expect(editor.getByLabel(t["task.priority"])).toHaveValue("urgent");
    await expect(editor.getByLabel(t["task.status"])).toHaveValue("todo");
    await editor.getByRole("button", { name: t["task.delete"] }).click();
    const deleteTask = page.getByRole("dialog", {
      name: t["task.deleteTitle"],
    });
    await expect(
      deleteTask.getByText(t["task.deleteWarning"].replace("{count}", "1"), {
        exact: false,
      }),
    ).toBeVisible();
    await deleteTask.getByRole("button", { name: t["task.delete"] }).click();
    await expect(page).toHaveURL(new RegExp(`/app/lists/${listId}$`));
    expect((await page.request.get(`/api/v1/tasks/${task.id}`)).status()).toBe(
      404,
    );

    await page.locator(".workspace-quick-launcher").click();
    await quickTitle.fill("List item");
    await add.click();
    await expect(
      page.getByRole("link").filter({ hasText: "List item" }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: t["list.delete"], exact: true })
      .click();
    const deletion = page.getByRole("dialog", { name: t["list.deleteTitle"] });
    const cancel = deletion.getByRole("button", { name: t["common.cancel"] });
    const confirm = deletion.getByRole("button", {
      name: t["list.delete"],
      exact: true,
    });
    await expect(cancel).toBeFocused();
    await expect(
      deletion.getByText(
        t["list.deleteWarningCurrent"].replace("{count}", "1"),
        { exact: false },
      ),
    ).toBeVisible();
    await page.keyboard.press("Shift+Tab");
    await expect(confirm).toBeFocused();
    const lateTask = await page.request.post("/api/v1/tasks", {
      headers: await csrf(),
      data: { list_id: listId, title: "Added elsewhere" },
    });
    expect(lateTask.status()).toBe(201);
    const lateId = (await lateTask.json()).id;
    await confirm.click();
    await expect(
      deletion.getByText(t["list.changed"], { exact: true }),
    ).toBeVisible();
    await expect(cancel).toBeFocused();
    await expect(
      deletion.getByText(
        t["list.deleteWarningCurrent"].replace("{count}", "2"),
        { exact: false },
      ),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/app/lists/${listId}$`));
    await confirm.click();
    await expect(page).toHaveURL(/\/app\/inbox$/);
    await expect(
      page.getByRole("status").filter({ hasText: t["list.deleted"] }),
    ).toBeVisible();
    expect((await page.request.get(`/api/v1/tasks/${lateId}`)).status()).toBe(
      404,
    );
    expect((await page.request.get(`/api/v1/lists/${listId}`)).status()).toBe(
      404,
    );
    for (const path of [`/app/tasks/${task.id}`, `/app/lists/${listId}`]) {
      await page.goto(path);
      await expect(
        page.getByRole("heading", { name: t["error.notFound"] }),
      ).toBeVisible();
      await page.getByRole("link", { name: t["nav.inbox"] }).click();
      await expect(
        page.getByRole("heading", { name: t["nav.inbox"], level: 1 }),
      ).toBeVisible();
    }
    await test.step("date-only Inbox task crosses local midnight and can be timed or cleared", async () => {
      const zone = "Asia/Ho_Chi_Minh";
      const tomorrow = Temporal.Now.plainDateISO(zone).add({ days: 1 });
      const created = await page.request.post("/api/v1/tasks", {
        headers: await csrf(),
        data: { title: "Review deadline", due_date: tomorrow.toString() },
      });
      expect(created.status()).toBe(201);
      const dated = await created.json();
      const boundary = tomorrow
        .add({ days: 1 })
        .toZonedDateTime(zone).epochMilliseconds;
      expect(Date.parse(dated.due_boundary_utc)).toBe(boundary);
      await page.reload();
      const deadlineRow = page
        .getByRole("link")
        .filter({ hasText: "Review deadline" });
      const overdue = deadlineRow.getByText(t["task.overdue"]);
      await expect(deadlineRow.locator("time")).toHaveAttribute(
        "datetime",
        tomorrow.toString(),
      );
      // The server-rendered row is visible before the client clock starts.
      await deadlineRow.click();
      await expect(editor).toBeVisible();
      await editor.getByRole("button", { name: t["common.back"] }).click();
      await expect(editor).toHaveCount(0);
      await page.clock.fastForward(boundary - Date.now() - 60_000);
      await expect(overdue).toHaveCount(0);
      await page.clock.fastForward(61_000);
      await expect(overdue).toBeVisible();
      await deadlineRow.click();
      const date = editor.getByLabel(t["task.dueDate"], { exact: true });
      const time = editor.getByLabel(t["task.dueTime"], { exact: true });
      const save = editor.getByRole("button", { name: t["common.save"] });
      await expect(time).toHaveValue("");
      await time.fill("09:15");
      await save.click();
      await expect(deadlineRow.locator("time")).toContainText(zone);
      await deadlineRow.click();
      await expect(time).toHaveValue("09:15");
      await time.fill("");
      await save.click();
      await expect(deadlineRow.locator("time")).toHaveAttribute(
        "datetime",
        tomorrow.toString(),
      );
      await deadlineRow.click();
      await time.fill("12:00");
      await date.fill("");
      await expect(time).toBeDisabled();
      await expect(time).toHaveValue("");
      await save.click();
      await expect(deadlineRow.locator("time")).toHaveCount(0);
      await page.goto("/app/settings/profile");
      await expect(
        page.getByLabel(t["profile.timezone"]),
      ).toHaveAccessibleDescription(
        `${account[locale]["profile.timezoneHint"]} ${account[locale]["profile.deadlineTimezoneImpact"]}`,
      );
    });
    expect(errors).toEqual([]);
  });
}

import { randomUUID } from "node:crypto";
import { expect, test } from "../support/browser-test";
import { catalogs } from "../../src/messages/catalog";
import { taskSchema } from "../../src/contracts/resources";

for (const locale of ["en", "vi"] as const) {
  test(`${locale} preserves the full task draft through dismissal and a failed save`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(45_000);
    const t = catalogs[locale];
    const csrf = async () => ({
      Origin: baseURL!,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token,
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

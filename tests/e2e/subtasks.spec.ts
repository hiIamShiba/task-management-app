import { randomUUID } from "node:crypto";
import { expect, test } from "../support/browser-test";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import resources from "../../src/messages/tasks.json" with { type: "json" };
import { taskDetailsSchema, taskSchema } from "../../src/contracts/resources";

for (const locale of ["vi", "en"] as const) {
  test(`${locale} identifies subtasks in flat lists and completes and reopens a task tree`, async ({
    page,
    baseURL,
    isMobile,
  }) => {
    test.setTimeout(45_000);
    const t = { ...baseline[locale], ...resources[locale] };
    const email = `${randomUUID()}@example.test`;
    const password = "Browser subtasks verification password";
    const csrf = async () => ({
      Origin: baseURL!,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token as string,
    });
    expect(
      (
        await page.request.post("/api/v1/auth/register", {
          headers: await csrf(),
          data: {
            email,
            password,
            display_name: "M08 Owner",
            locale,
            timezone: "Asia/Ho_Chi_Minh",
          },
        })
      ).status(),
    ).toBe(202);
    expect(
      (
        await page.request.post("/api/v1/auth/login", {
          headers: await csrf(),
          data: { email, password },
        })
      ).status(),
    ).toBe(200);
    const rootTitle = `Launch checklist ${"W".repeat(165)}`;
    const childTitle = "Draft release notes";
    const siblingTitle = "Notify reviewers";
    const grandchildTitle = "Gather highlights";
    const olderTitle = "Choose release date";
    const root = taskSchema.parse(
      await (
        await page.request.post("/api/v1/tasks", {
          headers: await csrf(),
          data: { title: rootTitle },
        })
      ).json(),
    );
    const rootPath = `/api/v1/tasks/${root.id}`;
    const read = async (id: string) =>
      taskDetailsSchema.parse(
        await (await page.request.get(`/api/v1/tasks/${id}`)).json(),
      );
    const older = taskSchema.parse(
      await (
        await page.request.post(`${rootPath}/subtasks`, {
          headers: await csrf(),
          data: { title: olderTitle },
        })
      ).json(),
    );
    const finished = taskSchema.parse(
      await (
        await page.request.patch(`/api/v1/tasks/${older.id}`, {
          headers: { ...(await csrf()), "If-Match": `"${older.version}"` },
          data: { status: "completed" },
        })
      ).json(),
    );
    const sibling = taskSchema.parse(
      await (
        await page.request.post(`${rootPath}/subtasks`, {
          headers: await csrf(),
          data: { title: siblingTitle },
        })
      ).json(),
    );

    // Exercise the real pagination endpoint with a smaller browser fixture page.
    await page.route(`**${rootPath}*`, async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (request.method() === "GET" && url.pathname === rootPath) {
        url.searchParams.set("limit", "2");
        await route.continue({ url: url.href });
      } else await route.continue();
    });
    await page.goto("/app/inbox");
    const rows = page.locator(".workspace-task-rows");
    const rootLink = rows.locator(`a[href="/app/tasks/${root.id}"]`);
    const siblingLink = rows.locator(`a[href="/app/tasks/${sibling.id}"]`);
    const parentLabel = t["task.subtaskOf"].replace("{title}", rootTitle);
    await expect(rows.getByRole("listitem")).toHaveCount(2);
    await expect(rootLink.getByText(rootTitle, { exact: true })).toBeVisible();
    await expect(rootLink.getByText(parentLabel, { exact: true })).toHaveCount(
      0,
    );
    await expect(
      siblingLink.getByText(parentLabel, { exact: true }),
    ).toBeVisible();
    await expect(siblingLink).toHaveAccessibleName(
      `${siblingTitle} ${parentLabel} ${t["priority.medium"]} ${t["status.todo"]}`,
    );
    if (isMobile)
      expect(
        await rows.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    await rootLink.click();
    const editor = page.getByRole("dialog", { name: t["task.details"] });
    const subtasks = editor.getByRole("region", { name: t["task.subtasks"] });
    const subtaskTitle = subtasks.getByRole("textbox", {
      name: t["task.subtaskTitle"],
    });
    const addSubtask = subtasks.getByRole("button", {
      name: t["task.addSubtask"],
    });
    const taskTitle = editor.getByRole("textbox", {
      name: t["task.title"],
      exact: true,
    });
    const status = editor.getByLabel(t["task.status"], { exact: true });
    const save = editor.getByRole("button", {
      name: t["common.save"],
      exact: true,
    });

    await expect(
      editor.getByRole("heading", { name: t["task.details"] }),
    ).toBeFocused();
    await addSubtask.click();
    await expect(subtaskTitle).toHaveAttribute("aria-invalid", "true");
    await subtaskTitle.fill(childTitle);
    await subtaskTitle.press("Enter");
    await expect(subtaskTitle).toHaveValue("");
    await expect(subtasks.getByRole("link", { name: olderTitle })).toHaveCount(
      0,
    );
    await subtasks
      .getByRole("button", { name: t["task.loadMoreSubtasks"] })
      .click();
    await expect(
      subtasks.getByRole("link", { name: olderTitle }),
    ).toBeVisible();
    await expect(
      subtasks.getByRole("button", { name: t["task.loadMoreSubtasks"] }),
    ).toHaveCount(0);

    await taskTitle.fill("Unsaved parent title");
    await subtasks.getByRole("link", { name: childTitle }).click();
    const discard = page.getByRole("dialog", { name: t["task.discardTitle"] });
    await expect(discard).toBeVisible();
    await discard
      .getByRole("button", { name: t["task.discard"], exact: true })
      .click();
    await expect(taskTitle).toHaveValue(childTitle);
    await expect(
      editor.getByLabel(t["task.list"], { exact: true }),
    ).toBeDisabled();
    await subtaskTitle.fill(grandchildTitle);
    await addSubtask.click();
    const grandchildRow = subtasks
      .getByRole("listitem")
      .filter({ hasText: grandchildTitle });
    const complete = grandchildRow.getByRole("button", {
      name: t["task.completeNamed"].replace("{title}", grandchildTitle),
    });
    const reopen = grandchildRow.getByRole("button", {
      name: t["task.reopenNamed"].replace("{title}", grandchildTitle),
    });
    await complete.click();
    await expect(reopen).toBeVisible();
    await expect(status).toHaveValue("todo");
    expect((await read(root.id)).task.status).toBe("todo");
    await reopen.click();
    await expect(complete).toBeVisible();

    await editor.getByRole("button", { name: t["task.openParent"] }).click();
    await expect(taskTitle).toHaveValue(rootTitle);
    const finishChild = subtasks.getByRole("button", {
      name: t["task.completeNamed"].replace("{title}", childTitle),
    });
    await finishChild.click();
    const confirmCompletion = page.getByRole("dialog", {
      name: t["task.completeSubtreeTitle"],
    });
    await expect(
      confirmCompletion.getByText(t["task.completeChildren"]),
    ).toBeVisible();
    await confirmCompletion
      .getByRole("button", { name: t["common.cancel"] })
      .click();
    await expect(finishChild).toBeFocused();
    await status.selectOption("completed");
    await expect(editor.getByText(t["task.completeChildren"])).toBeVisible();
    if (isMobile)
      expect(
        await editor.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      ).toBe(true);
    await save.click();
    await expect(editor).toHaveCount(0);
    const completed = await read(root.id);
    const child = completed.subtasks.items.find(
      ({ title }) => title === childTitle,
    )!;
    const {
      subtasks: {
        items: [grandchild],
      },
    } = await read(child.id);
    expect(completed.task.completed_at).not.toBeNull();
    for (const task of [child, grandchild, (await read(sibling.id)).task]) {
      expect(task.status).toBe("completed");
      expect(task.completed_at).toBe(completed.task.completed_at);
    }
    expect((await read(older.id)).task.completed_at).toBe(
      finished.completed_at,
    );

    await page.goto(`/app/tasks/${root.id}`);
    await status.selectOption("todo");
    await expect(editor.getByText(t["task.reopenParentOnly"])).toBeVisible();
    await save.click();
    await expect(editor).toHaveCount(0);
    expect((await read(root.id)).task).toMatchObject({
      status: "todo",
      completed_at: null,
    });
    expect((await read(child.id)).task.status).toBe("completed");
    expect((await read(grandchild.id)).task.status).toBe("completed");

    await page.goto("/app/completed");
    await expect(rootLink).toHaveCount(0);
    await expect(rows.getByRole("listitem")).toHaveCount(4);
    await expect(
      siblingLink.getByText(parentLabel, { exact: true }),
    ).toBeVisible();
    await expect(
      rows.getByRole("link", {
        name: new RegExp(
          `^${grandchildTitle} ${t["task.subtaskOf"].replace("{title}", childTitle)}`,
        ),
      }),
    ).toBeVisible();
  });
}

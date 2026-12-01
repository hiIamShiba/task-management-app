import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "../support/browser-test";
import { catalogs } from "../../src/messages/catalog";
import {
  recurrenceCreatedSchema,
  recurrenceSeriesSchema,
} from "../../src/contracts/recurrence";
import { taskDetailsSchema } from "../../src/contracts/resources";

async function signIn(page: Page, baseURL: string, locale: "vi" | "en") {
  const email = `${randomUUID()}@example.test`;
  const password = "Recurrence test account password";
  const csrf = async () => ({
    Origin: baseURL,
    "X-CSRF-Token": (await (await page.request.get("/api/v1/auth/csrf")).json())
      .csrf_token,
  });
  const registered = await page.request.post("/api/v1/auth/register", {
    headers: await csrf(),
    data: {
      email,
      password,
      display_name: "Recurrence test owner",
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
  return csrf;
}

for (const locale of ["vi", "en"] as const) {
  const t = catalogs[locale];
  test(`${locale} keeps weekly and monthly choices in one draft and creates only the selected series`, async ({
    page,
    baseURL,
  }) => {
    await signIn(page, baseURL!, locale);
    await page.goto("/app/inbox?priority=urgent");
    const writes: string[] = [];
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname;
      if (
        request.method() === "POST" &&
        ["/api/v1/tasks", "/api/v1/recurrence-series"].includes(path)
      )
        writes.push(path);
    });
    await page
      .getByRole("button", { name: t["task.create"], exact: true })
      .click();
    const editor = page.getByRole("dialog", { name: t["task.create"] });
    const repeat = editor.getByLabel(t["repeat.label"], { exact: true });
    await editor
      .getByLabel(t["task.title"], { exact: true })
      .fill("Filtered schedule");
    await editor.getByLabel(t["task.status"]).selectOption("in_progress");
    await editor.getByLabel(t["task.dueDate"]).fill("2099-01-05");
    await repeat.selectOption("weekly");
    const monday = editor.getByRole("checkbox", { name: t["weekday.monday"] });
    await monday.check();
    await editor.getByLabel(t["repeat.interval"]).selectOption("2");
    await repeat.selectOption("monthly");
    await editor.getByRole("checkbox", { name: "5", exact: true }).check();
    await repeat.selectOption("none");
    await expect(editor.getByLabel(t["task.status"])).toHaveValue(
      "in_progress",
    );
    await repeat.selectOption("weekly");
    await expect(monday).toBeChecked();
    await expect(editor.getByLabel(t["repeat.interval"])).toHaveValue("2");
    await expect(editor.getByLabel(t["task.status"])).toBeHidden();
    await expect(editor.locator("time").first()).toHaveAttribute(
      "datetime",
      "2099-01-05",
    );
    expect(writes).toEqual([]);
    await editor
      .getByRole("button", { name: t["task.create"], exact: true })
      .click();
    await expect(editor).toBeHidden();
    expect(writes).toEqual(["/api/v1/recurrence-series"]);
    const open = page.getByRole("link", { name: t["task.openCreated"] });
    await expect(open).toBeVisible();
    const collection = await (await page.request.get("/api/v1/tasks")).json();
    expect(collection.items).toHaveLength(1);
    expect(collection.items[0]).toMatchObject({
      title: "Filtered schedule",
      due_date: "2099-01-05",
      due_time: null,
      status: "todo",
    });
    await open.click();
    await expect(
      page.getByRole("dialog", { name: t["task.editOccurrence"] }),
    ).toBeVisible();
  });
  test(`${locale} protects monthly drafts on Escape and Cancel for new and existing series`, async ({
    page,
    baseURL,
  }) => {
    await signIn(page, baseURL!, locale);
    await page.goto("/app/inbox");
    const add = page.getByRole("button", { name: t["task.create"] });
    const creation = page.getByRole("dialog", {
      name: t["task.create"],
    });
    const discard = page.getByRole("dialog", { name: t["task.discardTitle"] });
    const keep = discard.getByRole("button", {
      name: t["task.keepEditing"],
    });
    const confirmDiscard = discard.getByRole("button", {
      name: t["task.discardDraft"],
    });

    await add.click();
    await page.keyboard.press("Escape");
    await expect(creation).toHaveCount(0);
    await add.click();
    const title = creation.getByLabel(t["task.title"], { exact: true });
    const day = creation.getByRole("checkbox", { name: "15", exact: true });
    await title.fill("Monthly review");
    await creation
      .getByLabel(t["repeat.label"], { exact: true })
      .selectOption("monthly");
    await day.check();
    await page.keyboard.press("Escape");
    await expect(discard).toBeVisible();
    await keep.click();
    await expect(title).toHaveValue("Monthly review");
    await expect(day).toBeChecked();
    await creation.getByRole("button", { name: t["common.cancel"] }).click();
    await confirmDiscard.click();
    await expect(creation).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: /Monthly review/ }),
    ).toHaveCount(0);

    await add.click();
    await expect(title).toHaveValue("");
    await title.fill("Monthly review");
    await creation
      .getByLabel(t["repeat.label"], { exact: true })
      .selectOption("monthly");
    await day.check();
    await creation.getByLabel(t["repeat.startDate"]).fill("2099-01-15");
    await creation.getByLabel(t["task.dueTime"]).fill("09:30");
    const reminder = creation.getByRole("checkbox", {
      name: t["reminder.before15m"],
    });
    await reminder.check();
    await creation.getByRole("button", { name: t["task.addSubtask"] }).click();
    const child = creation.getByLabel(t["task.subtaskTitle"]);
    await child.fill("Collect notes");
    await creation.getByRole("button", { name: t["common.cancel"] }).click();
    await page.keyboard.press("Escape");
    await expect(discard).toHaveCount(0);
    await expect(reminder).toBeChecked();
    await expect(child).toHaveValue("Collect notes");
    await creation
      .getByRole("button", { name: t["task.create"], exact: true })
      .click();
    const row = page.getByRole("link", { name: /^Monthly review / });
    await row.click();
    const occurrence = page.getByRole("dialog", {
      name: t["task.editOccurrence"],
    });
    const edit = occurrence.getByRole("button", { name: t["task.editSeries"] });
    const editor = page.getByRole("dialog", { name: t["task.editSeries"] });
    const existingChild = editor.getByLabel(t["task.subtaskTitle"]);
    const extraDay = editor.getByRole("checkbox", { name: "16", exact: true });
    await edit.click();
    await expect(existingChild).toHaveValue("Collect notes");
    await expect(
      editor.getByRole("checkbox", { name: t["reminder.before15m"] }),
    ).toBeChecked();
    await extraDay.check();
    await page.keyboard.press("Escape");
    await keep.click();
    await expect(extraDay).toBeChecked();
    await editor.getByRole("button", { name: t["common.cancel"] }).click();
    await confirmDiscard.click();
    await edit.click();
    await expect(extraDay).not.toBeChecked();
    await existingChild.fill("Collect signed notes");
    await page.keyboard.press("Escape");
    await keep.click();
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(editor).toHaveCount(0);
    await edit.click();
    await expect(existingChild).toHaveValue("Collect signed notes");
  });
  test(`${locale} previews a weekly series and keeps occurrence edits and deletion separate`, async ({
    page,
    baseURL,
  }) => {
    const csrf = await signIn(page, baseURL!, locale);

    await page.goto("/app/inbox");
    await page.getByRole("button", { name: t["task.create"] }).click();
    const creation = page.getByRole("dialog", {
      name: t["task.create"],
    });
    await expect(creation).toBeVisible();
    await creation
      .getByLabel(t["task.title"], { exact: true })
      .fill("Weekly design review");
    await creation
      .getByLabel(t["repeat.label"], { exact: true })
      .selectOption("weekly");
    await creation.getByLabel(t["repeat.startDate"]).fill("2099-01-05");
    await creation.getByLabel(t["repeat.timezone"]).fill("UTC");
    await creation
      .getByLabel(t["repeat.interval"], { exact: true })
      .selectOption("2");
    await creation
      .getByRole("checkbox", { name: t["weekday.wednesday"] })
      .check();
    await expect(
      creation.getByText(t["repeat.startMismatch"]).first(),
    ).toBeVisible();
    await creation.getByRole("checkbox", { name: t["weekday.monday"] }).check();
    const preview = creation.locator("time");
    await expect(preview).toHaveCount(5);
    const dates = [
      "2099-01-05",
      "2099-01-07",
      "2099-01-19",
      "2099-01-21",
      "2099-02-02",
    ];
    for (const [index, date] of dates.entries())
      await expect(preview.nth(index)).toHaveAttribute("datetime", date);
    await creation.getByRole("button", { name: t["task.addSubtask"] }).click();
    await creation.getByLabel(t["task.subtaskTitle"]).fill("Read draft");
    await creation
      .getByRole("button", { name: t["task.create"], exact: true })
      .click();
    await expect(creation).toBeHidden();

    const row = page.getByRole("link", { name: /^Weekly design review / });
    const taskUrl = await row.getAttribute("href");
    const read = async () =>
      taskDetailsSchema.parse(
        await (
          await page.request.get(taskUrl!.replace("/app/", "/api/v1/"))
        ).json(),
      );
    const first = await read();
    expect(first.task.due_date).toBe("2099-01-05");
    expect(first.recurrence?.timezone).toBe("UTC");
    expect(first.subtasks.items[0].title).toBe("Read draft");
    const seriesUrl = `/api/v1/recurrence-series/${first.recurrence!.series_id}`;

    await row.click();
    const occurrence = page.getByRole("dialog", {
      name: t["task.editOccurrence"],
    });
    await expect(
      occurrence.getByText(t["repeat.occurrenceBadge"]),
    ).toBeVisible();
    await occurrence
      .getByRole("button", { name: t["task.editSeries"] })
      .click();
    const editor = page.getByRole("dialog", { name: t["task.editSeries"] });
    await editor
      .getByLabel(t["task.title"], { exact: true })
      .fill("Future design review");
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(
      occurrence.getByLabel(t["task.title"], { exact: true }),
    ).toHaveValue("Weekly design review");

    await occurrence
      .getByRole("button", { name: t["task.deleteOccurrence"] })
      .click();
    const deletion = page.getByRole("dialog", {
      name: t["repeat.deleteOccurrenceTitle"],
    });
    await expect(
      deletion.getByText(t["task.deleteOccurrenceConfirm"], { exact: false }),
    ).toBeVisible();
    await deletion
      .getByRole("button", { name: t["task.deleteOccurrence"] })
      .click();
    await expect(row).toHaveCount(0);
    const series = await page.request.get(seriesUrl);
    expect(series.status()).toBe(200);
    expect(await series.json()).toMatchObject({
      template: { title: "Future design review" },
    });

    const other = recurrenceCreatedSchema.parse(
      await (
        await page.request.post("/api/v1/recurrence-series", {
          headers: await csrf(),
          data: {
            list_id: first.task.list_id,
            template: { title: "Temporary repeat" },
            start_date: "2099-01-05",
            timezone: "UTC",
            rule: { frequency: "weekly", interval_weeks: 1, weekdays: [1] },
          },
        })
      ).json(),
    );
    await page.goto(`/app/tasks/${other.first_instance.id}`);
    await occurrence
      .getByRole("button", { name: t["repeat.deleteSeries"] })
      .click();
    const deleteSeries = page.getByRole("dialog", {
      name: t["repeat.deleteSeriesTitle"],
    });
    await expect(
      deleteSeries.getByText(t["repeat.deleteSeriesConfirm"], { exact: false }),
    ).toBeVisible();
    await deleteSeries
      .getByRole("button", { name: t["repeat.deleteSeries"] })
      .click();
    await expect(page.getByText(t["repeat.seriesDeleted"])).toBeVisible();
    expect(
      (
        await page.request.get(`/api/v1/recurrence-series/${other.series.id}`)
      ).status(),
    ).toBe(404);
    expect(
      (
        await page.request.get(`/api/v1/tasks/${other.first_instance.id}`)
      ).status(),
    ).toBe(404);
    expect((await page.request.get(seriesUrl)).status()).toBe(200);
  });

  test(`${locale} requires monthly policy confirmation, preserves a cancelled draft, and reconfirms changed days`, async ({
    page,
    baseURL,
  }) => {
    const csrf = await signIn(page, baseURL!, locale);
    await page.goto("/app/inbox");
    await page.getByRole("button", { name: t["task.create"] }).click();
    const creation = page.getByRole("dialog", {
      name: t["task.create"],
    });
    const title = creation.getByLabel(t["task.title"], { exact: true });
    await title.fill("Month-end close");
    await creation
      .getByLabel(t["repeat.label"], { exact: true })
      .selectOption("monthly");
    await creation.getByLabel(t["repeat.startDate"]).fill("2099-02-28");
    for (const day of ["29", "30", "31"])
      await creation.getByRole("checkbox", { name: day, exact: true }).check();

    const invalidCreate = await page.request.post("/api/v1/recurrence-series", {
      headers: await csrf(),
      data: {
        list_id: await creation.getByLabel(t["task.list"]).inputValue(),
        template: { title: "Unconfirmed request" },
        start_date: "2099-02-28",
        timezone: "UTC",
        rule: { frequency: "monthly", month_days: [31] },
      },
    });
    expect(invalidCreate.status()).toBe(422);
    expect(await invalidCreate.json()).toMatchObject({
      error: { fields: { "rule.missing_day_policy": expect.any(Object) } },
    });

    const policy = page.getByRole("dialog", { name: t["repeat.policyTitle"] });
    const confirm = policy.getByRole("button", { name: t["common.confirm"] });
    const skip = policy.getByRole("radio", { name: t["repeat.skipMonth"] });
    const useLast = policy.getByRole("radio", { name: t["repeat.useLastDay"] });
    const save = creation.getByRole("button", {
      name: t["task.create"],
      exact: true,
    });
    await save.click();
    await expect(policy).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect(skip).not.toBeChecked();
    await expect(useLast).not.toBeChecked();
    await useLast.check();
    await policy.getByRole("button", { name: t["common.cancel"] }).click();
    await expect(save).toBeFocused();
    await expect(title).toHaveValue("Month-end close");
    await expect(creation.getByLabel(t["repeat.startDate"])).toHaveValue(
      "2099-02-28",
    );
    await expect(creation).toBeVisible();
    await expect(
      page.getByRole("link", { name: /^Month-end close / }),
    ).toHaveCount(0);

    await save.click();
    await skip.check();
    await confirm.click();
    await expect(
      creation.getByText(t["repeat.startMismatch"]).first(),
    ).toBeVisible();
    await creation
      .getByRole("button", { name: t["repeat.changePolicy"] })
      .click();
    await useLast.check();
    await confirm.click();
    const preview = creation.locator("time");
    await expect(preview).toHaveCount(5);
    const dates = [
      "2099-02-28",
      "2099-03-29",
      "2099-03-30",
      "2099-03-31",
      "2099-04-29",
    ];
    for (const [index, date] of dates.entries())
      await expect(preview.nth(index)).toHaveAttribute("datetime", date);
    await save.click();
    await expect(creation).toBeHidden();

    const row = page.getByRole("link", { name: /^Month-end close / });
    const taskUrl = (await row.getAttribute("href"))!.replace(
      "/app/",
      "/api/v1/",
    );
    const first = taskDetailsSchema.parse(
      await (await page.request.get(taskUrl)).json(),
    );
    const seriesUrl = `/api/v1/recurrence-series/${first.recurrence!.series_id}`;
    const initial = await page.request.get(seriesUrl);
    expect(recurrenceSeriesSchema.parse(await initial.json()).rule).toEqual({
      frequency: "monthly",
      month_days: [29, 30, 31],
      missing_day_policy: "use_last_day",
    });
    const invalidPatch = await page.request.patch(seriesUrl, {
      headers: { ...(await csrf()), "If-Match": initial.headers().etag },
      data: { rule: { frequency: "monthly", month_days: [30, 31] } },
    });
    expect(invalidPatch.status()).toBe(422);

    await row.click();
    const occurrence = page.getByRole("dialog", {
      name: t["task.editOccurrence"],
    });
    await occurrence
      .getByRole("button", { name: t["task.editSeries"] })
      .click();
    const editor = page.getByRole("dialog", { name: t["task.editSeries"] });
    await editor.getByRole("checkbox", { name: "29", exact: true }).uncheck();
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect(confirm).toBeDisabled();
    await skip.check();
    await confirm.click();
    await expect(page.getByText(t["repeat.seriesSaved"])).toBeVisible();
    const updated = recurrenceSeriesSchema.parse(
      await (await page.request.get(seriesUrl)).json(),
    );
    expect(updated.rule).toEqual({
      frequency: "monthly",
      month_days: [30, 31],
      missing_day_policy: "skip_month",
    });
    expect(updated.schedule_revision).toBe(2);
    expect(
      taskDetailsSchema.parse(await (await page.request.get(taskUrl)).json())
        .task.due_date,
    ).toBe("2099-02-28");
  });
}

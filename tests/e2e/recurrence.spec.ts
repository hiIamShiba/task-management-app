import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import copy from "../../src/messages/tasks.json" with { type: "json" };
import { recurrenceCreatedSchema } from "../../src/contracts/recurrence";
import { taskDetailsSchema } from "../../src/contracts/resources";

for (const locale of ["vi", "en"] as const) {
  test(`${locale} previews a weekly series and keeps occurrence edits and deletion separate`, async ({
    page,
    baseURL,
  }) => {
    const t = { ...baseline[locale], ...copy[locale] };
    const email = `${randomUUID()}@example.test`;
    const password = "Weekly test account password";
    const csrf = async () => ({
      Origin: baseURL!,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token,
    });
    const registered = await page.request.post("/api/v1/auth/register", {
      headers: await csrf(),
      data: {
        email,
        password,
        display_name: "M12 Owner",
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

    await page.goto("/app/inbox");
    await page.getByRole("button", { name: t["repeat.createSeries"] }).click();
    const creation = page.getByRole("dialog", {
      name: t["repeat.createSeries"],
    });
    await expect(creation).toBeVisible();
    await creation
      .getByLabel(t["task.title"], { exact: true })
      .fill("Weekly design review");
    await creation.getByLabel(t["repeat.startDate"]).fill("2099-01-05");
    await creation.getByLabel(t["repeat.timezone"]).fill("UTC");
    await creation
      .getByLabel(t["repeat.label"], { exact: true })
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
    expect(
      await preview.evaluateAll((dates) =>
        dates.map((date) => date.getAttribute("datetime")),
      ),
    ).toEqual([
      "2099-01-05",
      "2099-01-07",
      "2099-01-19",
      "2099-01-21",
      "2099-02-02",
    ]);
    await creation.getByRole("button", { name: t["task.addSubtask"] }).click();
    await creation.getByLabel(t["task.subtaskTitle"]).fill("Read draft");
    await creation.getByRole("button", { name: t["common.save"] }).click();
    await expect(page.getByText(t["repeat.seriesCreated"])).toBeVisible();

    const row = page.getByRole("link", { name: /Weekly design review/ });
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
}

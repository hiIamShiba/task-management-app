import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { expect, test } from "../support/browser-test";
import { Temporal } from "temporal-polyfill";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import notifications from "../../src/messages/notifications.json" with { type: "json" };

const run = promisify(execFile);

for (const locale of ["en", "vi"] as const) {
  const t = { ...baseline[locale], ...notifications[locale] };
  test(`${locale} changes the summary time and reads an in-app summary with push denied`, async ({
    page,
    baseURL,
    extraHTTPHeaders,
  }) => {
    test.setTimeout(75_000);
    if (!process.env.MAIL_CAPTURE_DIR)
      throw new Error("Run through npm run test:e2e");
    const now = Temporal.Now.instant();
    const timezone = [
      "UTC",
      "Asia/Dubai",
      "Asia/Singapore",
      "Pacific/Tarawa",
      "America/Anchorage",
      "America/Puerto_Rico",
    ].find((zone) =>
      [1, 2, 3, 4, 5].includes(now.toZonedDateTimeISO(zone).hour),
    )!;
    const date = now.toZonedDateTimeISO(timezone).toPlainDate().toString();
    const email = `${randomUUID()}@example.test`;
    const password = "Daily summary browser verification password";
    const headers = async () => ({
      ...extraHTTPHeaders,
      Origin: baseURL!,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token,
    });
    expect(
      (
        await page.request.post("/api/v1/auth/register", {
          headers: await headers(),
          data: {
            email,
            password,
            locale,
            timezone,
            display_name: "Summary owner",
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
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => "denied",
      });
      Notification.requestPermission = async () => {
        throw new Error("Permission was requested without an explicit action");
      };
    });
    await page.goto("/app/notifications");
    const main = page.getByRole("main");
    await expect(main.getByText(t["empty.notifications"])).toBeVisible();
    await main.getByRole("link", { name: t["notifications.settings"] }).click();
    const time = main.getByLabel(t["summary.time"]);
    const inApp = main.getByRole("checkbox", { name: t["summary.inApp"] });
    const push = main.getByRole("checkbox", { name: t["summary.sendPush"] });
    await expect(time).toHaveValue("06:00");
    await expect(inApp).toBeChecked();
    await expect(push).not.toBeChecked();
    await expect(main.getByText(t["notifications.denied"])).toBeVisible();
    await expect(
      main.getByText(t["summary.timezone"].replace("{timezone}", timezone)),
    ).toBeVisible();
    await time.fill("07:30");
    await main.getByRole("button", { name: t["common.save"] }).click();
    await expect(main.getByText(t["notifications.saved"])).toBeVisible();
    await page.reload();
    await expect(time).toHaveValue("07:30");

    for (let index = 0; index < 6; index++) {
      const response = await page.request.post("/api/v1/tasks", {
        headers: await headers(),
        data: {
          title: `Daily task ${index + 1}`,
          due_date: date,
          priority: index === 0 ? "urgent" : "low",
        },
      });
      expect(response.status()).toBe(201);
    }
    await time.fill("00:00");
    await main.getByRole("button", { name: t["common.save"] }).click();
    await expect(main.getByText(t["notifications.saved"])).toBeVisible();
    await expect
      .poll(async () => {
        await run(process.execPath, [
          "--conditions=react-server",
          "workers/automation.ts",
          "--once",
        ]);
        return (await (await page.request.get("/api/v1/notifications")).json())
          .items.length;
      })
      .toBe(1);

    await main
      .getByRole("link", { name: t["nav.notifications"], exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute("lang", locale);
    const today = main.getByRole("region", { name: t["summary.today"] });
    await expect(today.getByRole("listitem")).toHaveCount(5);
    await expect(
      today.getByText(t["summary.total"].replace("{count}", "6")),
    ).toBeVisible();
    const view = today.getByRole("link", {
      name: t["summary.viewGroup"].replace("{group}", t["summary.today"]),
    });
    await view.focus();
    await page.keyboard.press("Enter");
    await expect(today.getByRole("listitem")).toHaveCount(6);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await main
      .getByRole("button", { name: t["notifications.markRead"] })
      .click();
    await expect(
      main.getByRole("button", { name: t["notifications.read"], exact: true }),
    ).toHaveAttribute("aria-disabled", "true");
    await page.reload();
    await expect(
      main.getByText(t["notifications.read"], { exact: true }),
    ).toBeVisible();
    await today.getByRole("link", { name: /Daily task 1/ }).click();
    await expect(page).toHaveURL(/\/app\/tasks\/[a-f0-9-]+$/);
  });
}

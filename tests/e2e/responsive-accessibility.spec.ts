import { randomUUID } from "node:crypto";
import { expect, test, type Locator, type Page } from "../support/browser-test";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import shell from "../../src/messages/shell.json" with { type: "json" };
import tasks from "../../src/messages/tasks.json" with { type: "json" };

async function tabTo(page: Page, target: Locator, key = "Tab") {
  await expect(target).toBeVisible();
  for (let step = 0; step < 32; step++) {
    if (await target.evaluate((node) => document.activeElement === node))
      return;
    await page.keyboard.press(key);
  }
  await expect(target).toBeFocused();
}

for (const locale of ["en", "vi"] as const) {
  const t = { ...baseline[locale], ...shell[locale], ...tasks[locale] };
  test(`${locale} creates, edits, completes and deletes with the keyboard`, async ({
    page,
    baseURL,
  }) => {
    test.setTimeout(45_000);
    const email = `${randomUUID()}@example.test`;
    const password = "Keyboard verification password 2026";
    const csrf = async () => ({
      Origin: baseURL!,
      "X-CSRF-Token": (
        await (await page.request.get("/api/v1/auth/csrf")).json()
      ).csrf_token,
    });
    expect(
      (
        await page.request.post("/api/v1/auth/register", {
          headers: await csrf(),
          data: {
            email,
            password,
            display_name: "Keyboard owner",
            locale,
            timezone: "UTC",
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
    await page.goto("/app/inbox");
    const main = page.getByRole("main");
    const skip = page.getByRole("link", { name: t["a11y.skipContent"] });
    await tabTo(page, skip);
    await page.keyboard.press("Enter");
    await expect(main).toBeFocused();

    const title = "Keyboard task";
    const renamed = "Updated keyboard task";
    const quick = main.getByRole("textbox", {
      name: t["task.title"],
      exact: true,
    });
    const launcher = main.locator(".workspace-quick-launcher");
    await tabTo(page, launcher);
    const bounds = await launcher.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await expect(quick).toBeFocused();
    expect(
      await quick.evaluate((node) =>
        parseFloat(getComputedStyle(node).outlineWidth),
      ),
    ).toBeGreaterThanOrEqual(2);
    await page.keyboard.press("Enter");
    await expect(main.getByRole("alert")).toHaveText(
      t["validation.titleRequired"],
    );
    await expect(quick).toHaveAccessibleDescription(
      t["validation.titleRequired"],
    );
    await page.keyboard.insertText(title);
    await page.keyboard.press("Enter");
    const taskLink = (taskTitle: string) =>
      main.getByRole("link").filter({ hasText: taskTitle });
    const row = taskLink(title);
    await expect(row).toBeVisible();
    await expect(quick).toBeFocused();
    await tabTo(page, row, "Shift+Tab");
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: t["task.details"] });
    await expect(
      dialog.getByRole("heading", { name: t["task.details"] }),
    ).toBeFocused();
    const editorTitle = dialog.getByRole("textbox", {
      name: t["task.title"],
      exact: true,
    });
    expect(await dialog.ariaSnapshot()).toContain(
      `textbox "${t["task.title"]}"`,
    );
    const back = dialog.getByRole("button", { name: t["common.back"] });
    await tabTo(page, back);
    await page.keyboard.press("Shift+Tab");
    await expect(
      dialog.getByRole("button", { name: t["common.save"] }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(back).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(row).toBeFocused();

    await page.keyboard.press("Enter");
    await tabTo(page, editorTitle);
    await page.keyboard.press("Control+A");
    await page.keyboard.insertText(renamed);
    await tabTo(page, dialog.getByRole("button", { name: t["common.save"] }));
    await page.keyboard.press("Enter");
    const complete = main.getByRole("button", {
      name: t["task.completeNamed"].replace("{title}", renamed),
    });
    await tabTo(page, complete);
    const target = await complete.boundingBox();
    expect(target?.width).toBeGreaterThanOrEqual(44);
    expect(target?.height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press("Enter");
    await expect(
      page.getByRole("status").filter({ hasText: t["task.completed"] }),
    ).toBeVisible();
    await page.goto("/app/completed");
    await tabTo(page, taskLink(renamed));
    await page.keyboard.press("Enter");
    await tabTo(
      page,
      dialog.getByRole("button", { name: t["task.delete"], exact: true }),
    );
    await page.keyboard.press("Enter");
    const confirm = page.getByRole("dialog", { name: t["task.deleteTitle"] });
    await expect(
      confirm.getByRole("button", { name: t["common.cancel"] }),
    ).toBeFocused();
    const remove = confirm.getByRole("button", {
      name: t["task.delete"],
      exact: true,
    });
    await expect(remove).toBeEnabled();
    await tabTo(page, remove);
    await page.keyboard.press("Enter");
    await expect(taskLink(renamed)).toHaveCount(0);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });
}

test("workspace control and text colors meet their contrast targets in both color schemes", async ({
  page,
}) => {
  await page.goto("/login");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const contrasts = await page.evaluate(() => {
      const style = getComputedStyle(document.documentElement);
      const luminance = (name: string) => {
        const hex = style.getPropertyValue(name).trim().slice(1);
        const channels = (
          hex.length === 3
            ? [...hex].map((part) => part.repeat(2))
            : hex.match(/../g)!
        ).map((part) => {
          const value = parseInt(part, 16) / 255;
          return value <= 0.04045
            ? value / 12.92
            : ((value + 0.055) / 1.055) ** 2.4;
        });
        return (
          channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722
        );
      };
      return [
        ["--ink", "--surface", 4.5],
        ["--muted", "--surface", 4.5],
        ["--accent-ink", "--accent", 4.5],
        ["--danger-ink", "--danger", 4.5],
        ["--danger", "--surface", 4.5],
        ["--focus", "--canvas", 3],
        ["--control-line", "--surface", 3],
      ].map(([foreground, background, threshold]) => {
        const colors = [
          luminance(String(foreground)),
          luminance(String(background)),
        ];
        return {
          foreground,
          background,
          threshold: Number(threshold),
          ratio: (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05),
        };
      });
    });
    for (const { foreground, background, threshold, ratio } of contrasts)
      expect(
        ratio,
        `${colorScheme}: ${foreground} against ${background}`,
      ).toBeGreaterThanOrEqual(threshold);
  }
});

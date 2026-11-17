import { expect, test } from "@playwright/test";

test("the production scaffold renders without runtime errors or horizontal overflow", async ({
  page,
}) => {
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));

  const response = await page.goto("/");
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle("Task Management App");
  await expect(
    page.getByRole("heading", { name: "Task Management App", level: 1 }),
  ).toBeVisible();
  await expect(page.getByText("Project foundation is ready.")).toBeVisible();
  // Exercise both Tailwind generation and the application's base CSS layer.
  await expect(page.getByRole("main")).toHaveCSS("max-width", "768px");
  await expect(page.getByRole("main")).toHaveCSS("padding-left", "24px");
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(runtimeErrors).toEqual([]);
});

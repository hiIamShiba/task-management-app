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
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  expect(runtimeErrors).toEqual([]);
});

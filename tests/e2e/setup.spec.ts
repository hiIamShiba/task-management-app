import { expect, test } from "../support/browser-test";

test("the production shell renders its default language and CSS", async ({
  page,
}) => {
  const runtimeErrors: string[] = [];
  page.on("pageerror", (error) => runtimeErrors.push(error.message));
  const response = await page.goto("/preview");
  expect(response?.status()).toBe(200);
  expect(await response?.text()).toContain('<html lang="vi"');
  await expect(page).toHaveTitle(
    "Bản xem trước với dữ liệu mẫu | Quản lý công việc",
  );
  await expect(
    page.getByRole("heading", { name: "Hộp thư đến", level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole("main")).toHaveCSS("min-width", "0px");
  await expect(page.locator("body")).toHaveCSS("margin", "0px");
  expect(runtimeErrors).toEqual([]);
});

import { expect, test, type Page } from "../support/browser-test";

const copy = {
  vi: {
    inbox: "Hộp thư đến",
    today: "Hôm nay",
    menu: "Trình đơn",
    close: "Đóng",
    back: "Quay lại",
    title: "Tên công việc",
    details: "Chi tiết công việc",
    save: "Lưu",
    cancel: "Hủy",
    discardTitle: "Bỏ các thay đổi chưa lưu?",
    discard: "Bỏ thay đổi",
    required: "Nhập tên công việc.",
    saved: "Đã áp dụng thay đổi cho công việc mẫu.",
    skip: "Chuyển đến nội dung chính",
    states: "Trạng thái giao diện",
    state: "Trạng thái cần xem",
    retry: "Thử lại",
    reload: "Tải lại",
    reset: "Đặt lại ví dụ",
    noTasks: "Hộp thư đến đang trống.",
    loading: "Đang tải…",
    error: "Đã xảy ra lỗi. Hãy thử lại.",
    conflict: "Mục này đã được thay đổi ở nơi khác. Hãy tải lại trước khi lưu.",
    session: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập để tiếp tục.",
    sample: "Lên kế hoạch cho tuần tới",
    previewScope:
      "Thử chỉnh sửa công việc mẫu trong Hộp thư đến hoặc xem ví dụ ở mục Trạng thái giao diện.",
    date: "21 thg 11, 2026",
  },
  en: {
    inbox: "Inbox",
    today: "Today",
    menu: "Menu",
    close: "Close",
    back: "Back",
    title: "Title",
    details: "Task details",
    save: "Save",
    cancel: "Cancel",
    discardTitle: "Discard unsaved changes?",
    discard: "Discard changes",
    required: "Enter a task title.",
    saved: "Sample changes applied.",
    skip: "Skip to content",
    states: "Interface states",
    state: "State to preview",
    retry: "Retry",
    reload: "Reload",
    reset: "Reset example",
    noTasks: "Your Inbox is empty.",
    loading: "Loading…",
    error: "Something went wrong. Try again.",
    conflict: "This item changed elsewhere. Reload it before saving.",
    session: "Your session has expired. Log in to continue.",
    sample: "Plan the week ahead",
    previewScope:
      "Try sample tasks in Inbox or explore the examples in Interface states.",
    date: "Nov 21, 2026",
  },
} as const;

async function setEnglish(page: Page) {
  await page.getByRole("button", { name: "English" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
}

async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test("language survives reload and leaves the current preview view selected", async ({
  page,
}) => {
  await page.goto("/preview?view=upcoming");
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await setEnglish(page);
  await expect(page.getByRole("heading", { name: "Upcoming" })).toBeVisible();
  const response = await page.reload();
  expect(await response?.text()).toContain('<html lang="en"');
  await expect(page.getByRole("button", { name: "English" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Tiếng Việt" }).click();
  await expect(page.locator("html")).toHaveAttribute("lang", "vi");
  await expect(page.getByRole("heading", { name: "Sắp tới" })).toBeVisible();
});

for (const locale of ["vi", "en"] as const) {
  const t = copy[locale];

  test(`${locale} navigation marks the current view and describes the sample preview`, async ({
    page,
    viewport,
  }) => {
    await page.goto("/preview");
    if (locale === "en") await setEnglish(page);
    await expect(
      page.getByRole("heading", { name: t.inbox, level: 1 }),
    ).toBeVisible();
    await expect(page.locator('time[datetime="2026-11-21"]')).toContainText(
      t.date,
    );
    await noOverflow(page);
    await page.reload();
    await page.keyboard.press("Tab");
    const skip = page.getByRole("link", { name: t.skip });
    await expect(skip).toBeFocused();
    await expect(skip).toHaveCSS("outline-width", "2px");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("main")).toBeFocused();

    const mobile = viewport!.width < 768;
    if (mobile) {
      const button = page.getByRole("button", { name: t.menu });
      const target = await button.boundingBox();
      expect(target?.width).toBeGreaterThanOrEqual(44);
      expect(target?.height).toBeGreaterThanOrEqual(44);
      await button.focus();
      await page.keyboard.press("Enter");
      const drawer = page.getByRole("dialog", { name: t.menu });
      await expect(drawer).toBeVisible();
      await expect(drawer).toHaveCSS("height", `${viewport!.height}px`);
      await expect(drawer.getByRole("button", { name: t.close })).toBeFocused();
      await expect(drawer.getByRole("link", { name: t.inbox })).toHaveAttribute(
        "aria-current",
        "page",
      );
      await page.keyboard.press("Tab");
      await expect(drawer.getByRole("link", { name: t.inbox })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(drawer).toBeHidden();
      await expect(button).toBeFocused();
      await button.click();
    }
    const nav = page.getByRole("navigation");
    await expect(nav.getByRole("link", { name: t.inbox })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await nav.getByRole("link", { name: t.today }).click();
    await expect(
      page.getByRole("heading", { name: t.today, level: 1 }),
    ).toBeVisible();
    await expect(page.getByText(t.previewScope, { exact: true })).toBeVisible();
    if (mobile) await page.getByRole("button", { name: t.menu }).click();
    await expect(
      page.getByRole("navigation").getByRole("link", { name: t.today }),
    ).toHaveAttribute("aria-current", "page");
    await noOverflow(page);
  });

  test(`${locale} editor validates, confirms discard, restores focus, and announces sample saves`, async ({
    page,
    viewport,
  }) => {
    await page.clock.install();
    await page.goto("/preview");
    if (locale === "en") await setEnglish(page);
    const sampleRow = page.getByRole("button", { name: new RegExp(t.sample) });
    const row = await sampleRow.boundingBox();
    expect(row?.height).toBeGreaterThanOrEqual(44);
    await sampleRow.focus();
    await page.keyboard.press("Enter");
    const editor = page.getByRole("region", { name: t.details });
    await expect(
      editor.getByRole("heading", { name: t.details }),
    ).toBeFocused();
    const fullScreen = viewport!.width < 1080;
    if (fullScreen) await expect(sampleRow).toBeHidden();
    else await expect(sampleRow).toBeVisible();
    await noOverflow(page);

    const title = editor.getByRole("textbox", { name: t.title });
    await title.fill("");
    await editor.getByRole("button", { name: t.save }).click();
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute("aria-invalid", "true");
    await expect(title).toHaveAccessibleDescription(t.required);
    const back = editor.getByRole("button", {
      name: fullScreen ? t.back : t.close,
    });
    await title.fill("A draft without saving");
    await back.click();
    const confirm = page.getByRole("dialog", { name: t.discardTitle });
    const keep = confirm.getByRole("button", { name: t.cancel });
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(
      confirm.getByRole("button", { name: t.discard }),
    ).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(
      confirm.getByRole("button", { name: t.discard }),
    ).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(confirm).toBeHidden();
    await expect(back).toBeFocused();
    await expect(title).toHaveValue("A draft without saving");
    await back.click();
    await confirm.getByRole("button", { name: t.discard }).click();
    await expect(editor).toBeHidden();
    await expect(sampleRow).toBeFocused();

    await page.keyboard.press("Enter");
    await expect(title).toHaveValue(t.sample);
    await title.fill("Another unsaved draft");
    await page.keyboard.press("Escape");
    await expect(keep).toBeFocused();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await expect(editor).toBeHidden();
    await expect(sampleRow).toBeFocused();

    const longTitle = "CôngViệcDài".repeat(14);
    await sampleRow.click();
    await title.fill(longTitle);
    await editor.getByRole("button", { name: t.save }).click();
    const updatedRow = page.getByRole("button", {
      name: new RegExp(longTitle),
    });
    await expect(updatedRow).toBeFocused();
    await expect(page.getByRole("status")).toHaveText(t.saved);
    await page.clock.fastForward(5_500);
    await expect(page.getByText(t.saved, { exact: true })).toHaveCount(0);
    await expect(updatedRow).toBeFocused();
    await noOverflow(page);
    await page.reload();
    await expect(sampleRow).toBeVisible();

    if (!fullScreen) {
      await sampleRow.click();
      await title.fill("A draft before navigation");
      const today = page
        .getByRole("navigation")
        .getByRole("link", { name: t.today });
      await today.click();
      await confirm.getByRole("button", { name: t.cancel }).click();
      await expect(title).toHaveValue("A draft before navigation");
      await today.click();
      await confirm.getByRole("button", { name: t.discard }).click();
      await expect(
        page.getByRole("heading", { name: t.today, level: 1 }),
      ).toBeVisible();
    }
  });

  test(`${locale} loading, empty, retry, conflict and session examples use localized feedback`, async ({
    page,
  }) => {
    await page.goto("/preview?view=states");
    if (locale === "en") await setEnglish(page);
    await expect(page.getByRole("heading", { name: t.states })).toBeVisible();
    const picker = page.getByRole("combobox", { name: t.state });
    const alert = page.getByRole("main").getByRole("alert");
    await expect(page.getByText(t.noTasks)).toBeVisible();
    await picker.selectOption("loading");
    await expect(
      page.getByRole("status").filter({ hasText: t.loading }),
    ).toBeVisible();
    await picker.selectOption("error");
    await expect(alert).toHaveText(t.error);
    await page.getByRole("button", { name: t.retry }).click();
    await expect(picker).toBeFocused();
    await expect(page.getByText(t.noTasks)).toBeVisible();
    await picker.selectOption("conflict");
    await expect(alert).toHaveText(t.conflict);
    await page.getByRole("button", { name: t.reload }).click();
    await expect(page.getByText(t.noTasks)).toBeVisible();
    await picker.selectOption("session");
    await expect(alert).toHaveText(t.session);
    await page.getByRole("button", { name: t.reset }).click();
    await expect(page.getByText(t.noTasks)).toBeVisible();
    await noOverflow(page);
  });
}

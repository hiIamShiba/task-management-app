import { randomUUID } from "node:crypto";
import { expect, test } from "../support/browser-test";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };

const copy = {
  vi: {
    login: "Đăng nhập",
    register: "Tạo tài khoản",
    password: "Mật khẩu",
    displayName: "Tên hiển thị",
    profile: "Hồ sơ",
    timezone: "Múi giờ",
    language: "Ngôn ngữ",
    save: "Lưu",
    received: "Đã nhận yêu cầu đăng ký.",
    invalid: "Email hoặc mật khẩu không đúng.",
  },
  en: {
    login: "Log in",
    register: "Create account",
    password: "Password",
    displayName: "Display name",
    profile: "Profile",
    timezone: "Timezone",
    language: "Language",
    save: "Save",
    received: "Registration request received.",
    invalid: "The email or password is incorrect.",
  },
} as const;

for (const locale of ["vi", "en"] as const) {
  test(`${locale} registration, guarded return, persisted profile, and logout`, async ({
    page,
    browser,
    extraHTTPHeaders,
  }) => {
    const t = copy[locale];
    const newLocale = locale === "en" ? "vi" : "en";
    const profilePath = "/app/settings/profile";
    const email = `${randomUUID()}@example.test`;
    const password = "A safe browser testing password";

    await page.goto(profilePath);
    await expect(page).toHaveURL(
      /\/login\?returnTo=%2Fapp%2Fsettings%2Fprofile$/,
    );
    await expect(
      page.getByRole("heading", { name: copy.vi.login, level: 1 }),
    ).toBeVisible();
    if (locale === "en") {
      await page.getByRole("button", { name: "English" }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
    }

    await page.getByRole("link", { name: t.register }).click();
    await expect(
      page.getByRole("heading", { name: t.register, level: 1 }),
    ).toBeVisible();
    await page.getByLabel(t.displayName).fill("Casey Nguyễn");
    await page.getByLabel("Email").fill(email);
    await expect(page.getByLabel(t.password)).toHaveAttribute(
      "autocomplete",
      "new-password",
    );
    await page.getByLabel(t.password).fill(password);
    await page.getByRole("button", { name: t.register }).click();
    await expect(page.getByRole("status")).toContainText(t.received);
    expect((await page.request.get("/api/v1/me")).status()).toBe(401);

    await page.getByRole("link", { name: t.login }).click();
    await page.getByLabel("Email").fill(email);
    await expect(page.getByLabel(t.password)).toHaveAttribute(
      "autocomplete",
      "current-password",
    );
    await page
      .getByLabel(t.password)
      .fill("A different browser testing password");
    await page.getByRole("button", { name: t.login }).click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      t.invalid,
    );
    await page.getByLabel(t.password).fill(password);
    await page.getByRole("button", { name: t.login }).click();
    await expect(page).toHaveURL(new RegExp(`${profilePath}$`));
    await expect(
      page.getByRole("heading", { name: t.profile, level: 1 }),
    ).toBeVisible();
    await expect(page.getByLabel(t.displayName)).toHaveValue("Casey Nguyễn");

    await page.getByLabel(t.displayName).fill("Casey Updated");
    const secondTab = await page.context().newPage();
    await secondTab.bringToFront();
    await secondTab.goto(profilePath);
    await secondTab.getByLabel(t.displayName).fill("Saved in another tab");
    await secondTab.getByLabel(t.timezone).fill("Asia/Tokyo");
    await secondTab.getByRole("button", { name: t.save }).click();
    await expect(secondTab.getByRole("status")).toHaveText(
      baseline[locale]["profile.saved"],
    );
    await secondTab.close();
    await page.bringToFront();

    await page.getByRole("button", { name: t.save }).click();
    const reload = page.getByRole("button", {
      name: baseline[locale]["common.reload"],
    });
    await expect(reload).toBeVisible();
    await page.route("**/api/v1/me", (route) => route.abort(), { times: 1 });
    await reload.click();
    await expect(page.getByRole("main").getByRole("alert")).toHaveText(
      baseline[locale]["error.generic"],
    );
    await expect(page.getByLabel(t.displayName)).toHaveValue("Casey Updated");
    await reload.click();
    await expect(page.getByLabel(t.timezone)).toHaveValue("Asia/Tokyo");
    await expect(
      page.getByRole("status").filter({ hasText: "Saved in another tab" }),
    ).toBeVisible();
    await expect(page.getByLabel(t.displayName)).toHaveValue("Casey Updated");
    const retry = page.waitForRequest(
      (request) =>
        request.method() === "PATCH" && request.url().endsWith("/api/v1/me"),
    );
    await page.getByRole("button", { name: t.save }).click();
    expect((await retry).postDataJSON()).toEqual({
      display_name: "Casey Updated",
    });
    await expect(
      page
        .getByRole("status")
        .filter({ hasText: baseline[locale]["profile.saved"] }),
    ).toBeVisible();
    await page.getByLabel(t.timezone).fill("Europe/Paris");
    await page.getByLabel(t.language).selectOption(newLocale);
    await page.getByRole("button", { name: t.save }).click();
    await expect(page.locator("html")).toHaveAttribute("lang", newLocale);
    await expect(page.getByRole("status")).toHaveText(
      newLocale === "en" ? "Profile saved." : "Đã lưu hồ sơ.",
    );
    await expect(page.getByLabel(copy[newLocale].displayName)).toHaveValue(
      "Casey Updated",
    );
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);

    const oldSession = (await page.context().cookies()).find(
      ({ name }) => name === "task_session_dev",
    );
    expect(oldSession?.httpOnly).toBe(true);
    await page
      .getByRole("button", {
        name: newLocale === "en" ? "Log out" : "Đăng xuất",
      })
      .click();
    await expect(
      page.getByRole("heading", { name: copy[newLocale].login, level: 1 }),
    ).toBeVisible();
    await page.goto(profilePath);
    await expect(page).toHaveURL(/\/login\?returnTo=/);
    expect(
      (
        await page.request.get("/api/v1/me", {
          headers: { Cookie: `${oldSession?.name}=${oldSession?.value}` },
        })
      ).status(),
    ).toBe(401);

    const second = await browser.newContext({
      baseURL: new URL(page.url()).origin,
      extraHTTPHeaders,
    });
    try {
      const reenter = await second.newPage();
      await reenter.goto("/login?returnTo=%2F%2Fforeign.example.test");
      await reenter.getByLabel("Email").fill(email);
      await reenter.getByLabel(copy.vi.password).fill(password);
      await reenter.getByRole("button", { name: copy.vi.login }).click();
      await expect(reenter).toHaveURL(/\/app\/inbox$/);
      await expect(reenter.locator("html")).toHaveAttribute("lang", newLocale);
      const me = await reenter.request.get("/api/v1/me");
      expect(await me.json()).toMatchObject({
        display_name: "Casey Updated",
        locale: newLocale,
        timezone: "Europe/Paris",
      });
    } finally {
      await second.close();
    }
  });
}

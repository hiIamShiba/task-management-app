import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { expect, test } from "../support/browser-test";

test.use({ trace: "off" });

const run = promisify(execFile);
const copy = {
  en: {
    login: "Log in",
    password: "Password",
    register: "Create account",
    registered: "Registration request received.",
    name: "Display name",
    forgot: "Forgot password?",
    send: "Send reset link",
    requested:
      "If there is an account for this address, check your email for a reset link.",
    reset: "Reset password",
    newPassword: "New password",
    complete: "Your password has been reset. Log in again.",
    invalid: "This reset link has expired or has already been used.",
    welcome: "Welcome to Task Management",
    resetMail: "Reset your Task Management password",
  },
  vi: {
    login: "Đăng nhập",
    password: "Mật khẩu",
    register: "Tạo tài khoản",
    registered: "Đã nhận yêu cầu đăng ký.",
    name: "Tên hiển thị",
    forgot: "Quên mật khẩu?",
    send: "Gửi liên kết đặt lại",
    requested:
      "Nếu địa chỉ này có tài khoản, hãy kiểm tra email để lấy liên kết đặt lại mật khẩu.",
    reset: "Đặt lại mật khẩu",
    newPassword: "Mật khẩu mới",
    complete: "Đã đặt lại mật khẩu. Hãy đăng nhập lại.",
    invalid: "Liên kết này đã hết hạn hoặc đã được sử dụng.",
    welcome: "Chào mừng bạn đến với Quản lý công việc",
    resetMail: "Đặt lại mật khẩu Quản lý công việc",
  },
} as const;

async function captureFor(email: string, expectedSubject: string) {
  const inbox = process.env.MAIL_CAPTURE_DIR;
  if (!inbox) throw new Error("Run this test through npm run test:e2e");
  await run(process.execPath, [
    "--conditions=react-server",
    "workers/automation.ts",
    "--once",
  ]);
  for (const filename of await readdir(inbox)) {
    if (!filename.endsWith(".json")) continue;
    const capture = JSON.parse(await readFile(join(inbox, filename), "utf8"));
    if (capture.to === email && capture.subject === expectedSubject)
      return capture.text as string;
  }
  return undefined;
}

for (const locale of ["vi", "en"] as const) {
  test(`${locale} reset from local mail, session revocation, and used-link recovery`, async ({
    page,
    browser,
    baseURL,
    extraHTTPHeaders,
  }) => {
    const t = copy[locale];
    const email = `${randomUUID()}@example.test`;
    const password = "Browser test onboarding password";
    const replacement = "Browser test replacement password";

    await page.goto("/register");
    if (locale === "en") {
      await page.getByRole("button", { name: "English" }).click();
      await expect(page.locator("html")).toHaveAttribute("lang", "en");
    }
    await page.getByLabel(t.name).fill("Casey Nguyễn");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(t.password, { exact: true }).fill(password);
    await page.getByRole("button", { name: t.register }).click();
    await expect(
      page.getByRole("status").filter({ hasText: t.registered }),
    ).toBeVisible();
    await page.getByRole("link", { name: t.login }).click();
    await expect(page).toHaveURL(/\/login\?returnTo=/);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel(t.password, { exact: true }).fill(password);
    const [signedIn] = await Promise.all([
      page.waitForResponse((response) =>
        response.url().endsWith("/api/v1/auth/login"),
      ),
      page.getByRole("button", { name: t.login }).click(),
    ]);
    expect(signedIn.status()).toBe(200);
    await expect(page).toHaveURL(/\/app\/inbox$/);
    expect((await page.request.get("/api/v1/me")).status()).toBe(200);

    const recovery = await browser.newContext({
      baseURL,
      extraHTTPHeaders,
      viewport: page.viewportSize(),
    });
    try {
      const resetPage = await recovery.newPage();
      await resetPage.goto("/login");
      if (locale === "en") {
        await resetPage.getByRole("button", { name: "English" }).click();
        await expect(resetPage.locator("html")).toHaveAttribute("lang", "en");
      }
      await resetPage.getByRole("link", { name: t.forgot }).click();
      await expect(resetPage).toHaveURL(/\/forgot-password$/);
      await resetPage.getByLabel("Email").fill(email);
      await resetPage.getByRole("button", { name: t.send }).click();
      const confirmation = resetPage
        .getByRole("status")
        .filter({ hasText: t.requested });
      await expect(confirmation).toBeVisible();
      await expect(confirmation).toBeFocused();

      let resetMail: string | undefined;
      await expect
        .poll(async () => {
          resetMail = await captureFor(email, t.resetMail);
          return Boolean(resetMail);
        })
        .toBe(true);
      expect(await captureFor(email, t.welcome)).toContain(`${baseURL}/login`);
      const link = resetMail!
        .split("\n")
        .find((line) => line.startsWith(`${baseURL}/reset-password#token=`));
      expect(Boolean(link)).toBe(true);

      const token = new URL(link!).hash.slice("#token=".length);
      const leaks: boolean[] = [];
      resetPage.on("request", (request) => {
        leaks.push(
          request.url().includes(token) ||
            (request.headers().referer ?? "").includes(token),
        );
      });
      const navigation = await resetPage.goto(link!);
      expect((await navigation?.allHeaders())?.["referrer-policy"]).toBe(
        "no-referrer",
      );
      expect((await navigation?.allHeaders())?.["cache-control"]).toContain(
        "no-store",
      );
      await expect(resetPage).toHaveURL(`${baseURL}/reset-password`);
      const newPassword = resetPage.getByLabel(t.newPassword, { exact: true });
      await expect(newPassword).toHaveAttribute("autocomplete", "new-password");
      expect(
        await resetPage.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
      await newPassword.fill(replacement);
      await resetPage.getByRole("button", { name: t.reset }).click();
      await expect(resetPage).toHaveURL(/\/login\?reset=complete$/);
      await expect(
        resetPage.getByRole("status").filter({ hasText: t.complete }),
      ).toBeVisible();
      expect((await page.request.get("/api/v1/me")).status()).toBe(401);

      await resetPage.getByLabel("Email").fill(email);
      await resetPage.getByLabel(t.password, { exact: true }).fill(replacement);
      await resetPage.getByRole("button", { name: t.login }).click();
      await expect(resetPage).toHaveURL(/\/app\/inbox$/);

      await resetPage.goto(link!);
      await newPassword.fill(replacement);
      await resetPage.getByRole("button", { name: t.reset }).click();
      await expect(
        resetPage.getByRole("status").filter({ hasText: t.invalid }),
      ).toBeVisible();
      expect(leaks).not.toContain(true);
    } finally {
      await recovery.close();
    }
  });
}

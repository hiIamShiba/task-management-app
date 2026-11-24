import { defineConfig, devices } from "@playwright/test";

// Each project represents a different peer in the disposable browser database.
function peerHeaders(peer: number) {
  const header = process.env.AUTH_CLIENT_IP_HEADER;
  return header ? { [header]: `192.0.2.${peer}` } : {};
}

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], extraHTTPHeaders: peerHeaders(1) },
    },
    {
      name: "tablet-chromium",
      use: {
        ...devices["Desktop Chrome"],
        hasTouch: true,
        viewport: { width: 768, height: 1024 },
        extraHTTPHeaders: peerHeaders(2),
      },
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 360, height: 800 },
        extraHTTPHeaders: peerHeaders(3),
      },
    },
    ...(process.env.PLAYWRIGHT_EXTRA_BROWSERS === "1"
      ? [
          {
            name: "desktop-firefox",
            testIgnore: "**/reminders.spec.ts",
            use: {
              ...devices["Desktop Firefox"],
              extraHTTPHeaders: peerHeaders(4),
            },
          },
          {
            name: "desktop-webkit",
            testIgnore: "**/reminders.spec.ts",
            use: {
              ...devices["Desktop Safari"],
              extraHTTPHeaders: peerHeaders(5),
            },
          },
        ]
      : []),
  ],
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: "http://127.0.0.1:3100",
    reuseExistingServer: false,
    timeout: 60_000,
  },
});

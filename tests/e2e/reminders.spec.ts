import { createECDH, randomBytes, randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import baseline from "../../docs/pre-development/bilingual-content.json" with { type: "json" };
import copy from "../../src/messages/tasks.json" with { type: "json" };
import { taskDetailsSchema, taskSchema } from "../../src/contracts/resources";

test.use({ channel: "chromium" });

async function signIn(page: Page, base: string, locale: "en" | "vi") {
  const email = `${randomUUID()}@example.test`;
  const password = "Browser reminder verification password";
  const peerHeader = process.env.AUTH_CLIENT_IP_HEADER;
  const projectPeers: Record<string, string> = {
    "desktop-chromium": "198.51.100.1",
    "tablet-chromium": "198.51.100.2",
    "mobile-chromium": "198.51.100.3",
  };
  const peer = projectPeers[test.info().project.name];
  const csrf = async () => ({
    Origin: base,
    ...(peerHeader && peer ? { [peerHeader]: peer } : {}),
    "X-CSRF-Token": (await (await page.request.get("/api/v1/auth/csrf")).json())
      .csrf_token,
  });
  expect(
    (
      await page.request.post("/api/v1/auth/register", {
        headers: await csrf(),
        data: {
          email,
          password,
          display_name: "Reminder test owner",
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
  return csrf;
}

for (const locale of ["en", "vi"] as const) {
  const t = { ...baseline[locale], ...copy[locale] };
  test(`${locale} selects three deadline reminders and clears them when removing time`, async ({
    page,
    baseURL,
  }) => {
    const csrf = await signIn(page, baseURL!, locale);
    const created = taskSchema.parse(
      await (
        await page.request.post("/api/v1/tasks", {
          headers: await csrf(),
          data: { title: "Verification task", due_date: "2099-06-10" },
        })
      ).json(),
    );
    const path = `/app/tasks/${created.id}`;
    const read = async () =>
      taskDetailsSchema.parse(
        await (await page.request.get(`/api/v1/tasks/${created.id}`)).json(),
      ).task;
    await page.goto(path);
    const editor = page.getByRole("dialog", { name: t["task.details"] });
    await expect(
      editor.getByRole("group", { name: t["reminder.label"] }),
    ).toHaveCount(0);
    await editor.getByLabel(t["task.dueTime"]).fill("14:00");
    for (const label of [
      "reminder.before30m",
      "reminder.before1h",
      "reminder.before2h",
    ] as const)
      await editor.getByRole("checkbox", { name: t[label] }).check();
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect
      .poll(async () => (await read()).reminder_offsets_minutes)
      .toEqual([30, 60, 120]);
    await page.goto(path);
    await editor.getByLabel(t["task.dueTime"]).fill("");
    await expect(
      editor.getByRole("status").getByText(t["reminder.cleared"]),
    ).toBeVisible();
    await expect(
      editor.getByRole("group", { name: t["reminder.label"] }),
    ).toHaveCount(0);
    await editor.getByRole("button", { name: t["common.save"] }).click();
    await expect
      .poll(async () => (await read()).reminder_offsets_minutes)
      .toEqual([]);
  });

  test(`${locale} requests permission only after opt-in and allows retry and device revocation`, async ({
    page,
    baseURL,
  }) => {
    await signIn(page, baseURL!, locale);
    const mockedSubscription = {
      endpoint: `https://fcm.googleapis.com/fcm/send/${randomUUID()}`,
      keys: {
        p256dh: createECDH("prime256v1").generateKeys().toString("base64url"),
        auth: randomBytes(16).toString("base64url"),
      },
    };
    await page.addInitScript((payload) => {
      const state = Object.assign(window, { pushPermissionCalls: 0 });
      let permission: NotificationPermission = "default";
      let registered: {
        endpoint: string;
        toJSON: () => typeof payload;
        unsubscribe: () => Promise<boolean>;
      } | null = null;
      Object.defineProperty(Notification, "permission", {
        configurable: true,
        get: () => permission,
      });
      Notification.requestPermission = async () => {
        state.pushPermissionCalls += 1;
        permission = "granted";
        return permission;
      };
      Object.defineProperty(PushManager.prototype, "getSubscription", {
        value: async () => registered,
      });
      Object.defineProperty(PushManager.prototype, "subscribe", {
        value: async () => {
          registered = {
            endpoint: payload.endpoint,
            toJSON: () => payload,
            unsubscribe: async () => {
              registered = null;
              return true;
            },
          };
          return registered;
        },
      });
    }, mockedSubscription);
    await page.goto("/app/settings/profile");
    const enable = page.getByRole("button", {
      name: t["notifications.enablePush"],
    });
    await expect(page.getByText(t["notifications.unsubscribed"])).toBeVisible();
    const calls = () =>
      page.evaluate(() => Reflect.get(window, "pushPermissionCalls") as number);
    expect(await calls()).toBe(0);

    await page.route("**/api/v1/push-subscriptions", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    await enable.click();
    await expect(page.getByText(t["notifications.failed"])).toBeVisible();
    expect(await calls()).toBe(1);
    await page.unroute("**/api/v1/push-subscriptions");
    await enable.click();
    await expect(page.getByText(t["notifications.subscribed"])).toBeVisible();
    const devices = await (
      await page.request.get("/api/v1/push-subscriptions")
    ).json();
    expect(devices.items).toEqual([{ id: expect.any(String) }]);
    expect(JSON.stringify(devices)).not.toContain(mockedSubscription.endpoint);
    await page
      .getByRole("button", { name: t["notifications.disablePush"] })
      .click();
    await expect(page.getByText(t["notifications.unsubscribed"])).toBeVisible();
    expect(
      (await (await page.request.get("/api/v1/push-subscriptions")).json())
        .items,
    ).toEqual([]);
  });
}

test("reports denied permission and unavailable browser support independently", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL!, "en");
  await page.addInitScript(() => {
    Object.defineProperty(Notification, "permission", {
      configurable: true,
      get: () => "denied",
    });
  });
  await page.goto("/app/settings/profile");
  await expect(
    page.getByText(baseline.en["notifications.denied"]),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: baseline.en["notifications.enablePush"] }),
  ).toHaveCount(0);
  await page.addInitScript(() => {
    Reflect.deleteProperty(window, "PushManager");
  });
  await page.reload();
  await expect(
    page.getByText(baseline.en["notifications.unsupported"]),
  ).toBeVisible();
});

test("shows a push while app tabs are closed and sends the task link through sign-in", async ({
  page,
  context,
  baseURL,
}, testInfo) => {
  test.skip(
    testInfo.project.name !== "desktop-chromium",
    "Chromium service-worker protocol verification",
  );
  const csrf = await signIn(page, baseURL!, "en");
  const task = taskSchema.parse(
    await (
      await page.request.post("/api/v1/tasks", {
        headers: await csrf(),
        data: { title: "Tap notification target" },
      })
    ).json(),
  );
  await context.grantPermissions(["notifications"], { origin: baseURL! });
  await page.goto("/app/settings/profile");
  expect(await page.evaluate(() => Notification.permission)).toBe("granted");
  await expect(
    page.getByText(baseline.en["notifications.unsubscribed"]),
  ).toBeVisible();
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/push-worker.js", {
      scope: "/app/",
    });
    await navigator.serviceWorker.ready;
  });
  const serviceWorker = context
    .serviceWorkers()
    .find((worker) => worker.url().endsWith("/push-worker.js"))!;
  const observer = await context.newPage();
  await observer.goto("/push-worker.js?observer");
  const cdp = await context.newCDPSession(observer);
  const identified = Promise.withResolvers<string>();
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const registration = registrations.find(
      ({ scopeURL }) => scopeURL === `${baseURL}/app/`,
    );
    if (registration) identified.resolve(registration.registrationId);
  });
  await cdp.send("ServiceWorker.enable");
  const registrationId = await identified.promise;
  await page.request.post("/api/v1/auth/logout", { headers: await csrf() });
  await page.close();

  const path = `/app/tasks/${task.id}`;
  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin: baseURL!,
    registrationId,
    data: JSON.stringify({
      title: "Task reminder",
      body: "A task is due",
      path,
      tag: task.id,
    }),
  });
  await expect
    .poll(async () =>
      serviceWorker.evaluate(async () => {
        const worker = self as unknown as {
          registration: ServiceWorkerRegistration;
        };
        return (await worker.registration.getNotifications()).map(
          ({ title, data }) => ({ title, data }),
        );
      }),
    )
    .toEqual([{ title: "Task reminder", data: { path } }]);
  const clicked = await serviceWorker.evaluate(async () => {
    const worker = self as unknown as {
      registration: ServiceWorkerRegistration;
      clients: { openWindow: (url: string) => Promise<void> };
    };
    const [notification] = await worker.registration.getNotifications();
    const urls: string[] = [];
    const original = worker.clients.openWindow;
    worker.clients.openWindow = async (url) => {
      urls.push(url);
    };
    try {
      const pending: Promise<void>[] = [];
      const event = new Event("notificationclick");
      Object.assign(event, {
        notification,
        waitUntil: (work: Promise<void>) => pending.push(work),
      });
      self.dispatchEvent(event);
      await Promise.all(pending);
      return urls;
    } finally {
      worker.clients.openWindow = original;
    }
  });
  expect(clicked).toEqual([`${baseURL}${path}`]);
  await observer.goto(clicked[0]);
  await expect(observer).toHaveURL(
    (url) =>
      url.pathname === "/login" && url.searchParams.get("returnTo") === path,
  );
});

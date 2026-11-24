const taskPath =
  /^\/app\/tasks\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const allowedPath = (path) =>
  path === "/app/notifications" || path === "/app/today" || taskPath.test(path);

self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("push", (event) => {
  let notification;
  try {
    notification = event.data?.json();
  } catch {
    return;
  }
  if (
    !notification ||
    typeof notification.path !== "string" ||
    !allowedPath(notification.path) ||
    typeof notification.title !== "string" ||
    typeof notification.body !== "string"
  )
    return;
  event.waitUntil(
    self.registration.showNotification(notification.title, {
      body: notification.body,
      tag: typeof notification.tag === "string" ? notification.tag : undefined,
      data: { path: notification.path },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = event.notification.data?.path;
  if (typeof path !== "string" || !allowedPath(path)) return;
  event.waitUntil(
    (async () => {
      const target = new URL(path, self.location.origin).href;
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find((client) => client.url === target);
      if (existing) await existing.focus();
      else await self.clients.openWindow(target);
    })(),
  );
});

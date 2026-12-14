// Shows push notifications and opens the app when one is tapped. It caches nothing, so the app and its data are always current.
self.addEventListener("push", (event) => {
  let message = { title: "CoreCRM", body: "", url: "./" };
  try {
    message = { ...message, ...event.data.json() };
  } catch {
    // A message that is not JSON still shows something.
  }
  event.waitUntil(
    self.registration.showNotification(message.title, {
      body: message.body,
      icon: "icon-192.png",
      data: { url: message.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url ?? "./", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const open = windows.find((w) => w.url.startsWith(self.registration.scope));
      return open ? open.focus() : self.clients.openWindow(target);
    }),
  );
});

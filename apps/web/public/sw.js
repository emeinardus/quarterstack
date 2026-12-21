// SPDX-License-Identifier: AGPL-3.0-only
// Service worker: cache first for the app shell, never the API; shows web push messages.
const CACHE = "qd-shell-v1";
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(["/", "/manifest.webmanifest", "/icon.svg"]))));
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/config.json") return;
  e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
    if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
    return res;
  })));
});

// Web push. The server sends {title, body, link, tag}; everything is treated as untrusted text.
self.addEventListener("push", (e) => {
  let data = {};
  try {
    data = e.data ? e.data.json() : {};
  } catch {
    data = {};
  }
  const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : "");
  const link = typeof data.link === "string" && /^https?:\/\//i.test(data.link) ? data.link.slice(0, 1000) : "/notifications";
  e.waitUntil(
    self.registration.showNotification(text(data.title, 120) || "Quarterdeck", {
      body: text(data.body, 200),
      tag: text(data.tag, 80) || undefined,
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { link },
    }),
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const link = (e.notification.data && e.notification.data.link) || "/notifications";
  e.waitUntil(
    (async () => {
      if (link.startsWith("/")) {
        const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
        const mine = open.find((c) => new URL(c.url).origin === self.location.origin);
        if (mine) {
          await mine.focus();
          if ("navigate" in mine) await mine.navigate(link).catch(() => undefined);
          return;
        }
      }
      await self.clients.openWindow(link);
    })(),
  );
});

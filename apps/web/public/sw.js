// SPDX-License-Identifier: AGPL-3.0-only
// Service worker: keeps the app itself for offline use (never the API, the app handles that), shows web push messages.
const CACHE = "qs-shell-v3";
/** The page and the scripts and styles it names: the first visit loaded them before this worker was in place. */
async function precache() {
  const cache = await caches.open(CACHE);
  const page = await fetch("/", { cache: "no-cache" });
  if (!page.ok) throw new Error(`start page: ${page.status}`);
  const files = [...(await page.clone().text()).matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
  await cache.addAll([...files, "/manifest.webmanifest", "/icon.svg"]);
  await cache.put("/", page);
}
self.addEventListener("install", (e) => {
  e.waitUntil(precache());
  self.skipWaiting();
});
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("qs-shell-") && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname === "/config.json") return;
  const keep = (key) => (res) => {
    if (res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(key, copy));
    }
    return res;
  };
  // Built files carry a hash in their name and never change: the stored copy is enough.
  if (url.pathname.startsWith("/assets/")) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then(keep(e.request))));
    return;
  }
  // Everything else comes from the network, so an update arrives at once; the copy is for offline.
  const key = e.request.mode === "navigate" ? "/" : e.request;
  e.respondWith(fetch(e.request).then(keep(key)).catch(() => caches.match(key).then((hit) => hit || Response.error())));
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
    self.registration.showNotification(text(data.title, 120) || "Quarterstack", {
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

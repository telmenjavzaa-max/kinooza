// Kinooza service worker: апп шиг суулгах + постер/лого кэш. Видео, Supabase, төлбөрийг кэшлэхгүй.
const V = "kz-v1";
const SHELL = ["/", "/index.html", "/config.js", "/img/logo-header.png", "/img/icon-192.png"];
self.addEventListener("install", (e) => { e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL)).catch(() => {})); self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== V).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener("fetch", (e) => {
  const r = e.request; if (r.method !== "GET") return;
  const u = new URL(r.url); if (u.origin !== location.origin) return;
  if (r.mode === "navigate" || u.pathname.endsWith(".html") || u.pathname.endsWith(".js")) {
    e.respondWith(fetch(r).then((res) => { const c = res.clone(); caches.open(V).then((x) => x.put(r, c)); return res; }).catch(() => caches.match(r).then((m) => m || caches.match("/"))));
    return;
  }
  if (u.pathname.startsWith("/posters/") || u.pathname.startsWith("/img/")) {
    e.respondWith(caches.match(r).then((m) => m || fetch(r).then((res) => { if (res.ok) { const c = res.clone(); caches.open(V).then((x) => x.put(r, c)); } return res; })));
  }
});

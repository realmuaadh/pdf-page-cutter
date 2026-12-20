// Offline cache for PDF Page Cutter. Caches only the app's own files and the
// MuPDF engine from jsDelivr — never any PDF (PDFs are never fetched at all).
const VERSION = "v1";
const APP_CACHE = `pdf-cutter-app-${VERSION}`;
const CDN_CACHE = "pdf-cutter-cdn-mupdf-1.28.6";
const APP_FILES = [
  "./", "./styles.css", "./app.js", "./worker.js", "./pdfcore.js",
  "./manifest.webmanifest", "./icons/icon.svg",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(APP_CACHE).then((c) => c.addAll(APP_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== APP_CACHE && key !== CDN_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (url.origin === "https://cdn.jsdelivr.net" && url.pathname.startsWith("/npm/mupdf@1.28.6/")) {
    // Versioned engine files never change: cache first.
    e.respondWith((async () => {
      const cache = await caches.open(CDN_CACHE);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) cache.put(req, res.clone());
      return res;
    })());
    return;
  }

  if (url.origin === self.location.origin) {
    // App files: network first so updates arrive, cache when offline.
    e.respondWith((async () => {
      const cache = await caches.open(APP_CACHE);
      try {
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      } catch {
        return (await cache.match(req)) || (await cache.match("./")) || Response.error();
      }
    })());
  }
});

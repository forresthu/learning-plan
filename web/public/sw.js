// Learning Plan service worker: makes the app open offline and show the last data it saw.
// - Page loads: network first, falling back to the cached app shell.
// - /assets/* (hashed, never change): cache first.
// - GET /api/*: network first, falling back to the last good response (read-only offline).
// - Everything else (sign-in, changes, Google) goes straight to the network.
const VERSION = "v2";
const SHELL = `lp-shell-${VERSION}`;
const ASSETS = `lp-assets-${VERSION}`;
const API = `lp-api-${VERSION}`;
const PRECACHE = ["/", "/icon.svg", "/icon-192.png", "/manifest.webmanifest"];

/** Stores a copy of `res`. The copy must be taken now, before the page starts reading the original. */
function save(event, cacheName, key, res) {
  const copy = res.clone();
  event.waitUntil(caches.open(cacheName).then((c) => c.put(key, copy)));
}

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => ![SHELL, ASSETS, API].includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page asks us to forget cached data on sign-out.
self.addEventListener("message", (event) => {
  if (event.data === "clear-data") event.waitUntil(caches.delete(API));
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/auth/")) return;
  if (url.pathname.endsWith(".mp4")) return; // big, and players ask for it in pieces

  if (req.mode === "navigate") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) save(event, SHELL, "/", res);
          return res;
        })
        .catch(() => caches.match("/", { cacheName: SHELL }).then((r) => r ?? Response.error())),
    );
    return;
  }

  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(
      caches.match(req, { cacheName: ASSETS }).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) save(event, ASSETS, req, res);
            return res;
          }),
      ),
    );
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    // Exports and Drive tokens are never stored.
    if (url.pathname.startsWith("/api/export") || url.pathname.startsWith("/api/drive/token")) return;
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) save(event, API, req, res);
          else if (res.status === 401) event.waitUntil(caches.delete(API)); // signed out elsewhere: drop saved data
          return res;
        })
        .catch(() =>
          caches.match(req, { cacheName: API }).then((hit) => {
            if (!hit) return Response.json({ error: "You're offline" }, { status: 503 });
            const headers = new Headers(hit.headers);
            headers.set("x-lp-offline", "1");
            return new Response(hit.body, { status: hit.status, headers });
          }),
        ),
    );
  }
});

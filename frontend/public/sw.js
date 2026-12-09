/* RoseSparke Minimal PWA Service Worker (Safe Navigation Network-First v3) */
const SHELL_CACHE = "rosesparke-shell-v3";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.add(new Request("/index.html", { cache: "reload" })))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name !== SHELL_CACHE)
            .map((name) => caches.delete(name))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  if (req.cache === "only-if-cached" && req.mode !== "same-origin") return;

  let url;
  try {
    url = new URL(req.url);
  } catch {
    return;
  }

  // Never intercept cross-origin requests (Render API, Google Sign-In, fonts, etc.)
  if (url.origin !== self.location.origin) return;

  // Never intercept API or Socket.IO endpoints
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/socket.io/")) {
    return;
  }

  // Only handle same-origin page navigations; let assets/scripts/API bypass SW natively
  if (req.mode !== "navigate") return;

  event.respondWith(
    fetch(req)
      .then((response) => {
        if (response && response.ok && response.type === "basic") {
          const copy = response.clone();
          caches
            .open(SHELL_CACHE)
            .then((cache) => cache.put("/index.html", copy))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        try {
          const cached = await caches.match("/index.html");
          if (cached) return cached;
        } catch {
          // Ignore cache lookup failure
        }
        return new Response(
          '<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>RoseSparke - Offline</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#070712;color:#f8f7ff;font-family:system-ui,sans-serif;text-align:center;padding:24px}button{margin-top:16px;padding:10px 20px;border:0;border-radius:12px;background:#ec4899;color:#fff;font-weight:700;cursor:pointer}</style></head><body><div><h2>Connection Interrupted</h2><p>Please check your internet connection and try again.</p><button onclick="location.reload()">Retry</button></div></body></html>',
          {
            status: 503,
            statusText: "Service Unavailable",
            headers: { "Content-Type": "text/html; charset=utf-8" },
          }
        );
      })
  );
});

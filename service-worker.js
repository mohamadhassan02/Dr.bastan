const CACHE_NAME = "drbastan-cache-v2";

const FILES_TO_CACHE = [
  "./",
  "./index.html",
  "./arianet-config.js",
  "./style.css",
  "./dashboard.html",
  "./dashboard.css",
  "./employee-dashboard.html",
  "./tasks.html",
  "./tasks.css",
  "./tasks.js",
  "./employees.html",
  "./employees.js",
  "./expiry.html",
  "./expiry.js",
  "./orders.html",
  "./orders.js",
  "./notes.html",
  "./notes.js",
  "./Backup.html",
  "./Export.html",
  "./Reports.html",
  "./Settings.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(FILES_TO_CACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(
        keys
          .filter(key => key !== CACHE_NAME)
          .map(key => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;

  const requestUrl = new URL(event.request.url);
  if (requestUrl.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => {
            cache.put(event.request, copy);
          });
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        return cached || Response.error();
      })
  );
});

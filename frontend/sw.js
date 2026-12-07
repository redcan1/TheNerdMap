// sw.js — service worker: installable app + last-loaded pages, data and map tiles offline.
//
// Strategy:
//   - Site files (HTML/CSS/JS): network first, so a new deploy shows immediately;
//     the cached copy is used offline.
//   - Fonts (Google Fonts): cache first. Libraries live in vendor/ with the site files.
//   - Map tiles (Esri, RainViewer, NASA GIBS): cache first, capped in size.
//   - Data APIs: network first; the last response is kept under a key without
//     time-stamped parameters so it can still be found offline (newest MAX_DATA kept).
//
// Bump VERSION when the list of site files changes.

importScripts("notify-core.js"); // NerdNotify: personalised alert checks

const VERSION = "v8";
const SHELL_CACHE = `nerdmap-shell-${VERSION}`;
const DATA_CACHE = `nerdmap-data-${VERSION}`;
const TILE_CACHE = `nerdmap-tiles-${VERSION}`;
const MAX_TILES = 800;
const MAX_DATA = 150; // API responses kept for offline use (oldest dropped first)

const PAGES = ["index.html", "places.html", "severe.html", "wildfires.html", "seismic.html", "water.html", "air.html", "climate.html", "events.html", "aurora.html", "sky.html", "ocean.html", "iss.html", "starlink.html", "about.html", "login.html"];
const SHELL_FILES = [
  "./",
  ...PAGES,
  "style.css",
  "common.js",
  "charts.js",
  "weather.js",
  "places.js",
  "severe.js",
  "wildfires.js",
  "seismic.js",
  "water.js",
  "air.js",
  "climate.js",
  "events.js",
  "aurora.js",
  "sky.js",
  "ocean.js",
  "iss.js",
  "starlink.js",
  "notify-core.js",
  "notify.js",
  "404.html",
  "favicon.svg",
  "thenerdmap.png",
  "icon-192.png",
  "icon-512.png",
  "manifest.webmanifest",
  "vendor/leaflet/leaflet.css",
  "vendor/leaflet/leaflet.js",
  "vendor/satellite.min.js",
  "vendor/astronomy.browser.min.js",
];

const TILE_HOSTS = ["server.arcgisonline.com", "tilecache.rainviewer.com", "gibs.earthdata.nasa.gov"];
const STATIC_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
// Query parameters that change on every request (times) and shouldn't split the offline cache.
const VOLATILE_PARAMS = ["starttime", "begin_date", "end_date", "date", "range", "_"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_FILES.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const keep = new Set([SHELL_CACHE, DATA_CACHE, TILE_CACHE, "nerdmap-starlink"]); // Starlink: cached by starlink.js itself
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => !keep.has(key)).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.protocol !== "http:" && url.protocol !== "https:") return; // e.g. browser-extension requests
  if (url.hostname === "celestrak.org" && (url.searchParams.has("GROUP") || url.pathname.includes("/supplemental/"))) return; // starlink.js caches this 1.7 MB file itself

  if (url.origin === self.location.origin) {
    event.respondWith(networkFirst(request, SHELL_CACHE, { ignoreSearch: true }));
  } else if (TILE_HOSTS.includes(url.hostname) && !url.pathname.endsWith(".xml")) {
    event.respondWith(cacheFirst(request, TILE_CACHE, MAX_TILES));
  } else if (STATIC_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request, SHELL_CACHE));
  } else {
    event.respondWith(networkFirst(request, DATA_CACHE, { key: offlineKey(url), maxEntries: MAX_DATA }));
  }
});

// One cache entry per logical request: drop time-stamped parameters (and GIBS's
// time-range path segment) so yesterday's earthquake query still matches today offline.
function offlineKey(url) {
  const key = new URL(url);
  VOLATILE_PARAMS.forEach((p) => key.searchParams.delete(p));
  if (key.hostname === "gibs.earthdata.nasa.gov" && key.pathname.includes("/all/")) {
    key.pathname = key.pathname.slice(0, key.pathname.indexOf("/all/") + 5);
  }
  return key.toString();
}

async function networkFirst(request, cacheName, { key = request, ignoreSearch = false, maxEntries = 0 } = {}) {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) {
      // Re-insert so the freshest entries sit last and trimming drops the stalest.
      const copy = response.clone(); // before the page reads the body
      cache
        .delete(key)
        .then(() => cache.put(key, copy))
        .then(() => maxEntries && trimCache(cache, maxEntries))
        .catch(() => {}); // storage full: still return the response
    }
    return response;
  } catch {
    const cached = await cache.match(key, { ignoreSearch });
    return cached || Response.error();
  }
}

async function cacheFirst(request, cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;

  let response;
  try {
    response = await fetch(request);
  } catch {
    return Response.error();
  }
  // Tiles are requested with CORS, so they arrive as normal responses. Opaque ones are
  // skipped: Chrome counts each against the storage quota as if it were ~7 MB.
  if (response.ok) {
    const copy = response.clone();
    cache
      .put(request, copy)
      .then(() => maxEntries && trimCache(cache, maxEntries))
      .catch(() => {}); // storage full: still return the tile
  }
  return response;
}

async function trimCache(cache, maxEntries) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxEntries; i++) await cache.delete(keys[i]);
}

// ==========================================================================
// Notifications
// ==========================================================================
// Chrome's periodic background sync (installed app only; Chrome picks the timing).
self.addEventListener("periodicsync", (event) => {
  if (event.tag !== "nerdmap-alerts") return;
  event.waitUntil(
    NerdNotify.run((n) =>
      self.registration.showNotification(n.title, {
        body: n.body,
        tag: n.tag,
        icon: "icon-192.png",
        badge: "icon-192.png",
        data: { url: n.url },
      })
    ).catch((e) => console.error("Background alert check failed:", e))
  );
});

// Clicking a notification opens (or focuses) the page it's about.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "index.html", self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      const same = windows.find((w) => w.url.split("?")[0] === target);
      if (same) return same.focus();
      const any = windows[0];
      if (any && "navigate" in any) return any.navigate(target).then((w) => (w || any).focus());
      return self.clients.openWindow(target);
    })
  );
});

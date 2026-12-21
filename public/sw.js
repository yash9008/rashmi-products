/*
 * Rashmi Products PWA service worker.
 *
 * Safety rules:
 * - /api/* (auth, sync, ledger) is always network-only and never intercepted.
 * - Non-GET and cross-origin requests are never intercepted.
 * - Navigations are network-first with a cached "/" shell fallback; error
 *   responses (>= 400) are never cached.
 * - Only immutable static assets are cache-first.
 */

const CACHE_NAME = "rashmi-pwa-v2";
const SHELL_URL = "/";
const STATIC_ASSET_PREFIXES = ["/_next/static/", "/icons/"];
const STATIC_ASSET_PATHS = new Set(["/favicon.ico", "/manifest.webmanifest"]);

function isApiPath(pathname) {
  return pathname === "/api" || pathname.startsWith("/api/");
}

function isStaticAssetPath(pathname) {
  return (
    STATIC_ASSET_PATHS.has(pathname) ||
    STATIC_ASSET_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  );
}

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

async function handleNavigation(request) {
  let response;
  try {
    response = await fetch(request);
  } catch (error) {
    const cache = await caches.open(CACHE_NAME);
    const cachedShell = await cache.match(SHELL_URL);
    if (cachedShell) return cachedShell;
    throw error;
  }

  // Never persist error responses. Only a 2xx navigation updates the shell.
  if (response && response.ok) {
    try {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(SHELL_URL, response.clone());
    } catch {
      // A cache write failure must never break the fresh online response.
    }
  }

  return response;
}

async function handleStaticAsset(request) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(request);
  if (cached) return cached;

  const response = await fetch(request);
  if (response && response.ok) {
    try {
      await cache.put(request, response.clone());
    } catch {
      // Cache quota/storage failures are non-fatal for the network response.
    }
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never intercept non-GET requests.
  if (request.method !== "GET") return;

  let url;
  try {
    url = new URL(request.url, self.location.origin);
  } catch {
    return;
  }

  // Never intercept cross-origin traffic.
  if (url.origin !== self.location.origin) return;

  // API routes (auth, sync, ledger) are strictly network-only.
  if (isApiPath(url.pathname)) return;

  // Navigations: fresh HTML first, cached app shell only when offline.
  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(request));
    return;
  }

  // Immutable static assets: cache-first with ok-only population.
  if (isStaticAssetPath(url.pathname)) {
    event.respondWith(handleStaticAsset(request));
  }
});

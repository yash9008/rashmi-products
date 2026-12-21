import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import manifest from "@/app/manifest";

const PROJECT_ROOT = process.cwd();
const MANIFEST = manifest();
const SW_ORIGIN = "https://rashmi.test";
const SW_SOURCE = fs.readFileSync(
  path.join(PROJECT_ROOT, "public", "sw.js"),
  "utf8"
);
const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

interface PngHeader {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  bytes: number;
}

function readPngHeader(filePath: string): PngHeader {
  const buffer = fs.readFileSync(filePath);
  assert.ok(buffer.length > 33, `${filePath} must be a non-empty PNG`);
  assert.ok(
    buffer.subarray(0, 8).equals(PNG_SIGNATURE),
    `${filePath} must start with the PNG signature`
  );
  assert.equal(
    buffer.subarray(12, 16).toString("ascii"),
    "IHDR",
    `${filePath} must start with an IHDR chunk`
  );
  assert.equal(buffer.readUInt32BE(8), 13, "IHDR chunk length must be 13");
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bitDepth: buffer[24],
    colorType: buffer[25],
    bytes: buffer.length,
  };
}

function parseDeclaredSize(sizes: string | undefined): {
  width: number;
  height: number;
} {
  const match = /^(\d+)x(\d+)$/.exec(sizes ?? "");
  if (!match) {
    assert.fail(`Invalid manifest icon size: ${String(sizes)}`);
  }
  return { width: Number(match[1]), height: Number(match[2]) };
}

interface MockRequest {
  url: string;
  method: string;
  mode: string;
}

function makeRequest(
  url: string,
  init: Partial<Pick<MockRequest, "method" | "mode">> = {}
): MockRequest {
  return {
    url: url.startsWith("http")
      ? url
      : new URL(url, SW_ORIGIN).toString(),
    method: init.method ?? "GET",
    mode: init.mode ?? "cors",
  };
}

type CacheRequest = string | { url: string };

class MemoryCache {
  readonly entries = new Map<string, Response>();

  private resolveKey(request: CacheRequest): string {
    const raw = typeof request === "string" ? request : request.url;
    return new URL(raw, SW_ORIGIN).toString();
  }

  async match(request: CacheRequest): Promise<Response | undefined> {
    const hit = this.entries.get(this.resolveKey(request));
    return hit ? hit.clone() : undefined;
  }

  async put(request: CacheRequest, response: Response): Promise<void> {
    this.entries.set(this.resolveKey(request), response.clone());
  }
}

class MemoryCaches {
  readonly stores = new Map<string, MemoryCache>();

  constructor(initialKeys: string[] = []) {
    for (const key of initialKeys) {
      this.stores.set(key, new MemoryCache());
    }
  }

  async open(name: string): Promise<MemoryCache> {
    let store = this.stores.get(name);
    if (!store) {
      store = new MemoryCache();
      this.stores.set(name, store);
    }
    return store;
  }

  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }

  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }

  entryCount(): number {
    let total = 0;
    for (const cache of this.stores.values()) {
      total += cache.entries.size;
    }
    return total;
  }
}

interface FetchDispatchResult {
  intercepted: boolean;
  response: Promise<Response> | undefined;
}

function createServiceWorkerHarness(initialCaches: string[] = []) {
  const caches = new MemoryCaches(initialCaches);
  const fetchCalls: MockRequest[] = [];
  let fetchImpl: (request: MockRequest) => Promise<Response> = async () =>
    new Response("ok", { status: 200 });
  let claimCalls = 0;
  let skipWaitingCalls = 0;
  const listeners = new Map<string, Array<(event: unknown) => void>>();

  const self = {
    location: { origin: SW_ORIGIN },
    addEventListener(type: string, listener: (event: unknown) => void) {
      const existing = listeners.get(type) ?? [];
      existing.push(listener);
      listeners.set(type, existing);
    },
    clients: {
      async claim() {
        claimCalls += 1;
      },
    },
    async skipWaiting() {
      skipWaitingCalls += 1;
    },
  };

  const fetchMock = async (request: MockRequest): Promise<Response> => {
    fetchCalls.push(request);
    return fetchImpl(request);
  };

  vm.runInNewContext(
    SW_SOURCE,
    {
      self,
      caches,
      fetch: fetchMock,
      URL,
      Response,
      console,
    },
    { filename: "public/sw.js" }
  );

  const dispatchFetch = (request: MockRequest): FetchDispatchResult => {
    let intercepted = false;
    const responses: Array<Promise<Response>> = [];
    const event = {
      request,
      respondWith(promise: Promise<Response>) {
        intercepted = true;
        responses.push(promise);
      },
      waitUntil() {},
    };

    for (const listener of listeners.get("fetch") ?? []) {
      listener(event);
    }

    return { intercepted, response: responses[0] };
  };

  const dispatchLifecycle = async (type: "install" | "activate") => {
    const waits: Array<Promise<unknown>> = [];
    const event = {
      waitUntil(promise: Promise<unknown>) {
        waits.push(promise);
      },
    };

    for (const listener of listeners.get(type) ?? []) {
      listener(event);
    }

    await Promise.all(waits);
  };

  return {
    caches,
    fetchCalls,
    dispatchFetch,
    dispatchLifecycle,
    setFetch(impl: (request: MockRequest) => Promise<Response>) {
      fetchImpl = impl;
    },
    get claimCalls() {
      return claimCalls;
    },
    get skipWaitingCalls() {
      return skipWaitingCalls;
    },
  };
}

async function expectIntercepted(
  result: FetchDispatchResult
): Promise<Response> {
  assert.equal(result.intercepted, true, "expected the SW to intercept");
  if (!result.response) {
    throw new Error("respondWith was called without a response promise");
  }
  return result.response;
}

async function readCached(
  harness: ReturnType<typeof createServiceWorkerHarness>,
  key: string
): Promise<string | null> {
  const cache = await harness.caches.open("rashmi-pwa-v3");
  const response = await cache.match(key);
  return response ? response.text() : null;
}

test("manifest is standalone and every declared icon is a valid PNG", () => {
  assert.equal(MANIFEST.name, "Rashmi Products — Daily Cash Tally");
  assert.equal(MANIFEST.short_name, "Rashmi");
  assert.ok(
    typeof MANIFEST.short_name === "string" && MANIFEST.short_name.length > 0,
    "short_name must be non-empty"
  );
  assert.equal(MANIFEST.display, "standalone");
  assert.equal(MANIFEST.start_url, "/");
  assert.equal(MANIFEST.scope, "/");
  assert.equal(MANIFEST.background_color, "#f4f6f9");
  assert.equal(MANIFEST.theme_color, "#f4f6f9");

  const icons = MANIFEST.icons ?? [];
  assert.equal(icons.length, 3);

  const bySrc = new Map(icons.map((icon) => [icon.src, icon]));
  assert.equal(bySrc.get("/icons/icon-192.png")?.sizes, "192x192");
  assert.equal(bySrc.get("/icons/icon-192.png")?.purpose, "any");
  assert.equal(bySrc.get("/icons/icon-512.png")?.sizes, "512x512");
  assert.equal(bySrc.get("/icons/icon-512.png")?.purpose, "any");
  assert.equal(
    bySrc.get("/icons/icon-maskable-512.png")?.sizes,
    "512x512"
  );
  assert.equal(
    bySrc.get("/icons/icon-maskable-512.png")?.purpose,
    "maskable"
  );

  for (const icon of icons) {
    assert.ok(
      icon.src.startsWith("/icons/"),
      `Manifest icon must live under /icons/: ${icon.src}`
    );
    const filePath = path.join(
      PROJECT_ROOT,
      "public",
      icon.src.replace(/^\//, "")
    );
    assert.ok(fs.existsSync(filePath), `Missing icon file: ${icon.src}`);

    const declared = parseDeclaredSize(icon.sizes);
    const header = readPngHeader(filePath);
    assert.equal(header.width, declared.width, `${icon.src} width`);
    assert.equal(header.height, declared.height, `${icon.src} height`);
    assert.equal(header.bitDepth, 8, `${icon.src} bit depth`);
  }

  const appleIconPath = path.join(
    PROJECT_ROOT,
    "public",
    "icons",
    "apple-touch-icon.png"
  );
  assert.ok(fs.existsSync(appleIconPath), "Missing apple-touch-icon.png");
  const appleIcon = readPngHeader(appleIconPath);
  assert.equal(appleIcon.width, 180);
  assert.equal(appleIcon.height, 180);
  assert.equal(
    appleIcon.colorType,
    2,
    "apple-touch-icon.png must be opaque RGB (no alpha channel)"
  );
  assert.ok(appleIcon.bytes > 500, "apple-touch-icon.png must be non-empty");
});

test("adversarial 1: /api/* requests are never intercepted or cached", () => {
  const harness = createServiceWorkerHarness();
  const cases: Array<{ url: string; method: string; mode: string }> = [
    { url: "/api/sync", method: "GET", mode: "cors" },
    { url: "/api/sync", method: "POST", mode: "cors" },
    { url: "/api/auth/session", method: "GET", mode: "cors" },
    { url: "/api/ledger", method: "POST", mode: "cors" },
  ];

  for (const entry of cases) {
    const result = harness.dispatchFetch(
      makeRequest(entry.url, { method: entry.method, mode: entry.mode })
    );
    assert.equal(
      result.intercepted,
      false,
      `${entry.method} ${entry.url} must bypass the service worker`
    );
  }

  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.caches.entryCount(), 0);
});

test("adversarial 2: cross-origin and non-GET requests are never intercepted", () => {
  const harness = createServiceWorkerHarness();

  const crossOrigin = harness.dispatchFetch(
    makeRequest("https://example.com/script.js")
  );
  assert.equal(crossOrigin.intercepted, false);

  const postRoot = harness.dispatchFetch(
    makeRequest("/", { method: "POST", mode: "navigate" })
  );
  assert.equal(postRoot.intercepted, false);

  const putIcon = harness.dispatchFetch(
    makeRequest("/icons/icon-192.png", { method: "PUT" })
  );
  assert.equal(putIcon.intercepted, false);

  assert.equal(harness.fetchCalls.length, 0);
  assert.equal(harness.caches.entryCount(), 0);
});

test("adversarial 3: navigation is network-first, caches only 2xx, falls back offline", async () => {
  const harness = createServiceWorkerHarness();
  let queued: Array<Response | Error> = [];

  harness.setFetch(async () => {
    const next = queued.shift();
    if (!next) throw new Error("unexpected fetch");
    if (next instanceof Error) throw next;
    return next;
  });

  // Online 200: fresh response is returned and cached under "/".
  queued = [new Response("<html>fresh-1</html>", { status: 200 })];
  const first = harness.dispatchFetch(makeRequest("/", { mode: "navigate" }));
  const firstResponse = await expectIntercepted(first);
  assert.equal(firstResponse.status, 200);
  assert.equal(await firstResponse.text(), "<html>fresh-1</html>");
  assert.equal(await readCached(harness, "/"), "<html>fresh-1</html>");

  // 500 error: returned as-is, never overwrites the cached shell.
  queued = [new Response("server error", { status: 500 })];
  const errorNav = harness.dispatchFetch(makeRequest("/", { mode: "navigate" }));
  const errorResponse = await expectIntercepted(errorNav);
  assert.equal(errorResponse.status, 500);
  assert.equal(await readCached(harness, "/"), "<html>fresh-1</html>");

  // 401 error: returned as-is, never cached.
  queued = [new Response("unauthorized", { status: 401 })];
  const unauthorizedNav = harness.dispatchFetch(
    makeRequest("/?date=2026-12-18", { mode: "navigate" })
  );
  const unauthorizedResponse = await expectIntercepted(unauthorizedNav);
  assert.equal(unauthorizedResponse.status, 401);
  assert.equal(await readCached(harness, "/"), "<html>fresh-1</html>");

  // A newer 2xx navigation updates the cached shell.
  queued = [new Response("<html>fresh-2</html>", { status: 200 })];
  const updatedNav = harness.dispatchFetch(makeRequest("/", { mode: "navigate" }));
  const updatedResponse = await expectIntercepted(updatedNav);
  assert.equal(await updatedResponse.text(), "<html>fresh-2</html>");
  assert.equal(await readCached(harness, "/"), "<html>fresh-2</html>");

  // Network rejection (offline): serve the cached "/" shell.
  queued = [new TypeError("Failed to fetch")];
  const offlineNav = harness.dispatchFetch(makeRequest("/", { mode: "navigate" }));
  const offlineResponse = await expectIntercepted(offlineNav);
  assert.equal(offlineResponse.status, 200);
  assert.equal(await offlineResponse.text(), "<html>fresh-2</html>");

  assert.equal(harness.fetchCalls.length, 5);
});

test("adversarial 4: activate removes stale caches and preserves the active cache", async () => {
  const harness = createServiceWorkerHarness([
    "rashmi-pwa-v0",
    "rashmi-pwa-v1",
    "rashmi-pwa-v2",
    "old-cache",
    "rashmi-pwa-v3",
  ]);
  const activeCache = await harness.caches.open("rashmi-pwa-v3");
  await activeCache.put(
    "/",
    new Response("<html>keep me</html>", { status: 200 })
  );

  await harness.dispatchLifecycle("activate");

  const keys = await harness.caches.keys();
  assert.deepEqual([...keys].sort(), ["rashmi-pwa-v3"]);
  assert.equal(await readCached(harness, "/"), "<html>keep me</html>");
  assert.equal(harness.claimCalls, 1);
});

test("static assets are cache-first and only cache ok responses", async () => {
  const harness = createServiceWorkerHarness();
  let calls = 0;
  harness.setFetch(async () => {
    calls += 1;
    return new Response(`asset-${calls}`, { status: 200 });
  });

  const first = harness.dispatchFetch(makeRequest("/icons/icon-192.png"));
  const firstResponse = await expectIntercepted(first);
  assert.equal(await firstResponse.text(), "asset-1");
  assert.equal(await readCached(harness, "/icons/icon-192.png"), "asset-1");

  const second = harness.dispatchFetch(makeRequest("/icons/icon-192.png"));
  const secondResponse = await expectIntercepted(second);
  assert.equal(await secondResponse.text(), "asset-1");
  assert.equal(calls, 1);

  harness.setFetch(async () => new Response("missing", { status: 404 }));
  const missing = harness.dispatchFetch(makeRequest("/icons/missing.png"));
  const missingResponse = await expectIntercepted(missing);
  assert.equal(missingResponse.status, 404);
  assert.equal(await readCached(harness, "/icons/missing.png"), null);
});

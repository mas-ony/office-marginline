// Offline support: keep a copy of every file of the app on installing, then serve the page from the
// network when it can (so that updates arrive) and the app's other files from the copy. Other
// requests, such as a file that ?src= names or another page under the app's folder, go to the
// network as they would without a service worker.
const CACHE = 'marginline-v2';
const OWN = /^marginline-v\d+$/;
// The app's files. A build replaces this list with every file it writes (apps/web-shared/vite/precache.ts).
const PRECACHE = ['./', './index.html', './manifest.webmanifest', './icon.svg'];
/** The full addresses of the app's files. */
const FILES = new Set(PRECACHE.map((url) => new URL(url, self.location.href).href));
/** The app's page, at either of its addresses; a query such as ?src= or ?new= leaves it the same page. */
const PAGE = new Set(['./', './index.html'].map((url) => new URL(url, self.location.href).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then(async (cache) => {
        // The build files under assets/ have their contents' hash in their names, so the ones an
        // earlier version keeps are not fetched again. The rest are fetched afresh rather than from
        // the HTTP cache, so that the copies are all of this version.
        const kept = new Set((await cache.keys()).map((request) => request.url));
        const assets = new URL('./assets/', self.location.href).href;
        const wanted = [...FILES].filter((url) => !(url.startsWith(assets) && kept.has(url)));
        await cache.addAll(wanted.map((url) => new Request(url, { cache: 'reload' })));
      })
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  // The caches of earlier versions go, with anything else their workers kept.
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && OWN.test(k)).map((k) => caches.delete(k))))
      .then(dropOldAssets)
      .then(() => self.clients.claim()),
  );
});

/** Removes the build files of earlier versions: hashed names that this version's list does not have. */
async function dropOldAssets() {
  const assets = new URL('./assets/', self.location.href).href;
  const cache = await caches.open(CACHE);
  for (const request of await cache.keys()) {
    if (request.url.startsWith(assets) && !FILES.has(request.url)) await cache.delete(request);
  }
}

/**
 * The page's copy as a response that browsers take for a page. On a host that sends ./index.html on
 * to ./, the copy made on installing came through that redirect, and browsers refuse a redirected
 * response for a page.
 */
function unredirected(res) {
  return res?.redirected ? new Response(res.body, { status: res.status, statusText: res.statusText, headers: res.headers }) : res;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  url.hash = '';
  if (req.mode === 'navigate') {
    if (!PAGE.has(url.origin + url.pathname)) return;
    // Network first for the page so updates arrive; fall back to the copy offline. Only installing
    // replaces the copy, with the files it loads: a newer page kept alone would load files never kept.
    event.respondWith(fetch(req).catch(() => caches.open(CACHE).then((c) => c.match('./index.html')).then(unredirected)));
    return;
  }
  // The app's files do not change within a version (a new one installs new copies): cache first.
  if (!FILES.has(url.href)) return;
  event.respondWith(
    caches.open(CACHE).then((c) => c.match(req)).then(
      (hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            event.waitUntil(caches.open(CACHE).then((c) => c.put(req, copy)));
          }
          return res;
        }),
    ),
  );
});

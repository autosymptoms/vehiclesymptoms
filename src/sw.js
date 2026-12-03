// VehicleSymptoms offline support. build.js fills in BUILD_ID and the page lists.
// Pages, per-vehicle data and other site scripts: try the network first so drivers always get the newest
// advice. On a slow connection a saved copy is shown after NETWORK_TIMEOUT, but only if one exists; with no
// saved copy we keep waiting for the network. "You're offline" is shown only after a real network error.
// The late network answer is always saved, so the next visit gets it.
// The app shell (CORE) comes from this version's saved set. Images, fonts and sounds: saved copy first,
// refreshed in the background.
'use strict';
const BUILD_ID = '__BUILD_ID__';
const CORE = __CORE__;          // small: app shell, needed for any page to work offline
const OFFLINE_PAGES = __PAGES__; // warning lights and roadside symptom guides
const CORE_CACHE = 'vs-core-' + BUILD_ID; // replaced on every deploy
const PAGE_CACHE = 'vs-pages-' + BUILD_ID; // offline guides, saved fresh for every version so fixed advice replaces old copies
const RUNTIME = 'vs-runtime';             // other pages and files a visitor opened
const MAX_RUNTIME = 80;
const NETWORK_TIMEOUT = 4000;           // how long to wait before showing a saved copy (only when one exists)
const OFFLINE_SET = new Set(OFFLINE_PAGES);
const CORE_SET = new Set(CORE);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const core = await caches.open(CORE_CACHE);
    await core.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    // Save every offline guide fresh from this version, so safety fixes reach installed phones.
    // Only a fresh, complete answer from the site is saved. If a page can't be fetched right now,
    // it is left out (it is saved next time it is opened online). A copy from an older version is
    // never carried forward into this version's cache as if it were current.
    const pages = await caches.open(PAGE_CACHE);
    for (const url of OFFLINE_PAGES) {
      try {
        const res = await fetch(url, { cache: 'no-cache', credentials: 'same-origin' });
        if (isFresh(res)) await pages.put(url, res);
      } catch (e) { /* offline or interrupted: leave this page out */ }
    }
    await self.skipWaiting();
  })());
});

// A response worth saving as this version's copy: a full 200 answer from the site itself,
// not an opaque, redirected or partial one.
function isFresh(res) {
  return !!res && res.status === 200 && res.type === 'basic' && !res.redirected;
}

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // Old versions' caches are deleted only once this version's core files are all saved.
    // (Activate runs only after install finished, so the page cache is complete too.)
    const core = await caches.open(CORE_CACHE);
    const coreReady = (await Promise.all(CORE.map(u => core.match(u)))).every(Boolean);
    const keep = new Set([CORE_CACHE, PAGE_CACHE, RUNTIME]);
    if (coreReady) for (const key of await caches.keys()) if (key.startsWith('vs-') && !keep.has(key)) await caches.delete(key);
    // Old copies of the site's own scripts, styles and data must never outlive a new version.
    // Saved copies of other pages are dropped too: a page saved before a fix must not be shown after it.
    // That includes per-vehicle data (/data/v/<id>.json), pdf.js, codes-index.js and the PDF library.
    const runtime = await caches.open(RUNTIME);
    for (const req of await runtime.keys()) {
      const path = new URL(req.url).pathname;
      if (CORE_SET.has(path) || isCodeOrData(path) || path.endsWith('/') || !/\.[a-z0-9]+$/i.test(path)) await runtime.delete(req);
    }
    await self.clients.claim();
  })());
});

// The site's own scripts, styles and data files: these change with each version, so they are fetched
// network-first and never carried over from an older version.
function isCodeOrData(path) {
  return path.startsWith('/data/') || /\.(m?js|json|css|html|webmanifest|txt)$/i.test(path);
}

async function trim() {
  const cache = await caches.open(RUNTIME);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_RUNTIME; i++) await cache.delete(keys[i]);
}

function save(request, res) {
  const url = new URL(request.url);
  const copy = res.clone();
  if (url.origin === self.location.origin && OFFLINE_SET.has(url.pathname)) {
    return caches.open(PAGE_CACHE).then(c => c.put(url.pathname, copy));
  }
  return caches.open(RUNTIME).then(c => c.put(request, copy)).then(trim);
}

function timeout(ms) {
  return new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms));
}

// Network first, for anything whose newest version matters (pages and the site's own data and scripts).
// - The request starts at once, and the worker is kept alive until its answer is saved, even when a saved
//   copy has already been shown. So a slow answer is never thrown away.
// - With a saved copy: wait up to NETWORK_TIMEOUT, then show the saved copy.
// - With no saved copy: keep waiting for the network. Only a real network error gives up.
// worthSaving(res) says which answers are saved; onSaved(saved, why) turns a saved copy into the answer
// (why is 'slow' or 'offline'); onFail() is the answer when there is no network and no saved copy.
// Everything before the first await runs while the fetch event is dispatched, so waitUntil is allowed.
function networkFirst(event, lookup, worthSaving, onSaved, onFail) {
  const request = event.request;
  const network = fetch(request);
  event.waitUntil(network.then(res => (worthSaving(res) ? save(request, res) : null)).catch(() => {}));
  return (async () => {
    const saved = await lookup();
    if (saved) {
      try {
        return await Promise.race([network, timeout(NETWORK_TIMEOUT)]);
      } catch (e) {
        return onSaved(saved, e && e.message === 'timeout' ? 'slow' : 'offline');
      }
    }
    try {
      return await network;
    } catch (e) {
      // The network failed; a copy may have been saved by another request in the meantime.
      const late = await lookup();
      return late ? onSaved(late, 'offline') : onFail();
    }
  })();
}

function page(event) {
  const request = event.request;
  const path = new URL(request.url).pathname;
  return networkFirst(event,
    async () => (await caches.match(path, { ignoreSearch: true })) || (await caches.match(request, { ignoreSearch: true })),
    res => !!res && res.ok && res.type === 'basic',
    (saved, why) => labelSaved(saved, why),
    async () => (await caches.match('/offline/')) || Response.error());
}

// A saved page says it is saved, and how old it is, so nobody mistakes it for the live site.
// The safety line matches the rest of the site: smoke or flames means get everyone out and call 911.
async function labelSaved(res, why) {
  try {
    const html = await res.clone().text();
    const when = new Date(res.headers.get('date') || Date.now());
    const days = Math.floor((Date.now() - when.getTime()) / 86400000);
    const age = days < 1 ? 'today' : days === 1 ? 'yesterday' : days + ' days ago';
    const lead = why === 'slow'
      ? '<b>Saved copy (slow connection).</b> The live page is taking a long time, so this is the copy saved on your phone ' + age + '. Advice may have been updated since; reload to try the live page.'
      : '<b>Saved copy (offline).</b> Saved ' + age + '. Advice may have been updated since.';
    const note = '<div class="offline-note" role="note" style="background:#FFF4D6;color:#16222E;padding:10px 16px;font-size:14px;border-bottom:1px solid #E9D38A">' + lead + ' <b>If a red warning light is on, pull over when it’s safe and turn the engine off. If you see smoke or flames, get everyone out, move well away from the car and call 911.</b></div>';
    const out = html.replace(/<main([^>]*)>/, m => note + m);
    const headers = new Headers(res.headers); headers.delete('content-length');
    return new Response(out, { status: 200, headers });
  } catch (e) { return res; }
}

async function asset(event) {
  const request = event.request;
  // Note: asset() is async, but nothing before the network-first branch awaits, so its waitUntil runs
  // while the fetch event is still being dispatched.
  const url = new URL(request.url);
  // The site's own scripts and styles come from this version's saved set, so a page and its
  // styles always match. They change only when a new version of the site installs.
  if (url.origin === self.location.origin && CORE_SET.has(url.pathname)) {
    const core = await caches.open(CORE_CACHE);
    const hit = await core.match(url.pathname);
    if (hit) return hit;
    return fetch(request);
  }
  // Per-vehicle data and other site scripts and data: newest first, so the first visit after a new version
  // never shows the previous version's problem text. A saved copy is still used offline or on a slow signal.
  if (url.origin === self.location.origin && isCodeOrData(url.pathname)) {
    return networkFirst(event,
      () => caches.match(request, { ignoreSearch: false }),
      res => !!res && res.ok && res.type === 'basic',
      saved => saved,
      () => Response.error());
  }
  const saved = await caches.match(request);
  const fresh = fetch(request).then(res => {
    if (res && (res.ok || res.type === 'opaque')) event.waitUntil(save(request, res).catch(() => {}));
    return res;
  });
  if (saved) {
    event.waitUntil(fresh.catch(() => {}));
    return saved;
  }
  return fresh;
}

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  if (sameOrigin && (url.pathname.startsWith('/api/') || url.pathname.startsWith('/_vercel/') || url.pathname === '/sw.js')) return;
  if (req.mode === 'navigate') {
    if (sameOrigin) event.respondWith(page(event));
    return;
  }
  const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (sameOrigin || fonts) event.respondWith(asset(event));
});

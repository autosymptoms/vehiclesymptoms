// Simulates an offline-app upgrade on a phone that already has an older version saved.
// Checks that a failed refresh never copies the older page into the new version's cache,
// that a successful refresh replaces it, and that old caches go only after the new one is ready.
// Also checks a slow but working connection: a page that isn't saved must arrive (never "You're offline"),
// a saved page is shown after the timeout and then replaced by the late answer, and per-vehicle data is
// fetched newest-first so a new version never shows the old problem text.
// Runs on src/sw.js directly with mocked fetch and caches, so it does not need a build.
// Time runs 100x faster inside the worker: a "6 s" answer takes 60 ms, the 4 s timeout 40 ms.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const vm = require('node:vm');

const CORE = ['/', '/offline/', '/site.css'];
const PAGES = ['/warning-lights/', '/warning-lights/oil-pressure-light/', '/symptoms/engine-overheating/', '/symptoms/gas-smell/'];
const ORIGIN = 'https://www.vehiclesymptoms.com';
const src = readFileSync(join(__dirname, '..', 'src', 'sw.js'), 'utf8')
  .replace('__BUILD_ID__', 'new').replace('__CORE__', JSON.stringify(CORE)).replace('__PAGES__', JSON.stringify(PAGES));

const key = u => new URL(typeof u === 'string' ? u : u.url, ORIGIN).pathname;
const res = (body, extra = {}) => ({status: 200, ok: true, type: 'basic', redirected: false, body,
  headers: new Headers({date: new Date().toUTCString()}), clone() { return this; }, text: async () => body, ...extra});
const SCALE = 100;
const sleep = ms => new Promise(r => setTimeout(r, ms / SCALE));
// A network answer that takes `ms` (phone time) to arrive; `then` is the answer or 'offline'.
const slow = (ms, then) => ({slow: ms, then});

// Each test gets its own phone: caches left by the old version, and a network that answers per URL.
function phone(network) {
  const store = new Map();
  const open = name => {
    if (!store.has(name)) store.set(name, new Map());
    const c = store.get(name);
    return {
      match: async u => c.get(key(u)),
      put: async (u, r) => { c.set(key(u), r); },
      addAll: async list => { for (const u of list) { const r = await fetchMock(u); if (!r.ok) throw new TypeError('addAll failed'); c.set(key(u), r); } },
      keys: async () => [...c.keys()].map(p => ({url: ORIGIN + p})),
      delete: async u => c.delete(key(u)),
    };
  };
  const fetchMock = async u => {
    let answer = network[key(u)];
    if (answer && answer.slow) { await sleep(answer.slow); answer = answer.then; }
    if (answer === undefined || answer === 'offline') throw new TypeError('Failed to fetch');
    return answer;
  };
  const caches = {
    open: async name => open(name),
    keys: async () => [...store.keys()],
    delete: async name => store.delete(name),
    match: async u => { for (const c of store.values()) if (c.has(key(u))) return c.get(key(u)); },
  };
  const listeners = {};
  const self = {
    location: new URL(ORIGIN + '/'),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => {},
    clients: {claim: async () => {}},
  };
  vm.runInNewContext(src, {self, caches, fetch: fetchMock, Request: class { constructor(u) { this.url = ORIGIN + u; } },
    URL, Set, Promise, Headers, Response, setTimeout: (fn, ms) => setTimeout(fn, ms / SCALE)});
  const fire = type => new Promise((resolve, reject) => listeners[type]({waitUntil: p => p.then(resolve, reject)}));
  // A fetch from the page. Resolves with what the page gets, its arrival time (phone ms) and the
  // worker's pending background work (waitUntil), which must finish before the worker may stop.
  const request = (path, mode = 'navigate') => new Promise((resolve, reject) => {
    const started = Date.now(), waits = [];
    let answered = false;
    const event = {request: {url: ORIGIN + path, mode, method: 'GET'}, waitUntil: p => { waits.push(p); },
      respondWith: p => { answered = true; Promise.resolve(p).then(r => resolve({res: r, ms: (Date.now() - started) * SCALE,
        background: Promise.all(waits)}), reject); }};
    listeners.fetch(event);
    if (!answered) resolve({res: null, ms: 0, background: Promise.resolve()});
  });
  return {store, open, fire, request};
}

function seedOldVersion(p) {
  const core = p.open('vs-core-old'), pages = p.open('vs-pages-old');
  for (const u of CORE) core.put(u, res('old ' + u));
  for (const u of PAGES) pages.put(u, res('old ' + u));
}

const goodNetwork = () => Object.fromEntries([...CORE, ...PAGES].map(u => [u, res('new ' + u)]));

(async () => {
  // 1. Upgrade where some refreshes fail in different ways.
  {
    const net = goodNetwork();
    net['/warning-lights/oil-pressure-light/'] = 'offline';                                    // connection dropped
    net['/symptoms/engine-overheating/'] = res('error page', {status: 503, ok: false});        // server error
    net['/symptoms/gas-smell/'] = res('', {status: 0, ok: false, type: 'opaque'});             // opaque
    const p = phone(net);
    seedOldVersion(p);
    await p.fire('install');
    const fresh = p.store.get('vs-pages-new');
    assert.equal(fresh.get('/warning-lights/').body, 'new /warning-lights/', 'a successful refresh replaces the old page');
    for (const u of ['/warning-lights/oil-pressure-light/', '/symptoms/engine-overheating/', '/symptoms/gas-smell/'])
      assert.equal(fresh.has(u), false, u + ': a failed refresh must leave the page out, not copy the old one forward');
    for (const r of fresh.values()) assert.ok(!String(r.body).startsWith('old '), 'no old copy in the new cache');
    assert.ok(p.store.has('vs-pages-old') && p.store.has('vs-core-old'), 'old caches are kept while the new version installs');
    await p.fire('activate');
    assert.deepEqual([...p.store.keys()].sort(), ['vs-core-new', 'vs-pages-new', 'vs-runtime'], 'old caches deleted once the new one is ready');
    console.log('PASS failed refreshes (offline, 503, opaque) are left out; a successful refresh replaces the old page.');
  }

  // 2. Install interrupted while saving the core files: the old version stays untouched.
  {
    const net = goodNetwork();
    net['/site.css'] = 'offline';
    const p = phone(net);
    seedOldVersion(p);
    await assert.rejects(p.fire('install'), 'install must fail when core files cannot be saved');
    assert.equal(p.store.get('vs-pages-old').get('/warning-lights/').body, 'old /warning-lights/');
    assert.equal(p.store.get('vs-core-old').get('/site.css').body, 'old /site.css');
    console.log('PASS an interrupted install leaves the old version and its saved guides in place.');
  }

  // 3. Activate never deletes old caches if this version's core cache is incomplete.
  {
    const p = phone(goodNetwork());
    seedOldVersion(p);
    p.open('vs-core-new').put('/', res('new /'));
    await p.fire('activate');
    assert.ok(p.store.has('vs-pages-old') && p.store.has('vs-core-old'), 'old caches kept when the new one is not complete');
    console.log('PASS old caches are deleted only after the new cache is complete.');
  }

  // 4. A full, successful upgrade replaces every saved guide.
  {
    const p = phone(goodNetwork());
    seedOldVersion(p);
    await p.fire('install');
    await p.fire('activate');
    for (const u of PAGES) assert.equal(p.store.get('vs-pages-new').get(u).body, 'new ' + u);
    assert.equal(p.store.has('vs-pages-old'), false);
    console.log('PASS a full upgrade saves every guide fresh and removes the old copies.');
  }

  // A phone with this version installed: core files (including the offline page) and the saved guides.
  const installed = network => {
    const p = phone(network);
    const core = p.open('vs-core-new'), pages = p.open('vs-pages-new');
    for (const u of CORE) core.put(u, res(u === '/offline/' ? '<main>You’re offline</main>' : 'saved ' + u));
    for (const u of PAGES) pages.put(u, res('<main>saved ' + u + '</main>'));
    return p;
  };

  // 5. Slow but working connection, page not saved: wait for it. Never show "You're offline".
  {
    const p = installed({'/codes/p0300/': slow(6000, res('<main>P0300 live</main>'))});
    const {res: got, ms, background} = await p.request('/codes/p0300/');
    assert.equal(got.body, '<main>P0300 live</main>', 'a page arriving after 6 s must be shown, not the offline page');
    assert.ok(ms >= 5000, 'the page waited for the network (' + Math.round(ms) + ' ms)');
    await background;
    assert.equal(p.store.get('vs-runtime').get('/codes/p0300/').body, '<main>P0300 live</main>', 'the answer is saved for next time');
    console.log('PASS slow network, nothing saved: the page arriving at 6 s is shown (not "You\'re offline") and saved.');
  }

  // 6. Slow connection, page saved: the labelled saved copy after 4 s, then the late answer replaces it.
  {
    const p = installed({'/symptoms/engine-overheating/': slow(6000, res('<main>overheating live</main>'))});
    const {res: got, ms, background} = await p.request('/symptoms/engine-overheating/');
    const body = await got.text();
    assert.ok(ms >= 3500 && ms < 5500, 'the saved copy is shown after the 4 s timeout (' + Math.round(ms) + ' ms)');
    assert.match(body, /Saved copy \(slow connection\)/, 'the saved copy says it is saved');
    assert.match(body, /saved \/symptoms\/engine-overheating\//, 'it is the saved page');
    assert.match(body, /get everyone out, move well away from the car and call 911/, 'the banner gives the site\'s smoke advice');
    await background;
    assert.equal(p.store.get('vs-pages-new').get('/symptoms/engine-overheating/').body, '<main>overheating live</main>',
      'the late network answer replaces the saved copy');
    console.log('PASS slow network, saved: labelled saved copy after 4 s; the late answer updates the saved copy.');
  }

  // 7. A fast answer is shown as is, with no banner.
  {
    const p = installed({'/symptoms/engine-overheating/': slow(300, res('<main>overheating live</main>'))});
    const {res: got} = await p.request('/symptoms/engine-overheating/');
    assert.equal(got.body, '<main>overheating live</main>');
    console.log('PASS fast network: the live page is shown.');
  }

  // 8. A real network error: saved copy labelled "offline", or the offline page if nothing is saved.
  {
    const p = installed({'/codes/p0171/': 'offline', '/warning-lights/': 'offline'});
    const none = await p.request('/codes/p0171/');
    assert.match(String(none.res.body), /You’re offline/, 'no network and nothing saved: the offline page');
    const saved = await p.request('/warning-lights/');
    assert.match(await saved.res.text(), /Saved copy \(offline\)/);
    console.log('PASS network error: offline page when nothing is saved, labelled saved copy when it is.');
  }

  // 9. Per-vehicle data is newest-first: a copy saved by an older version is never shown when the site answers.
  {
    const p = installed({'/data/v/honda-cr-v.json': res('{"issues":["new"]}')});
    p.open('vs-runtime').put('/data/v/honda-cr-v.json', res('{"issues":["old"]}'));
    const {res: got, background} = await p.request('/data/v/honda-cr-v.json', 'cors');
    assert.equal(got.body, '{"issues":["new"]}', 'the newest data is shown, not the saved copy');
    await background;
    assert.equal(p.store.get('vs-runtime').get('/data/v/honda-cr-v.json').body, '{"issues":["new"]}', 'the saved copy is updated');
    const off = installed({'/data/v/honda-cr-v.json': 'offline'});
    off.open('vs-runtime').put('/data/v/honda-cr-v.json', res('{"issues":["saved"]}'));
    assert.equal((await off.request('/data/v/honda-cr-v.json', 'cors')).res.body, '{"issues":["saved"]}', 'offline: the saved data still works');
    const slowData = installed({'/data/v/honda-cr-v.json': slow(6000, res('{"issues":["late"]}'))});
    const sd = await slowData.request('/data/v/honda-cr-v.json', 'cors');
    assert.equal(sd.res.body, '{"issues":["late"]}', 'no saved data: wait for the network');
    console.log('PASS vehicle data: network first, saved copy only offline, slow answers awaited.');
  }

  // 10. A new version drops older saved scripts and data (pdf.js, vehicle data), but keeps images.
  {
    const p = phone(goodNetwork());
    seedOldVersion(p);
    const rt = p.open('vs-runtime');
    for (const u of ['/data/v/honda-cr-v.json', '/pdf.js', '/vendor/jspdf.umd.min.js', '/codes-index.js', '/vehicles/honda-cr-v/', '/icon-512.png']) rt.put(u, res('old ' + u));
    await p.fire('install');
    await p.fire('activate');
    assert.deepEqual([...p.store.get('vs-runtime').keys()], ['/icon-512.png'], 'only the image is kept');
    console.log('PASS a new version drops saved vehicle data, pdf.js and other scripts from the older version.');
  }
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });

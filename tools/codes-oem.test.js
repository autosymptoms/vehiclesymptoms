// Carmaker-specific trouble codes (r4): data validation, safety boxes, section HTML, search routing and the
// make highlight on code pages. Uses src/codes-oem/_sample.json as a fixture (the build skips "_" files).
// If dist/ was built with carmaker data (real files, or CODES_OEM_SAMPLE=1), the built pages are checked too.
// Run: node tools/codes-oem.test.js
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');
const L = require('./codes-oem/lib.js');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// ---- 1. Format and validation ----
const knownMakes = new Set();
for (const f of fs.readdirSync(path.join(SRC, 'deep')).filter(f => f.endsWith('.json'))) { try { const d = JSON.parse(fs.readFileSync(path.join(SRC, 'deep', f), 'utf8')); if (d.make) knownMakes.add(d.make); } catch (_) {} }
for (const g of L.GROUP_IDS) for (const m of L.GROUPS[g].makes) ok(knownMakes.has(m), 'group ' + g + ' make "' + m + '" is a src/deep make name');
ok(fs.existsSync(path.join(__dirname, 'codes-oem', 'FORMAT.md')), 'FORMAT.md exists');

const sample = L.load(path.join(SRC, 'codes-oem'), {samples: true}).filter(e => e._file === '_sample.json');
ok(sample.length >= 3, 'sample fixture has entries');
assert.deepEqual(L.validate(sample, {knownMakes}), [], 'sample fixture is valid');
ok(!L.load(path.join(SRC, 'codes-oem')).some(e => e._file.startsWith('_')), 'the build never loads _ files by default');
// Every real data file present must validate too (the build also enforces this).
{const real = L.load(path.join(SRC, 'codes-oem'));assert.deepEqual(L.validate(real, {knownMakes}), [], 'src/codes-oem data files are valid'); n++;}

const base = () => JSON.parse(JSON.stringify(sample[0]));
const errsOf = (mut, file) => { const e = Object.assign(base(), mut); for (const k of Object.keys(mut)) if (mut[k] === undefined) delete e[k];
  Object.defineProperty(e, '_file', {value: file || '_sample.json'}); return L.validate([e], {knownMakes}).join(' | '); };
assert.match(errsOf({makes: undefined}), /makes must list/); n++;
assert.match(errsOf({makes: []}), /makes must list/); n++;
assert.match(errsOf({makes: ['Chevy']}), /unknown make "Chevy"/); n++;
assert.match(errsOf({group: undefined}), /group must be one of/); n++;
assert.match(errsOf({group: 'mazda'}), /group must be one of/); n++;
assert.match(errsOf({}, 'ford.json'), /does not match file ford\.json/); n++;
assert.match(errsOf({sev: 'high'}), /sev must be stop, soon or check/); n++;
assert.match(errsOf({sev: undefined}), /sev must be/); n++;
assert.match(errsOf({src: undefined}), /src must list/); n++;
assert.match(errsOf({src: ['https://au7o.io/p1456']}), /not allowed/); n++;
assert.match(errsOf({src: ['not a url']}), /not a web address/); n++;
assert.match(errsOf({causes: [{name: 'x', how: 'likely'}]}), /causes must be/); n++;
assert.match(errsOf({code: 'P14567'}), /code must look like/); n++;
assert.match(errsOf({cost: {parts: [1, 2]}}), /cost is not used/); n++;
assert.match(errsOf({colour: 'red'}), /unknown field "colour"/); n++;
// Aliases from the brief's wording are accepted and normalized.
{const e = L.normalize(Object.assign(base(), {sources: ['https://www.aa1car.com/x'], tests: ['a'], repair: 'b'}));delete e.src;
 const e2 = L.normalize({code: 'p1456', sources: ['https://www.aa1car.com/x'], tests: ['a'], repair: 'b'});
 ok(e2.code === 'P1456' && e2.src[0] === 'https://www.aa1car.com/x' && e2.checks[0] === 'a' && e2.fix === 'b' && !('sources' in e2), 'aliases normalized');}
// Same code twice in one group only with different years.
{const a = base(), b = base();for (const x of [a, b]) Object.defineProperty(x, '_file', {value: '_sample.json'});
 assert.match(L.validate([a, b], {knownMakes}).join(' '), /appears twice in group honda/); n++;
 a.years = '1996-2000'; b.years = '2001-2005'; assert.deepEqual(L.validate([a, b], {knownMakes}), []); n++;
 const m = L.byCode([a, b]).get('P1456'); ok(m[0].anchor === 'make-honda' && m[1].anchor === 'make-honda-2', 'second meaning in a group gets its own anchor');}
{const a = base(), b = base();for (const x of [a, b]) Object.defineProperty(x, '_file', {value: '_sample.json'});a.years = [1995, 2003];b.years = [2004, 2008];
 assert.deepEqual(L.validate([a, b], {knownMakes}), [], 'years as [first, last]');n++;b.years = [2008, 2004];assert.match(L.validate([b], {knownMakes}).join(' '), /years must be/);n++;
 assert.equal(L.yearsText([1995, 2003]), '1995–2003 models');assert.equal(L.yearsText('1996-2005'), '1996–2005 models');assert.equal(L.yearsText([2004, 2004]), '2004 models');
 assert.equal(L.displayTitle('Brake Pressure Sensor Circuit (GM)'), 'Brake Pressure Sensor Circuit');assert.equal(L.displayTitle('EGR Lift (Honda/Acura)'), 'EGR Lift');
 assert.equal(L.displayTitle('Shift Solenoid (Type A)'), 'Shift Solenoid (Type A)');n += 6;}

// ---- 2. Safety boxes and section HTML, with the build's own safety text and functions ----
// Pull the real helpers out of build.js so these tests can't drift from what the pages show.
const B = fs.readFileSync(path.join(ROOT, 'build.js'), 'utf8');
const grab = re => { const m = B.match(re); assert.ok(m, 'build.js has ' + re); return m[0]; };
const helperSrc = [
  "const escH=t=>String(t==null?'':t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');",
  grab(/const CURG=[^\n]*;/), grab(/function codeSafety\(c\)\{[\s\S]*?\n  return null\}/),
  grab(/const OVERHEAT_IF="[^\n]*";/), grab(/const FIRE_IF="[^\n]*";/), grab(/const STOP_FIRST_DEFAULT="[^\n]*";/),
  grab(/const isDEF=[^\n]*/), grab(/const DEF_LINE="[^\n]*";/), grab(/const ENGINE_SOON="[^\n]*";/), grab(/const DRIVE_DEFAULT=\{[\s\S]*?\n engine:\{[^\n]*\}\};/),
  grab(/function defaultDrive\(c\)\{[\s\S]*?return DRIVE_DEFAULT\[kind\]\[lvl\]\}/), grab(/const URG_ALSO='[^\n]*';/),
  "const sourceName=u=>{try{return new URL(u).hostname.replace(/^www\\./,'')}catch(_){return null}};const srcHost=u=>{try{return new URL(u).hostname}catch(_){return ''}};",
  "module.exports={escH,CURG,codeSafety,OVERHEAT_IF,FIRE_IF,STOP_FIRST_DEFAULT,isDEF,DEF_LINE,defaultDrive,URG_ALSO,sourceName,srcHost};"].join('\n');
const mod = {exports: {}};vm.runInNewContext(helperSrc, {module: mod, URL, URGENCY: require(path.join(ROOT, 'src', 'urgency.js'))});
const X = mod.exports;
const MISFIRE_IF = "If the check engine light is flashing or the engine is shaking hard, pull over when it's safe and turn the engine off.";
const H = Object.assign({}, X, {WEAK_SRC: /slideshare\.net$/, MISFIRE_IF, stopFirst: c => c.sev === 'stop' && !c.urgent_if ? X.STOP_FIRST_DEFAULT : ''});
const fresh = () => L.load(path.join(SRC, 'codes-oem'), {samples: true}).filter(e => e._file === '_sample.json').map(e => L.enrich(e, H));
const S = fresh(), by = L.byCode(S);
const find = (code, group) => S.find(e => e.code === code && e.group === group);
// Overheat: P1299 (Ford, cylinder head over temperature) gets the same reviewed overheat box as generic coolant codes.
ok(find('P1299', 'ford').urgent_if === X.OVERHEAT_IF && find('P1299', 'ford').urgent_group === 'overheat-hot-cap', 'overheat box on a carmaker overheat code');
// Brakes: a GM wheel-speed meaning (sys Brakes) gets the brake stop box.
ok(/brake pedal goes hard or sinks/.test(find('C0035', 'gm').urgent_if), 'brake box on a carmaker brake code');
// Stop-level with no condition: the red "Stop driving" box (same default as generic stop codes).
{const e = Object.assign(base(), {code: 'P1999', sev: 'stop', title: 'Engine Control Fault', plain: 'Test.', sys: 'Engine'});L.enrich(e, H);L.byCode([e]);
 const h = L.sectionHtml(e, H);ok(h.includes('<b class="urg-first-h">Stop driving:</b> ' + X.STOP_FIRST_DEFAULT.replace(/'/g, "'")), 'stop-level carmaker code gets the red Stop driving box');
 ok(h.indexOf('urg-first') < h.indexOf('class="urg high"'), 'stop box before the urgency badge');}
// Fire and misfire by meaning.
{const e = Object.assign(base(), {code: 'P1998', title: 'Catalyst Over Temperature', plain: 'Test.'});L.enrich(e, H);ok(e.urgent_if === X.FIRE_IF, 'exhaust fire box on catalyst over-temperature');
 const m = Object.assign(base(), {code: 'P1399', title: 'Random Cylinder Misfire', plain: 'Test.', sys: 'Ignition'});L.enrich(m, H);ok(m.urgent_if === MISFIRE_IF, 'misfire box on a carmaker misfire code');
 const a = Object.assign(base(), {code: 'B1999', title: 'Passenger Airbag Deployment Loop Resistance High', plain: 'Test.', sys: 'Airbags and seat belts'});L.enrich(a, H);ok(/airbags or seat belt tensioners may not work/.test(a.drive), 'airbag drive text on a carmaker airbag code');
 const keep = Object.assign(base(), {code: 'P1997', title: 'Coolant Temperature Sensor Circuit', plain: 'Test.', urgent_if: 'Own condition.'});L.enrich(keep, H);ok(keep.urgent_if === 'Own condition.', "an entry's own stop condition is kept");}
// Section HTML: its own anchor, makes, heading, urgency, causes, checks and sources.
{const e = find('C0035', 'gm'), h = L.sectionHtml(e, H, {generic: true});
 ok(h.includes('id="make-gm"') && h.includes('data-makes="Chevrolet|GMC|Buick|Cadillac"'), 'section anchor and makes');
 ok(h.includes('On GM vehicles this code means: Left Front Wheel Speed Sensor Circuit'), 'generic page label: On GM vehicles this code means…');
 ok(/role="alert"><b class="urg-first-h">Stop-driving signs:<\/b>/.test(h) && h.includes('class="urg med"'), 'section has its own stop box and urgency');
 ok(h.includes('Wheel speed sensor or wheel bearing hub') && h.includes('Read live wheel speeds') && /compiled from: saabwisonline\.com/.test(h), 'causes, checks and sources');}
{const e = Object.assign(base(), {title: 'EGR Valve Lift Insufficient (Honda)', years: [1995, 2003]});L.enrich(e, H);L.byCode([e]);const h = L.sectionHtml(e, H);
 ok(h.includes('Honda, Acura · 1995–2003 models') && h.includes(': EGR Valve Lift Insufficient</h2>'), 'years shown, make tag dropped from the title');
 ok(h.includes('Code meaning: carmaker-specific definition, not the SAE standard.') && !/SAE J2012/.test(h), 'carmaker source line, not the SAE title line');}
// Short stop lines in search descriptions: the stop groups added with carmaker codes get a real one.
{const us = vm.runInNewContext('(' + grab(/function urgShort\(u\)\{[\s\S]*?\n\}/) + ')');
 const t = {'idle-stall': "If the engine stalls when you slow down or stop, don't keep driving in traffic: steering and braking get much heavier without the engine. Have it towed or checked where it is.",
  'converter-stall': "If the engine stalls or nearly stalls when you come to a stop, don't keep driving: steering and braking get much heavier without the engine. Have it towed.",
  'gear-position': "If the gear shown on the dash doesn't match the shifter, the car moves in a direction you didn't pick, or it won't stay in Park, stop, set the parking brake, turn the engine off and have it towed.",
  'hybrid-power-loss': 'If the car suddenly loses power, won\'t speed up, or a red hybrid or EV system warning tells you to stop, turn on your hazards, move right and get off the road when it\'s safe.',
  'oil-pressure-light': 'If the red oil pressure light comes on, or you hear ticking or knocking, pull over as soon as it\'s safe and turn the engine off.',
  'trans-limp': "If the transmission slips, won't go into gear, is stuck in one gear, or the car won't move normally, drive only as far as you need to get off the road.",
  'brake-warning': 'If the brake pedal goes hard or sinks, the car takes longer to stop, or the red brake light comes on, slow down, pull off the road.'};
 for (const [g, u] of Object.entries(t)) { const r = us(u); ok(r !== 'see when to stop driving.' && !/steering that takes more effort/.test(r), g + ': short stop line "' + r + '"'); }}
{const e = find('P1456', 'honda'), h = L.sectionHtml(e, H, {only: true});ok(h.includes('<h2>EVAP System Leak (Fuel Tank Side)</h2>') && h.includes('Meaning on · Honda, Acura'), 'single-make heading');
 ok(!/urg-first/.test(h) && h.includes('class="urg info"'), 'check-level code: no red box, blue badge');}
{const p = L.pickHtml(by.get('P1604'), H);ok(p.indexOf('href="#make-ford"') > 0 && p.indexOf('href="#make-ford"') < p.indexOf('href="#make-toyota"'), 'pick list in group order (Ford before Toyota)');
 ok(/aria-label="Pick your make"/.test(p) && /Get it checked soon/.test(p), 'pick list shows urgency');}

// ---- 3. Search routing (homepage box and the code lookup page), with the production scripts ----
const tpl = fs.readFileSync(path.join(SRC, 'template.html'), 'utf8');
const VEH = [{id: 'honda-civic', make: 'Honda', model: 'Civic', years: [1996, 2026]}, {id: 'ford-f-150', make: 'Ford', model: 'F-150', years: [1996, 2026]},
  {id: 'chevrolet-silverado-1500', make: 'Chevrolet', model: 'Silverado 1500', years: [1999, 2026]}, {id: 'toyota-camry', make: 'Toyota', model: 'Camry', years: [1996, 2026]}];
const OEMROWS = S.map(e => [e.code, e.group, e.title, e.sys, e.anchor, e.makes]);
function env({body = '', search = '', hash = '', garage = null, pathname = '/'} = {}) {
  const dom = new JSDOM(tpl.replace('</body>', body + '</body>'), {url: 'https://www.vehiclesymptoms.com' + pathname});
  const {window} = dom;const location = {pathname, hash, search, href: ''};
  if (garage) window.localStorage.setItem('vs_garage', JSON.stringify(garage));
  window.GUIDE_INDEX = [];window.VEHICLES = VEH;window.CODE_INDEX = [['P0300', 'Random/Multiple Cylinder Misfire Detected', 'Ignition'], ['C0035', 'Right Front Wheel Speed Sensor Supply', 'Brakes'], ['P0455', 'EVAP System Large Leak', 'Emissions']];window.CODE_OEM = OEMROWS;
  const ctx = vm.createContext({window, document: window.document, Option: window.Option, localStorage: window.localStorage, location, URLSearchParams, CODE_INDEX: window.CODE_INDEX, CODE_OEM: window.CODE_OEM, setTimeout: () => 0});
  for (const name of ['guide', 'app']) vm.runInContext(fs.readFileSync(path.join(SRC, name + '.js'), 'utf8'), ctx);
  return {window, document: window.document, location};
}
const VG = env().window.VS_GUIDES;
const cq = q => { const r = VG.codeQuery(q); return r && [r.code, r.make, r.group].filter(Boolean).join(' '); };
assert.equal(cq('P1456'), 'P1456');assert.equal(cq('p1456 honda'), 'P1456 Honda');assert.equal(cq('honda code 1456'), 'P1456 Honda');
assert.equal(cq('Honda code #1456'), 'P1456 Honda');assert.equal(cq('1456 code on my acura'), 'P1456 Acura');assert.equal(cq('chevy c0035'), 'C0035 Chevrolet');
assert.equal(cq('gm code c0035'), 'C0035 gm');assert.equal(cq('po300'), 'P0300');assert.equal(cq('code 420'), 'P0420');assert.equal(cq('code 0420'), 'P0420');
assert.equal(cq('p171'), 'P0171');assert.equal(cq('b-1318 ford'), 'B1318 Ford');assert.equal(cq('my 2012 honda civic shakes'), null);n += 13;
{const h = env(), home = q => { h.location.href = '';h.document.getElementById('helpInput').value = q;h.document.getElementById('helpForm').dispatchEvent(new h.window.Event('submit', {cancelable: true}));return h.location.href; };
 assert.equal(home('P1456'), '/codes/?q=P1456');assert.equal(home('p1456 honda'), '/codes/?q=P1456&make=Honda');assert.equal(home('honda code 1456'), '/codes/?q=P1456&make=Honda');
 assert.equal(home('civic p1456'), '/codes/?q=P1456&make=Honda', 'make from the model name');assert.equal(home('P0300'), '/codes/?q=P0300', 'generic code alone unchanged');
 assert.equal(home('gm code c0035'), '/codes/?q=C0035&make=gm');n += 6;
 // A danger sign still comes first; the code link keeps the make.
 home('P1299 ford and the engine is overheating');ok(h.location.href === '' && !!h.document.querySelector('#helpResults a[href="/codes/?q=P1299&make=Ford"]'), 'danger first, code link keeps the make');}
const lookup = (search, q) => { const h = env({body: '<form id="codeForm"><input id="codeQ"></form><div id="codeRes"></div>', search, pathname: '/codes/'});
  if (q != null) { h.document.getElementById('codeQ').value = q;h.document.getElementById('codeForm').dispatchEvent(new h.window.Event('submit', {cancelable: true})); }
  return h; };
const go = (search, q) => lookup(search, q).location.href;
assert.equal(go('?q=P1456&make=Honda'), '/codes/p1456/#make-honda');assert.equal(go('?q=P1456'), '/codes/p1456/');
assert.equal(go('', 'p1456 honda'), '/codes/p1456/#make-honda');assert.equal(go('', 'honda code 1456'), '/codes/p1456/#make-honda');
assert.equal(go('', 'P1604 lincoln'), '/codes/p1604/#make-ford', 'Lincoln opens the Ford section');assert.equal(go('', 'p1604 lexus'), '/codes/p1604/#make-toyota');
assert.equal(go('', 'P1604'), '/codes/p1604/');assert.equal(go('', 'chevy c0035'), '/codes/c0035/#make-gm', 'generic code with a GM meaning');
assert.equal(go('?q=C0035&make=gm'), '/codes/c0035/#make-gm');assert.equal(go('', 'C0035 ford'), '/codes/c0035/', 'no Ford meaning: the page itself');
assert.equal(go('', 'P0300'), '/codes/p0300/');assert.equal(go('', 'p1456 ford'), '/codes/p1456/', 'make without a meaning: the page, which says other makes may differ');n += 12;
{const h = lookup('', 'evap');const links = [...h.document.querySelectorAll('#codeRes a')].map(a => a.getAttribute('href'));
 ok(links.includes('/codes/p0455/') && links.includes('/codes/p1456/#make-honda'), 'word search finds carmaker meanings too');
 const h2 = lookup('', 'P16');ok([...h2.document.querySelectorAll('#codeRes a')].some(a => a.getAttribute('href') === '/codes/p1604/#make-ford'), 'prefix search finds carmaker codes');}

// ---- 4. Code page: the driver's make is highlighted ----
const pageBody = list => '<div id="codeMy"></div>' + L.pickHtml(list, H) + '<div class="secs">' + list.map(e => L.sectionHtml(e, H)).join('') + '</div>';
{const h = env({body: pageBody(by.get('P1604')), pathname: '/codes/p1604/', garage: [{id: 'toyota-camry', y: 2010}]});
 const secs = [...h.document.querySelectorAll('.oem-sec')];ok(secs[0].id === 'make-toyota' && secs[0].classList.contains('oem-you'), 'saved Toyota: its section is first and highlighted');
 ok(/Your Toyota/.test(secs[0].querySelector('.oem-you-tag').textContent), 'tag names the saved make');
 ok(h.document.querySelector('.oem-pick a').getAttribute('href') === '#make-toyota' && h.document.querySelector('.oem-pick a').classList.contains('oem-you'), 'pick list puts the saved make first');}
{const h = env({body: pageBody(by.get('P1604')), pathname: '/codes/p1604/', hash: '#make-ford', garage: [{id: 'toyota-camry', y: 2010}]});
 const ford = h.document.getElementById('make-ford');ok(ford.classList.contains('oem-you') && !h.document.getElementById('make-toyota').classList.contains('oem-you'), 'search hash wins over the saved car');}
{const h = env({body: pageBody(by.get('P1604')), pathname: '/codes/p1604/', garage: [{id: 'honda-civic', y: 2010}]});
 ok(!h.document.querySelector('.oem-you'), 'no section for the saved make: nothing highlighted, order kept');
 ok(h.document.querySelector('.oem-sec').id === 'make-ford', 'order kept');}

// ---- 5. Built pages (only if dist/ has carmaker data) ----
const D = p => path.join(ROOT, 'dist', p);
let built = 0;
if (fs.existsSync(D('codes-index.js'))) {
  const w = {};vm.runInNewContext(fs.readFileSync(D('codes-index.js'), 'utf8'), {window: w});
  const rows = w.CODE_OEM || [], generic = new Set((w.CODE_INDEX || []).map(c => c[0]));
  const idxHtml = fs.readFileSync(D('codes/index.html'), 'utf8');
  if (rows.length) ok(/id="carmaker"/.test(idxHtml) && rows.every(r => idxHtml.includes('href="/codes/' + r[0].toLowerCase() + '/#' + r[4] + '"')), 'code lookup page lists every carmaker meaning');
  const codes = [...new Set(rows.map(r => r[0]))];
  for (const code of codes) {
    const html = fs.readFileSync(D('codes/' + code.toLowerCase() + '/index.html'), 'utf8'), mine = rows.filter(r => r[0] === code);
    const doc = new JSDOM(html).window.document, secs = [...doc.querySelectorAll('.oem-sec')];
    ok(secs.length === mine.length && mine.every(r => doc.getElementById(r[4])), code + ': one section per make meaning');
    for (const s of secs) {
      const badge = s.querySelector('.urg');ok(badge, code + ' ' + s.id + ': urgency badge');
      if (badge.classList.contains('high')) ok(s.querySelector('.urg-first[role="alert"]'), code + ' ' + s.id + ': stop-level section has the red stop box');
      ok(s.querySelector('.lsrc'), code + ' ' + s.id + ': sources line');
    }
    if (generic.has(code)) {
      const a = html.indexOf('class="oem-wrap"'), b = html.indexOf('Standard meaning (other makes)');
      ok(a > 0 && b > a && /this code means:/.test(html), code + ': carmaker meaning above the standard one');
    } else {
      ok((doc.querySelectorAll('h1')).length === 1 && (mine.length === 1 || doc.querySelector('nav.oem-pick')), code + ': one h1, and a Pick your make list when several makes');
      ok(/Not one of these makes\?/.test(html), code + ': tells other makes it may differ');
    }
    built++;
  }
}
console.log('codes-oem tests: ' + n + ' checks passed' + (built ? ', ' + built + ' built carmaker code pages checked' : ' (no carmaker data in dist/; built-page checks skipped)'));

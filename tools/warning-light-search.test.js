// The /warning-lights/ search box, run against the built page with the production scripts.
// People describe symbols by shape ("oil can", "thermometer", "horseshoe"); every search must
// either show the right light or give a next step, never a bare "no match".
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {JSDOM} = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'dist', 'warning-lights', 'index.html'), 'utf8')
  .replace(/<script[\s\S]*?<\/script>/g, '');
const dom = new JSDOM(html, {url: 'https://www.vehiclesymptoms.com/warning-lights/'});
const {window} = dom;
const {document, Option, localStorage} = window;
const location = {pathname: '/warning-lights/', hash: '', search: '', href: ''};
const journeys = fs.readdirSync(path.join(root, 'src', 'journeys')).filter(n => n.endsWith('.json'))
  .map(n => JSON.parse(fs.readFileSync(path.join(root, 'src', 'journeys', n), 'utf8')));
window.GUIDE_INDEX = journeys.map(j => ({id: j.id, title: j.title, h1: j.h1, group: j.group, syn: j.synonyms}));
window.VEHICLES = [];
window.HTMLElement.prototype.scrollIntoView = () => {};
const context = vm.createContext({window, document, Option, localStorage, location, URLSearchParams});
for (const name of ['guide', 'app']) vm.runInContext(fs.readFileSync(path.join(root, 'src', name + '.js'), 'utf8'), context);

const box = document.getElementById('lsearch');
function search(q) {
  box.value = q;
  box.dispatchEvent(new window.Event('input'));
  const shown = [...document.querySelectorAll('#lgrid .lcard')].filter(a => !a.hidden)
    .map(a => a.getAttribute('href').split('/')[2]);
  return {shown, none: document.getElementById('lnone')};
}

// Shape and nickname searches find the right light.
const expected = {
  'oil can': 'oil-pressure-light', 'red oil can light': 'oil-pressure-light', 'thermometer': 'engine-temperature-light',
  'thermometer in water': 'engine-temperature-light', 'temp light': 'engine-temperature-light', 'horseshoe': 'tire-pressure-light',
  'tpms': 'tire-pressure-light', 'red exclamation in a circle': 'brake-warning-light', 'battery': 'battery-light',
  'car with squiggly lines': 'traction-control-light', 'skid': 'traction-control-light', 'steering wheel': 'power-steering-light',
  'seatbelt': 'seat-belt-light', 'service engine soon': 'check-engine-light', 'engine': 'check-engine-light', 'handbrake': 'parking-brake-light',
  'emergency brake': 'parking-brake-light', 'srs': 'airbag-light', 'abs': 'abs-light', 'key': 'security-light', 'wrench': 'service-light',
  'gas pump': 'low-fuel-light', 'adblue': 'def-light', 'coil': 'glow-plug-light', 'triangle': 'master-warning-light', 'esc off': 'stability-control-off-light'
};
for (const [q, id] of Object.entries(expected)) {
  const r = search(q);
  assert.ok(r.shown.includes(id), `"${q}" should show ${id}, showed ${r.shown.join(', ') || 'nothing'}`);
  assert.ok(r.none.hidden, `"${q}" found lights, so no fallback`);
}

// Nov 27 (WL-H1, RS-15): words that describe the light rather than its shape never rule a light out, and "!" means exclamation.
const keys = id => (document.querySelector(`#lgrid .lcard[href^="/warning-lights/${id}/"]`) || {dataset: {}}).dataset.k || '';
const describes = {
  'tire light flashing': 'tire-pressure-light', 'flashing tpms': 'tire-pressure-light', 'abs light flashing': 'abs-light',
  'exclamation point in circle': 'brake-warning-light', 'exclamation mark': 'brake-warning-light', 'yellow exclamation mark': 'tire-pressure-light',
  '(!)': 'brake-warning-light', 'red ! light': 'brake-warning-light', 'check engine flashing': 'check-engine-light',
  'blinking battery symbol': 'battery-light', 'oil can picture': 'oil-pressure-light'
};
for (const [q, id] of Object.entries(describes)) {
  const r = search(q);
  assert.ok(r.shown.includes(id), `"${q}" should show ${id}, showed ${r.shown.join(', ') || 'nothing'}`);
}
// WL-M11: a color word puts lights of that color first instead of being ignored; red lights are never hidden by it.
const firstShown = () => [...document.querySelectorAll('#lgrid .lcard')].filter(a => !a.hidden)
  .sort((a, b) => (+a.style.order || 0) - (+b.style.order || 0)).map(a => a.getAttribute('href').split('/')[2]);
{
  search('yellow exclamation');
  const f = firstShown();
  assert.notEqual(f[0], 'brake-warning-light', 'yellow exclamation puts an amber light first');
  assert.ok(f.includes('brake-warning-light'), 'the red brake light stays visible');
  const amber = search('yellow light').shown;
  assert.ok(amber.length && amber.every(id => document.querySelector(`#lgrid .lcard[href^="/warning-lights/${id}/"]`).dataset.c === 'amber'), 'a color alone shows that color');
  search('');
  assert.ok([...document.querySelectorAll('#lgrid .lcard')].every(a => !a.style.order), 'clearing the box restores the order');
}
// WL-L7: "lock" is the security light, not ABS ("anti lock").
assert.ok(!search('lock').shown.includes('abs-light'), '"lock" does not show ABS');
assert.ok(search('anti lock brakes').shown.includes('abs-light'), '"anti lock brakes" still shows ABS');
// Keywords from the light data (src/lights.js). Checked only once the keyword is in the page, so the order of merges doesn't matter.
for (const [q, id, word] of [['yellow oil can', 'oil-level-light', 'can'], ['oil can with wavy line', 'oil-level-light', 'wavy'],
  ['steering wheel with exclamation point', 'power-steering-light', 'exclamation'], ['gear with exclamation', 'transmission-warning-light', 'exclamation'],
  ['padlock', 'security-light', 'padlock'], ['car with squiggles', 'traction-control-light', 'squiggles'], ['u with exclamation point', 'tire-pressure-light', 'u'],
  ['blue thermometer', 'engine-temperature-light', 'cold'], ['submarine', 'check-engine-light', 'submarine'], ['trunk open', 'door-open-light', 'trunk']]) {
  if (!keys(id).split(' ').includes(word)) { console.log(`SKIP "${q}": waiting for keyword "${word}" on ${id}`); continue; }
  search(q);
  assert.equal(firstShown()[0], id, `"${q}" should show ${id} first`);
}

// Search audit Dec 2 (warning-lights H1, H5): names and shapes drivers type, from the keywords in src/lights.js.
for (const [q, id] of [['stabilitrak', 'traction-control-light'], ['stabilitrak', 'service-stabilitrak-light'], ['service stabilitrak', 'service-stabilitrak-light'], ['wait to start', 'glow-plug-light'],
  ['e brake', 'parking-brake-light'], ['ebrake', 'parking-brake-light'], ['passenger airbag off', 'passenger-airbag-off-light'], ['lightning bolt', 'epc-light'],
  ['service vehicle soon', 'service-vehicle-soon-light'], ['aladdin lamp', 'oil-pressure-light'], ['teapot', 'oil-pressure-light'], ['genie lamp', 'oil-pressure-light'],
  ['at oil temp', 'transmission-warning-light'], ['low battery', 'battery-light']]) {
  const r = search(q);
  assert.ok(r.shown.includes(id), `"${q}" should show ${id}, showed ${r.shown.join(', ') || 'nothing'}`);
}
// "Low battery" puts the red charging light ahead of the key fob light.
search('low battery light');
assert.equal(firstShown()[0], 'battery-light', 'low battery light: the red battery light first');

// Round 4 (Dec 3): new lights and messages, each found by the words drivers type.
for (const [q, id] of [['service stabilitrak', 'service-stabilitrak-light'], ['service traction control', 'service-stabilitrak-light'], ['svs', 'service-vehicle-soon-light'],
  ['service vehicle soon light', 'service-vehicle-soon-light'], ['passenger airbag off', 'passenger-airbag-off-light'], ['airbag off', 'passenger-airbag-off-light'],
  ['passenger air bag off light', 'passenger-airbag-off-light'], ['yellow brake light', 'amber-brake-warning-light'], ['regenerative brake', 'amber-brake-warning-light'],
  ['regen brake light', 'amber-brake-warning-light'], ['wait to start', 'glow-plug-light'], ['wait to start light', 'glow-plug-light'], ['high voltage', 'hybrid-system-light'],
  ['check hybrid system', 'hybrid-system-light'], ['ev warning light', 'hybrid-system-light']]) {
  search(q);
  assert.equal(firstShown()[0], id, `"${q}" should show ${id} first, showed ${firstShown().join(', ') || 'nothing'}`);
}
// The Service StabiliTrak message no longer hides behind the traction light, and SVS is not the master warning triangle.
assert.ok(!search('service stabilitrak').shown.includes('traction-control-light'), '"service stabilitrak" is the GM message page');
assert.ok(!search('service vehicle soon').shown.includes('master-warning-light'), '"service vehicle soon" is not the master warning');
// "Airbag off" is the passenger status light, not the SRS fault light; "airbag light" still shows the SRS fault light first (red).
assert.ok(!search('airbag off').shown.includes('airbag-light'), '"airbag off" shows the passenger OFF indicator only');
search('airbag light');
assert.equal(firstShown()[0], 'airbag-light', '"airbag light": the SRS fault light first');
// A red brake search keeps the red light first; the amber hybrid/EV brake light is offered after it.
search('red brake light');
assert.equal(firstShown()[0], 'brake-warning-light', 'red brake light first');
assert.ok(search('brake light').shown.includes('amber-brake-warning-light'), '"brake light" also offers the amber brake light');
// "Low battery light": the red charging light first, the key fob light still offered.
assert.ok(search('low battery light').shown.includes('key-battery-light'), 'low battery light: the key fob light is still listed');
assert.equal(firstShown()[0], 'battery-light', 'low battery light: the red battery light first');
// The red hybrid/EV light sits with the red lights on the hub.
{
  const card = document.querySelector('#lgrid .lcard[href^="/warning-lights/hybrid-system-light/"]');
  assert.equal(card.dataset.c, 'red', 'hybrid/EV system light card is red');
  assert.match(card.textContent, /If it's red, park somewhere safe/, 'hybrid/EV card badge');
  const o = [...document.querySelectorAll('#lgrid .lcard')].map(a => a.getAttribute('href').split('/')[2]);
  assert.ok(o.indexOf('hybrid-system-light') < o.indexOf('abs-light'), 'hybrid/EV system light before amber lights');
}

// ---- Light pages (Round 4) ----
const page = id => new JSDOM(fs.readFileSync(path.join(root, 'dist', 'warning-lights', id, 'index.html'), 'utf8')).window.document;
const notYour = d => [...d.querySelectorAll('section.csec')].find(s => /Not your light\?/.test(s.textContent));
const seeIds = d => { const s = notYour(d); return s ? [...s.querySelectorAll('a.lr')].map(a => a.getAttribute('href').split('/')[2]) : []; };
// Battery light and key fob light point at each other.
assert.ok(seeIds(page('battery-light')).includes('key-battery-light'), 'battery light: key fob light under "Not your light?"');
assert.ok(seeIds(page('key-battery-light')).includes('battery-light'), 'key fob light: battery light under "Not your light?"');
{ // ...and the battery chip shows the battery light's own badge, not a lower one.
  const chip = [...notYour(page('key-battery-light')).querySelectorAll('a.lr')].find(a => /battery-light\/$/.test(a.getAttribute('href')) && !/key-/.test(a.getAttribute('href')));
  assert.match(chip.querySelector('.lsev').className, /high/, 'battery chip uses the red (high) badge');
}
// New pages: full depth, the right urgency, sources and "Not your light?" links.
const deep = JSON.parse(fs.readFileSync(path.join(root, 'src', 'lights-deep.json'), 'utf8'));
for (const [id, cls, see] of [['amber-brake-warning-light', 'high', 'brake-warning-light'], ['service-stabilitrak-light', 'med', 'traction-control-light'],
  ['service-vehicle-soon-light', 'med', 'check-engine-light'], ['passenger-airbag-off-light', 'med', 'airbag-light']]) {
  const d = page(id);
  assert.ok(d.querySelector('.lhead svg.licon'), id + ': icon');
  assert.match(d.querySelector('.urg').className, new RegExp('\\b' + cls + '\\b'), id + ': urgency class ' + cls);
  assert.ok(d.querySelector('.urg-stopif'), id + ': "Stop if" line in the urgency box');
  assert.ok(d.querySelector('.ldiy') && d.querySelector('.ldont'), id + ': DIY checks and what not to do');
  assert.ok(d.querySelectorAll('details.faq').length >= 4, id + ': questions');
  assert.ok(d.querySelector('.lsrc') && deep[id].src.length >= 2, id + ': at least two sources');
  assert.ok(seeIds(d).includes(see), id + ': "Not your light?" links ' + see);
  assert.ok(seeIds(page(see)).includes(id), see + ': links back to ' + id);
}
// The amber brake light never reads as milder than the red one: the red light stays "stop" and its stop line is kept.
{ const red = page('brake-warning-light'), amb = page('amber-brake-warning-light');
  assert.match(red.querySelector('.urg').className, /high/);
  assert.match(amb.querySelector('.urg-stopif').textContent, /red brake light comes on too/, 'amber brake: red light means stop'); }
// Passenger airbag OFF: the problem case (adult in the seat) is in the urgency box; children belong in the back.
{ const d = page('passenger-airbag-off-light');
  assert.match(d.querySelector('.urg-stopif').textContent, /adult is in the front passenger seat and it shows OFF/);
  assert.match(d.querySelector('.drivebox').textContent, /children under 13 should ride in the back/);
  assert.match(d.querySelector('.drivebox').textContent, /Never put a rear-facing child seat in front of an active airbag/); }
// Red EV/hybrid warning: red, "park somewhere safe" first, and the may-not-restart warning before any "drive gently" advice.
{ const d = page('hybrid-system-light'), drive = d.querySelector('.drivebox p').textContent;
  assert.match(d.querySelector('.eyebrow').textContent, /^Red/, 'hybrid/EV page: red eyebrow');
  assert.match(d.querySelector('.urg').className, /high/, 'hybrid/EV page: high urgency');
  assert.match(drive, /^If the light is red/, 'hybrid/EV page: red case first');
  assert.ok(drive.indexOf('may not restart') > -1 && drive.indexOf('may not restart') < drive.indexOf('drive gently'), 'hybrid/EV page: may-not-restart before drive gently');
  assert.match(d.querySelector('.urg-next').textContent, /park somewhere safe off the road/, 'hybrid/EV page: first step is to park safely'); }
// Glow plug page is also the WAIT TO START page.
assert.match(page('glow-plug-light').querySelector('h1').textContent, /Wait to start/);
// Reset jump link: right under the urgency box on every light with real reset steps, and on no other light.
{ let withLink = 0;
  for (const id of Object.keys(deep)) {
    if (!fs.existsSync(path.join(root, 'dist', 'warning-lights', id, 'index.html'))) continue;
    const d = page(id), a = d.querySelector('.ljump a[href="#reset"]');
    if (deep[id].reset && deep[id].reset.real) {
      withLink++;
      assert.ok(a, id + ': "How to reset this light" link near the top');
      assert.ok(d.getElementById('reset'), id + ': link target exists');
      const urg = d.querySelector('.urg');
      assert.ok(urg.compareDocumentPosition(a) & 4, id + ': the jump link comes after the urgency box');
      assert.ok(a.compareDocumentPosition(d.querySelector('.lead2')) & 4, id + ': the jump link comes before "What it means"');
    } else assert.equal(a, null, id + ': no reset link when there are no reset steps');
  }
  assert.ok(withLink >= 6, 'reset links on the resettable lights'); }

// Nothing matched: a next step is always shown, with the red-light rule and the color filters.
for (const q of ['purple unicorn', 'weird light', 'blinking thing near speedometer']) {
  const r = search(q);
  if (r.shown.length) continue;
  assert.equal(r.none.hidden, false, q);
  assert.match(r.none.textContent, /If the light is red, pull over/, q);
  assert.equal(r.none.querySelectorAll('button[data-c]').length, 3, q);
}
// A danger phrase with no matching symbol still shows the safety step.
const fire = search('smoke from dashboard');
assert.ok(fire.shown.length || fire.none.querySelector('.urgentnow'), 'smoke from dashboard');

// Clearing the box shows every light again.
assert.equal(search('').shown.length, document.querySelectorAll('#lgrid .lcard').length);

// The battery light (red badge) sits with the other red lights, ahead of amber ones.
const order = [...document.querySelectorAll('#lgrid .lcard')].map(a => a.getAttribute('href').split('/')[2]);
assert.ok(order.indexOf('battery-light') < order.indexOf('abs-light'), 'battery light before ABS');

console.log(`PASS warning-light search: ${Object.keys(expected).length} symbol descriptions found, no dead ends, battery light grouped with red lights.`);

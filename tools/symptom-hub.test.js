// The homepage chips "Leak or smell", "Strange noise" and "Shaking" land on /symptoms/#leaksmell, #noise and #shake.
// Each of those sections must open with a safety line and list the guides that can be urgent first (audit ux-home H3).
// Checks src/symptom-hub.json always, and the built page too when dist/ exists.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const hub = JSON.parse(fs.readFileSync(path.join(root, 'src', 'symptom-hub.json'), 'utf8'));
const journeys = new Map(fs.readdirSync(path.join(root, 'src', 'journeys')).filter(f => f.endsWith('.json'))
  .map(f => JSON.parse(fs.readFileSync(path.join(root, 'src', 'journeys', f), 'utf8'))).map(j => [j.id, j]));

// The homepage chips still point at these sections.
const template = fs.readFileSync(path.join(root, 'src', 'template.html'), 'utf8');
for (const k of ['leaksmell', 'noise', 'shake']) assert.ok(template.includes(`href="/symptoms/#${k}"`), 'homepage chip links to #' + k);

const MUST_LEAD = {leaksmell: ['gas-smell', 'burning-smell', 'exhaust-smell-in-cabin'], noise: ['grinding-brakes'], shake: ['car-shakes-when-braking']};
for (const [k, lead] of Object.entries(MUST_LEAD)) {
  const sec = hub[k];
  assert.ok(sec && typeof sec.safety === 'string', k + ' has a safety line');
  assert.match(sec.safety, /pull over when it’s safe/i, k + ': same wording as the site’s emergency steps');
  assert.match(sec.safety, /turn the engine off/i, k + ': says to turn the engine off');
  assert.doesNotMatch(sec.safety, /https?:|www\.|\.com\b/i, k + ': no typed web addresses');
  assert.ok(sec.safety.length <= 260, k + ': short enough to read on a phone');
  assert.deepEqual(sec.first.slice(0, lead.length), lead, k + ': most dangerous guides first');
  assert.equal(new Set(sec.first).size, sec.first.length, k + ': no duplicates');
  for (const id of sec.first) {
    assert.ok(journeys.has(id), k + ': ' + id + ' is a guide');
    assert.equal(journeys.get(id).group, k, k + ': ' + id + ' belongs to this section');
    assert.ok(Object.values(journeys.get(id).nodes).some(n => n.result && n.result.urgency === 'stop'), k + ': ' + id + ' has a stop result, so "Can be urgent" is true');
  }
}
assert.match(hub.leaksmell.safety, /911/, 'fuel, smoke and fumes: call 911');

// Built page: the safety line sits under each heading, before the first card, and the cards follow the order above.
const built = path.join(root, 'dist', 'symptoms', 'index.html');
if (fs.existsSync(built)) {
  const html = fs.readFileSync(built, 'utf8');
  for (const k of Object.keys(MUST_LEAD)) {
    const m = html.match(new RegExp(`<section class="hubsec" id="${k}">([\\s\\S]*?)</section>`));
    assert.ok(m, 'built section #' + k);
    const sec = m[1];
    const safe = sec.indexOf('class="hub-safe"'), card = sec.indexOf('class="gcard');
    assert.ok(safe > 0 && safe < card, k + ': safety line before the first card');
    const ids = [...sec.matchAll(/href="\/symptoms\/([a-z0-9-]+)\/"/g)].map(x => x[1]);
    assert.deepEqual(ids.slice(0, hub[k].first.length), hub[k].first, k + ': built order');
    assert.equal((sec.match(/class="hub-tag"/g) || []).length, hub[k].first.length, k + ': urgent tags');
  }
  console.log('PASS symptom hub safety lines and urgent-first order (source and built page).');
} else console.log('PASS symptom hub safety lines and urgent-first order (source only; build to check the page).');

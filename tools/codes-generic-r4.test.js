// Round 4 generic trouble codes (src/codes/new-r4.json), checked against the data and the built pages.
// Every new code is unique across src/codes, has a page, and keeps the stop wording its system needs:
// hybrid/EV codes the hybrid power-loss box, the battery over-temperature code a stop box with 911,
// DEF codes the countdown warning, airbag codes the airbag driving advice, oil pressure codes the oil box.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const dir = path.join(root, 'src', 'codes');
const mine = JSON.parse(fs.readFileSync(path.join(dir, 'new-r4.json'), 'utf8'));
const seen = new Map();
for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.json') && n !== 'new-r4.json'))
  for (const c of JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))) seen.set(c.code, f);

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const text = h => h.replace(/<[^>]+>/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const page = code => {
  const f = path.join(root, 'dist', 'codes', code.toLowerCase(), 'index.html');
  ok(fs.existsSync(f), code + ': built page exists (run npm run build first)');
  const h = fs.readFileSync(f, 'utf8');
  return {h, main: text(h.slice(h.indexOf('code-big')))};
};

const codes = new Set();
for (const c of mine) {
  ok(/^[PBCU][0-3][0-9A-F]{3}$/.test(c.code), c.code + ': code format');
  ok(!seen.has(c.code), c.code + ': not already in ' + seen.get(c.code));
  ok(!codes.has(c.code), c.code + ': listed once');
  codes.add(c.code);
  ok(['stop', 'soon', 'check'].includes(c.sev), c.code + ': severity');
  ok(Array.isArray(c.src) && c.src.length > 0, c.code + ': has sources');
  ok(c.causes.every(x => ['common', 'possible'].includes(x.how)), c.code + ': cause tags');
  ok(!/^[BCU][12]|^P1/.test(c.code), c.code + ': generic range, not a carmaker range');
  const {h, main} = page(c.code);
  ok(/Code title: SAE J2012 standard definition\./.test(h), c.code + ': names the code-title standard');
  if (c.sev === 'stop' || c.urgent_if) ok(/class="urg-first" role="alert"/.test(h), c.code + ': stop box shown');
  if (c.sys === 'Hybrid and EV' && c.sev !== 'check')
    ok(/red hybrid or EV (?:system )?warning tells you to stop/.test(main), c.code + ': hybrid stop wording');
  if (/Reductant|NOx Exceedence/.test(c.title)) ok(/countdown/.test(main), c.code + ': DEF countdown in the advice');
  if (/Oil Pressure/.test(c.title)) ok(/red oil pressure light/.test(main), c.code + ': oil pressure stop box');
  if (c.sys === 'Airbags and seat belts') ok(/airbags may not deploy in a crash/.test(main), c.code + ': airbag advice');
}

// The hybrid battery over-temperature code is stop level and says to get out and call 911.
{const {main} = page('P0A7E');
 ok(/Stop-driving signs:.*get everyone out.*call 911/.test(main), 'P0A7E: smoke or burning means get out and call 911');}
// The most-searched new code leads with its meaning, then the stop condition, in the search snippet.
{const {h} = page('P0A93');
 const meta = h.match(/<meta name="description" content="([^"]*)"/)[1];
 ok(/^P0A93 means/.test(meta) && meta.length <= 155, 'P0A93: meta leads with the meaning');}
// The code index lists the new codes.
{const idx = fs.readFileSync(path.join(root, 'dist', 'codes-index.js'), 'utf8');
 for (const c of mine) ok(idx.includes('"' + c.code + '"'), c.code + ': in the code search index');}

console.log('codes-generic-r4: ' + mine.length + ' codes, ' + n + ' checks passed');

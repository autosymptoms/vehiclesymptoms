// Carmaker-specific trouble codes (src/codes-oem/<group>.json): loading, validation, safety boxes and section HTML.
// Format: tools/codes-oem/FORMAT.md. build.js passes in its own helpers (h) so carmaker codes get exactly the same
// stop-driving boxes, urgency badge and "Can I keep driving?" defaults as generic codes.
'use strict';
const fs = require('fs');
const path = require('path');

// Group order is the order sections and index groups appear in. `label` is how a heading names the group when an
// entry lists more than three makes; `makes` is the usual list (shown on the code lookup page).
const GROUPS = {
  gm: {label: 'GM', name: 'GM', makes: ['Chevrolet', 'GMC', 'Buick', 'Cadillac', 'Pontiac', 'Saturn', 'Oldsmobile', 'Hummer']},
  ford: {label: 'Ford', name: 'Ford', makes: ['Ford', 'Lincoln', 'Mercury']},
  stellantis: {label: 'Chrysler, Dodge, Jeep and Ram', name: 'Chrysler, Dodge, Jeep, Ram', makes: ['Chrysler', 'Dodge', 'Jeep', 'Ram', 'Plymouth', 'Fiat']},
  toyota: {label: 'Toyota and Lexus', name: 'Toyota', makes: ['Toyota', 'Lexus', 'Scion']},
  honda: {label: 'Honda and Acura', name: 'Honda', makes: ['Honda', 'Acura']},
  nissan: {label: 'Nissan and Infiniti', name: 'Nissan', makes: ['Nissan', 'Infiniti']},
  'hyundai-kia': {label: 'Hyundai and Kia', name: 'Hyundai and Kia', makes: ['Hyundai', 'Kia', 'Genesis']},
};
const GROUP_IDS = Object.keys(GROUPS);
const SEVS = ['stop', 'soon', 'check'];
const CODE_RE = /^[PBCU][0-3][0-9A-F]{3}$/;
// AI-written content sites and parts-catalog lists are not sources (brief R4, a09 R2).
const BANNED_SRC = /(?:^|\.)(?:au7o\.io|cherishyourcar\.com|jhmbuttco\.com|slideshare\.net)$/i;
const FIELDS = new Set(['code', 'group', 'makes', 'title', 'plain', 'sys', 'sev', 'common', 'symptoms', 'causes', 'checks', 'fix', 'src',
  'drive', 'urgent_if', 'urgent_group', 'test_first', 'years', 'examples', 'related', 'meta', 'guide', 'needs_tech_review', 'notes']);

// Accept the names some writers use for the same fields.
function normalize(e) {
  const x = Object.assign({}, e);
  if (x.sources && !x.src) x.src = x.sources;
  if (x.tests && !x.checks) x.checks = x.tests;
  if (x.test && !x.checks) x.checks = Array.isArray(x.test) ? x.test : [x.test];
  if (x.repair && !x.fix) x.fix = x.repair;
  delete x.sources; delete x.tests; delete x.test; delete x.repair;
  if (typeof x.code === 'string') x.code = x.code.trim().toUpperCase();
  return x;
}

// Reads every src/codes-oem/*.json. Files starting with "_" (test fixtures such as _sample.json) are skipped unless
// samples is true. Each entry remembers its file for error messages.
function load(dir, {samples = false} = {}) {
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()) {
    if (f.startsWith('_') && !samples) continue;
    let rows;
    try { rows = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch (err) { throw new Error('src/codes-oem/' + f + ': not valid JSON: ' + err.message); }
    if (!Array.isArray(rows)) throw new Error('src/codes-oem/' + f + ': must be a JSON array');
    rows.forEach((r, i) => { const e = normalize(r); Object.defineProperty(e, '_where', {value: f + '[' + i + ']' + (e.code ? ' ' + e.code : '')}); Object.defineProperty(e, '_file', {value: f}); out.push(e); });
  }
  return out;
}

const isStr = v => typeof v === 'string' && v.trim().length > 0;
const isStrList = v => Array.isArray(v) && v.length > 0 && v.every(isStr);

// Returns a list of problems; the build stops if there are any.
function validate(entries, {knownMakes} = {}) {
  const errs = [], seen = new Map();
  for (const e of entries) {
    const w = e._where || e.code || '?', bad = m => errs.push(w + ': ' + m);
    for (const k of Object.keys(e)) if (!FIELDS.has(k)) bad('unknown field "' + k + '" (see tools/codes-oem/FORMAT.md)');
    if (!isStr(e.code) || !CODE_RE.test(e.code)) bad('code must look like P1456');
    if (!GROUPS[e.group]) bad('group must be one of ' + GROUP_IDS.join(', '));
    else if (e._file && !e._file.startsWith('_') && e._file !== e.group + '.json') bad('group "' + e.group + '" does not match file ' + e._file);
    if (!isStrList(e.makes)) bad('makes must list at least one make');
    else if (knownMakes) for (const m of e.makes) if (!knownMakes.has(m)) bad('unknown make "' + m + '": use the make names from src/deep (e.g. "Chevrolet", "Mercedes-Benz")');
    for (const k of ['title', 'plain', 'sys', 'fix']) if (!isStr(e[k])) bad(k + ' is required');
    if (!SEVS.includes(e.sev)) bad('sev must be stop, soon or check');
    if (!isStrList(e.symptoms)) bad('symptoms must list at least one sign');
    if (!isStrList(e.checks)) bad('checks must list at least one test');
    if (!Array.isArray(e.causes) || !e.causes.length || !e.causes.every(c => c && isStr(c.name) && (c.how === 'common' || c.how === 'possible'))) bad('causes must be [{name, how: "common"|"possible"}]');
    if (!isStrList(e.src)) bad('src must list at least one source URL');
    else for (const u of e.src) { let host = ''; try { const p = new URL(u); host = /^https?:$/.test(p.protocol) ? p.hostname : ''; } catch (_) {}
      if (!host) bad('source is not a web address: ' + u); else if (BANNED_SRC.test(host)) bad('source not allowed (AI-written or catalog list): ' + host); }
    for (const k of ['drive', 'urgent_if', 'test_first', 'meta', 'guide', 'urgent_group']) if (e[k] != null && !isStr(e[k])) bad(k + ' must be text');
    if (e.years != null && !isStr(e.years) && !(Array.isArray(e.years) && e.years.length === 2 && e.years.every(Number.isInteger) && e.years[0] <= e.years[1])) bad('years must be [first, last] (e.g. [1995, 2003]) or text');
    for (const k of ['examples', 'related']) if (e[k] != null && !(Array.isArray(e[k]) && e[k].every(isStr))) bad(k + ' must be a list of text');
    if (e.common != null && typeof e.common !== 'boolean') bad('common must be true or false');
    if (e.cost) bad('cost is not used for carmaker codes');
    if (e.meta && e.meta.length > 155) bad('meta is longer than 155 characters');
    const key = e.code + '|' + e.group, prev = seen.get(key);
    if (prev) { if (!e.years || !prev.years || yearsText(e.years) === yearsText(prev.years)) bad('appears twice in group ' + e.group + ' (give each a different "years")'); }
    else seen.set(key, e);
  }
  return errs;
}

// Content-based safety boxes. Code-number lists in build.js (OVERHEAT_CODES, FIRE_CODES, STOP_FIRST) describe generic
// meanings, so carmaker codes are matched on their own title and meaning instead.
const FIRE_RE = /\b(?:catalyst|catalytic|exhaust|particulate|dpf)\b[^.]*\b(?:over[- ]?temp\w*|overheat\w*|too hot)\b|\b(?:over[- ]?temp\w*|overheat\w*)\b[^.]*\b(?:catalyst|catalytic|exhaust gas|particulate)\b/i;
const OVERHEAT_RE = /\b(?:engine|coolant|cylinder head|head)\s+(?:over[- ]?temp\w*|overheat\w*)|\bengine (?:is )?overheating\b|\bcoolant (?:temperature|temp|level|pump|flow)\b|\bcooling fan\b|\b(?:electric )?water pump\b|\bcylinder head temperature\b|\bfail[- ]safe cooling\b/i;
const MISFIRE_RE = /\bmisfire\b/i;
// [1995, 2003] -> "1995–2003 models"; "1996-2005" -> "1996–2005 models"; other text is kept.
function yearsText(y) {
  if (Array.isArray(y)) return (y[0] === y[1] ? y[0] : y[0] + '–' + y[1]) + ' models';
  const t = String(y || '').trim();
  return /^\d{4}(?:\s*[-–]\s*\d{4})?$/.test(t) ? t.replace(/\s*[-–]\s*/, '–') + ' models' : t;
}
// "Brake Pressure Sensor Circuit (GM)" -> "Brake Pressure Sensor Circuit": the section already names the make.
const MAKE_SUFFIX = new RegExp('\\s*\\((?:' + ['GM', 'General Motors', 'Stellantis', 'FCA', 'Chrysler/Dodge/Jeep/Ram', 'Toyota/Lexus', 'Honda/Acura', 'Nissan/Infiniti', 'Hyundai/Kia']
  .concat(...Object.values(GROUPS).map(g => g.makes)).map(m => m.replace(/[/]/g, '\\s*/\\s*')).join('|') + ')\\)\\s*$', 'i');
const displayTitle = t => String(t).replace(MAKE_SUFFIX, '').trim();
function enrich(e, h) {
  e.title = displayTitle(e.title);
  if (e.years) e.years = yearsText(e.years);
  const s = h.codeSafety(e);
  if (s) { if (s.urgent_if && !e.urgent_if) e.urgent_if = s.urgent_if; if (s.drive && !e.drive) e.drive = s.drive; }
  if (!e.urgent_if) {
    const t = e.title + ' ' + e.plain;
    if (FIRE_RE.test(t)) { e.urgent_if = h.FIRE_IF; e.urgent_group = 'exhaust-fire'; }
    else if (OVERHEAT_RE.test(e.title) || /overheat/i.test(e.plain)) { e.urgent_if = h.OVERHEAT_IF; e.urgent_group = 'overheat-hot-cap'; }
    else if (MISFIRE_RE.test(e.title) && h.MISFIRE_IF) { e.urgent_if = h.MISFIRE_IF; e.urgent_group = 'misfire-flashing-cel'; }
  }
  if (h.isDEF(e) && e.drive && !/countdown|limit (?:your|its|the) speed|won't restart|not restart|derate/i.test(e.drive)) e.drive = e.drive.replace(/\s*$/, ' ') + h.DEF_LINE;
  return e;
}

const GORDER = g => GROUP_IDS.indexOf(g);
// Code -> its carmaker entries, in group order; the first entry of a group gets id make-<group>, later ones make-<group>-2…
function byCode(entries) {
  const m = new Map();
  for (const e of entries) { if (!m.has(e.code)) m.set(e.code, []); m.get(e.code).push(e); }
  for (const list of m.values()) {
    list.sort((a, b) => GORDER(a.group) - GORDER(b.group) || String(a.years || '').localeCompare(String(b.years || '')));
    const n = {};
    for (const e of list) { n[e.group] = (n[e.group] || 0) + 1; Object.defineProperty(e, 'anchor', {value: 'make-' + e.group + (n[e.group] > 1 ? '-' + n[e.group] : ''), configurable: true}); }
  }
  return m;
}

const andList = a => a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
// "Honda and Acura", "Ford, Lincoln and Mercury", or the group label ("GM") when an entry lists more than three makes.
const whoName = e => e.makes.length <= 3 ? andList(e.makes) : GROUPS[e.group].label;
const SEV_SHORT = {stop: ['Stop driving', 'high'], soon: ['Get it checked soon', 'med'], check: ['Book a check', 'info']};

// One make group's meaning: its own stop box, urgency, meaning, driving advice, signs, causes, tests, repair and sources.
// `generic` is true when it sits on a page that also has the standard (SAE) meaning.
function sectionHtml(e, h, {generic = false, only = false} = {}) {
  const x = h.escH, u = h.CURG[e.sev], sf = h.stopFirst(e);
  const drive = e.drive || h.defaultDrive(e);
  const otherwise = e.urgent_if ? (drive.split(/(?<=\.)\s+/).filter(s => !/flash|blink|shak|stall|overheat/i.test(s)).join(' ').replace(/^Otherwise,?\s+/i, '').replace(/^./, m => m.toUpperCase()) || 'If none of that applies and the car drives normally, drive gently and get it checked in the next few days.') : drive;
  const who = whoName(e);
  const head = generic ? `On ${x(who)} vehicles this code means: ${x(e.title)}` : only ? `${x(e.title)}` : `${x(who)}: ${x(e.title)}`;
  const names = [...new Set((e.src || []).filter(s => !h.WEAK_SRC.test(h.srcHost(s))).map(h.sourceName).filter(Boolean))];
  const testFirst = e.test_first || 'A shop should confirm the fault with a scan tool and a few tests before replacing parts. The code points to where to test, not to a confirmed failed part.';
  return `<section class="card csec oem-sec" id="${e.anchor}" data-group="${e.group}" data-makes="${x(e.makes.join('|'))}">
<div class="oem-who">${generic ? 'Carmaker meaning' : 'Meaning on'} · ${x(e.makes.join(', '))}${e.years ? ' · ' + x(e.years) : ''}</div>
<h2>${head}</h2>
${e.urgent_if ? `<div class="urg-first" role="alert"><b class="urg-first-h">Stop-driving signs:</b> ${x(e.urgent_if)} ${x(h.URG_ALSO)}</div>` : sf ? `<div class="urg-first" role="alert"><b class="urg-first-h">Stop driving:</b> ${x(sf)} ${x(h.URG_ALSO)}</div>` : ''}<div class="urg ${u[1]}"><b>How urgent?</b> ${e.urgent_if ? 'Otherwise: ' : ''}${x(u[0])}</div>
<h3>What it means</h3><p class="lead2">${x(e.plain)}</p>
<h3>Can I keep driving?</h3>${e.urgent_if ? `<p><b>${x(e.urgent_if)}</b></p><p>Otherwise: ${x(otherwise)}</p>` : `<p>${x(drive)}</p>`}
<h3>Signs you may notice</h3><ul class="dots">${e.symptoms.map(s => `<li>${x(s)}</li>`).join('')}</ul>
<h3>Possible causes</h3><p class="muted" style="margin:0 0 6px">Most likely first. Directions for testing, not confirmed failures.</p><ul class="causes2">${e.causes.map(c => `<li><span class="ctag ${c.how}">${c.how === 'common' ? 'Common' : 'Possible'}</span>${x(c.name)}</li>`).join('')}</ul>
<h3>What to test before replacing parts</h3><p>${x(testFirst)}</p><ol class="nums">${e.checks.map(s => `<li>${x(s)}</li>`).join('')}</ol>
<h3>Typical repair once the cause is confirmed</h3><p>${x(e.fix)}</p>
${e.examples && e.examples.length ? `<h3>Where it shows up</h3><ul class="dots">${e.examples.map(s => `<li>${x(s)}</li>`).join('')}</ul>` : ''}
<p class="lsrc">Code meaning: carmaker-specific definition, not the SAE standard. ${names.length ? 'Meaning, causes and advice compiled from: ' + names.map(x).join(' · ') + '.' : 'Causes and advice: general guidance, not yet checked against a published source.'} Carmakers sometimes change a code's meaning between model years; a dealer-level scanner shows the exact description for your car.</p>
</section>`;
}

// "Pick your make" jump list; each choice shows the meaning and how urgent it is.
function pickHtml(list, h) {
  const x = h.escH;
  return `<nav class="oem-pick" aria-label="Pick your make"><p class="oem-pick-h"><b>Pick your make:</b></p><div class="glist">${list.map(e => {const s = SEV_SHORT[e.sev];
    return `<a class="gcard" href="#${e.anchor}" data-group="${e.group}" data-makes="${x(e.makes.join('|'))}"><b>${x(e.makes.join(', '))}${e.years ? ' (' + x(e.years) + ')' : ''}</b><span>${x(e.title)}</span><span class="oem-sev ${e.urgent_if && e.sev !== 'stop' ? 'high' : s[1]}">${s[0]}${e.urgent_if && e.sev !== 'stop' ? ' · stop if warning signs' : ''}</span></a>`; }).join('')}</div></nav>`;
}

module.exports = {GROUPS, GROUP_IDS, SEVS, yearsText, displayTitle, normalize, load, validate, enrich, byCode, sectionHtml, pickHtml, whoName, andList, FIRE_RE, OVERHEAT_RE};

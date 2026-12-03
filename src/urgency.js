// One urgency scale for the whole site: vehicle problems, warning lights, trouble codes, symptom-guide results and roadside pages.
// The same four labels, the same order and the same colours everywhere. Loaded by build.js (Node) and, prepended to /guide.js,
// by every page in the browser (window.VS_URGENCY). Mapping rule: never lower anything. When a signal is unclear, map up.
(function(root,make){const U=make();if(typeof module==='object'&&module.exports)module.exports=U;if(root)root.VS_URGENCY=U})(typeof window!=='undefined'?window:null,function(){
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
// rank 0 is the most urgent. cls is the colour class used by .urg, .sev and .lsev (red, amber, blue, grey).
const LEVELS={
  stop:{key:'stop',rank:0,cls:'high',label:"Stop — don't drive it",means:"Pull over when it's safe and turn the engine off. Get help or a tow instead of driving on."},
  soon:{key:'soon',rank:1,cls:'med',label:'Get it checked soon',means:"Within the next few days, or sooner if the advice says so. Until then, drive only if you must, gently and close to home."},
  check:{key:'check',rank:2,cls:'info',label:'Book a check when convenient',means:"Usually not an emergency, but don't ignore it. Make an appointment."},
  self:{key:'self',rank:3,cls:'low',label:'Check it yourself first',means:"Start with the simple checks. If they don't sort it out, or it gets worse, get it checked."}
};
const ORDER=['stop','soon','check','self'];
const byRank=r=>LEVELS[ORDER[Math.max(0,Math.min(3,r))]];
// Guide results (stop/soon/check/diy), code pages (stop/soon/check), light pages (stop/soon/check/info) and the level keys themselves.
const ALIAS={stop:'stop',soon:'soon',check:'check',self:'self',diy:'self',info:'self'};
function level(k){const l=LEVELS[ALIAS[k]];if(!l)throw new Error('Unknown urgency: '+k);return l}

// ---- Vehicle problems ----
// An issue's `sev` (high/med/low) says how serious the problem is, not how soon to act. The label adds the explicit signals:
//  1. A high-severity issue whose first instruction is to stop (the old "Stop now" rule) stays at the top level.
//  2. A do-not-drive or park-outside recall warning in the title or advice goes to the top level, whatever its sev.
//  3. Otherwise: high -> Get it checked soon, med -> Book a check when convenient, low -> Check it yourself first
//     (the same rank each had before: Stop soon, Get checked, Monitor).
const STOP_FIRST=/\b(?:pull over|stop driving|don['’]?t drive|do not drive|turn (?:the engine|it) off|turn off the engine|shut (?:the engine|it) off|have it towed|don['’]?t start|do not start)\b/i;
const DND_TITLE=/\bdo[- ]not[- ]drive\b|\bdon['’]t drive\b|\bpark (?:it )?(?:outside|outdoors)\b/i;
const DND_NEXT=[
  /\bis open,? (?:don['’]t|do not) drive\b/i,                                   // "If this recall is open, don't drive the vehicle"
  /\b(?:don['’]t|do not) drive (?:it|the (?:car|vehicle|van|truck|SUV)) until the (?:free )?(?:recall|repair)/i,
  /\bpark(?:ed)? (?:it |the (?:car|vehicle|truck|van|SUV) )?(?:outside|outdoors)\b[^.;]*\buntil\b/i, // "Park outside ... until the recall repair is done"
  /\buntil\b[^.;]*,\s*park (?:it )?(?:outside|outdoors)\b/i,                    // "Until it's done, park outside"
  /\btold owners to park (?:it )?(?:outside|outdoors)\b/i
];
const firstSentence=t=>String(t||'').split(/(?<=[.!])\s/)[0];
function issueSignals(i){
  const stopFirst=i.sev==='high'&&STOP_FIRST.test(firstSentence(i.next));
  const doNotDrive=DND_TITLE.test(String(i.t||''))||DND_NEXT.some(r=>r.test(String(i.next||'')));
  return {stopFirst,doNotDrive};
}
function forIssue(i){const s=issueSignals(i);
  if(s.stopFirst||s.doNotDrive)return LEVELS.stop;
  return i.sev==='high'?LEVELS.soon:i.sev==='med'?LEVELS.check:LEVELS.self}

// ---- Warning lights ----
// A light has a level (sev: stop/soon/check/info) and may carry its own colour class (sevClass) and its own exact step
// (sevLabel, e.g. "Buckle up now"). The level is the more urgent of the two, so a red-styled light never turns amber.
// The badge shows the light's exact step when it has one, otherwise the scale label, always in the level's colour.
const CLS_RANK={high:0,med:1,info:2,low:3};
function forLight(l){const a=level(l.sev).rank,b=l.sevClass!=null&&CLS_RANK[l.sevClass]!=null?CLS_RANK[l.sevClass]:3;
  const lv=byRank(Math.min(a,b));
  // Green and blue lights that only say a system is on (high beams, cruise control) have nothing to check: say so.
  const text=l.sevLabel||(lv.key==='self'&&(l.color==='green'||l.color==='blue')?'Information only':lv.label);
  return {level:lv,text,cls:lv.cls}}

// ---- Roadside pages ----
// These pages are about what to do on the road, so they keep their own words ("Act now"), mapped onto the scale's colours.
const ROADSIDE={stop:{text:'Act now',level:LEVELS.stop},soon:{text:'Act soon',level:LEVELS.soon},info:{text:'Good to know',level:LEVELS.check}};
function forRoadside(d){const r=ROADSIDE[d];if(!r)throw new Error('Unknown roadside danger: '+d);return r}

// ---- The "What the labels mean" explainer: one line per level, short enough for a phone. ----
function keyHtml(opts){opts=opts||{};
  return `<details class="ukey"${opts.id?` id="${esc(opts.id)}"`:''}><summary>What the labels mean</summary>`+
    `<p class="ukey-lead">How soon to act if your car has this problem. We can't see your car, so no label is a promise that it's safe to drive.</p>`+
    `<ul>${ORDER.map(k=>`<li><span class="ukey-b urg ${LEVELS[k].cls}">${esc(LEVELS[k].label)}</span> ${esc(LEVELS[k].means)}</li>`).join('')}</ul>`+
    (opts.lights?`<p class="ukey-lead">Some lights show their exact first step instead, in the same color.</p>`:'')+
    `</details>`}

return {LEVELS,ORDER,level,byRank,forIssue,issueSignals,forLight,forRoadside,ROADSIDE,keyHtml,STOP_FIRST,
  labels:ORDER.map(k=>LEVELS[k].label)};
});

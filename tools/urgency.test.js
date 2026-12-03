// One urgency scale (src/urgency.js). Run after a build: node tools/urgency.test.js
// 1. Nothing is less urgent than before the shared scale: the old labels are rebuilt here from the same data, and every item
//    that was at the top level before (vehicle "Stop now", guide/code/light/roadside "stop", red-styled light badges) is
//    still at the top level. No item drops a rank.
// 2. Every badge on the built site carries a label (no blanks, no old wording), with the colour of its level.
// 3. The "What the labels mean" explainer is on every page type that shows badges.
const fs=require('fs'),path=require('path'),assert=require('assert');
const ROOT=path.join(__dirname,'..'),D=p=>path.join(ROOT,'dist',p);
const U=require('../src/urgency.js');
let checks=0;const ok=(c,m)=>{checks++;assert.ok(c,m)};

// ---- the scale itself ----
ok(U.ORDER.join()==='stop,soon,check,self','four levels, most urgent first');
const LABELS=new Set(U.labels);ok(LABELS.size===4&&U.labels.every(l=>l&&l.length<=30),'four short, distinct labels');
for(const k of U.ORDER)ok(U.LEVELS[k].means&&U.LEVELS[k].means.split(/(?<=\.)\s/).length<=2,k+': one plain line of meaning');
ok(new Set(U.ORDER.map(k=>U.LEVELS[k].cls)).size===4,'each level has its own colour class');

// ---- old labels, rebuilt from the code that was replaced ----
const OLD_STOP_FIRST=/\b(?:pull over|stop driving|don['’]?t drive|do not drive|turn (?:the engine|it) off|turn off the engine|shut (?:the engine|it) off|have it towed|don['’]?t start|do not start)\b/i;
const oldIssueRank=i=>i.sev==='high'&&OLD_STOP_FIRST.test(String(i.next||'').split(/(?<=[.!])\s/)[0])?0:({high:1,med:2,low:3})[i.sev]; // Stop now / Stop soon / Get checked / Monitor
const OLD_LSEV={stop:'high',soon:'med',check:'info',info:'low'},CLS_RANK={high:0,med:1,info:2,low:3};
const oldLightRank=l=>CLS_RANK[l.sevClass||OLD_LSEV[l.sev]];
const SEV_RANK={stop:0,soon:1,check:2,diy:3,info:3};

// ---- vehicle problems (built data, after reviewed instructions are applied) ----
const vdir=D('data/v');ok(fs.existsSync(vdir),'run npm run build first');
let nIssues=0,nTop=0,raised=0;
for(const f of fs.readdirSync(vdir)){for(const i of JSON.parse(fs.readFileSync(path.join(vdir,f),'utf8')).issues){
  const before=oldIssueRank(i),after=U.forIssue(i);nIssues++;
  ok(after&&LABELS.has(after.label),f+': '+i.t+': has a scale label');
  ok(after.rank<=before,f+': '+i.t+': not lowered (rank '+before+' -> '+after.rank+')');
  if(before===0){nTop++;ok(after.rank===0,f+': '+i.t+': was "Stop now", must stay at the top level')}
  if(after.rank<before)raised++;
  // A do-not-drive recall warning in the title is always at the top level.
  if(/\bdo[- ]not[- ]drive\b/i.test(i.t))ok(after.rank===0,f+': '+i.t+': do-not-drive recall at the top level');
}}
ok(nIssues>10000&&nTop>1000,'vehicle data loaded ('+nIssues+' issues, '+nTop+' were Stop now)');

// ---- symptom guides ----
let nRes=0;
for(const f of fs.readdirSync(path.join(ROOT,'src/journeys')).filter(f=>f.endsWith('.json'))){const j=JSON.parse(fs.readFileSync(path.join(ROOT,'src/journeys',f),'utf8'));
  for(const [id,n] of Object.entries(j.nodes))if(n.result){nRes++;const u=U.level(n.result.urgency);
    ok(LABELS.has(u.label)&&u.rank<=SEV_RANK[n.result.urgency],f+' '+id+': guide result keeps its level');
    if(n.result.urgency==='stop')ok(u.rank===0,f+' '+id+': stop stays at the top level')}}
ok(nRes>500,'guide results loaded');

// ---- trouble codes ----
const codes=new Map();for(const f of fs.readdirSync(path.join(ROOT,'src/codes')).filter(f=>f.endsWith('.json')).sort())
  for(const c of JSON.parse(fs.readFileSync(path.join(ROOT,'src/codes',f),'utf8')))if(!codes.has(c.code))codes.set(c.code,c);
for(const c of codes.values()){const u=U.level(c.sev);ok(u.rank<=SEV_RANK[c.sev],c.code+': code keeps its level');
  const h=fs.readFileSync(D('codes/'+c.code.toLowerCase()+'/index.html'),'utf8');
  const m=h.match(/<div class="urg (\w+)"><b>How urgent\?<\/b> (?:Otherwise: )?([^<]+)<\/div>/);
  ok(m&&m[1]===u.cls&&m[2].replace(/&#39;/g,"'")===u.label,c.code+': page badge is "'+u.label+'" ('+(m&&m.slice(1).join(' / '))+')');
  if(c.sev==='stop')ok(u.rank===0&&m[1]==='high',c.code+': stop code stays at the top level');
  ok(/class="ukey"/.test(h),c.code+': label explainer on the page')}

// ---- warning lights ----
const LIGHTS=require('../src/lights.js');
const hub=fs.readFileSync(D('warning-lights/index.html'),'utf8');ok(/class="ukey"/.test(hub),'lights hub has the explainer');
for(const l of LIGHTS){const u=U.forLight(l),before=oldLightRank(l);
  ok(u.text&&u.level.rank<=before&&u.level.rank<=SEV_RANK[l.sev],l.id+': light not lowered');
  if(before===0||l.sev==='stop')ok(u.level.rank===0&&u.cls==='high',l.id+': top-level light stays red');
  if(!l.sevLabel)ok(LABELS.has(u.text)||(u.text==='Information only'&&u.level.key==='self'&&/green|blue/.test(l.color)),l.id+': scale label');
  const h=fs.readFileSync(D('warning-lights/'+l.id+'/index.html'),'utf8');
  ok(h.includes(`<div class="urg ${u.cls}"><b>How urgent?</b>`),l.id+': urgency box in its level colour');
  ok(/class="ukey"/.test(h),l.id+': label explainer on the page');
  const esc=t=>t.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  ok(hub.includes(`<span class="lsev ${u.cls}">${esc(u.text)}</span>`)||/lsev lq/.test(hub)&&l.id==='check-engine-light',l.id+': hub card badge matches');
}

// ---- roadside ----
for(const f of fs.readdirSync(path.join(ROOT,'src/roadside')).filter(f=>f.endsWith('.json')&&f[0]!=='_')){const r=JSON.parse(fs.readFileSync(path.join(ROOT,'src/roadside',f),'utf8'));
  const m=U.forRoadside(r.danger);ok(m.text&&m.level.rank<=({stop:0,soon:1,info:2})[r.danger],f+': roadside level kept');if(r.danger==='stop')ok(m.level.rank===0,f+': stays top')}

// ---- built pages: every badge has a label from the scale; no old wording left ----
const OLD=[/>Stop now</,/>Stop soon</,/>Get checked</,/>Monitor</,/>Check it when you can</,/>Stop driving as soon as it(?:'|&#39;|’)s safe(?:\. This can cause damage or be unsafe\.)?</,/Pull over before you read this/,/Stop and get help right away:/];
const htmlFiles=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,e.name);if(e.isDirectory())walk(p);else if(e.name==='index.html')htmlFiles.push(p)}})(D(''));
let badges=0;
for(const f of htmlFiles){const h=fs.readFileSync(f,'utf8');
  for(const re of OLD)ok(!re.test(h),path.relative(D(''),f)+': old wording '+re);
  for(const m of h.matchAll(/<span class="sev (\w+)">([^<]*)<\/span>/g)){badges++;const t=m[2].replace(/&#39;/g,"'");
    ok(LABELS.has(t),path.relative(D(''),f)+': vehicle badge "'+t+'" is a scale label');
    ok(U.ORDER.some(k=>U.LEVELS[k].cls===m[1]&&U.LEVELS[k].label===t),path.relative(D(''),f)+': badge colour matches its label')}
  for(const m of h.matchAll(/<span class="urg (\w+)"><span class="sr-only">\. How urgent: <\/span>([^<]*)<\/span>/g)){badges++;
    ok(U.ORDER.some(k=>U.LEVELS[k].cls===m[1]&&U.LEVELS[k].label===m[2].replace(/&#39;/g,"'")),path.relative(D(''),f)+': guide outcome badge "'+m[2]+'"')}
}
ok(badges>5000,'badges found on built pages ('+badges+')');

// ---- the examples from the audit ----
{const h=fs.readFileSync(D('vehicles/toyota-camry/2012/index.html'),'utf8');
 const card=h.split('<div class="issue"').find(x=>/Water leak onto airbag control module \(recall\)<\/h3>/.test(x));
 ok(card&&/<span class="sev med">Get it checked soon<\/span>/.test(card),'2012 Camry airbag-module recall reads "Get it checked soon", not "Stop soon"');
 ok(/class="ukey" id="ukey"/.test(h),'vehicle year page has the explainer above the problem list');
 const order=[...h.matchAll(/<span class="sev (\w+)">/g)].map(m=>({high:0,med:1,info:2,low:3})[m[1]]);
 ok(order.every((r,k)=>!k||order[k-1]<=r),'vehicle problems listed most urgent first')}
{const g=fs.readFileSync(D('symptoms/car-wont-start/index.html'),'utf8');
 ok(g.includes('Driving right now? Pull over somewhere safe before you read on.'),'guide opener asks "Driving right now?"');
 ok(/class="ukey"/.test(g),'guide page has the explainer')}
// The guide script ships the scale, so badges drawn in the browser use the same words.
ok(fs.readFileSync(D('guide.js'),'utf8').startsWith(fs.readFileSync(path.join(ROOT,'src/urgency.js'),'utf8')),'/guide.js starts with the shared scale');

console.log('PASS urgency scale: '+checks+' checks; '+nIssues+' vehicle issues ('+nTop+' Stop now kept at the top, '+raised+' raised), '+nRes+' guide results, '+codes.size+' codes, '+LIGHTS.length+' lights, '+badges+' badges on '+htmlFiles.length+' pages.');

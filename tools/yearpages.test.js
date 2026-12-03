// Vehicle year pages (r4, Dec 2026): documented recalls written into the page, a summary specific to each model year,
// and titles/H1s that name the car instead of "your" problems.
// Part 1 runs src/app.js on the real vehicle data (no build needed). Part 2 checks the built pages in dist/ when present.
// Run: node tools/yearpages.test.js
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{test}=require('node:test');
const {JSDOM}=require('jsdom');
const ROOT=path.join(__dirname,'..'),SRC=p=>path.join(ROOT,'src',p),DIST=p=>path.join(ROOT,'dist',p);

// The vehicle data as build.js assembles it (vehicles.js + batches, deep files override by id, not-sold years).
function vehicles(){
  const w={};const files=['vehicles.js',...fs.readdirSync(SRC('batches')).filter(f=>/^batch\d+\.js$/.test(f)).map(f=>'batches/'+f)];
  for(const f of files)new Function('window',fs.readFileSync(SRC(f),'utf8'))(w);
  const V=w.VEHICLES;
  for(const f of fs.readdirSync(SRC('deep')).filter(f=>f.endsWith('.json'))){const d=JSON.parse(fs.readFileSync(SRC('deep/'+f),'utf8'));const k=V.findIndex(v=>v.id===d.id);if(k>=0)V[k]=d;else V.push(d)}
  const G=JSON.parse(fs.readFileSync(SRC('gaps.json'),'utf8'));for(const v of V)if(G[v.id])v.gaps=G[v.id];
  return V;
}
let W;
function site(){if(W)return W;
  const js=['window.GUIDE_INDEX=[];window.GUIDE_LINKS={not:[],order:[],guides:{}};',...['urgency.js','guide.js','powertrain.js','app.js'].map(f=>fs.readFileSync(SRC(f),'utf8'))];
  const dom=new JSDOM('<!DOCTYPE html><html><body><div id="vehicleView"></div>'+js.map(s=>'<script>'+s.replace(/<\/script/g,'<\\/script')+'</script>').join('')+'</body></html>',
    {runScripts:'dangerously',url:'https://www.vehiclesymptoms.com/vehicles/x/',beforeParse(w){w.VEHICLES=vehicles();w.fetch=()=>new Promise(()=>{});w.scrollTo=()=>{};w.HTMLElement.prototype.scrollIntoView=()=>{}}});
  W=dom.window;return W}
const veh=id=>site().VEHICLES.find(v=>v.id===id);
const render=(id,y)=>{const w=site();w.eval("state.q='';state.tab='All'");w.renderVehicle(veh(id),y||null);return w.document.getElementById('vehicleView')};
const sold=(v,y)=>y>=v.years[0]&&y<=v.years[1]&&!(v.gaps||[]).some(g=>y>=g[0]&&y<=g[1]);

test('documented recalls follow the model-year scope written next to the campaign number',()=>{
  const w=site(),ids=(id,y)=>w.docRecalls(veh(id),y).map(r=>r.d);
  // "Check your VIN for recall 26V-332 and, on 2020–2022 models, recall 24V-064" (Honda CR-V 2017–2022 issue)
  const cr=veh('honda-cr-v').issues.find(i=>/24V-064/.test(i.next||'')&&/26V-332/.test(i.next||''));
  if(cr){assert.ok(ids('honda-cr-v',2018).includes('26V-332'));assert.ok(!ids('honda-cr-v',2018).includes('24V-064'));assert.ok(ids('honda-cr-v',2021).includes('24V-064'))}
  // "GM recalls 02V-070 (1996-1997) and 04V-036 (1998-2001)" (Chevrolet Cavalier)
  assert.ok(ids('chevrolet-cavalier',1997).includes('02V-070'));assert.ok(!ids('chevrolet-cavalier',1997).includes('04V-036'));
  assert.ok(ids('chevrolet-cavalier',1999).includes('04V-036'));assert.ok(!ids('chevrolet-cavalier',1999).includes('02V-070'));
  // A campaign named in "why" counts too ("Recall 25V-859 covers 2016-2020 ILX").
  assert.ok(ids('acura-ilx',2016).includes('25V-859'));
  // The build's rid list (from titles, next steps and NHTSA links) doesn't bring back a number the text scopes elsewhere.
  const t={issues:[{y:[2017,2022],t:'Airbag (recall)',why:'',next:'Check your VIN for recall 26V-332 and, on 2020–2022 models, recall 24V-064.',rid:['26V332','24V064','25V100']}],engines:[]};
  assert.deepEqual([...w.docRecalls(t,2018).map(r=>r.d)],['26V-332','25V-100']);assert.deepEqual([...w.docRecalls(t,2021).map(r=>r.d)].sort(),['24V-064','25V-100','26V-332']);
  // A calendar date next to a number is not a model-year scope ("in November 2026 ... recall 26V-733").
  const bmw=veh('bmw-x5').issues.find(i=>/26V-733/.test(i.why+i.next));if(bmw)assert.ok(ids('bmw-x5',bmw.y[0]).includes('26V-733'));
});

test('year page HTML lists documented recalls with NHTSA links and the VIN check, never "checking NHTSA" alone',()=>{
  const el=render('honda-cr-v',2018),box=el.querySelector('#nhtsa');
  assert.doesNotMatch(el.innerHTML,/checking NHTSA|Checking the NHTSA/i);
  const links=[...box.querySelectorAll('.rc-list a[href^="https://www.nhtsa.gov/recalls?nhtsaId="]')];
  assert.ok(links.length>0,'no campaign links');
  for(const a of links)assert.match(a.textContent,/^NHTSA \d{2}[VECT]-\d{3} ↗$/);
  assert.ok([...box.querySelectorAll('a')].some(a=>a.dataset.ev==='recall_check'),'VIN check link missing');
  // Each campaign row links to its problem card on the same page.
  for(const a of box.querySelectorAll('.rc-list a[data-iss]'))assert.ok(el.querySelector(a.getAttribute('href')),a.getAttribute('href'));
  assert.equal(el.querySelector('#recTile .tv').textContent,String(links.length));
  assert.match(el.querySelector('#vsumRec').textContent,new RegExp('^Safety recalls: '+links.length+' campaigns? named'));
  // A problem marked as a recall without a campaign number in our notes is still listed, never "none".
  const c=render('toyota-camry',2012),cb=c.querySelector('#nhtsa');
  assert.match(cb.textContent,/marked as a recall/);assert.ok(cb.querySelector('.rc-noid a[data-iss]'));
  assert.doesNotMatch(cb.textContent+c.querySelector('#vsumRec').textContent,/haven’t listed any|none listed/);
  assert.equal(c.querySelector('#recTile .tv').textContent,String(cb.querySelectorAll('.rc-list li').length));
});

test('a year with no documented recall never says "no recalls"',()=>{
  const w=site();let found=null;
  for(const v of w.VEHICLES){for(let y=v.years[0];y<=v.years[1]&&!found;y++)if(sold(v,y)&&v.issues.some(i=>w.issueInYear(v,i,y))&&!w.docRecalls(v,y).length&&!w.recallNoId(v,y,v.issues.filter(i=>w.issueInYear(v,i,y))).length)found=[v.id,y];if(found)break}
  assert.ok(found,'expected at least one year with problems but no documented recall');
  const el=render(...found),t=el.querySelector('#nhtsa').textContent+' '+el.querySelector('#vsumRec').textContent+' '+el.querySelector('#recTile').textContent;
  assert.match(t,/haven’t listed any recall campaigns/);assert.match(t,/doesn’t mean there are none/);
  assert.doesNotMatch(t,/\bno (?:safety )?recalls\b|\b0 recalls?\b/i);
  assert.equal(el.querySelector('#recTile .tv').textContent,'—');
});

test('title-style H1 names the car, not "your" problems',()=>{
  const el=render('toyota-camry',2012);
  assert.equal(el.querySelector('h1').textContent,'2012 Toyota Camry: known problems and recalls');
  assert.doesNotMatch(el.innerHTML,/\bYour 2012|for your 2012/);
  assert.match(el.textContent,/Problems reported on the 2012 Toyota Camry/);
  assert.equal(render('toyota-camry').querySelector('h1').textContent,'Toyota Camry: known problems and recalls');
});

test('year summaries are built from that year\'s data and differ from the neighbouring years',()=>{
  const w=site(),f=w.yearFacts(veh('toyota-camry'),2012),s=w.yearSummaryText(f);
  assert.ok(s.length>=2&&s.length<=4,s.join(' | '));
  // Every engine named is one the data lists for 2012, and every quoted problem title is a 2012 problem.
  for(const m of s.join(' ').matchAll(/“([^”]+)”/g))assert.ok(f.list.some(i=>i.t===m[1]),'not a 2012 problem: '+m[1]);
  for(const e of f.engines)assert.ok(e.y[0]<=2012&&e.y[1]>=2012);
  assert.match(s[0],/^Engines? listed for the 2012 Camry: /);
  // Across every model, adjacent years with different data get different summaries.
  let pairs=0,diff=0,same=0;const norm=t=>t.replace(/\b(?:19|20)\d{2}\b/g,'#');
  for(const v of w.VEHICLES){let prev=null;for(let y=v.years[0];y<=v.years[1];y++){if(!sold(v,y))continue;
    const ff=w.yearFacts(v,y),txt=w.yearSummaryText(ff).join(' ');assert.ok(!/undefined|NaN|\[object/.test(txt),v.id+' '+y+': '+txt);
    if(prev){pairs++;const sameData=prev.f.list.map(i=>i.t).join('|')===ff.list.map(i=>i.t).join('|')&&prev.f.engines.map(e=>e.k).join()===ff.engines.map(e=>e.k).join()&&prev.f.recalls.map(r=>r.q).join()===ff.recalls.map(r=>r.q).join();
      if(!sameData){if(norm(prev.txt)!==norm(txt))diff++;else{same++;if(same<4)console.log('same summary, different data:',v.id,y)}}}
    prev={f:ff,txt}}}
  assert.ok(pairs>5000,'pairs '+pairs);assert.equal(same,0,same+' adjacent pairs with different data share a summary');
});

test('an unconditional do-not-drive instruction from a recall problem is quoted word for word in the summary',()=>{
  const w=site();let n=0;
  for(const v of w.VEHICLES)for(let y=v.years[0];y<=v.years[1];y++){if(!sold(v,y))continue;const f=w.yearFacts(v,y);
    for(const x of [f.stop,f.park].filter(Boolean)){n++;assert.ok((x.i.next+' '+x.i.why).includes(x.s),v.id+' '+y);assert.doesNotMatch(x.s,/^(?:if|when)\b/i)}
    if(f.stop){assert.doesNotMatch(f.stop.s,/\b(?:if|when|unless)\b/i,v.id+' '+y);assert.ok(w.yearSummaryText(f).join(' ').includes(f.stop.s.trim()),v.id+' '+y)}}
  assert.ok(n>0);
});

// ---- Built site ----
const built=fs.existsSync(DIST('vehicles/toyota-camry/2012/index.html'));
test('built year pages: titles, H1, descriptions, static recalls, breadcrumbs, canonical',{skip:!built&&'no dist/ (run npm run build)'},()=>{
  const titles=new Map();let n=0,long=0;
  for(const id of fs.readdirSync(DIST('vehicles'))){const dir=DIST('vehicles/'+id);if(!fs.statSync(dir).isDirectory())continue;
    for(const y of fs.readdirSync(dir).filter(x=>/^\d{4}$/.test(x))){const f=path.join(dir,y,'index.html');if(!fs.existsSync(f))continue;const h=fs.readFileSync(f,'utf8');
      if(/http-equiv="refresh"/.test(h))continue;n++;
      const t=(h.match(/<title>([^<]*)<\/title>/)||[])[1]||'';assert.ok(t.startsWith(y+' '),f+': '+t);assert.doesNotMatch(t,/\bYour\b/);
      if(t.length>60)long++;
      if(!/name="robots" content="noindex"/.test(h)){assert.ok(!titles.has(t),'duplicate title '+t+' '+titles.get(t)+' '+f);titles.set(t,f)}
      const h1=(h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)||[])[1]||'';assert.doesNotMatch(h1,/\bYour\b/,f);assert.match(h1.replace(/<[^>]+>/g,''),/^\d{4} .+: known problems and recalls$/,f);
      assert.doesNotMatch(h,/checking NHTSA…|Checking the NHTSA recall database/,f);
      assert.match(h,/<div class="livebox" id="nhtsa"><b>Safety recalls for the /,f);
      assert.match(h,/<link rel="canonical" href="https:\/\/www\.vehiclesymptoms\.com\/vehicles\/[a-z0-9-]+\/\d{4}\/">/,f);
      assert.match(h,/"@type":"BreadcrumbList"/,f);
      assert.doesNotMatch(h,/"@type":"(?:Product|Review|AggregateRating|FAQPage|HowTo)"/,f);
    }}
  assert.ok(n>7000,'year pages '+n);assert.ok(long/n<0.1,long+' of '+n+' titles over 60 characters');
  const camry=fs.readFileSync(DIST('vehicles/toyota-camry/2012/index.html'),'utf8');
  assert.match(camry,/<title>2012 Toyota Camry: Known Problems and Recalls<\/title>/);
  assert.match(fs.readFileSync(DIST('vehicles/honda-cr-v/2018/index.html'),'utf8'),/class="rc-list"><li><a href="https:\/\/www\.nhtsa\.gov\/recalls\?nhtsaId=\d{2}V\d{3}"/);
  assert.match(camry,/class="rc-list(?: rc-noid)?"><li><a href="(?:#iss-\d+|https:\/\/www\.nhtsa\.gov\/recalls\?nhtsaId=\d{2}V\d{3})"/);
  assert.match(camry,/<p class="sub" id="ysum">Engines? listed for the 2012 Camry/);
  const d=(camry.match(/<meta name="description" content="([^"]*)"/)||[])[1];assert.match(d,/^2012 Toyota Camry: \d+ known problems/);assert.ok(d.length<=155);
});

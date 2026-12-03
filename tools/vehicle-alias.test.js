// Checks that other names owners use for a model ("aka" in src/deep/<id>.json) find that model in search,
// and that adding them doesn't change what the real names find.
// Run: node tools/vehicle-alias.test.js
const fs=require('fs'),assert=require('assert');
const src=fs.readFileSync(__dirname+'/../src/app.js','utf8');
const start=src.indexOf('const norm=t=>'),end=src.indexOf('function soldY(');
if(start<0||end<0)throw new Error('findVehicle block not found in src/app.js');
const make=V=>new Function('V',src.slice(start,end)+'\nreturn findVehicle;')(V);
const V=[
  {id:'chevrolet-tracker',make:'Chevrolet',model:'Tracker',years:[1996,2004],aka:['Geo Tracker']},
  {id:'mercedes-benz-sprinter',make:'Mercedes-Benz',model:'Sprinter',years:[2003,2024],aka:['Dodge Sprinter','Freightliner Sprinter']},
  {id:'ram-1500',make:'Ram',model:'1500',years:[1996,2026],aka:['Ram 1500 Classic']},
  {id:'gmc-yukon',make:'GMC',model:'Yukon',years:[1996,2026],aka:['Yukon XL']},
  {id:'dodge-neon',make:'Dodge',model:'Neon',years:[1996,2005]},
];
const find=make(V);
const id=q=>{const r=find(q);return r?r.vehicle.id:null};
const cases=[
  ['geo tracker wont start','chevrolet-tracker'],
  ['2006 dodge sprinter check engine light','mercedes-benz-sprinter'],
  ['freightliner sprinter limp mode','mercedes-benz-sprinter'],
  ['ram 1500 classic hemi tick','ram-1500'],
  ['yukon xl shakes at 70','gmc-yukon'],
  ['mercedes sprinter','mercedes-benz-sprinter'],
  ['2004 dodge neon head gasket','dodge-neon'],
  ['tracker light on',null], // "tracker" alone stays ambiguous, as before
];
let fail=0;
for(const [q,want] of cases){const got=id(q);if(got!==want){fail++;console.log('FAIL',JSON.stringify(q),'got',got,'want',want)}}
// Every alias in the real data must be a non-empty string that isn't the model's own name.
for(const f of fs.readdirSync(__dirname+'/../src/deep')){const d=JSON.parse(fs.readFileSync(__dirname+'/../src/deep/'+f,'utf8'));
  if(d.aka===undefined)continue;
  try{assert(Array.isArray(d.aka)&&d.aka.every(a=>typeof a==='string'&&a.trim()),'aka must be a list of names');
    for(const a of d.aka)assert(a.toLowerCase()!==(d.make+' '+d.model).toLowerCase(),'alias repeats the real name: '+a)}
  catch(e){fail++;console.log('FAIL',f,e.message)}}
console.log(fail?fail+' failed':'vehicle-alias: '+cases.length+' cases PASS');
process.exit(fail?1:0);

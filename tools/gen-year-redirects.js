// Not-sold model years (src/gaps.json, and a few years past either end of a model's range) have no page.
// Old links to them, e.g. /vehicles/jeep-cherokee/2012/, redirect to the model page instead of a 404.
// Run: node tools/gen-year-redirects.js   (rewrites the generated part of vercel.json; regression.js checks it is current)
const fs=require('fs'),path=require('path');
const R=path.join(__dirname,'..'),G=JSON.parse(fs.readFileSync(path.join(R,'src/gaps.json'),'utf8'));
function rules(){const out=[];
  for(const f of fs.readdirSync(path.join(R,'src/deep')).sort()){const d=JSON.parse(fs.readFileSync(path.join(R,'src/deep',f),'utf8'));
    const [a,b]=d.years,ys=new Set();
    for(const g of (G[d.id]||[]))for(let y=g[0];y<=g[1];y++)ys.add(y);
    for(let y=Math.max(1996,a-3);y<a;y++)ys.add(y);for(let y=b+1;y<=2027;y++)ys.add(y);
    if(ys.size)out.push({source:`/vehicles/${d.id}/:year(${[...ys].sort().join('|')})/`,destination:`/vehicles/${d.id}/`,permanent:true});}
  return out}
const isGen=r=>/^\/vehicles\/[a-z0-9-]+\/:year\(/.test(r.source);
function apply(vj){vj.redirects=(vj.redirects||[]).filter(r=>!isGen(r)).concat(rules());return vj}
module.exports={rules,isGen,apply};
if(require.main===module){const p=path.join(R,'vercel.json'),vj=apply(JSON.parse(fs.readFileSync(p,'utf8')));fs.writeFileSync(p,JSON.stringify(vj,null,2)+'\n');console.log('year redirects:',vj.redirects.filter(isGen).length)}

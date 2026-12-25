/* Only dated public HTTP labels can contribute a local observation.
   The Radar directory supplies context and never classifies a request. */
const robotWatchGuide=(()=>{
  const own='CoolCode checks',others='All other published names';
  const featured=['ShapBot','GPTBot','OAI-SearchBot','ChatGPT-User','Googlebot'];
  const dayMs=86400000;
  const stamp=ms=>new Date(ms).toISOString().slice(0,10);
  const date=d=>typeof d==='string'&&Number.isFinite(Date.parse(d))&&stamp(Date.parse(d))===d;
  function index(data){
    const families=new Map(),calendar=new Map();
    for(const day of data?.days||[])calendar.set(day.day,{...day,rows:[]});
    for(const r of data?.rows||[]){
      calendar.get(r.day).rows.push(r);
      if(!families.has(r.family))families.set(r.family,[]);
      families.get(r.family).push(r);
    }
    for(const list of families.values())list.sort((a,b)=>a.day.localeCompare(b.day));
    const names=[...families.keys()].filter(name=>name!==own).sort();
    return {families,calendar,names,first:data?.first,last:data?.last,release:data?.release};
  }
  function total(rows){
    if(!rows.length)return null;
    return {
      requests:rows.reduce((sum,r)=>sum+r.requests,0),
      bytes:rows.some(r=>r.bytes==null)?null:rows.reduce((sum,r)=>sum+r.bytes,0)
    };
  }
  function history(source,name,offset=0){
    if(!source.last)return [];
    const end=Date.parse(source.last)-offset*dayMs;
    const start=Math.max(Date.parse(source.first),end-13*dayMs);
    const result=[];
    for(let ms=start;ms<=end;ms+=dayMs){
      const day=stamp(ms),packet=source.calendar.get(day),rows=packet?.rows||[];
      const group=rows.filter(r=>name===others?r.family!==own:r.family===name);
      result.push({day,packet,checks:total(rows.filter(r=>r.family===own)),other:total(group)});
    }
    return result;
  }
  // Illustrative transfer only. Files still have to be checked after reuse.
  function simulate(reused){
    if(!Number.isInteger(reused)||reused<0||reused>100)throw Error('Invalid reuse');
    const bytes=(100-reused)*1_000_000+reused*1000;
    return {checks:{requests:100,bytes},other:{requests:1000,bytes:20_000_000}};
  }
  function directory(source,data){
    if(!date(data.asOf)||!Number.isSafeInteger(data.total)||!Array.isArray(data.entries)||
       !data.entries.length||data.total!==data.entries.length)throw Error('Directory unavailable');
    const items=data.entries.map(r=>{
      if(![r.name,r.operator,r.category].every(t=>typeof t==='string'&&t.trim())||
         !date(r.first)||!date(r.changed)||r.first>r.changed||r.changed>data.asOf)
        throw Error('Invalid directory');
      const records=source.families.get(r.name)||[];
      const category=r.category.toLowerCase().replaceAll('_',' ').replace(/^ai\b/,'AI');
      return {...r,category:category[0].toUpperCase()+category.slice(1),
        terms:[r.name,r.operator,category].join(' ').toLowerCase(),
        firstHere:records.at(0)?.day,lastHere:records.at(-1)?.day,days:records.length,
        peak:records.reduce((highest,r)=>!highest||r.requests>highest.requests?r:highest,null)};
    });
    const rank=name=>featured.includes(name)?featured.indexOf(name):featured.length;
    items.sort((a,b)=>b.days-a.days||rank(a.name)-rank(b.name)||
      b.changed.localeCompare(a.changed)||a.name.localeCompare(b.name));
    return {items,date:data.asOf,total:data.total};
  }
  function match(items,search,filter){
    const words=search.toLowerCase().trim().split(/\s+/);
    return items.filter(r=>words.every(w=>r.terms.includes(w))&&
      (filter==='all'||(filter==='published'?r.days>0:filter==='changed'?r.first!==r.changed:r.category===filter)));
  }
  return {own,others,index,history,simulate,directory,match};
})();
if(typeof module!=='undefined')module.exports=robotWatchGuide;

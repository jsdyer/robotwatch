// Keep calendar gaps separate from measured days with no matching flags.
const dayMs=86400000;
const date=t=>new Date(t).toISOString().slice(0,10);
const tools={flightweather:'Flight Weather',gamblingregulatorwatch:'Gambling Regulator Watch',
  lakeprofiles:'Lake Profiles',planetpapers:'Planet Papers',importtrail:'Import Trail',lightkeeper:'Lightkeeper'};
const check=ok=>{if(!ok)throw Error('Invalid pattern archive');};
const isName=n=>typeof n==='string'&&/^[A-Za-z][A-Za-z0-9 -]{0,63}$/.test(n);

export function index(packet,now=Date.now()){
  check(packet?.version===1&&Array.isArray(packet.days));
  const latest=date(now-2*dayMs);
  const rows=new Map(),names=new Set();
  for(const row of packet.days){
    const day=row?.day,time=Date.parse(day);
    check(Number.isFinite(time)&&date(time)===day&&day>='2026-12-25'&&day<=latest&&!rows.has(day)
      &&typeof row.sampled==='boolean'&&typeof row.partial==='boolean'&&Array.isArray(row.signals));
    const seen=new Set();
    for(const {kind,family,other,tool,volume,metric} of row.signals){
      check(isName(family)&&Number.isSafeInteger(volume)&&volume>=10&&Number.isSafeInteger(metric));
      check(['boundary','sitemap','split','rhythm'].includes(kind));
      check(kind==='split'?isName(other)&&other!==family&&volume>=100:other===null);
      if(kind==='rhythm')check(tool===null&&metric>=5&&metric<=1439);
      else check(Object.hasOwn(tools,tool)&&metric>=0&&metric<=100&&metric%10===0);
      const key=JSON.stringify([kind,family,other,tool]);
      check(!seen.has(key));seen.add(key);
      names.add(family);if(other)names.add(other);
    }
    rows.set(day,row);
  }
  return {rows,dates:[...rows.keys()].sort(),names:[...names].sort((a,b)=>a.localeCompare(b))};
}

export function calendar(data,end,kind,name){
  const first=Math.max(Date.parse(data.dates[0]),Date.parse(end)-13*dayMs);
  const days=[];
  for(let t=first;t<=Date.parse(end);t+=dayMs){
    const day=date(t),row=data.rows.get(day);
    const matches=row?.signals.filter(s=>s.kind===kind&&(!name||s.family===name||s.other===name));
    days.push({day,row,matches});
  }
  return days;
}

const num=n=>n.toLocaleString('en-CA');
export function explain({kind,tool,family,other,volume,metric}){
  if(kind==='rhythm')return [family+' · robots.txt',num(volume)+' active minutes · Median gap '+num(metric)+' min'];
  const gap=(metric===100?'100':metric+' to under '+(metric+10))+' percentage points';
  if(kind==='split')return [family+' vs '+other+' · '+tools[tool],
    num(volume)+' combined requests · Front-page share higher for '+family+' by '+gap];
  return [family+' · '+tools[tool],num(volume)+' distinct records · '+(kind==='sitemap'?'Listed':'Manitoba')+' coverage higher by '+gap];
}

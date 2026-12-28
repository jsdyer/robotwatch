// Keep calendar gaps separate from measured days with no matching flags.
const dayMs=86400000;
const sequences=new Set(['backoff','batches','cutoff','redirect']);
const watch=new Set(['outside','focus','clock','self']);
const earliest=kind=>watch.has(kind)?'2026-12-28':sequences.has(kind)?'2026-12-27':'2026-12-25';
const outsideCounts={flightweather:2880,gamblingregulatorwatch:4217,lakeprofiles:192};
const focusNames=new Set(['Amazonbot','Amzn-SearchBot','Applebot','Bingbot','Bytespider','Claude-SearchBot',
  'ClaudeBot','Common Crawl','DuckDuckGo','GPTBot','Googlebot','Internet Archive','KeenableBot',
  'MirendilBot','OAI-SearchBot','PerplexityBot','RiverBot','SemrushBot','ShapBot']);
const watchNames=new Set([...focusNames,'meta-webindexer','SERankingBacklinksBot','Baiduspider',
  'Baiduspider-render','MJ12bot','AhrefsBot','SeltzSitemapFetcher']);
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
      check(isName(family)&&Number.isSafeInteger(volume)&&volume>=(kind==='clock'?3:10)&&Number.isSafeInteger(metric));
      check(day>=earliest(kind));
      if(watch.has(kind))check(other===null);
      else if(sequences.has(kind))check(tool===null&&other===null);
      else check(['boundary','sitemap','split','rhythm','continuous','pauses','render'].includes(kind));
      if(kind==='split')check(isName(other)&&other!==family&&volume>=100);
      else if(kind==='render')check(family==='Baiduspider'&&other==='Baiduspider-render');
      else check(other===null);
      if(kind==='outside'){
        check(watchNames.has(family)&&typeof tool==='string'&&Object.hasOwn(outsideCounts,tool));
        const total=outsideCounts[tool];
        check(volume>=100&&volume<=total&&metric===Math.floor(volume*10/total)*10);
      }
      else if(kind==='focus')check(focusNames.has(family)&&typeof tool==='string'&&/^[a-z0-9][a-z0-9-]{0,79}$/.test(tool)
        &&volume>=1000&&metric>=80&&metric<=100&&metric%10===0);
      else if(kind==='clock')check(watchNames.has(family)&&tool===null&&volume>=3&&metric>=5&&metric<=720);
      else if(kind==='self')check(family==='CoolCode checks'&&tool===null&&volume>=10000&&metric>=40&&metric<=100&&metric%10===0);
      else if(kind==='backoff')check(volume>=20&&metric>=900&&metric<=21600);
      else if(kind==='batches')check(metric>=3&&volume>=40*metric);
      else if(kind==='cutoff')check(metric>=2&&volume>=20*metric);
      else if(kind==='redirect')check(volume>=50&&metric>=80&&metric<=100&&metric%10===0);
      else if(kind==='continuous')check(tool===null&&metric<=1440&&volume>=720&&volume<=metric&&100*volume>=99*metric);
      else if(kind==='pauses')check(tool===null&&Math.min(volume,metric)>=45&&Math.max(volume,metric)<=120&&Math.abs(volume-metric)<=5);
      else if(kind==='render')check(tool===null&&volume>=40&&metric>=60&&metric<=100&&metric%10===0);
      else if(kind==='rhythm')check(tool===null&&metric>=5&&metric<=1439);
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
    const day=date(t),begins=earliest(kind),early=day<begins;
    const row=early?undefined:data.rows.get(day);
    const matches=row?.signals.filter(s=>s.kind===kind&&(!name||s.family===name||s.other===name));
    days.push({day,row,matches,early,begins});
  }
  return days;
}

const num=n=>n.toLocaleString('en-CA');
export function explain({kind,tool,family,other,volume,metric}){
  const share=metric===100?'100%':metric+'% to under '+(metric+10)+'%';
  if(kind==='outside')return [family+' · '+tools[tool],
    num(volume)+' of '+num(outsideCounts[tool])+' records outside the sitemap reached · No listed records observed'];
  if(kind==='focus')return [family+' · '+(tool==='ix-ledger'?'IX Ledger':Object.hasOwn(tools,tool)?tools[tool]:tool),
    num(volume)+' requests to this tool · '+share+' of all requests under that name'];
  if(kind==='clock')return [family+' · Sitemap clock',
    num(volume)+' consecutive passes · Starts about '+num(metric)+' minutes apart'];
  if(kind==='self')return [family+' · Browser task share',
    num(volume)+' browser task requests · '+share+' of all CoolCode checks'];
  if(kind==='backoff')return [family+' · Pause after an error',
    Math.floor(metric/60)+' min '+(metric%60)+' s until the next request · '+num(volume)+' requests in the 15 minutes ending at the error'];
  if(kind==='batches')return [family+' · Similar batches',
    num(metric)+' bursts · '+num(volume)+' requests combined · '+num(Math.round(volume/metric))+' per burst on average'];
  if(kind==='cutoff')return [family+' · Sitemap finishes',
    num(metric)+' passes with a shared sitemap in their final second · '+num(volume)+' child sitemaps counted across passes, counting repeats on different passes'];
  if(kind==='redirect')return [family+' · Slash redirects',
    num(volume)+' redirects · '+(metric===100?'100%':metric+' to under '+(metric+10)+'%')+' with a possible follow-up'];
  if(kind==='rhythm')return [family+' · robots.txt',num(volume)+' active minutes · Median gap '+num(metric)+' min'];
  if(kind==='continuous')return [family+' · Nearly continuous',
    num(volume)+' of '+num(metric)+' minutes with requests · '+num(metric-volume)+' without'];
  if(kind==='pauses')return [family+' · Similar pauses',
    'First gap '+volume+' min · Second gap '+metric+' min · '+Math.abs(volume-metric)+' min difference'];
  const gap=(metric===100?'100':metric+' to under '+(metric+10))+' percentage points';
  if(kind==='render')return [family+' vs '+other+' · Pages and files',
    num(volume)+' combined requests · Page share higher for '+family+' by '+gap];
  if(kind==='split')return [family+' vs '+other+' · '+tools[tool],
    num(volume)+' combined requests · Front-page share higher for '+family+' by '+gap];
  return [family+' · '+tools[tool],num(volume)+' distinct records · '+(kind==='sitemap'?'Listed':'Manitoba')+' coverage higher by '+gap];
}

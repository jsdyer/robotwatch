// Private scheduled Worker. Only ARCHIVE is writable. REPORTS is transitional.
// UTC minutes and sketches are temporary inputs, never serialized or logged.
export const settings={threshold:100, block:5, minimum:10, band:25, slow:2000, timeout:10000};
const agent='CoolCode-RobotWatch/1.0 (+https://coolcode.ca/robotwatch/)';
const date=m=>new Date(m*60000).toISOString().slice(0,10);
const start=Date.parse('2026-12-24T00:00Z')/60000;
const reviewedThrough=Date.parse('2026-12-24T19:43Z')/60000;
const exclude=new Set(['noticeguide','pwncheck-kanon','site','robotwatch']);
const allowedFamilies=new Set(['Googlebot','Other Google','Bingbot','Other Bing','OAI-SearchBot','GPTBot','OAI-AdsBot','Amzn-SearchBot','Amzn-User',
 'ChatGPT-User','ClaudeBot','Claude-SearchBot','Claude-User','PerplexityBot','Perplexity-User','Amazonbot',
 'Applebot','Bytespider','Meta','Common Crawl','Internet Archive','DuckDuckGo','Other search','SEO crawlers',
 'Link previews','Other crawler','Headless browser','Script','WebDriver','Unnamed verified bot']);
const browsers=new Set(['Headless','Edge','Opera','Samsung Internet','Firefox','Chrome','Safari','Other','Unknown']);
// A family can be eligible even if no usable list was available at the time.
const networkFamilies=new Set(['Googlebot','Other Google','Bingbot','OAI-SearchBot','GPTBot','OAI-AdsBot','Amzn-SearchBot','Amzn-User','ChatGPT-User',
 'PerplexityBot','Perplexity-User','Common Crawl','Applebot','DuckDuckGo','Amazonbot','ClaudeBot','Claude-SearchBot','Claude-User']);
// Report only automatic crawlers here. A user-triggered fetch or a family
// that mixes manual and automatic products must never reveal tool names.
const indexingFamilies=new Set(['Googlebot','Bingbot','OAI-SearchBot','GPTBot','PerplexityBot',
 'Common Crawl','Applebot','DuckDuckGo','Amazonbot','Amzn-SearchBot','ClaudeBot','Claude-SearchBot']);
export function health(probes) {
 if(!probes.length)return null;
 const ok=probes.filter(p=>p.status>=200&&p.status<300).map(p=>p.ms).sort((a,b)=>a-b);
 const i=Math.floor(ok.length/2);
 const mid=ok.length%2?ok[i]:(ok[i]+ok[i-1])/2;
 return {samples:probes.length,failures:probes.length-ok.length,slow:ok.filter(t=>t>=settings.slow).length,
   medianMs:ok.length?Math.round(mid/50)*50:null};
}
export function detect(rows) {
 const list=[];
 let left=0,sum=0,group;
 for(let i=0;i<rows.length;i++){
  const {t,v,m,f}=rows[i];
  if(![t,v,m,f].every(Number.isSafeInteger)||v<=0||m<0||m>v||f<0||f>m||(i&&t<=rows[i-1].t))
    throw Error('Invalid aggregate');
  sum+=v;
  while(rows[left].t<t-settings.block+1)sum-=rows[left++].v;
  if(sum<settings.threshold)continue;
  if(!group||t-rows[group.hi].t>settings.block){
   group={lo:left,hi:i,peak:sum,anchor:t-settings.block+1};
   list.push(group);
  }
  group.hi=i;
  if(sum>group.peak){group.peak=sum;group.anchor=t-settings.block+1}
 }
 return list;
}
export function band(maps,total) {
 const words=new Uint32Array(128);
 let count=0,occupied=0;
 for(const {measured,bits} of maps){
  count+=measured;
  for(const [key,value] of Object.entries(JSON.parse(bits))){
   if(!/^w[0-9]{1,3}$/.test(key))continue;
   words[Number(key.slice(1))]|=value;
  }
 }
 if(count!==total)return null;
 for(let word of words)while(word){word&=word-1;occupied++}
 if(occupied<settings.band||occupied>=4096*.98)return null;
 const n=Math.min(count,Math.round(-4096*Math.log1p(-occupied/4096)));
 const floor=n-n%settings.band;
 return floor+'–'+(floor+settings.band-1);
}

// The same tool and UTC generation have the same offset on every b word.
// Union the stored root maps as-is. Never align tools or combine generations.
function wideBand(rows,maps,from,to,total){
 if(!Array.isArray(maps)||date(from)!==date(to)||!Number.isSafeInteger(total))return null;
 const size=65536,words=new Uint32Array(size/32);
 const expected=new Map(rows.filter(r=>r.t>=from&&r.t<=to).map(r=>[r.t,r.v]));
 let count=0,occupied=0;
 for(const row of maps){
  if(!Number.isSafeInteger(row?.minute))return null;
  const {minute,measured,bits}=row;
  if(minute<from||minute>to)continue;
  if(!Number.isSafeInteger(measured)||measured<=0||expected.get(minute)!==measured||
     typeof bits!=='string')return null;
  expected.delete(minute);
  count+=measured;
  let map;
  try{map=JSON.parse(bits)}catch{return null}
  if(map?.n!==measured)return null;
  let local=0;
  for(const [key,mask] of Object.entries(map)){
   if(!key.startsWith('b'))continue;
   const index=Number(key.slice(1));
   if(!/^b(?:0|[1-9][0-9]{0,3})$/.test(key)||index>=words.length||
      !Number.isSafeInteger(mask)||mask<=0||mask>0xffffffff)return null;
   for(let word=mask;word;word&=word-1)local++;
   words[index]|=mask;
  }
  if(local===0||local>measured)return null;
 }
 if(expected.size||count!==total)return null;
 for(let word of words)while(word){word&=word-1;occupied++}
 if(occupied<settings.band||occupied>=size*.98)return null;
 const n=Math.min(count,Math.round(-size*Math.log1p(-occupied/size)));
 const floor=n-n%settings.band;
 return floor+'–'+(floor+settings.band-1);
}
const radius=8;
const original=b=>b>=-5&&b<=3;
// The last peak minute is always part of the burst. Duration alone does
// not say how much came before it and how much followed.
const beyond=(b,duration)=>(b+1)*settings.block<=settings.block-duration||
 b*settings.block>=settings.block+duration-1;

// If the peak and any contiguous set of published blocks on its two
// sides leave 1–9 views in the case, even zero labels can locate them.
// Test both directions without disclosing the actual case boundaries.
function smallRemainder(bins,views,peak,duration){
 const prefixes=sign=>{
  const sums=[0];
  for(let b=sign;Math.abs(b)<=radius&&!beyond(b,duration);b+=sign){
   if(bins[b]>=settings.minimum)sums.push(sums.at(-1)+bins[b]);
  }
  return sums;
 };
 const right=prefixes(1);
 return prefixes(-1).some(a=>right.some(b=>{
  const left=views-peak-a-b;
  return left>0&&left<settings.minimum;
 }));
}
export function summarize(rows,group,totals,probes,maps,identity,complete=new Set(),singleCase=true){
 const part=rows.slice(group.lo,group.hi+1), first=part[0].t,last=part.at(-1).t;
 const {peak,anchor}=group,duration=last-first+1;
 const add=k=>part.reduce((a,r)=>a+r[k],0);
 const views=add('v'),checked=add('m'),flags=add('f');
 const bins={},blockStatus={},inside={},verified=new Set();
 for(let b=-radius;b<=radius;b++){
  const t=anchor+b*settings.block,stop=t+settings.block;
  if(date(t)!==date(first)||date(stop-1)!==date(first))continue;
  let ready=true;
  for(let minute=t;minute<stop;minute++)if(!complete.has(minute))ready=false;
  if(ready)verified.add(b);
 }
 for(const r of rows){
  const b=Math.floor((r.t-anchor)/settings.block);
  // Preserve the original numeric series verbatim. Only grow the window
  // for a single case with independent checks for each additional slot.
  if(original(b)||(singleCase&&verified.has(b)))bins[b]=(bins[b]||0)+r.v;
  if(r.t>=first&&r.t<=last)inside[b]=(inside[b]||0)+r.v;
 }
 if(bins[0]!==peak)throw Error('Invalid peak aggregate');
 const protect=Object.values(inside).some(v=>v<settings.minimum)||
   smallRemainder(bins,views,peak,duration);
 for(const b of verified){
  const t=anchor+b*settings.block,stop=t+settings.block;
  const count=bins[b]??0;
  if(!original(b)&&(!singleCase||(protect&&!beyond(b,duration)))) {
   delete bins[b];
   continue;
  }
  if(count>=settings.minimum)blockStatus[b]='count';
  // A checked exterior block can be adjacent to the peak of a long
  // one-sided burst. The private endpoints establish non-overlap. If a
  // small part of the case could be isolated, retain the wider legacy
  // exclusion on both sides. Never mark a partly overlapping block quiet.
  else if(singleCase&&(stop<=first||t>last)&&(!protect||beyond(b,duration)))
   blockStatus[b]=count===0?'zero':'low';
 }
 for(const b in bins)if(bins[b]<settings.minimum)delete bins[b];
 const show=checked>=10&&[flags,checked-flags,views-checked].every(v=>v===0||v>=10);
 let across=0;
 for(let t=first;t<=last;t++)across+=totals.get(t)||0;
 // Choose by observation day even if collection runs later. Never fall
 // back to a different estimate when a larger map is incomplete.
 const estimate=(a,b,n)=>date(first)>='2027-01-02'?wideBand(part,maps,a,b,n):
   band(maps.filter(x=>x.minute>=a&&x.minute<=b),n);
 return {...identity,day:date(first),duration,views,peak,peak1:Math.max(...part.map(x=>x.v)),
   checked:show?checked:null,flags:show?flags:null,kind:show?'direct':'unknown',
   reach:estimate(first,last,views),peakReach:estimate(anchor,anchor+4,peak),
   across:across===views||across-views>=10?across:null,bins,blockStatus,all:null,matched:null,
   health:health(probes.filter(p=>p.minute>=first&&p.minute<=last))};
}
export function botRows(day,rows){
 return rows.filter(r=>allowedFamilies.has(r.family)&&Number.isSafeInteger(r.views)&&r.views>=settings.minimum)
  .map(r=>({day,family:r.family,views:r.views}));
}
// The private collector only accepts the reporting endpoint from its secret.
// Never forward this secret, the signature or upstream error details to the feed.
class ReportingUnavailable extends Error {
 constructor(){super('Reporting unavailable')}
}
const utf8=new TextEncoder();
class VPSReports {
 constructor(config,edge){
  const match=typeof config==='string'&&/^(https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+\/coolcode-intake\/v1)#([0-9a-f]{64})$/.exec(config);
  if(!match)throw new ReportingUnavailable();
  this.url=match[1];
  this.key=crypto.subtle.importKey('raw',utf8.encode(match[2]),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  this.edge=edge;
 }
 async signed(payload){
   const time=String(Date.now()),body=JSON.stringify(payload);
   const mac=await crypto.subtle.sign('HMAC',await this.key,utf8.encode(time+'\n'+body));
   const signature=Array.from(new Uint8Array(mac),b=>b.toString(16).padStart(2,'0')).join('');
   const response=await fetch(this.url,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(settings.timeout),
    headers:{'content-type':'application/json','x-cc-time':time,'x-cc-signature':signature},body});
   if(response.status!==200){await response.body?.cancel();throw Error()}
   return response.json();
 }
 async edgeSummary(day,end){
  if(this.edge)return edgeRow(this.edge,day,end);
  // No SQL or private network details cross this interface. As with the
  // legacy projection, an outage here leaves the browser day publishable.
  try{
   const data=await this.signed({v:1,op:'edge-summary',day});
   const row=data?.result;
   if(row===null)return null;
   if(typeof row?.packed!=='string'||typeof row?.published!=='string')throw Error();
   return row;
  }catch{throw Error('HTTP summary unavailable')}
 }
 async batch(items){
  try{
   if(!items.length||items.some(([sql])=>!/^\s*(SELECT|WITH)\s/i.test(sql)||/\bedge_days\b/i.test(sql)))throw Error();
   const data=await this.signed({v:1,op:'robot',items});
   if(!Array.isArray(data?.results)||data.results.length!==items.length||
      data.results.some(r=>r?.success!==true||!Array.isArray(r.results)||
       r.results.some(row=>!row||typeof row!=='object'||Array.isArray(row))))throw Error();
   return data.results.map(r=>r.results);
  }catch{throw new ReportingUnavailable()}
 }
}
function reports(env){
 if(env.STORAGE_MODE==='vps')return new VPSReports(env.REPORTING_VPS);
 if(env.STORAGE_MODE!==undefined||!env.REPORTS)throw new ReportingUnavailable();
 return env.REPORTING_VPS===undefined?env.REPORTS:new VPSReports(env.REPORTING_VPS,env.REPORTS);
}
const query=async(db,sql,...args)=>db instanceof VPSReports?(await db.batch([[sql,args]]))[0]:
 (await db.prepare(sql).bind(...args).all()).results;

// A crawler or automation signal takes precedence over a browser token.
// The verified-bot verdict does not authenticate the particular family name.
function caseAgents(minutes,details) {
 const remaining=new Map(minutes.map(r=>[r.t,[r.v-r.f,r.f]]));
 const counts=new Map();
 for(const {t,reason,browser,views} of details){
  const balance=remaining.get(t), flagged=reason!=='clear';
  if(!balance||!Number.isSafeInteger(views)||views<=0||typeof reason!=='string'||!browsers.has(browser))return [];
  const family=flagged?reason.replace(/^Verified bot · /,''):browser;
  if(flagged&&!allowedFamilies.has(family))return [];
  balance[Number(flagged)]-=views;
  counts.set(family,(counts.get(family)||0)+views);
 }
 // A matching overall count can still hide a missing minute or mismatched flags.
 for(const [clear,flagged] of remaining.values())if(clear!==0||flagged!==0)return [];
 const rows=[...counts].map(([family,views])=>({family,views}))
  .sort((a,b)=>b.views-a.views||a.family.localeCompare(b.family));
 // Flags and non-flags are separately derivable. Suppress one extra label
 // if subtracting published rows would expose a group of one to nine.
 const visible=rows.filter(r=>r.views>=settings.minimum);
 for(const group of [allowedFamilies,browsers]){
  const hidden=rows.reduce((n,r)=>n+(group.has(r.family)&&r.views<settings.minimum?r.views:0),0);
  if(hidden&&hidden<settings.minimum){
   const last=visible.findLastIndex(r=>group.has(r.family));
   if(last>=0)visible.splice(last,1);
  }
 }
 return visible;
}

// This test is deliberately independent of a verified-bot verdict. Check
// each minute against the *same* declared family, including verified rows.
function networkCounts({agent,expected,checks}){
 const result={match:0,outside:0};
 const seen=new Set();
 for(const {t,status,views} of checks){
  const key=t+'-'+status;
  if(!expected.has(t)||seen.has(key)||!['match','outside'].includes(status)||
     !Number.isSafeInteger(views)||views<=0)return null;
  seen.add(key);
  expected.set(t,expected.get(t)-views);
  result[status]+=views;
 }
 if([...expected.values()].some(n=>n!==0)||result.match+result.outside!==agent.views)return null;
 // Publishing only the larger side would still disclose the remainder.
 if(Object.values(result).some(n=>n>0&&n<settings.minimum))return null;
 return result;
}
async function addNetworkChecks(db,candidates,uncertain){
 const targets=[],ranges=[];
 for(const {item,minutes,visible,details} of candidates){
  for(const agent of visible){
   if(!networkFamilies.has(agent.family)||uncertain.has(agent.family))continue;
   const expected=new Map();
   for(const {t,reason,views} of details){
    if(reason.replace(/^Verified bot · /,'')===agent.family)expected.set(t,(expected.get(t)||0)+views);
   }
   targets.push({agent,expected,checks:[]});
   ranges.push([item.tool,minutes[0].t,minutes.at(-1).t,agent.family]);
  }
 }
 if(!targets.length)return;
 let rows;
 try{
  rows=await query(db,`SELECT w.key AS idx, c.minute AS t, c.status, c.views
   FROM json_each(?) AS w CROSS JOIN crawler_minutes AS c
   WHERE c.minute BETWEEN json_extract(w.value,'$[1]') AND json_extract(w.value,'$[2]')
    AND c.tool=json_extract(w.value,'$[0]') AND c.family=json_extract(w.value,'$[3]')`,JSON.stringify(ranges));
 }catch(error){
  // Older counter deployments have no table. Retry real storage failures.
  if(/no such table: (?:main\.)?crawler_minutes\b/i.test(error.message))return;
  throw error;
 }
 for(const row of rows)targets[row.idx].checks.push(row);
 for(const target of targets){
  const network=networkCounts(target);
  if(network)target.agent.network=network;
 }
}
async function addAgents(db,candidates,bots){
 if(!candidates.length)return;
 // One indexed range per case. The archive never receives ASN, browser
 // version, navigation, or individual minute fields from this query.
 const ranges=candidates.map(({item,minutes})=>[item.tool,minutes[0].t,minutes.at(-1).t]);
 const rows=await query(db,`SELECT w.key AS idx, d.minute AS t, d.reason, d.browser, SUM(d.views) AS views
   FROM json_each(?) AS w CROSS JOIN detail_minutes AS d
   WHERE d.minute BETWEEN json_extract(w.value,'$[1]') AND json_extract(w.value,'$[2]')
    AND d.tool=json_extract(w.value,'$[0]')
   GROUP BY w.key,d.minute,d.reason,d.browser`,JSON.stringify(ranges));
 for(const r of rows)candidates[r.idx].details.push(r);
 for(const c of candidates)c.visible=caseAgents(c.minutes,c.details);
 // Protect small differences against the independent all-tool daily list too.
 const uncertain=new Set();
 for(const bot of bots){
  let remainder=bot.views, smallest;
  for(const c of candidates){
   const row=c.visible.find(r=>r.family===bot.family);
   if(!row)continue;
   remainder-=row.views;
   if(!smallest||row.views<smallest.row.views)smallest={c,row};
  }
  if(smallest&&remainder>0&&remainder<settings.minimum)
   smallest.c.visible=smallest.c.visible.filter(r=>r!==smallest.row);
  // A daily counter can miss loads. Avoid exposing new subdivisions
  // against a published day smaller than the sum of visible cases.
  if(remainder<0)uncertain.add(bot.family);
 }
 // Only families still visible after *all* suppression can carry a check.
 await addNetworkChecks(db,candidates,uncertain);
 for(const {item,visible} of candidates)if(visible.length)item.agents=visible;
}
// Compare the independent daily family counter to per-tool evidence, even
// when no tool ever reached the burst threshold. Every measured minute must
// balance before it can contribute any evidence. An older minute with no
// checks contributes to the unknown remainder, never to the outside count.
async function dailyEvidence(db,begin,end){
 try{
  return await query(db,`WITH observations AS (
    SELECT minute,tool,replace(reason,'Verified bot · ','') AS family,
      0 AS tested,'' AS status,views FROM detail_minutes
    WHERE minute>=?1 AND minute<?2 AND reason!='clear'
    UNION ALL
    SELECT minute,tool,family,1,status,views FROM crawler_minutes
    WHERE minute>=?1 AND minute<?2
   ), slots AS (
    SELECT minute,tool,family,
      SUM(CASE WHEN tested=0 THEN views ELSE 0 END) AS claims,
      SUM(CASE WHEN tested=1 THEN views ELSE 0 END) AS checked,
      SUM(CASE WHEN status='match' THEN views ELSE 0 END) AS matched,
      SUM(CASE WHEN status='outside' THEN views ELSE 0 END) AS outside,
      SUM(tested)-COUNT(DISTINCT CASE WHEN tested=1 THEN status END) AS duplicates,
      MAX(CASE WHEN typeof(views) NOT IN ('integer','real') OR views!=CAST(views AS INTEGER) OR views<=0 OR
       (tested=1 AND status NOT IN ('match','outside','unavailable','unsupported')) THEN 1 ELSE 0 END) AS bad
    FROM observations WHERE tool NOT IN ('site','noticeguide','pwncheck-kanon')
    GROUP BY minute,tool,family
   )
   SELECT tool,family,SUM(claims) AS views,SUM(matched) AS matched,SUM(outside) AS outside,
     MAX(CASE WHEN bad OR duplicates OR (checked>0 AND checked!=claims) THEN 1 ELSE 0 END) AS invalid
   FROM slots GROUP BY tool,family`,begin,end);
 }catch(error){
  if(/no such table: (?:main\.)?(?:crawler_minutes|detail_minutes)\b/i.test(error.message))return [];
  throw error;
 }
}
const publishable=n=>Number.isSafeInteger(n)&&(n===0||n>=settings.minimum);
async function addDailyEvidence(db,begin,end,bots,cases,names){
 const eligible=bots.filter(row=>networkFamilies.has(row.family));
 if(!eligible.length)return;
 const rows=await dailyEvidence(db,begin,end);
 const sum=(entries,key)=>entries.reduce((n,r)=>n+r[key],0);
 for(const bot of eligible){
  const family=rows.filter(r=>r.family===bot.family);
  if(family.some(r=>r.invalid))continue;
  if(sum(family,'views')!==bot.views)continue;
  const match=sum(family,'matched'),outside=sum(family,'outside');
  // Daily totals and the sum of published burst outcomes must not allow
  // subtraction to recover a suppressed outcome of one to nine reports.
  const shown=cases.flatMap(c=>c.agents||[]).filter(a=>a.family===bot.family);
  const splits=shown.filter(a=>a.network).map(a=>a.network);
  if(match+outside>=settings.minimum &&
     [match,outside,bot.views-match-outside,match-sum(splits,'match'),
      outside-sum(splits,'outside')].every(publishable))bot.network={match,outside};

  if(!indexingFamilies.has(bot.family))continue;
  const tools=family.filter(r=>r.matched>0&&!exclude.has(r.tool)&&names.has(r.tool));
  // Skip a malformed catalogue row before it can become permanent. Use
  // the same slug and display-name restrictions as the archive importer.
  if(tools.some(({tool})=>{
   const title=names.get(tool);
   return !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(tool)||tool.length>100||typeof title!=='string'||
    !title.trim()||title.length>200||/[\p{C}\p{Z}]/u.test(title.replaceAll(' ',''));
  }))continue;
  if(sum(tools,'matched')<settings.minimum)continue;
  // Presence only. Ordering by catalogue title avoids leaking ranks or the
  // order of visits. Titles always come from the public browser catalogue.
  bot.tools=tools.map(({tool})=>({tool,name:names.get(tool)}))
   .sort((a,b)=>a.name.localeCompare(b.name,'en-CA')||a.tool.localeCompare(b.tool,'en-CA'));
 }
}
// Join two sitewide totals for a sealed full day only. No timestamps, paths,
// software names, networks or underlying request rows enter this comparison.
// The first UTC browser minute begins seven seconds before proxy activation.
const launched='2026-12-25T07:09:07.000Z';
function edgeRow(db,day,end){
 return db.prepare('SELECT packed,published FROM edge_days WHERE day=? AND until_ms=? AND limited=0')
   .bind(day,end*60000).first();
}
async function edgeProjection(db,day,first,end){
 const row=db instanceof VPSReports?await db.edgeSummary(day,end):await edgeRow(db,day,end);
 if(!row?.published)return null;
 const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(row.packed):Uint8Array.from(atob(row.packed),c=>c.charCodeAt(0));
 const edge=await new Response(new Response(bytes).body.pipeThrough(new DecompressionStream('gzip'))).json();
 const projection=JSON.parse(row.published);
 if(edge.day!==day||projection.day!==day||Date.parse(edge.from)!==first||Date.parse(edge.until)!==end*60000||
    typeof edge.sampled!=='boolean'||!Array.isArray(projection.bots)||
    !projection.bots.every(b=>Number.isSafeInteger(b.requests)&&b.requests>=settings.minimum))return null;
 const requests=edge.requests,named=projection.bots.reduce((n,b)=>n+b.requests,0);
 if(!publishable(requests)||!requests||!publishable(named)||!publishable(requests-named))return null;
 return {requests,named,sampled:edge.sampled};
}
export async function comparison(db,begin,end,cases,bots) {
 const day=date(begin);
 if(begin%1440||end-begin!==1440||day<launched.slice(0,10))return null;
 const first=Math.max(Date.parse(launched),begin*60000);
 // Validate the VPS totals first. A malformed or incomplete browser day
 // needs no edge read. In legacy D1-only mode the indexed day lookup stays
 // ahead of the more expensive minute scans.
 const remote=db instanceof VPSReports;
 const edge=remote?null:await edgeProjection(db,day,first,end);
 if(!remote&&!edge)return null;
 const [counts]=await query(db,`SELECT
   (SELECT SUM(total) FROM count_minutes WHERE minute>=?1 AND minute<?2 AND type='pageview') AS views,
   (SELECT SUM(total) FROM traffic_open_minutes WHERE minute>=?1 AND minute<?2) AS opens,
   SUM(measured) AS screened,SUM(measured-total) AS flagged FROM traffic_screened_minutes
   WHERE minute>=?1 AND minute<?2`,Math.floor(first/60000),end);
 const {views,opens,screened,flagged}=counts;
 if(!views||screened!==views||![views,opens,views-opens].every(publishable)||
    !Number.isSafeInteger(flagged)||flagged<0||flagged>views-opens)return null;
 // No private splits by route. Check the available daily and case figures
 // too, even though these can have different coverage on launch day.
 const shown=bots.reduce((s,b)=>s+b.views,0);
 const bursts=cases.reduce((s,c)=>s+c.views,0);
 if(![views-shown,views-bursts,views-opens-shown].every(n=>publishable(Math.abs(n))))return null;
 const http=remote?await edgeProjection(db,day,first,end):edge;
 if(!http)return null;
 const result={...http,views,opens};
 const detected=cases.reduce((s,c)=>s+(c.flags||0),0);
 if([flagged,views-opens-flagged,flagged-shown,flagged-detected].every(publishable))result.flagged=flagged;
 return result;
}

// Six ten-second heartbeats per minute. Older receivers and recovered partial
// checkpoints have no verified coverage. Never infer it from pageview totals.
async function completeMinutes(db,begin,end){
 if(!(db instanceof VPSReports)||begin%1440!==0||end-begin!==1440)return new Set();
 try{
  const rows=await query(db,'SELECT minute FROM robot_minute_health WHERE minute>=? AND minute<? AND mask=63 ORDER BY minute',begin,end);
  const minutes=new Set();
  for(const {minute} of rows){
   if(!Number.isSafeInteger(minute)||minute<begin||minute>=end||minutes.has(minute))return new Set();
   minutes.add(minute);
  }
  return minutes;
 }catch{return new Set()}
}
export async function snapshot(env,begin,end,names) {
 const db=reports(env);
 const day=date(begin),cases=[],candidates=[],totals=new Map(), groups=new Map();
 const rows=await query(db,`WITH r AS (
   SELECT tool,minute AS t,SUM(total) AS v FROM count_minutes
   WHERE type='pageview' AND minute>=?1 AND minute<?2 AND tool!='site' GROUP BY tool,minute
 ), s AS (SELECT tool,minute AS t,SUM(measured) AS m,SUM(measured-total) AS f FROM traffic_screened_minutes
    WHERE minute>=?1 AND minute<?2 GROUP BY tool,minute)
 SELECT tool,t,v,coalesce(m,0) m,coalesce(f,0) f FROM r LEFT JOIN s USING(tool,t) ORDER BY t`,begin,end);
 const probes=await query(env.ARCHIVE,'SELECT minute,status,ms FROM robot_probes WHERE minute>=? AND minute<? ORDER BY minute',begin,end);
 for(const row of rows){
  if(exclude.has(row.tool)||!names.has(row.tool))continue;
  if(!groups.has(row.tool))groups.set(row.tool,[]);
  groups.get(row.tool).push(row);
  totals.set(row.t,(totals.get(row.t)||0)+row.v);
 }
 const col='abc'[Math.floor(begin/1440)%3],jobs=[];
 const reach='SELECT minute, measured, '+col+' AS bits FROM reach_minutes WHERE minute>=? AND minute<? AND tool=?';
 for(const [tool,seq] of groups){
  const bursts=detect(seq).map((group,index)=>({group,index:index+1}))
   .filter(({group})=>seq[group.hi].t>=reviewedThrough); // Keep the original case numbering.
  if(bursts.length)jobs.push({tool,seq,bursts});
 }
 const complete=jobs.length?await completeMinutes(db,begin,end):new Set();
 // Bound temporary sketch data and share a round trip across affected tools.
 const width=db instanceof VPSReports?8:1;
 for(let offset=0;offset<jobs.length;offset+=width){
  const page=jobs.slice(offset,offset+width);
  const maps=db instanceof VPSReports?await db.batch(page.map(({tool})=>[reach,[begin,end,tool]])):
   [await query(db,reach,begin,end,page[0].tool)];
  for(const [i,{tool,seq,bursts}] of page.entries()){
   for(const {group,index} of bursts){
    const identity={id:day+'-'+tool+'-'+index,tool,name:names.get(tool)};
    const item=summarize(seq,group,totals,probes,maps[i],identity,complete,bursts.length===1);
    cases.push(item);
    if(item.checked===item.views)candidates.push({item,minutes:seq.slice(group.lo,group.hi+1),details:[]});
   }
  }
 }
 const bots=botRows(day,await query(db,'SELECT family,views FROM bot_days WHERE day=? ORDER BY family',day));
 await addAgents(db,candidates,bots);
 await addDailyEvidence(db,begin,end,bots,cases,names);
 const record={day,cases,bots,health:health(probes),minutes:end-begin};
 // An unavailable HTTP archive must not prevent a browser day from sealing.
 try {
  const totals=await comparison(db,begin,end,cases,bots);
  if(totals)record.comparison=totals;
 }catch(error){
  if(error instanceof ReportingUnavailable)throw error;
  console.warn('Optional daily HTTP comparison unavailable');
 }
 return record;
}
// Reuse the hourly check while yesterday is private. Stop ten minutes
// before release, before even the oldest 48-hour minute can expire.
// Only a successful comparison writes. A concurrent change wins.
async function retryComparison(env,existing,begin,end){
 const cutoff=(end+1440-10)*60000;
 if(existing.release_at!==end+1440||Date.now()>=cutoff||date(begin)<launched.slice(0,10))return;
 try{
  const record=JSON.parse(existing.record);
  if(record.day!==date(begin)||record.minutes!==1440||'comparison' in record)return;
  const totals=await comparison(reports(env),begin,end,record.cases,record.bots);
  if(!totals||Date.now()>=cutoff)return;
  await env.ARCHIVE.prepare('UPDATE robot_days SET record=? WHERE day=? AND release_at=? AND record=?')
   .bind(JSON.stringify({...record,comparison:totals}),record.day,existing.release_at,existing.record).run();
 }catch(error){
  if(error instanceof ReportingUnavailable)throw error;
  console.warn('Optional daily HTTP comparison retry unavailable');
 }
}
async function probe(db,minute){
 const t=Date.now();let elapsed;
 let status=0;
 try{
  const response=await fetch('https://coolcode.ca/',{method:'GET',headers:{'User-Agent':agent},redirect:'manual',signal:AbortSignal.timeout(settings.timeout)});
  status=response.status; elapsed=Date.now()-t;
  if(response.body)await response.body.cancel().catch(()=>{});
 }catch{}
 const ms=Math.max(0,elapsed??(Date.now()-t));
 await db.prepare('INSERT OR IGNORE INTO robot_probes(minute,status,ms) VALUES(?,?,?)').bind(minute,status,ms).run();
}
async function state(db,k,v){
 await db.prepare('INSERT INTO robot_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').bind(k,v).run();
}
async function collect(env,now,progress){
 const db=env.ARCHIVE;
 await probe(db,now);
 const last=Number((await db.prepare("SELECT value FROM robot_state WHERE key='check'").first())?.value||0);
 if(now-last<55)return;
 const today=now-now%1440;
 // In VPS mode, never claim a fresh check when there is no report to read.
 const remote=env.STORAGE_MODE!==undefined||env.REPORTING_VPS!==undefined;
 if(remote&&now-today<30)return;
 progress.step='catalogue';
 let names;
 try{
   const res=await fetch('https://coolcode.ca/api/v1/tools.json',{headers:{'Accept':'application/json','User-Agent':agent},redirect:'manual',signal:AbortSignal.timeout(12000)});
   progress.step='catalogue-'+res.status;
   if(!res.ok)throw Error('Catalogue unavailable');
   const data=await res.json();
   if(data.schema!=='coolcode.catalogue.v1'||data.tools.length!==data.count||data.count<100)throw Error('Unexpected directory');
   names=new Map(data.tools.filter(t=>t.access==='browser'&&/^[a-z0-9-]{1,100}$/.test(t.id)&&
    t.url==='https://coolcode.ca/'+t.id+'/'&&typeof t.title==='string'&&t.title.length<=200).map(t=>[t.id,t.title]));
   if(names.size<100)throw Error('Insufficient catalogue coverage');
   await state(db,'public-tools',JSON.stringify({asOf:now,tools:[...names]}));
 }catch(e){
   // A brief catalogue outage cannot cost a full day of short-lived counters.
   const row=await db.prepare("SELECT value FROM robot_state WHERE key='public-tools'").first();
   const fallback=row&&JSON.parse(row.value);
   if(!fallback||now-fallback.asOf>1440)throw e;
   names=new Map(fallback.tools);
 }
 // Finish all required remote reads before sealing a day or replacing a
 // checkpoint. A 503 during a migration must leave prior publication intact.
 let prepared;
 if(remote){
  progress.step='current-day';
  prepared=await snapshot(env,today,now-5,names);
 }
 progress.step='previous-day';
 // A full day is still available for almost 24 hours after it closes.
 // A late or missed pass never writes a partial report as a full day.
 const yesterday=today-1440;
 if(yesterday>=start && now-today>=30 && now-today<1430){
  const existing=await db.prepare('SELECT record,release_at FROM robot_days WHERE day=?').bind(date(yesterday)).first();
  if(!existing){
   const record=await snapshot(env,yesterday,today,names);
   await db.prepare('INSERT OR IGNORE INTO robot_days(day,record,release_at) VALUES(?,?,?)')
    .bind(record.day,JSON.stringify(record),today+1440).run();
  }else await retryComparison(env,existing,yesterday,today);
 }
 // Hourly recovery copy. It stays private until the completed day is sealed.
 // If a whole daily pass is missed, recover the last checkpoint with explicit partial coverage.
 const old=await db.prepare("SELECT value FROM robot_state WHERE key='checkpoint'").first();
 if(old){
  const prior=JSON.parse(old.value);
  if(prior.day<date(yesterday)||(prior.day===date(yesterday)&&now-today>=1430))await db.prepare('INSERT OR IGNORE INTO robot_days(day,record,release_at) VALUES(?,?,?)')
    .bind(prior.day,old.value,Date.parse(prior.day+'T00:00Z')/60000+2880).run();
 }
 if(now-today>=30){
  progress.step='current-day';
  const partial=prepared??await snapshot(env,today,now-5,names);
  progress.step='checkpoint';
  await state(db,'checkpoint',JSON.stringify(partial));
 }
 await db.prepare('DELETE FROM robot_probes WHERE minute < ?').bind(now-2880).run();
 await db.prepare("DELETE FROM robot_state WHERE key='fault'").run();
 await state(db,'check',String(now));
}
export default {
 async scheduled(event,env){
  const now=Math.floor(Date.now()/60000),progress={step:'probe'};
  try{await collect(env,now,progress)}
  catch(e){
   // Keep only a bounded failure category. Never persist a query, message or response.
   const type=e instanceof ReportingUnavailable?'reporting':/D1_|SQLITE/.test(e.message)?'storage':
    /aggregate/.test(e.message)?'counts':e instanceof SyntaxError?'format':e.name==='TimeoutError'?'timeout':'failed';
   await state(env.ARCHIVE,'fault',JSON.stringify({minute:now,step:progress.step,type}));
   throw Error('Archive check failed');
  }
 }
};

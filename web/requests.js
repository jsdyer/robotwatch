/* HTTP requests and browser reports have distinct units and coverage.
   An absent 404 or watched-file count remains blank in the export. */
const robotWatchRequests=(()=>{
  const dayMs=86400000;
  const iso=ms=>new Date(ms).toISOString().slice(0,10);
  const count=n=>Number.isSafeInteger(n)&&n>=10;
  const named=s=>typeof s==='string'&&/^[A-Za-z][A-Za-z0-9 .-]{0,60}$/.test(s);
  function checkSignals(packet,labels){
    if(packet.verification!==undefined){
      const v=packet.verification;
      if(!Array.isArray(v.categories)||!Array.isArray(v.byAgent))throw Error('Missing category records');
      for(const r of [...v.categories,...v.byAgent]){
        if(!count(r.requests)||typeof r.category!=='string'||!/^[A-Za-z][A-Za-z &]{0,55}$/.test(r.category))
          throw Error('Invalid category');
      }
      for(const r of v.byAgent){
        if(!named(r.family))throw Error('Invalid declared name');
        labels.add(r.family);
      }
    }
    for(const field of ['responses','firewall']){
      const section=packet[field];
      if(section===undefined)continue;
      if(![null,0].includes(section.events)&&!count(section.events))throw Error('Invalid total');
      let rest=section.events||0;
      for(const r of section.kinds){
        if(!count(r.events)||!named(r.kind))
          throw Error('Invalid group');
        rest-=r.events;
      }
      if(rest!==0&&!count(rest))throw Error('Invalid remainder');
    }
  }
  function read(source){
    if(!Array.isArray(source.days)||!source.names)throw Error('Missing HTTP days');
    const runs=[];
    const rows=[],labels=new Set(),days=new Map();
    for(const packet of source.days){
      const {day,partial,sampled,bots,verification,firewall,responses,checks=[],checksPartial=false}=packet;
      if(iso(Date.parse(day))!==day||day<source.start||day>source.through||days.has(day))throw Error('Invalid day');
      checkSignals(packet,labels);
      const checkLabels=new Set();
      let left=bots.find(b=>b.family==='CoolCode checks');
      let volume=left?.requests||0,size=left?.bytes??0;
      if(!Array.isArray(checks)||typeof checksPartial!=='boolean')throw Error('Invalid checks');
      for(const job of checks){
        if(!named(job.job)||checkLabels.has(job.job)||!count(job.requests)||left?.bytes==null||
           !Number.isSafeInteger(job.bytes)||job.bytes<0)throw Error('Invalid job');
        checkLabels.add(job.job);
        volume-=job.requests;size-=job.bytes;
      }
      if(size<0||!(count(volume)||volume===0&&size===0))throw Error('Invalid job remainder');
      days.set(day,{day,partial,sampled,verification,firewall,responses,checks,checksPartial,
        probes:packet.probes,portWindow:packet.portWindow});
      const seen=new Set();
      for(const {family,requests,tools,large,missing,bytes} of bots){
        if(bytes!==undefined&&(!Number.isSafeInteger(bytes)||bytes<0))throw Error('Invalid response size');
        if(!named(family)||seen.has(family)||!count(requests)||
           ![large,missing].every(v=>v===null||v===0||count(v)&&v<=requests))throw Error('Invalid public label');
        labels.add(family);seen.add(family);
        const clean=tools.map(t=>{
          if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t.tool)||!Object.hasOwn(source.names,t.tool)||
             !count(t.requests))throw Error('Invalid tool');
          return {name:source.names[t.tool],tool:t.tool,requests:t.requests};
        });
        rows.push({day,partial,sampled,family,requests,large,missing,bytes:bytes??null,tools:clean});
      }
      if(packet.trails) {
        const {runs:items,partial,sampled}=packet.trails;
        if(!Array.isArray(items)||items.length>30||typeof partial!=='boolean'||typeof sampled!=='boolean')
          throw Error('Invalid run history');
        const seenPairs=new Set();
        for(const {family,tool,minutes,requests,distinct,ordered} of items){
          const total=bots.find(b=>b.family===family)?.tools.find(t=>t.tool===tool)?.requests;
          const key=family+'|'+tool;
          if(!total||seenPairs.has(key)||!count(requests)||!count(distinct)||distinct<100||distinct>4096||
             requests<distinct||requests>total||requests>2*distinct||!Number.isInteger(minutes)||minutes<3||minutes>20||
             typeof ordered!=='boolean'||ordered&&tool!=='flightweather'||
             (total!==requests&&!count(total-requests))||(requests!==distinct&&!count(requests-distinct)))
            throw Error('Invalid run');
          seenPairs.add(key);
          runs.push({day,family,tool,name:source.names[tool],requests,minutes,distinct,ordered});
        }
        days.get(day).runsCovered={partial,sampled};
      }
    }
    return {runs,rows,days:[...days.values()].sort((a,b)=>b.day.localeCompare(a.day)),labels:[...labels].sort(),
      first:source.start,last:source.through,release:iso(Date.parse(source.start)+2*dayMs)};
  }
  // Each section has its own collection window. Never infer a classification
  // by subtraction from differently sampled totals for a declared name.
  function signals(days,field,labels=[]){
    const records=days.map(d=>d[field]).filter(Boolean);
    const groups=new Map();
    let total=null,unclassified=null,withheld=0;
    for(const record of records){
      if(field==='verification'){
        const rows=labels.length?record.byAgent.filter(r=>labels.includes(r.family)):record.categories;
        for(const {category,requests} of rows){
          if(category==='Unclassified'){
            unclassified=(unclassified||0)+requests;
          }else{
            total=(total||0)+requests;
            groups.set(category,(groups.get(category)||0)+requests);
          }
        }
      }else{
        if(record.events===null)withheld++;
        else total=(total||0)+record.events;
        for(const {kind,events} of record.kinds)groups.set(kind,(groups.get(kind)||0)+events);
      }
    }
    if(withheld&&total===0)total=null;
    const items=[...groups].sort(([a,x],[b,y])=>y-x||a.localeCompare(b));
    return {total,unclassified,items,withheld,days:records.length,
      partial:records.filter(s=>s.partial).length,sampled:records.some(s=>s.sampled)};
  }
  function rank(rows,key){
    const groups=new Map();
    for(const item of rows){
      const id=item[key];
      if(!groups.has(id))groups.set(id,{id,name:item.name||id,days:new Set(),requests:0,large:null,missing:null});
      const row=groups.get(id);
      row.requests+=item.requests;
      row.days.add(item.day);
      for(const metric of ['large','missing'])if(item[metric]!=null)row[metric]=(row[metric]||0)+item[metric];
    }
    return [...groups.values()].map(r=>({...r,days:r.days.size})).sort((a,b)=>b.requests-a.requests||a.name.localeCompare(b.name));
  }
  function select(data,labels=[],period='all'){
    const last=period.includes('-')?period:data.last;
    const first=period.includes('-')?period:period==='all'||!last?data.first:
      iso(Math.max(Date.parse(data.first),Date.parse(last)-(Number(period)-1)*dayMs));
    const selected=r=>r.day>=first&&r.day<=last;
    const days=data.days.filter(selected);
    const rows=data.rows.filter(r=>selected(r)&&(!labels.length||labels.includes(r.family)));
    const families=rank(rows,'family');
    const byDay=new Map(rank(rows,'day').map(r=>[r.id,r]));
    const tools=rank(rows.flatMap(r=>r.tools.map(t=>({...t,day:r.day}))),'tool');
    const total=key=>rows.reduce((n,r)=>r[key]===null?n:(n||0)+r[key],null);
    const peak=rows.filter(r=>r.missing).sort((a,b)=>b.missing-a.missing||b.day.localeCompare(a.day)||a.family.localeCompare(b.family))[0];
    const peakCategory=peak?signals(days.filter(d=>d.day===peak.day),'verification',[peak.family]):null;
    const captured=days.filter(d=>d.runsCovered);
    const runs=data.runs.filter(r=>selected(r)&&(!labels.length||labels.includes(r.family)));
    return {runs,runDays:captured.length,runPartial:captured.filter(d=>d.runsCovered.partial).length,
      runSampled:captured.some(d=>d.runsCovered.sampled),first,last,rows,families,tools,peak,large:total('large'),missing:total('missing'),total:total('requests'),
      verification:signals(days,'verification',labels),firewall:signals(days,'firewall'),
      responses:signals(days,'responses'),peakCategory,
      gaps:last?(Date.parse(last)-Date.parse(first))/dayMs+1-days.length:0,
      partial:days.filter(d=>d.partial).length,sampled:days.some(d=>d.sampled),
      active:byDay.size,daily:days.map(d=>({...d,...byDay.get(d.day)}))};
  }
  function csv(view){
    const rows=[['UTC day','Declared name','Published requests','Published watched file requests','Published 404 responses','Partial day','Sampled','Published tool requests','Response bytes']];
    for(const r of view.rows)rows.push([r.day,r.family,r.requests,r.large,r.missing,r.partial,r.sampled,
      r.tools.map(t=>t.tool+' '+t.requests).join(' | '),r.bytes]);
    return rows.map(r=>r.join(',')).join('\r\n')+'\r\n';
  }
  // Model one direct page with four supporting files and one counter report.
  // The additional direct HTML fetches execute no scripts in this example.
  function example(extra){
    if(!Number.isSafeInteger(extra)||extra<0||extra>Number.MAX_SAFE_INTEGER-5)throw Error('Invalid page count');
    return {requests:extra+5,visits:extra+1,opens:1};
  }
  function comparisons(coverage,http){
    const safe=n=>n===0||count(n);
    const available=[],byDay=new Map();
    for(const row of http?.rows||[]){
      if(!byDay.has(row.day))byDay.set(row.day,[]);
      byDay.get(row.day).push(row);
    }
    for(const {day,minutes,comparison:c} of coverage){
      if(!c||minutes!==1440||day<'2026-12-25'||typeof c.sampled!=='boolean'||
         !count(c.requests)||!count(c.views)||![c.named,c.opens,c.requests-c.named,c.views-c.opens].every(safe))continue;
      if('flagged' in c&&(!safe(c.flagged)||!safe(c.views-c.opens-c.flagged)))continue;
      // A corrected or missing HTTP day never changes a sealed comparison.
      // Offer a named example only when the released aggregate still agrees.
      const rows=byDay.get(day);
      const eligible=rows&&rows[0].sampled===c.sampled&&rows.reduce((n,r)=>n+r.requests,0)===c.named;
      const lead=eligible?rank(rows,'family')[0]:null;
      const tool=lead?rank(rows.find(r=>r.family===lead.id).tools,'tool')[0]:undefined;
      available.push({day,...c,lead,tool});
    }
    return available.sort((a,b)=>b.day.localeCompare(a.day));
  }
  return {read,select,csv,example,comparisons};
})();
if(typeof module!=='undefined')module.exports=robotWatchRequests;

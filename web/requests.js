/* HTTP requests and browser reports have distinct units and coverage.
   An absent 404 or watched-file count remains blank in the export. */
const robotWatchRequests=(()=>{
  const dayMs=86400000;
  const iso=ms=>new Date(ms).toISOString().slice(0,10);
  const count=n=>Number.isSafeInteger(n)&&n>=10;
  function read(source){
    if(!Array.isArray(source.days)||!source.names)throw Error('Missing HTTP days');
    const rows=[],labels=new Set(),days=new Map();
    for(const {day,partial,sampled,bots} of source.days){
      if(iso(Date.parse(day))!==day||day<source.start||day>source.through||days.has(day))throw Error('Invalid day');
      days.set(day,{day,partial,sampled});
      const seen=new Set();
      for(const {family,requests,tools,large,missing} of bots){
        if(!/^[A-Za-z][A-Za-z0-9 .-]{0,60}$/.test(family)||seen.has(family)||!count(requests)||
           ![large,missing].every(v=>v===null||v===0||count(v)&&v<=requests))throw Error('Invalid public label');
        labels.add(family);seen.add(family);
        const clean=tools.map(t=>{
          if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(t.tool)||!Object.hasOwn(source.names,t.tool)||
             !count(t.requests))throw Error('Invalid tool');
          return {name:source.names[t.tool],tool:t.tool,requests:t.requests};
        });
        rows.push({day,partial,sampled,family,requests,large,missing,tools:clean});
      }
    }
    return {rows,days:[...days.values()].sort((a,b)=>b.day.localeCompare(a.day)),labels:[...labels].sort(),
      first:source.start,last:source.through,release:iso(Date.parse(source.start)+2*dayMs)};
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
    return {first,last,rows,families,tools,peak,large:total('large'),missing:total('missing'),total:total('requests'),
      gaps:last?(Date.parse(last)-Date.parse(first))/dayMs+1-days.length:0,
      partial:days.filter(d=>d.partial).length,sampled:days.some(d=>d.sampled),
      active:byDay.size,daily:days.map(d=>({...d,...byDay.get(d.day)}))};
  }
  function csv(view){
    const rows=[['UTC day','Declared name','Published requests','Published watched file requests','Published 404 responses','Partial day','Sampled','Published tool requests']];
    for(const r of view.rows)rows.push([r.day,r.family,r.requests,r.large,r.missing,r.partial,r.sampled,
      r.tools.map(t=>t.tool+' '+t.requests).join(' | ')]);
    return rows.map(r=>r.join(',')).join('\r\n')+'\r\n';
  }
  return {read,select,csv};
})();
if(typeof module!=='undefined')module.exports=robotWatchRequests;

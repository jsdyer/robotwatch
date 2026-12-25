/* Daily crawler activity is an independent series. Never fill a gap with
   labels from a burst or interpret an unpublished day as zero activity. */
const robotWatchCrawlers=(()=>{
  // The first two archive dates cover historical bursts only.
  const firstReport='2026-12-24';
  const firstRelease=new Date(Date.parse(firstReport)+2*86400000).toISOString().slice(0,10);
  const firstChecks='2026-12-25';
  const groups=new Map([
    ['OpenAI',['OAI-SearchBot','GPTBot','ChatGPT-User','OAI-AdsBot']],
    ['Amazon',['Amazonbot','Amzn-SearchBot','Amzn-User']],
    ['Google',['Googlebot','Other Google']],
    ['Anthropic',['ClaudeBot','Claude-SearchBot','Claude-User']],
    ['Microsoft',['Bingbot','Other Bing']],
    ['Perplexity',['PerplexityBot','Perplexity-User']]
  ]);
  const isDay=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&
    Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
  const publicCount=n=>Number.isSafeInteger(n)&&(n===0||n>=10);
  function read(archive){
    const rows=[],seen=new Set();
    for(const row of archive.bots){
      const {day,family,views,network,tools}=row;
      if(!isDay(day)||typeof family!=='string'||!/^[A-Za-z][A-Za-z0-9 .-]{0,60}$/.test(family)||
         !publicCount(views)||!views||seen.has(day+'|'+family))continue;
      seen.add(day+'|'+family);
      const match=network?.match,outside=network?.outside;
      const checked=publicCount(match)&&publicCount(outside)&&match+outside>0&&publicCount(views-match-outside);
      const names=new Map();
      if(Array.isArray(tools))for(const entry of tools){
        if(typeof entry?.tool==='string'&&/^[a-z0-9][a-z0-9-]{0,99}$/.test(entry.tool)&&
          typeof entry.name==='string'&&entry.name.length>0&&entry.name.length<=200)names.set(entry.tool,entry.name);
      }
      rows.push({day,family,views,match:checked?match:null,outside:checked?outside:null,tools:names});
    }
    const recorded=archive.coverage.filter(r=>r.day>=firstReport);
    const dates=[...new Set([...rows,...recorded].map(r=>r.day).filter(isDay))].sort().reverse();
    return {rows:rows.sort((a,b)=>b.day.localeCompare(a.day)||a.family.localeCompare(b.family)),dates};
  }
  const start=(end,length)=>new Date(Date.parse(end)-(length-1)*86400000).toISOString().slice(0,10);
  function sum(rows){
    let views=0,match=0,outside=0;
    const days=new Set();
    for(const r of rows){
      days.add(r.day);
      views+=r.views;match+=r.match??0;outside+=r.outside??0;
    }
    const checked=match+outside;
    return {views,match,outside,checked,missing:views-checked,days:days.size};
  }
  function grouped(rows,key){
    const sets=new Map();
    for(const row of rows){
      if(!sets.has(row[key]))sets.set(row[key],[]);
      sets.get(row[key]).push(row);
    }
    return [...sets].map(([name,items])=>({name,...sum(items)}));
  }
  function select(data,filter='all',period='all'){
    const last=isDay(period)?period:data.dates[0];
    const first=!last||period==='all'?data.dates.at(-1):isDay(period)?period:start(last,Number(period));
    const group=groups.get(filter);
    const rows=data.rows.filter(r=>r.day>=first&&r.day<=last&&
      (filter==='all'||(group?group.includes(r.family):r.family===filter)));
    const toolDays=new Map();
    for(const r of rows)for(const [tool,name] of r.tools){
      if(!toolDays.has(tool))toolDays.set(tool,{tool,name,latest:r.day,days:new Set(),families:new Set()});
      const entry=toolDays.get(tool);
      entry.days.add(r.day);entry.families.add(r.family);
    }
    const tools=[...toolDays.values()].map(r=>({...r,days:r.days.size,families:[...r.families].sort()}))
      .sort((a,b)=>b.days-a.days||b.latest.localeCompare(a.latest)||a.name.localeCompare(b.name));
    return {first,last,rows,tools,names:group||[],waiting:!data.dates.length,
      beforeChecks:!!last&&last<firstChecks,total:sum(rows),daily:grouped(rows,'day'),
      labels:grouped(rows,'family').sort((a,b)=>b.views-a.views||a.name.localeCompare(b.name))};
  }
  function csv({rows}){
    // Only normalized values and validated public slugs. Leave unknowns empty.
    const lines=[['UTC date','Reported name','Tool pageviews','On list','Outside list',
      'No published check','Public tools seen on matched networks (presence only)']];
    for(const r of rows)lines.push([r.day,r.family,r.views,r.match,r.outside,
      r.views-(r.match??0)-(r.outside??0),[...r.tools.keys()].sort().join(' | ')]);
    return lines.map(row=>row.join(',')).join('\r\n')+'\r\n';
  }
  return {groups,firstReport,firstRelease,firstChecks,read,select,csv};
})();
if(typeof module!=='undefined')module.exports=robotWatchCrawlers;

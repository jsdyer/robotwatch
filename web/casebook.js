// Entries in the directory can use different units. Only measured bursts
// belong in the replay, summary statistics or cross-date comparisons.
const robotCasebook=(()=>{
  function directory(bursts,studies,term,filter,sort){
    const query=term.trim().toLocaleLowerCase('en-CA');
    const matches=r=>[r.name,r.day,r.keywords].join(' ').toLocaleLowerCase('en-CA').includes(query);
    const has=r=>filter==='all'||filter===(r.auto||r.kind)||filter==='bursts'&&r.kind!=='study'||
      filter==='agents'&&r.agents?.length||filter==='network'&&r.agents?.some(a=>a.network);
    const newest=(a,b)=>b.day.localeCompare(a.day);
    return [...bursts,...studies].filter(r=>has(r)&&matches(r)).sort((a,b)=>{
      if(sort==='day')return newest(a,b);
      if(filter==='http')return (b[sort]??-1)-(a[sort]??-1)||newest(a,b);
      if(a.kind==='study'||b.kind==='study')return Number(a.kind==='study')-Number(b.kind==='study')||newest(a,b);
      return b[sort]-a[sort]||newest(a,b);
    });
  }
  function measure(record,key){
    const {peak1,peak,views,duration,flags,checked}=record;
    if(key==='flag'&&(!Number.isSafeInteger(flags)||checked!==views))return null;
    const [part,total]=key==='time'?[duration,1]:key==='pace'?[views,duration]:
      [key==='five'?peak:key==='minute'?peak1:flags,views];
    if(!Number.isSafeInteger(part)||part<0||!(total>0))return null;
    const value=part/total;
    return {part,total,value:key==='time'||key==='pace'?value:100*value};
  }
  function profiles(list,tool,key,offset=0,size=10){
    const selected=list.filter(row=>tool==='all'||row.tool===tool).sort((a,b)=>
      b.day.localeCompare(a.day)||a.tool.localeCompare(b.tool)||a.id.localeCompare(b.id,'en',{numeric:true}));
    const rows=selected.map(row=>({...row,score:measure(row,key)}));
    const scale=['time','pace'].includes(key)?rows.reduce((max,r)=>Math.max(max,r.score?.value||0),1):100;
    const shown=rows.slice(offset,offset+size);
    // The archive withholds times. Never claim a same-day sequence.
    const prior=new Map(),byDate=new Map();
    for(const r of rows) {
      const k=r.day+'|'+r.tool;
      byDate.set(k,(byDate.get(k)||0)+1);
    }
    let pair=null;
    for(const r of rows){
      const recent=prior.get(r.tool);
      if(recent&&recent.score&&r.score&&shown.includes(recent)&&
        byDate.get(recent.day+'|'+r.tool)===1&&byDate.get(r.day+'|'+r.tool)===1){
        if(!pair||recent.day>pair[0].day)pair=[recent,r];
      }
      prior.set(r.tool,r);
    }
    return {shown,scale,count:rows.length,pair};
  }
  // One observation per case and rule. For file activity keep the most
  // requests meeting each share threshold on a given day. Never add names.
  const rules={minute:0.5,missing:0.25,large:0.25};
  function log(bursts,rows=[]){
    const records=[],previous=new Map(),leaders=new Map();
    for(const r of [...bursts].sort((a,b)=>a.day.localeCompare(b.day))){
      const base={day:r.day,name:r.name,id:r.id};
      if(r.peak1>=rules.minute*r.views)
        records.push({...base,kind:'minute',part:r.peak1,total:r.views});
      if(r.kind==='direct'&&r.checked===r.views&&r.flags===r.views)
        records.push({...base,kind:'flag',total:r.views});
      const last=previous.get(r.tool);
      if(last&&last!==r.day)records.push({...base,kind:'again',last});
      previous.set(r.tool,r.day);
    }
    for(const row of rows)for(const kind of ['missing','large']){
      if(row[kind]==null||row[kind]<rules[kind]*row.requests)continue;
      const key=row.day+kind,prev=leaders.get(key);
      if(!prev||prev.part<row[kind]||prev.part===row[kind]&&row.family<prev.name)
        leaders.set(key,{day:row.day,kind,name:row.family,part:row[kind],total:row.requests,
          sampled:row.sampled,partial:row.partial});
    }
    return [...records,...leaders.values()].sort((a,b)=>b.day.localeCompare(a.day)||a.name.localeCompare(b.name)||a.kind.localeCompare(b.kind));
  }
  return {directory,profiles,log,rules};
})();
if(typeof module!=='undefined')module.exports=robotCasebook;

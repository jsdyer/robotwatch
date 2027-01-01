// Repeated sweeps are observations about a reported name and a tool. The
// independent path-pattern and port reports never identify these clients.
const robotWatchCampaigns=(()=>{
  'use strict';
  const DAY=86400000, shift=(day,n)=>new Date(Date.parse(day)+DAY*n).toISOString().slice(0,10);
  const key=(family,tool)=>family+'|'+tool;
  const normal=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  function index(data){
    const days=new Map(data.days.map(row=>[row.day,row]));
    const runs=new Map(data.runs.map(row=>[row.day+'|'+key(row.family,row.tool),row]));
    const pairs=new Map(),families=new Set(),tools=new Map();
    for(const {day,family,tools:items,partial,sampled} of data.rows){
      if(family==='CoolCode checks')continue;
      for(const {name,tool,requests} of items){
        const id=key(family,tool);
        families.add(family);tools.set(tool,name);
        if(!pairs.has(id))pairs.set(id,{id,family,tool,name,search:normal([family,tool,name].join(' ')),dates:new Map()});
        const pair=pairs.get(id);
        if(pair.dates.has(day))throw Error('Duplicate daily pair');
        const run=runs.get(day+'|'+id),coverage=days.get(day)?.runsCovered;
        pair.dates.set(day,{day,requests,partial,sampled,run,coverage});
      }
    }
    return {days,families,tools,pairs,first:data.first,last:data.last};
  }
  function filter(data,{family,tool,query='',period=30,rank='sweeps'}={}){
    const last=data.last,from=period&&last?shift(last,1-period):data.first;
    const first=from>data.first?from:data.first;
    const words=normal(query).trim().split(/\s+/);
    const matches=[];
    for(const p of data.pairs.values()){
      if((tool&&tool!==p.tool)||(family&&family!==p.family)||words.some(w=>!p.search.includes(w)))continue;
      const rows=[...p.dates.values()].filter(r=>r.day>=first&&r.day<=last)
        .sort((a,b)=>b.day.localeCompare(a.day));
      if(!rows.length)continue;
      const sweeps=rows.filter(r=>r.run);
      const reviewed=rows.filter(r=>r.coverage).length;
      matches.push({...p,rows,sweeps,reviewed,requests:rows.reduce((n,row)=>n+row.requests,0),
        sampled:rows.some(r=>r.sampled),partial:rows.filter(r=>r.partial).length});
    }
    matches.sort((a,b)=>(rank==='volume'?0:rank==='repeat'?b.rows.length-a.rows.length:
      b.sweeps.length-a.sweeps.length)||b.requests-a.requests||a.id.localeCompare(b.id));
    return {first,last,matches};
  }
  function week(data,view,pair,offset){
    // Page backwards from the same UTC cutoff for every pair. Preserve
    // unpublished days between sightings even when a different day has data.
    const end=shift(view.last,-7*offset),cells=[];
    for(let i=6;i>=0;i--){
      const day=shift(end,-i);
      if(day<view.first)continue;
      cells.push({day,value:pair.dates.get(day),report:data.days.get(day)});
    }
    return {cells,earlier:cells[0]?.day>view.first,later:offset>0};
  }
  function csv(view){
    const rows=[['utc_day','reported_name','tool','published_requests','partial_day','sampled',
      'sweep_coverage_partial','sweep_sampled','highlight_requests','highlight_minutes','distinct_record_minimum']];
    for(const item of view.matches)for(const r of item.rows){
      rows.push([r.day,item.family,item.tool,r.requests,r.partial,r.sampled,
        r.coverage?.partial,r.coverage?.sampled,r.run?.requests,r.run?.minutes,r.run?.distinct]);
    }
    // Date, crawler and slug come from the restricted identifiers accepted by
    // requests.js. Neither arbitrary display names nor search text are exported.
    return rows.map(row=>row.join(',')).join('\r\n')+'\r\n';
  }

  const n=v=>v.toLocaleString('en-CA');
  const stamp=(s,short=false)=>new Date(s+'T00:00Z').toLocaleDateString('en-GB',
    {timeZone:'UTC',day:'numeric',month:'short',year:short?undefined:'numeric'});
  const many=(v,noun='day')=>n(v)+' '+noun+(v===1?'':'s');
  const node=(tag,text,cls)=>{
    const e=document.createElement(tag);
    if(text!=null)e.textContent=text;
    if(cls)e.className='cp-'+cls;
    if(tag==='button')e.type='button';
    return e;
  };
  const control=(kind,id,name,options)=>{
    const label=node('label',name),e=node(kind);
    e.id='cp-'+id;
    if(options)for(const [v,title] of options)e.add(new Option(title,v));
    label.append(e);return e;
  };
  function describe(cell){
    const r=cell.value;
    if(!cell.report)return 'No HTTP report for this date.';
    if(!r)return 'No published count for this combination. A small count or the tool ranking cutoff can leave it out.';
    const prefix=(r.sampled?'About ':'')+n(r.requests)+' requests'+(r.partial?' on a partial day':'')+'. ';
    if(r.run)return prefix+'One sweep reached at least '+n(r.run.distinct)+' different records in '+many(r.run.minutes,'minute')+
      ' ('+(r.coverage?.sampled?'about ':'')+n(r.run.requests)+' requests).'+
      (r.coverage?.partial?' The sweep report covers part of the day.':'');
    if(!r.coverage)return prefix+'No sweep report for this date.';
    return prefix+'No sweep published'+(r.coverage.partial?' in the partial sweep report':'')+'.';
  }
  // Only the study's own sampling flag and covered slots apply. The time
  // series covers all matching requests, independent of any selected pair.
  function pathWeek(data,kind,offset){
    const end=shift(data.last,-7*offset),cells=[];
    for(let i=6;i>=0;i--){
      const day=shift(end,-i);
      if(day<data.first)continue;
      const report=data.days.get(day)?.probes;
      const covered=report?.coverage.reduce((sum,[a,b])=>sum+b-a,0)??0;
      const value=covered?report.groups.find(g=>g.kind===kind)?.matches:null;
      cells.push({day,covered,value:value??null,sampled:!!report?.sampled});
    }
    const dates=cells.filter(c=>c.value!==null).length;
    return {cells,dates,earlier:cells[0]?.day>data.first,later:offset>0};
  }
  function pathPanel(root,data){
    const report=node('aside',null,'patterns'),link=node('a','Explore all patterns in Probe Watch →');
    link.href='#probe-watch';
    const top=node('div');
    top.append(node('h3','Which unusual addresses reappeared?'),
      node('p','Site-wide counts across all response codes. These figures can’t tell us which crawler or tool was involved.'));
    report.append(top);root.append(report);
    const model=window.probeWatch;
    if(!model?.patterns){top.append(link);return;}
    const pattern=control('select','pattern','Address pattern',Object.entries(model.patterns)
      .sort((a,b)=>a[1].localeCompare(b[1])));
    const counts=new Map();
    for(const day of data.days.values())for(const g of day.probes?.groups??[]){
      if(Object.hasOwn(model.patterns,g.kind))counts.set(g.kind,(counts.get(g.kind)||0)+1);
    }
    if(counts.size)pattern.value=[...counts].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]))[0][0];
    top.append(pattern.parentNode,link);
    const chart=node('div'),pages=node('div',null,'pages');
    const prev=node('button','←'),next=node('button','→'),period=node('span');
    prev.setAttribute('aria-label','Earlier pattern week');next.setAttribute('aria-label','Later pattern week');
    pages.append(prev,period,next);
    const strip=node('div',null,'strip'),note=node('p');
    note.setAttribute('role','status');
    chart.append(pages,strip,note,node('p','A dash means an unpublished count. Gap means no report. * marks partial coverage and ≈ marks estimates.'));
    report.append(chart);
    let offset=0;
    function draw(){
      const {cells,dates,earlier,later}=pathWeek(data,pattern.value,offset);
      prev.disabled=!earlier;next.disabled=!later;
      period.textContent=stamp(cells[0].day,true)+' – '+stamp(cells.at(-1).day)+' UTC';
      strip.replaceChildren(...cells.map(c=>{
        const cell=node('div',null,c.value===null?'absent':'present');
        const count=!c.covered?'Gap':c.value===null?'—':(c.sampled?'≈':'')+n(c.value);
        cell.append(node('strong',count),node('span',stamp(c.day,true)+(c.covered&&c.covered<288?'*':'')));
        return cell;
      }));
      note.textContent=dates?'Published matches on '+many(dates)+' in this window.':'No published count in this window.';
    }
    pattern.onchange=draw;
    prev.onclick=()=>{offset++;draw();};next.onclick=()=>{offset--;draw();};draw();
  }

  function mount(source){
    const root=document.getElementById('campaigns');
    if(!root)return;
    root.replaceChildren(node('p','Cloudflare · Reported crawler names','overline'),
      node('h2','Which crawlers keep coming back?'));
    if(!source?.days?.length){
      root.append(node('p','No published tool history is available yet.'));return;
    }
    const data=index(robotWatchRequests.read(source));
    if(!data.pairs.size){
      root.append(node('p','No crawler and tool combinations have been published yet.'));
      pathPanel(root,data);return;
    }
    root.append(node('p','A sweep is a rush of requests to at least 100 different records in 3 to 20 minutes. Look for the same name sweeping the same tool on different days.'));
    const filters=node('div',null,'filters');
    const family=control('select','family','Crawler name',[['','All names'],
      ...[...data.families].sort().map(s=>[s,s])]);
    const tool=control('select','tool','Tool',[['','All tools'],
      ...[...data.tools].sort((a,b)=>a[1].localeCompare(b[1]))]);
    const period=control('select','period','UTC period',[[30,'Latest 30 days'],[7,'Latest 7 days'],[90,'Latest 90 days'],[0,'All dates']]);
    const clear=node('button','Reset'),download=node('button','Download CSV');
    filters.append(family.parentNode,tool.parentNode,period.parentNode,clear,download);
    const scope=node('p',null,'scope');
    scope.setAttribute('role','status');
    const board=node('div',null,'board'),browse=node('div',null,'browse');
    const query=control('input','search','Find a tool or name');
    query.type='search';query.placeholder='Search the list';query.maxLength=150;
    const rank=control('select','rank','Sort by',[['sweeps','Sweep days'],['repeat','Days listed'],['volume','Requests']]);
    const options=node('div',null,'options');
    options.append(query.parentNode,rank.parentNode);
    const list=node('div',null,'list'),pages=node('div',null,'pages');
    const previous=node('button','Previous'),next=node('button','Next'),position=node('span');
    previous.setAttribute('aria-label','Previous results');
    next.setAttribute('aria-label','Next results');
    pages.append(previous,position,next);
    browse.append(options,list,pages);
    const story=node('article');story.id='cp-story';
    const title=node('h3'),sub=node('p'),summary=node('p',null,'total'),chart=node('div'),detail=node('p',null,'detail');
    chart.id='cp-trend';chart.setAttribute('role','group');chart.setAttribute('aria-label','Daily HTTP requests, UTC');
    detail.setAttribute('role','status');
    const days=node('div',null,'days'),weekLabel=node('span'),prevWeek=node('button','←'),nextWeek=node('button','→');
    prevWeek.setAttribute('aria-label','Earlier week');
    nextWeek.setAttribute('aria-label','Later week');
    days.append(prevWeek,weekLabel,nextWeek);
    const legend=node('div',null,'legend');
    for(const s of ['Other requests','Published sweep','No figure'])legend.append(node('span',s));
    story.append(title,sub,summary,days,chart,legend,detail);
    board.append(browse,story);
    const notes=node('details'),sourceLink=node('a','Daily HTTP data'),method=node('a','How a sweep qualifies');
    sourceLink.href='./data/requests.json';method.href='#crawler-runs';
    notes.append(node('summary','What counts as a return?'),
      node('p','Each row pairs a reported crawler name with one tool. We count how many UTC dates list that pair and how many include a published sweep. At most one sweep per pair is highlighted each day. Requests in the sweep already count toward that day’s total.'),
      node('p','The archive shows up to 30 tools per eligible name each day, with at least ten requests per tool. Requests include supporting files. A dash means no published count. “Gap” means the entire report is absent. Partial days are included and marked *. Each week uses its own scale.'),
      node('p','One name may describe many programs. Anyone can copy it. A sweep can be ordinary indexing. These results cannot identify the senders of unusual requests in Probe Watch or establish a coordinated campaign.'),
      node('p','The CSV includes every matching published row. Blank sweep fields mean the archive has no figure to show. Filters stay in your browser.'),
      sourceLink,document.createTextNode(' · '),method);
    root.append(filters,scope,board,notes);
    pathPanel(root,data);
    const perPage=5;
    let view,page,pair,offset;
    function drawWeek(selected){
      const {cells,earlier,later}=week(data,view,pair,offset);
      const top=Math.max(1,...cells.map(c=>c.value?.requests||0));
      const pick=day=>{
        for(const b of chart.children)b.setAttribute('aria-pressed',String(b.dataset.day===day));
        detail.textContent=stamp(day)+' UTC · '+describe(cells.find(c=>c.day===day));
      };
      weekLabel.textContent=stamp(cells[0].day,true)+' – '+stamp(cells.at(-1).day)+' UTC';
      prevWeek.disabled=!earlier;nextWeek.disabled=!later;
      chart.replaceChildren(...cells.map(c=>{
        const r=c.value,b=node('button'),bar=node('i',null,r?'bar':'blank');
        const count=r?n(r.requests)+(r.partial?'*':''):c.report?'—':'Gap';
        b.setAttribute('aria-label',stamp(c.day)+' UTC. '+describe(c));
        b.dataset.day=c.day;
        if(r){
          bar.style.setProperty('--total',(100*r.requests/top)+'%');
          bar.style.setProperty('--sweep',(100*(r.run?.requests||0)/r.requests)+'%');
        }
        b.append(node('b',count),bar,node('span',stamp(c.day,true)));
        b.onclick=()=>pick(c.day);
        return b;
      }));
      pick(selected||[...cells].reverse().find(c=>c.value?.run)?.day||
        [...cells].reverse().find(c=>c.value)?.day||cells.at(-1).day);
    }
    function choose(p){
      pair=p;
      for(const b of list.children)b.setAttribute('aria-pressed',String(b.dataset.pair===p.id));
      title.textContent=p.family+' → '+p.name;
      sub.textContent=(p.sampled?'About ':'')+n(p.requests)+' HTTP requests across '+many(p.rows.length)+' with a public count.'+
        (p.partial?' * '+many(p.partial,'partial day')+' included.':'');
      if(p.reviewed)summary.replaceChildren(node('strong',n(p.sweeps.length)),document.createTextNode(
        ' '+(p.sweeps.length===1?'day':'days')+' with a published sweep'+
        (p.reviewed<p.rows.length?' · '+many(p.rows.length-p.reviewed)+' without a sweep report':'')));
      else summary.textContent='No sweep reports for these dates.';
      const day=(rank.value==='sweeps'&&p.sweeps.length?p.sweeps[0]:p.rows[0]).day;
      offset=Math.floor((Date.parse(view.last)-Date.parse(day))/(7*DAY));
      drawWeek(day);
    }
    function showPage(){
      const start=page*perPage,results=view.matches.slice(start,start+perPage);
      previous.disabled=page===0;
      next.disabled=start+perPage>=view.matches.length;
      pages.hidden=view.matches.length<=perPage;
      position.textContent=n(start+1)+'–'+n(start+results.length)+' of '+n(view.matches.length);
      list.replaceChildren(...results.map(p=>{
        const b=node('button'),name=node('b',p.name);
        b.dataset.pair=p.id;
        b.append(name,node('span',p.family),node('small',(p.reviewed?many(p.sweeps.length,'sweep day'):'No sweep report')+' · '+
          many(p.rows.length)+' listed · '+(p.sampled?'≈ ':'')+n(p.requests)+' requests'));
        b.onclick=()=>choose(p);
        return b;
      }));
      list.scrollTop=0;
      if(results.length)choose(results[0]);
      else list.append(node('p','No published pair matches. Try clearing a filter.'));
      story.hidden=!results.length;
    }
    function draw(){
      view=filter(data,{family:family.value,tool:tool.value,query:query.value,period:Number(period.value),rank:rank.value});
      page=0;
      scope.textContent=stamp(view.first)+' – '+stamp(view.last)+' UTC · '+many(view.matches.length,'matching pair')+
        (view.matches.length?' · Choose a pair, then a day.':'');
      download.disabled=!view.matches.length;
      showPage();
    }
    for(const select of [family,tool,period,rank])select.onchange=draw;
    query.oninput=draw;
    clear.onclick=()=>{
      query.value='';for(const select of [family,tool,period,rank])select.selectedIndex=0;
      draw();
    };
    previous.onclick=()=>{page--;showPage();};
    next.onclick=()=>{page++;showPage();};
    prevWeek.onclick=()=>{offset++;drawWeek();};
    nextWeek.onclick=()=>{offset--;drawWeek();};
    download.onclick=()=>{
      const url=URL.createObjectURL(new Blob([csv(view)],{type:'text/csv;charset=utf-8'}));
      const a=node('a');a.href=url;a.download='robot-watch-campaigns-'+view.first+'-'+view.last+'.csv';
      a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    };
    draw();
  }
  return {mount,index,filter,week,csv,describe,pathWeek};
})();
if(typeof window!=='undefined')window.robotWatchCampaigns=robotWatchCampaigns;
if(typeof module!=='undefined')module.exports=robotWatchCampaigns;
